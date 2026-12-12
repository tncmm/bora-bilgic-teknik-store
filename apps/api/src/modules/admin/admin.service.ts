import { OrderStatus } from '@prisma/client';
import { z } from 'zod';

import { AppError } from '../../lib/app-error.js';
import { decryptBillingIdentity } from '../../lib/crypto.js';
import { sendRefundNotification } from '../../lib/mail/refund-notifications.js';
import { sendMail } from '../../lib/mail/transport.js';
import { invoiceReadyEmail, orderStatusChangedEmail } from '../../lib/mail/templates.js';
import { env } from '../../config/env.js';
import { isRetryablePaytrRefundError, requestRefund } from '../../lib/paytr.js';
import { buildRefundSelection } from '../../lib/refunds.js';
import { serializeDashboardMetrics, serializeOrder, serializeProduct, serializeUser } from '../../lib/serializers.js';
import { deleteManyMediaFromR2, extractR2KeyFromUrl, uploadInvoicePdfToR2, uploadMediaToR2 } from '../../lib/r2.js';
import { AdminRepository } from './admin.repository.js';

const specSchema = z.object({
  name: z.string().min(1),
  value: z.string().min(1),
});

function isAbsoluteHttpUrl(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Root-relative paths point into `apps/web/public`. The leading `//` form is
 * rejected on purpose: it is protocol-relative, so a browser would silently
 * resolve it against another origin.
 */
function isRootRelativePath(value: string) {
  return value.startsWith('/') && !value.startsWith('//');
}

/**
 * Media is served from one of two places: an absolute URL for anything hosted
 * on Cloudflare R2 (or another CDN), or a root-relative path for the legacy
 * imagery still shipped in `apps/web/public`.
 *
 * Accepting only absolute URLs would make every seeded product unsaveable,
 * because the admin edit form sends the existing relative paths straight back.
 */
const mediaUrlSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => isAbsoluteHttpUrl(value) || isRootRelativePath(value), {
    message: 'Medya URLsi http(s) ile baslayan tam bir adres veya /storefront/... gibi goreli bir yol olmalidir.',
  });

/**
 * The admin form submits '' for "no value" rather than null. Treating that as
 * an invalid URL would block saving any product without a video poster.
 */
function emptyStringToNull(value: unknown) {
  return typeof value === 'string' && value.trim() === '' ? null : value;
}

const optionalMediaUrlSchema = z.preprocess(emptyStringToNull, mediaUrlSchema.nullable().optional());
const optionalMimeTypeSchema = z.preprocess(emptyStringToNull, z.string().nullable().optional());

const refundSchema = z.object({
  refundId: z.string().min(1).optional(),
  amount: z.number().positive().optional(),
  manualAmount: z.number().positive().optional(),
  items: z.array(z.object({ orderItemId: z.string().min(1), quantity: z.number().int().min(1) })).optional(),
  reason: z.string().max(500).optional(),
  restock: z.boolean().default(false),
});

const invoiceUploadSchema = z.object({
  fileName: z.string().trim().min(1),
  mimeType: z.literal('application/pdf'),
  base64: z.string().min(1),
});

const mediaSchema = z.object({
  url: mediaUrlSchema,
  // Optional: storefront falls back to the product name when empty.
  alt: z.string().trim().optional(),
  isPrimary: z.boolean().default(false),
  kind: z.enum(['image', 'video']).default('image'),
  thumbnailUrl: optionalMediaUrlSchema,
  mimeType: optionalMimeTypeSchema,
});

const uploadSchema = z.object({
  kind: z.enum(['image', 'video', 'poster']),
  fileName: z.string().min(1),
  mimeType: z.string().min(1),
  base64: z.string().min(1),
});

const productSchemaBase = z.object({
  name: z.string().min(2),
  slug: z.string().min(2),
  brand: z.string().min(2),
  categoryId: z.string().min(1),
  shortDescription: z.string().min(5),
  description: z.string().min(10),
  sku: z.string().min(3),
  badge: z.string().optional().nullable(),
  heroTag: z.string().optional().nullable(),
  price: z.number().min(0).max(99_999_999.99).nullable().optional(),
  discountPercent: z.number().int().min(0).max(100).optional().default(0),
  stock: z.number().int().min(0),
  isPublished: z.boolean(),
  isPurchasable: z.boolean(),
  images: z.array(mediaSchema).min(1),
  specs: z.array(specSchema).min(1),
});

interface MediaRefinementContext {
  addIssue: (issue: { code: 'custom'; message: string; path: (string | number)[] }) => void;
}

/**
 * Shared by create and update so the two paths cannot drift apart.
 *
 * The context parameter is duck-typed rather than imported from zod because
 * the update schema is a partial: `.partial()` must be applied *before* the
 * refinement is attached (zod 4 refuses `.partial()` on an already-refined
 * schema), so the same function has to accept both shapes.
 */
function refineProductMedia(
  product: { images?: Array<{ kind?: string | null; thumbnailUrl?: string | null }> | null },
  context: MediaRefinementContext,
) {
  if (!product.images) {
    return;
  }

  const imageCount = product.images.filter((item) => item.kind === 'image').length;

  if (imageCount === 0) {
    context.addIssue({
      code: 'custom',
      message: 'En az bir gorsel medyasi eklemelisiniz.',
      path: ['images'],
    });
  }

  product.images.forEach((item, index) => {
    if (item.kind === 'video' && !item.thumbnailUrl) {
      context.addIssue({
        code: 'custom',
        message: 'Video icin poster gorseli zorunludur.',
        path: ['images', index, 'thumbnailUrl'],
      });
    }
  });
}

const productSchema = productSchemaBase.superRefine(refineProductMedia);
const updateProductSchema = productSchemaBase.partial().superRefine(refineProductMedia);

const saleStatusSchema = z.object({
  isPurchasable: z.boolean(),
});

function validateSalePrice(isPurchasable: boolean, price: unknown) {
  if (isPurchasable && price == null) {
    throw new AppError('Online satışa açmak için ürün fiyatını girin.', 400);
  }
}

const bestsellerStatusSchema = z.object({
  isBestseller: z.boolean(),
});

const categorySchema = z.object({
  name: z.string().trim().min(2),
  slug: z
    .string()
    .trim()
    .min(2)
    .regex(/^[a-z0-9-]+$/, 'Slug yalnizca kucuk harf, rakam ve tire icerebilir.'),
  description: z.string().trim().optional().default(''),
  heroTitle: z.preprocess(emptyStringToNull, z.string().trim().nullable().optional()),
  heroDescription: z.preprocess(emptyStringToNull, z.string().trim().nullable().optional()),
  heroImageUrl: optionalMediaUrlSchema,
  sortOrder: z.number().int().min(0).optional().default(0),
});

const renameBrandSchema = z.object({
  from: z.string().trim().min(2),
  to: z.string().trim().min(2),
});

const brandSchema = z.object({
  name: z.string().trim().min(2),
});

const orderStatusSchema = z.object({
  status: z.enum(['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED']),
});

export class AdminService {
  constructor(private readonly repository = new AdminRepository()) {}

  async getDashboardMetrics() {
    const [salesAgg, pendingCount, stockAgg, lowStockCount, totalOrders, paidOrders, pendingRefundRequests] = await this.repository.countDashboardMetrics();

    return serializeDashboardMetrics({
      totalSales: Number(salesAgg._sum.total ?? 0),
      newOrders: pendingCount,
      activeInventory: stockAgg._sum.stock ?? 0,
      lowStockCount,
      totalOrders,
      paidOrders,
      pendingRefundRequests,
    });
  }

  async listProducts() {
    const products = await this.repository.listProducts();
    return products.map((product) => serializeProduct(product, { includePrivatePrice: true }));
  }

  async listCategories() {
    return this.repository.listCategories();
  }

  async createCategory(payload: unknown) {
    const data = categorySchema.parse(payload);
    const existing = await this.repository.findCategoryBySlug(data.slug);

    if (existing) {
      throw new AppError('Bu slug baska bir kategori tarafindan kullaniliyor.', 409);
    }

    return this.repository.createCategory(data);
  }

  async updateCategory(id: string, payload: unknown) {
    const data = categorySchema.partial().parse(payload);

    if (data.slug) {
      const existing = await this.repository.findCategoryBySlug(data.slug);

      if (existing && existing.id !== id) {
        throw new AppError('Bu slug baska bir kategori tarafindan kullaniliyor.', 409);
      }
    }

    return this.repository.updateCategory(id, data);
  }

  async deleteCategory(id: string) {
    const productCount = await this.repository.countCategoryProducts(id);

    if (productCount > 0) {
      throw new AppError('Bu kategoriye bagli urunler var; once onlari baska bir kategoriye tasiyin.', 409);
    }

    await this.repository.deleteCategory(id);
  }

  async listBrands() {
    const [brands, groups] = await this.repository.listBrandSummaries();
    const summaries = new Map<string, { brand: string; productCount: number }>();

    for (const brand of brands) {
      summaries.set(brand.name, { brand: brand.name, productCount: 0 });
    }

    for (const group of groups) {
      summaries.set(group.brand, { brand: group.brand, productCount: group._count._all });
    }

    return [...summaries.values()].sort((a, b) => a.brand.localeCompare(b.brand, 'tr'));
  }

  async createBrand(payload: unknown) {
    const data = brandSchema.parse(payload);
    const existing = await this.repository.findBrandByName(data.name);

    if (existing) {
      throw new AppError('Bu marka zaten ekli.', 409);
    }

    const brand = await this.repository.createBrand(data.name);
    return { brand: brand.name, productCount: 0 };
  }

  async renameBrand(payload: unknown) {
    const data = renameBrandSchema.parse(payload);
    const result = await this.repository.renameBrand(data.from, data.to);
    return { updated: result.count };
  }

  async deleteBrand(name: string) {
    const productCount = await this.repository.countBrandProducts(name);

    if (productCount > 0) {
      throw new AppError('Bu markaya bagli urunler var; once urunleri baska markaya tasiyin.', 409);
    }

    await this.repository.deleteBrand(name);
  }

  async createProduct(payload: unknown) {
    const data = productSchema.parse(payload);
    validateSalePrice(data.isPurchasable, data.price);
    const product = await this.repository.createProduct({
      ...data,
      images: {
        create: data.images.map((item) => ({ ...item, alt: item.alt || data.name })),
      },
      specs: {
        create: data.specs,
      },
    });

    return serializeProduct(product, { includePrivatePrice: true });
  }

  /**
   * Collects every stored media URL for a product, images and video posters
   * alike, so both kinds of object can be reclaimed from R2.
   */
  private collectMediaUrls(images: Array<{ url: string; thumbnailUrl?: string | null }>) {
    const urls = images.flatMap((image) => [image.url, image.thumbnailUrl ?? null]);
    return Array.from(new Set(urls.filter((url): url is string => Boolean(url))));
  }

  /** Best-effort: R2 cleanup must never fail the caller's database write. */
  private async removeOrphanedMedia(urls: string[]) {
    const keys = urls
      .map((url) => extractR2KeyFromUrl(url))
      .filter((key): key is string => Boolean(key));

    if (!keys.length) {
      return;
    }

    await deleteManyMediaFromR2(keys);
  }

  async updateProduct(id: string, payload: unknown) {
    const data = updateProductSchema.parse(payload);
    const nextData: Record<string, unknown> = { ...data };
    const needsCurrentPrice = data.isPurchasable === true && data.price === undefined;
    const needsCurrentSaleMode = data.price === null && data.isPurchasable === undefined;
    const existing = data.images || needsCurrentPrice || needsCurrentSaleMode ? await this.repository.getProduct(id) : undefined;
    if ((needsCurrentPrice || needsCurrentSaleMode) && !existing) {
      throw new AppError('Ürün bulunamadı.', 404);
    }
    validateSalePrice(data.isPurchasable ?? existing?.isPurchasable ?? false, data.price === undefined ? existing?.price : data.price);

    if (data.specs) {
      nextData.specs = {
        deleteMany: {},
        create: data.specs,
      };
    }

    if (data.images) {
      const previousUrls = existing ? this.collectMediaUrls(existing.images) : [];
      const nextUrls = new Set(this.collectMediaUrls(data.images));

      nextData.images = {
        deleteMany: {},
        create: data.images.map((item) => ({ ...item, alt: item.alt || data.name || existing?.name || 'Urun gorseli' })),
      };

      const product = await this.repository.updateProduct(id, nextData);
      // Only reclaim objects the product no longer references.
      await this.removeOrphanedMedia(previousUrls.filter((url) => !nextUrls.has(url)));

      return serializeProduct(product, { includePrivatePrice: true });
    }

    const product = await this.repository.updateProduct(id, nextData);
    return serializeProduct(product, { includePrivatePrice: true });
  }

  async deleteProduct(id: string) {
    const existing = await this.repository.getProduct(id);
    const mediaUrls = existing ? this.collectMediaUrls(existing.images) : [];

    await this.repository.deleteProduct(id);
    await this.removeOrphanedMedia(mediaUrls);
  }

  async uploadMedia(payload: unknown) {
    const data = uploadSchema.parse(payload);
    return uploadMediaToR2(data);
  }

  async updateSaleStatus(id: string, payload: unknown) {
    const data = saleStatusSchema.parse(payload);
    return this.updateProduct(id, data);
  }

  async updateBestsellerStatus(id: string, payload: unknown) {
    const data = bestsellerStatusSchema.parse(payload);
    const product = await this.repository.updateProduct(id, {
      isBestseller: data.isBestseller,
    });
    return serializeProduct(product, { includePrivatePrice: true });
  }

  async listOrders() {
    const orders = await this.repository.listOrders();
    // KVKK veri minimizasyonu: tam TC kimlik numarasi liste yanitinda yer
    // almaz (her liste acilisi tüm müşterilerin kimliklerini ağa sızdırır);
    // yalnızca son 4 hane gider. Tam numara, tek sipariş detayı açıkken
    // GET /admin/orders/:id ile talep edilir (bkz. getOrderDetail).
    const serializedOrders = orders.map((order) => {
      const serialized = serializeOrder(order);

      return {
        ...serialized,
        billing: {
          ...serialized.billing,
          identityNumber: null,
        },
        customer: order.user ? `${order.user.firstName} ${order.user.lastName}` : order.shippingName,
        email: order.user?.email ?? order.customerEmail,
      };
    });

    // Odemesi alinip siparise donemeyen denemeler listeye eklenir; gercek
    // siparis olmadiklarindan inceleme sirasinda en onde gosterilir.
    const attempts = await this.repository.listAttemptsWithoutOrder();
    const reviewRows = attempts.map((attempt) => {
      const serialized = serializeOrder({
        id: attempt.id,
        orderNumber: attempt.merchantOid,
        status: 'PENDING',
        paymentStatus: 'PAID',
        createdAt: attempt.paidWithoutOrderAt ?? attempt.createdAt,
        paidAt: attempt.paidWithoutOrderAt,
        total: attempt.total,
        customerEmail: attempt.customerEmail,
        refundedAmount: 0,
        shippingName: attempt.shippingName,
        shippingPhone: attempt.shippingPhone,
        shippingCity: attempt.shippingCity,
        shippingDistrict: attempt.shippingDistrict,
        shippingAddressLine: attempt.shippingAddressLine,
        billingType: attempt.billingType,
        billingName: attempt.billingName,
        billingPhone: attempt.billingPhone,
        billingCity: attempt.billingCity,
        billingDistrict: attempt.billingDistrict,
        billingAddressLine: attempt.billingAddressLine,
        companyName: attempt.companyName,
        taxOffice: attempt.taxOffice,
        taxNumber: attempt.taxNumber,
        identityNumberLast4: attempt.identityNumberLast4,
        notes: attempt.notes,
        items: (attempt.items as Array<{ productName: string; quantity: number; unitPrice: number; lineTotal: number }>).map((item, index) => ({
          id: `${attempt.id}:${index}`,
          ...item,
        })),
        refunds: [],
      });

      return {
        ...serialized,
        billing: {
          ...serialized.billing,
          identityNumber: null,
        },
        customer: attempt.shippingName,
        email: attempt.customerEmail,
        paidWithoutOrderAt: attempt.paidWithoutOrderAt ? attempt.paidWithoutOrderAt.toISOString() : null,
        reviewNote: attempt.reviewNote,
        // Frontend bu satirlari salt-okunur inceleme satiri olarak render
        // etmeli: arkasinda Order olmadigindan durum/kargo/iade islemleri
        // "bulunamadi" 404'una duserek karisiklik yaratir.
        isAttemptReview: true,
      };
    });

    return [...reviewRows, ...serializedOrders];
  }

  /**
   * Tek siparişin admin detayı: tam TC kimlik numarası yalnızca bu uçtan,
   * operatör tek bir siparişi gerçekten açtığında deşifre edilip döner
   * (liste yanıtlarında minimizasyon için yalnızca son 4 hane vardır).
   */
  async getOrderDetail(id: string) {
    const order = await this.repository.getOrder(id);

    if (!order) {
      throw new AppError('Siparis bulunamadi.', 404);
    }

    const serialized = serializeOrder(order);
    let identityNumber: string | null = null;

    try {
      identityNumber = decryptBillingIdentity(order.identityNumberEncrypted);
    } catch (error) {
      console.error('[ADMIN] Billing identity decrypt failed', { orderId: order.id, error });
    }

    return {
      ...serialized,
      billing: {
        ...serialized.billing,
        identityNumber,
      },
      customer: order.user ? `${order.user.firstName} ${order.user.lastName}` : order.shippingName,
      email: order.user?.email ?? order.customerEmail,
    };
  }

  async updateOrderStatus(id: string, payload: unknown) {
    const data = orderStatusSchema.parse(payload);
    const existingOrder = await this.repository.getOrder(id);

    if (!existingOrder) {
      throw new AppError('Siparis bulunamadi.', 404);
    }

    // Fulfilment must never start before money is in the till: moving an
    // order past PENDING requires a successful PayTR payment first.
    if (data.status !== 'PENDING') {
      if (existingOrder.paymentStatus !== 'PAID') {
        throw new AppError('Odeme tamamlanmadan siparis isleme alinamaz veya kargolanamaz.', 409);
      }
    }

    const order = await this.repository.updateOrderStatus(id, data.status as OrderStatus);
    await this.sendOrderStatusChangedEmail(existingOrder, order);
    return serializeOrder(order);
  }

  private async sendOrderStatusChangedEmail(previousOrder: any, order: any) {
    if (previousOrder.status === order.status || !order.customerEmail) {
      return;
    }

    let trackingUrl: string | null = null;
    if (order.trackingTokenEncrypted) {
      try {
        trackingUrl = `${env.WEB_URL}/siparis-takip/${decryptBillingIdentity(order.trackingTokenEncrypted)}`;
      } catch (error) {
        console.error('[ADMIN] Order status email tracking token decrypt failed', { orderId: order.id, error });
      }
    }

    const email = orderStatusChangedEmail({
      name: order.shippingName,
      orderNumber: order.orderNumber,
      status: order.status,
      trackingUrl,
    });

    await sendMail({ to: order.customerEmail, ...email }).catch((error) => {
      console.error('[ADMIN] Order status email failed', {
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerEmail: order.customerEmail,
        status: order.status,
        error,
      });
    });
  }

  async refundOrder(id: string, adminId: string | undefined, payload: unknown) {
    const data = refundSchema.parse(payload);
    const order = await this.repository.getOrder(id);

    if (!order) {
      throw new AppError('Siparis bulunamadi.', 404);
    }

    if (!order.paymentRef || !['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)) {
      throw new AppError('Bu siparis icin iade baslatilamaz.', 409);
    }

    const completedAmount = Number(order.refundedAmount ?? 0);
    const pendingAmount = (order.refunds ?? [])
      .filter((refund: any) => refund.status === 'PENDING')
      .reduce((sum: number, refund: any) => sum + Number(refund.amount), 0);
    const availableAmount = Number(order.total) - completedAmount - pendingAmount;
    let refund = data.refundId ? order.refunds.find((entry: any) => entry.id === data.refundId && entry.status === 'PENDING') : null;
    let amount = refund ? Number(refund.amount) : 0;
    let items: Array<{ orderItemId: string; productId: string; quantity: number; unitPrice: number; lineTotal: number }> | undefined;

    if (!refund) {
      if (data.items?.length) {
        const selection = buildRefundSelection(order, data.items);
        amount = selection.amount;
        items = selection.items;
      } else {
        amount = data.manualAmount ?? data.amount ?? 0;
      }
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      throw new AppError('Iade tutari gecersiz.', 400);
    }

    if (!refund && amount > availableAmount) {
      throw new AppError('Iade tutari kalan iade edilebilir tutari asamaz.', 400);
    }

    const isFullRemainingRefund = Math.round(amount * 100) === Math.round(availableAmount * 100);
    if (data.restock && !refund?.items?.length && !items?.length && !isFullRemainingRefund) {
      throw new AppError('Stok geri eklemek icin urun bazli iade secimi gereklidir.', 400);
    }

    if (!refund) {
      refund = await this.repository.createRefund(id, adminId, {
        merchantOid: order.paymentRef,
        amount,
        reason: data.reason,
        restock: data.restock,
        source: 'admin',
        items,
      });
    }

    let updatedOrder: Awaited<ReturnType<AdminRepository['completeRefund']>>;
    try {
      const paytrResult = await requestRefund({ merchantOid: order.paymentRef, amount });
      updatedOrder = await this.repository.completeRefund(refund.id, {
        paytrReference: paytrResult.referenceNo,
        restock: data.restock,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'PayTR iadesi basarisiz.';
      if (isRetryablePaytrRefundError(error)) {
        await this.repository.recordRefundFailure(refund.id, reason);
      } else {
        await this.repository.markRefundFailed(refund.id, reason);
      }
      throw error;
    }

    await sendRefundNotification(updatedOrder, { type: 'completed', amount });
    return serializeOrder(updatedOrder);
  }

  async uploadOrderInvoice(id: string, payload: unknown) {
    const data = invoiceUploadSchema.parse(payload);
    const order = await this.repository.getOrder(id);

    if (!order) {
      throw new AppError('Siparis bulunamadi.', 404);
    }

    if (!['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(order.paymentStatus)) {
      throw new AppError('Fatura yalnizca odemesi tamamlanmis siparise yuklenebilir.', 409);
    }

    const uploaded = await uploadInvoicePdfToR2({
      orderNumber: order.orderNumber,
      fileName: data.fileName,
      mimeType: data.mimeType,
      base64: data.base64,
    });

    const updatedOrder = await this.repository.updateOrderInvoice(id, {
      invoicePdfUrl: uploaded.url,
      invoiceFileName: data.fileName,
    });

    const email = invoiceReadyEmail({
      name: updatedOrder.shippingName,
      orderNumber: updatedOrder.orderNumber,
      invoiceUrl: uploaded.url,
    });

    await sendMail({ to: updatedOrder.customerEmail, ...email });
    const sentOrder = await this.repository.markInvoiceSent(id);
    return serializeOrder(sentOrder);
  }

  async listUsers() {
    const users = await this.repository.listUsers();
    return users.map(serializeUser);
  }
}
