import type { ProductQuoteDetails, SupportTicket } from '@bora/types';
import type { SupportTicket as SupportTicketRecord, TicketStatus as PrismaTicketStatus } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';

import { env } from '../../config/env.js';
import { AppError } from '../../lib/app-error.js';
import { decryptBillingIdentity, encryptBillingIdentity, hashTrackingToken } from '../../lib/crypto.js';
import { supportTicketAdminNotificationEmail, supportTicketReceivedEmail, supportTicketReplyEmail } from '../../lib/mail/templates.js';
import { isMailConfigured, sendMail } from '../../lib/mail/transport.js';
import { SupportRepository } from './support.repository.js';

const SUPPORT_CATEGORIES = ['siparis', 'kargo', 'teknik', 'fatura', 'diger'] as const;
const ticketStatusSchema = z.enum(['OPEN', 'IN_PROGRESS', 'CLOSED']);

const contactSchema = z.object({
  name: z.string().trim().min(2, 'Ad Soyad en az 2 karakter olmalidir.').max(80),
  email: z.string().trim().email('Gecerli bir e-posta adresi girin.'),
});

const productQuoteDetailsSchema = z.object({
  productId: z.string().trim().min(1).max(128),
  quantity: z.number().int().min(1).max(9999),
  slug: z.string(),
  name: z.string(),
  sku: z.string(),
});

const createQuoteSchema = contactSchema.extend({
  category: z.literal('teklif'),
  productId: productQuoteDetailsSchema.shape.productId,
  quantity: productQuoteDetailsSchema.shape.quantity,
  message: z.string().trim().max(2000).optional().default(''),
});

const createTicketSchema = contactSchema.extend({
  orderNumber: z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((value) => (value ? value : undefined)),
  subject: z.string().trim().min(3, 'Konu en az 3 karakter olmalidir.').max(120),
  category: z.enum(SUPPORT_CATEGORIES).default('diger'),
  message: z.string().trim().min(10, 'Mesaj en az 10 karakter olmalidir.').max(2000),
});
const createRequestSchema = z.union([createQuoteSchema, createTicketSchema]);

const adminUpdateSchema = z.object({
  status: ticketStatusSchema.optional(),
  reply: z.string().trim().min(1).max(2000).optional(),
  resendReply: z.boolean().optional(),
});

/** "DSK-<zaman tabani><rastgele>" — insan-okur, benzersiz. */
function newTicketNumber() {
  return `DSK-${Date.now().toString(36).toUpperCase()}${randomBytes(2).toString('hex').toUpperCase()}`;
}

function serializeTicket(ticket: SupportTicketRecord, includeDelivery = false): SupportTicket {
  const quote = productQuoteDetailsSchema.safeParse(ticket.quoteDetails);
  return {
    id: ticket.id,
    ticketNumber: ticket.ticketNumber,
    name: ticket.name,
    email: ticket.email,
    orderNumber: ticket.orderNumber ?? null,
    subject: ticket.subject,
    category: ticket.category,
    message: ticket.message,
    status: (ticket.status ?? 'OPEN').toLowerCase() as SupportTicket['status'],
    adminReply: ticket.adminReply ?? null,
    repliedAt: ticket.repliedAt ? ticket.repliedAt.toISOString() : null,
    ...(quote.success ? { quoteDetails: quote.data } : {}),
    ...(includeDelivery ? { replyEmailSentAt: ticket.replyEmailSentAt?.toISOString() ?? null } : {}),
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
  };
}

export class SupportService {
  constructor(private readonly repository = new SupportRepository()) {}

  /** Public form: talebi kaydeder, musterinin takip linkini uretir, bildirim maillerini gonderir. */
  async createTicket(userId: string | undefined, payload: unknown): Promise<SupportTicket & { trackingToken: string; trackingUrl: string }> {
    const data = createRequestSchema.parse(payload);
    let subject: string;
    let orderNumber: string | null;
    let quoteDetails: ProductQuoteDetails | undefined;
    if (data.category === 'teklif') {
      const product = await this.repository.findQuoteProduct(data.productId);
      if (!product) throw new AppError('Bu ürün için teklif talebi alınamıyor.', 404);
      quoteDetails = { productId: product.id, slug: product.slug, name: product.name, sku: product.sku, quantity: data.quantity };
      subject = `Teklif talebi · ${product.name}`.slice(0, 120);
      orderNumber = null;
    } else {
      subject = data.subject;
      orderNumber = data.orderNumber ?? null;
    }

    const trackingToken = randomBytes(24).toString('base64url');

    const ticket = await this.repository.createTicket({
      ticketNumber: newTicketNumber(),
      name: data.name,
      email: data.email,
      orderNumber,
      subject,
      category: data.category,
      message: data.message,
      trackingTokenHash: hashTrackingToken(trackingToken),
      trackingTokenEncrypted: encryptBillingIdentity(trackingToken),
      requestedByUserId: userId ?? null,
      ...(quoteDetails ? { quoteDetails } : {}),
    });

    const serialized = serializeTicket(ticket);
    const trackingUrl = `${env.WEB_URL}/destek-takip/${trackingToken}`;

    // Musteriye onay + takip linki.
    if (quoteDetails && !isMailConfigured()) {
      console.error('[SUPPORT] Teklif bildirimleri için SMTP yapılandırılmamış', { ticketNumber: ticket.ticketNumber });
      return { ...serialized, trackingToken, trackingUrl };
    }

    await sendMail({
      to: ticket.email,
      ...supportTicketReceivedEmail({ name: ticket.name, ticketNumber: ticket.ticketNumber, trackingUrl, quote: Boolean(quoteDetails) }),
    }).catch((error) => console.error('[SUPPORT] Onay maili gonderilemedi', { ticketNumber: ticket.ticketNumber, error }));

    // Yoneticiye bildirim (ADMIN_EMAIL tanimli degilse magaza gmail'i).
    const adminEmail = env.ADMIN_EMAIL || 'borabilgicdestek@gmail.com';
    await sendMail({
      to: adminEmail,
      ...supportTicketAdminNotificationEmail({
        ticketNumber: ticket.ticketNumber,
        name: ticket.name,
        email: ticket.email,
        orderNumber: ticket.orderNumber,
        subject: ticket.subject,
        message: ticket.message,
        quote: quoteDetails,
      }),
    }).catch((error) => console.error('[SUPPORT] Admin bildirimi gonderilemedi', { ticketNumber: ticket.ticketNumber, error }));

    return { ...serialized, trackingToken, trackingUrl };
  }

  /** Token'li takip: raw token'in hash'i ile dogrudan arama. */
  async getTicketByToken(rawToken: string | undefined): Promise<SupportTicket> {
    if (!rawToken) {
      throw new AppError('Destek talebi bulunamadi.', 404);
    }

    const ticket = await this.repository.findTicketByTokenHash(hashTrackingToken(rawToken));
    if (!ticket) {
      throw new AppError('Destek talebi bulunamadi.', 404);
    }

    return serializeTicket(ticket);
  }

  async listTicketsForUser(userId: string): Promise<SupportTicket[]> {
    const tickets = await this.repository.listTicketsForUser(userId);
    return tickets.map((ticket) => serializeTicket(ticket));
  }

  async listTickets(status?: string, category?: 'teklif') {
    const tickets = await this.repository.listTickets(ticketStatusSchema.optional().parse(status), category);
    return tickets.map((ticket) => serializeTicket(ticket, true));
  }

  /** Admin: durum + opsiyonel cevap. Cevap varsa musterie mail gider. */
  async adminUpdateTicket(rawTicketId: unknown, payload: unknown): Promise<SupportTicket> {
    const ticketId = z.string().trim().min(1, 'Destek talebi kimligi zorunludur.').parse(rawTicketId);
    const data = adminUpdateSchema.parse(payload);

    const existing = await this.repository.findTicketById(ticketId);
    if (!existing) {
      throw new AppError('Destek talebi bulunamadi.', 404);
    }

    const isQuote = existing.category === 'teklif';
    if (data.resendReply && (!isQuote || data.reply !== undefined || !existing.adminReply || !existing.repliedAt)) {
      throw new AppError('Yeniden gönderilebilecek bir teklif yanıtı bulunamadı.', 400);
    }

    const update: { status?: PrismaTicketStatus; adminReply?: string; repliedAt?: Date; replyEmailSentAt?: null } = {};
    if (data.status) update.status = data.status;
    if (data.reply !== undefined) {
      update.adminReply = data.reply;
      update.repliedAt = new Date();
      if (isQuote) update.replyEmailSentAt = null;
      if (!data.status) update.status = existing.status === 'OPEN' ? 'IN_PROGRESS' : existing.status;
    }

    if (Object.keys(update).length === 0 && !data.resendReply) {
      throw new AppError('Guncellenecek alan gonderilmedi.', 400);
    }

    const updated = Object.keys(update).length > 0 ? await this.repository.updateTicket(ticketId, update) : existing;
    const reply = data.reply ?? (data.resendReply ? existing.adminReply : null);

    if (reply && !(data.resendReply && existing.replyEmailSentAt)) {
      if (isQuote && !isMailConfigured()) return serializeTicket(updated, true);

      // Takip linki sifre cozumunden uretilir; bozuk eski kayitlarda destek
      // sayfasina dusen guvenli bir baglanti kullanilir, mail yine gider.
      let trackingUrl = `${env.WEB_URL}/destek`;
      try {
        trackingUrl = `${env.WEB_URL}/destek-takip/${decryptBillingIdentity(existing.trackingTokenEncrypted)}`;
      } catch (error) {
        console.error('[SUPPORT] Takip token cozumu basarisiz; genel destek baglantisi kullanildi', { ticketNumber: existing.ticketNumber, error });
      }

      try {
        await sendMail({
          to: existing.email,
          ...supportTicketReplyEmail({ name: existing.name, ticketNumber: existing.ticketNumber, reply, trackingUrl, quote: isQuote }),
        });
      } catch (error) {
        console.error('[SUPPORT] Cevap maili gonderilemedi', { ticketNumber: existing.ticketNumber, error });
        return serializeTicket(updated, true);
      }

      if (isQuote && updated.repliedAt) {
        const replyEmailSentAt = await this.repository.markReplyEmailSent(ticketId, updated.repliedAt, reply);
        return serializeTicket({ ...updated, replyEmailSentAt }, true);
      }
    }

    return serializeTicket(updated, true);
  }
}
