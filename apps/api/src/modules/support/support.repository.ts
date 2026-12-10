import type { TicketStatus } from '@prisma/client';
import type { ProductQuoteDetails } from '@bora/types';

import { prisma } from '../../db/prisma.js';

const ticketInclude = { requestedBy: { select: { email: true } } };

export class SupportRepository {
  createTicket(data: {
    ticketNumber: string;
    name: string;
    email: string;
    orderNumber: string | null;
    subject: string;
    category: string;
    message: string;
    trackingTokenHash: string;
    trackingTokenEncrypted: string;
    requestedByUserId?: string | null;
    quoteDetails?: ProductQuoteDetails;
  }) {
    const { quoteDetails, ...ticket } = data;
    return prisma.supportTicket.create({
      data: { ...ticket, ...(quoteDetails ? { quoteDetails: { ...quoteDetails } } : {}) },
      include: ticketInclude,
    });
  }

  findQuoteProduct(id: string) {
    return prisma.product.findFirst({
      where: { id, isPublished: true, isPurchasable: false },
      select: { id: true, name: true, sku: true, slug: true },
    });
  }

  findTicketByNumber(ticketNumber: string) {
    return prisma.supportTicket.findUnique({ where: { ticketNumber }, include: ticketInclude });
  }

  findTicketByTokenHash(trackingTokenHash: string) {
    return prisma.supportTicket.findUnique({ where: { trackingTokenHash }, include: ticketInclude });
  }

  listTicketsForUser(userId: string) {
    return prisma.supportTicket.findMany({
      where: { requestedByUserId: userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  listTickets(status?: TicketStatus, category?: 'teklif') {
    return prisma.supportTicket.findMany({
      where: { status, category },
      orderBy: { createdAt: 'desc' },
      include: ticketInclude,
    });
  }

  findTicketById(id: string) {
    return prisma.supportTicket.findUnique({ where: { id }, include: ticketInclude });
  }

  updateTicket(id: string, data: { status?: TicketStatus; adminReply?: string; repliedAt?: Date; replyEmailSentAt?: Date | null }) {
    return prisma.supportTicket.update({ where: { id }, data, include: ticketInclude });
  }

  async markReplyEmailSent(id: string, repliedAt: Date, adminReply: string) {
    const replyEmailSentAt = new Date();
    const result = await prisma.supportTicket.updateMany({ where: { id, repliedAt, adminReply }, data: { replyEmailSentAt } });
    return result.count === 1 ? replyEmailSentAt : null;
  }
}
