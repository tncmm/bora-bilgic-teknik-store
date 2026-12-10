import type {
  Address,
  Cart,
  Category,
  CargoEvent,
  CargoStatus,
  DashboardMetrics,
  Order,
  PaymentStatus,
  Product,
  ProductDetailSection,
  ProductImage,
  ProductPackageOption,
  Wishlist,
  User,
} from '@bora/types';
import { OrderStatus, Prisma, Role } from '@prisma/client';

import { env } from '../config/env.js';
import { buildPublicR2Url, normalizeR2KeyFromPath } from './media-url.js';
import { buildYurticiTrackingUrl } from './yurtici.js';

const r2PublicBaseUrl = env.R2_PUBLIC_BASE_URL?.replace(/\/+$/, '') ?? null;

export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (!r2PublicBaseUrl) return url;

  if (url.startsWith('http://') || url.startsWith('https://')) {
    try {
      const parsed = new URL(url);
      const r2Key = normalizeR2KeyFromPath(parsed.pathname);
      if (r2Key && (parsed.hostname.endsWith('.r2.dev') || parsed.hostname === 'borabilgic.net.tr' || parsed.hostname === 'www.borabilgic.net.tr')) {
        return buildPublicR2Url(r2PublicBaseUrl, r2Key);
      }
    } catch {
      return url;
    }

    return url;
  }

  const normalizedPath = url.startsWith('/') ? url : `/${url}`;
  const r2Key = normalizeR2KeyFromPath(normalizedPath);
  return r2Key ? buildPublicR2Url(r2PublicBaseUrl, r2Key) : `${r2PublicBaseUrl}${normalizedPath}`;
}

export function decimalToNumber(value: Prisma.Decimal | number) {
  return Number(value);
}

/** Price actually charged after the admin discount; rounded to kurus. */
export function computeEffectivePrice(price: Prisma.Decimal | number, discountPercent: number) {
  const base = decimalToNumber(price);
  const discount = Math.min(100, Math.max(0, discountPercent || 0));
  return Math.round(base * (100 - discount)) / 100;
}

/** Serializer'ın paketsiz ürünler için ürettiği fallback paket id'si. */
export const FALLBACK_PACKAGE_ID = 'standard';

/**
 * Paketsiz (packageOptions JSON'u boş) ürünler için istemcinin serializer
 * fallback'idinden gelen paket seçimini tanır: bu istek taban ürün gibi
 * işlenir, reddedilmez. (Aksi halde packageOptions'ı DB'de tanımlı olmayan
 * ürünler satılamaz.)
 */
export function isFallbackPackageRequest(
  product: { packageOptions?: unknown } | null | undefined,
  packageOptionId: string | null | undefined,
) {
  if (!packageOptionId) return false;
  const options = readJsonArray(product?.packageOptions);
  return options.length === 0 && packageOptionId === FALLBACK_PACKAGE_ID;
}

/**
 * Finds the chosen package option on a product's packageOptions JSON.
 * Returns null for the base product (no/empty packageOptionId) or when the
 * option no longer exists on the product.
 */
export function findPackageOption(
  product: { packageOptions?: unknown } | null | undefined,
  packageOptionId: string | null | undefined,
): ProductPackageOption | null {
  if (!packageOptionId) return null;
  const options = readJsonArray<ProductPackageOption>(product?.packageOptions);
  return options.find((option) => option && typeof option === 'object' && option.id === packageOptionId) ?? null;
}

/**
 * Unit price for a cart line before nothing else: package options carry their
 * own absolute price (the seed's "Standart Paket" price equals the product
 * price), so a package line is charged from the option's price, not from a
 * delta. The discount applies on either path.
 */
export function computeLineUnitPrice(
  product: { price: Prisma.Decimal | number; discountPercent?: number | null; packageOptions?: unknown },
  packageOptionId: string | null | undefined,
) {
  const option = findPackageOption(product, packageOptionId);
  const base = option ? option.price : product.price;
  return computeEffectivePrice(base, product.discountPercent ?? 0);
}

function readJsonArray<T>(value: unknown, fallback: T[] = []): T[] {
  if (!Array.isArray(value)) return fallback;
  return value as T[];
}

/**
 * Order.cargoEvents JSON kolonunu okur; bozuk/eski kayıtlarda güvenle boş
 * liste döner (shipping service'in yazdığı şemaya göre filtreler).
 */
function readCargoEvents(value: unknown): CargoEvent[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (event): event is CargoEvent => Boolean(event) && typeof event === 'object' && 'code' in (event as object),
  );
}

function normalizeDetailSections(sections: ProductDetailSection[]) {
  return sections.map((section) => ({
    ...section,
    imageUrl: resolveMediaUrl(section.imageUrl),
  }));
}

export function serializeCategory(category: {
  id: string;
  name: string;
  slug: string;
  description: string;
  heroTitle?: string | null;
  heroDescription?: string | null;
  heroImageUrl?: string | null;
  sortOrder?: number;
  products?: Array<{ series: string | null; featureTags: string[] }>;
}): Category {
  const products = category.products ?? [];
  const series = [...new Set(products.map((product) => product.series).filter((item): item is string => Boolean(item)))];
  const featureTags = [...new Set(products.flatMap((product) => product.featureTags ?? []))];

  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    description: category.description,
    heroTitle: category.heroTitle ?? null,
    heroDescription: category.heroDescription ?? null,
    heroImageUrl: resolveMediaUrl(category.heroImageUrl),
    sortOrder: category.sortOrder ?? 0,
    productCount: products.length,
    series,
    featureTags,
  };
}

export function serializeProduct(product: any, { includePrivatePrice = false } = {}): Product {
  const price = (product.isPurchasable || includePrivatePrice) && product.price != null
    ? decimalToNumber(product.price)
    : null;
  const discountPercent = price === null ? 0 : product.discountPercent ?? 0;
  const images: ProductImage[] = product.images.map((image: any) => ({
    id: image.id,
    url: resolveMediaUrl(image.url),
    alt: image.alt,
    isPrimary: image.isPrimary,
    kind: image.kind ?? 'image',
    thumbnailUrl: resolveMediaUrl(image.thumbnailUrl),
    mimeType: image.mimeType ?? null,
  }));

  const fallbackPackageOptions: ProductPackageOption[] = price === null ? [] : [
    {
      id: 'standard',
      name: 'Standart Paket',
      price,
      description: 'Temel urun paketi',
      isDefault: true,
    },
  ];

  const fallbackDetailSections: ProductDetailSection[] = [
    {
      id: 'aciklama',
      label: 'Aciklama',
      heading: product.name,
      body: product.description,
      bullets: product.specs.slice(0, 5).map((spec: any) => `${spec.name}: ${spec.value}`),
      imageUrl: null,
    },
  ];

  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    brand: product.brand,
    shortDescription: product.shortDescription,
    description: product.description,
    price,
    discountPercent,
    effectivePrice: price === null ? null : computeEffectivePrice(price, discountPercent),
    stock: product.stock,
    sku: product.sku,
    badge: product.badge,
    heroTag: product.heroTag,
    isPublished: product.isPublished,
    isPurchasable: product.isPurchasable,
    isBestseller: product.isBestseller ?? false,
    categoryId: product.categoryId,
    category: serializeCategory(product.category),
    section: product.category?.slug,
    series: product.series ?? null,
    ratingAverage: decimalToNumber(product.ratingAverage ?? 0),
    reviewCount: product.reviewCount ?? 0,
    featureTags: product.featureTags ?? [],
    heroImageUrl: resolveMediaUrl(product.heroImageUrl),
    heroTitle: product.heroTitle ?? null,
    heroDescription: product.heroDescription ?? null,
    images,
    specs: product.specs.map((spec: any) => ({
      id: spec.id,
      name: spec.name,
      value: spec.value,
    })),
    packageOptions: price === null ? [] : readJsonArray<ProductPackageOption>(product.packageOptions, fallbackPackageOptions),
    detailSections: normalizeDetailSections(readJsonArray<ProductDetailSection>(product.detailSections, fallbackDetailSections)),
  };
}

export function serializeCart(cart: any): Cart {
  const items: Cart['items'] = cart.items.map((item: any) => ({
    id: item.id,
    productId: item.productId,
    packageOptionId: item.packageOptionId || null,
    packageLabel: item.packageLabel ?? null,
    quantity: item.quantity,
    lineTotal: item.product.isPurchasable && item.product.price != null
      ? computeLineUnitPrice(item.product, item.packageOptionId) * item.quantity
      : null,
    product: serializeProduct(item.product),
  }));

  return {
    id: cart.id,
    items,
    subtotal: items.reduce((total, item) => total + (item.lineTotal ?? 0), 0),
    itemCount: items.reduce((count, item) => count + item.quantity, 0),
  };
}

export function serializeAddress(address: {
  id: string;
  title: string;
  line1: string;
  city: string;
  district: string;
  postalCode: string;
  country: string;
  phone: string;
  createdAt: Date;
  updatedAt: Date;
}): Address {
  return {
    id: address.id,
    title: address.title,
    line1: address.line1,
    city: address.city,
    district: address.district,
    postalCode: address.postalCode,
    country: address.country,
    phone: address.phone,
    createdAt: address.createdAt.toISOString(),
    updatedAt: address.updatedAt.toISOString(),
  };
}

export function serializeWishlist(wishlist: any): Wishlist {
  const items = wishlist.items.map((item: any) => ({
    id: item.id,
    productId: item.productId,
    createdAt: item.createdAt.toISOString(),
    product: serializeProduct(item.product),
  }));

  return {
    id: wishlist.id,
    items,
    itemCount: items.length,
  };
}

/**
 * Siparis satiri icin urunun kapak gorselini secer: once isPrimary + video
 * olmayan, sonra ilk video olmayan, en sonunda ilk gorsel.
 */
function pickPrimaryProductImage(product: any): string | null {
  const images = Array.isArray(product?.images) ? product.images : [];
  const nonVideo = images.filter((image: any) => (image.kind ?? 'image') !== 'video');
  const primary = nonVideo.find((image: any) => image.isPrimary) ?? nonVideo[0] ?? images[0];
  return primary ? resolveMediaUrl(primary.url) : null;
}

export function serializeOrder(order: any): Order {
  const total = decimalToNumber(order.total);
  const refundedAmount = decimalToNumber(order.refundedAmount ?? 0);
  const refunds = Array.isArray(order.refunds) ? order.refunds : [];
  const itemRefundTotals = new Map<string, { pending: number; completed: number }>();

  for (const refund of refunds) {
    if (!['PENDING', 'COMPLETED'].includes(refund.status)) continue;
    for (const item of refund.items ?? []) {
      const current = itemRefundTotals.get(item.orderItemId) ?? { pending: 0, completed: 0 };
      if (refund.status === 'PENDING') current.pending += item.quantity;
      if (refund.status === 'COMPLETED') current.completed += item.quantity;
      itemRefundTotals.set(item.orderItemId, current);
    }
  }

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status.toLowerCase() as Lowercase<OrderStatus>,
    paymentStatus: (order.paymentStatus ?? 'PENDING').toLowerCase() as PaymentStatus,
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt ? new Date(order.paidAt).toISOString() : null,
    total,
    customerEmail: order.customerEmail,
    refundedAmount,
    refundableAmount: Math.max(0, total - refundedAmount),
    shippingName: order.shippingName,
    shippingPhone: order.shippingPhone,
    shippingCity: order.shippingCity,
    shippingDistrict: order.shippingDistrict,
    shippingAddressLine: order.shippingAddressLine,
    billing: {
      type: order.billingType === 'corporate' ? 'corporate' : 'individual',
      name: order.billingName,
      phone: order.billingPhone,
      city: order.billingCity,
      district: order.billingDistrict,
      addressLine: order.billingAddressLine,
      companyName: order.companyName ?? null,
      taxOffice: order.taxOffice ?? null,
      taxNumber: order.taxNumber ?? null,
      identityNumberLast4: order.identityNumberLast4,
    },
    notes: order.notes ?? null,
    invoicePdfUrl: resolveMediaUrl(order.invoicePdfUrl) ?? null,
    invoiceFileName: order.invoiceFileName ?? null,
    invoiceUploadedAt: order.invoiceUploadedAt ? order.invoiceUploadedAt.toISOString() : null,
    invoiceSentAt: order.invoiceSentAt ? order.invoiceSentAt.toISOString() : null,
    cargoBarcode: order.cargoBarcode ?? null,
    cargoCompany: order.cargoCompany ?? null,
    cargoCreatedAt: order.cargoCreatedAt ? new Date(order.cargoCreatedAt).toISOString() : null,
    cargoTrackingUrl: buildYurticiTrackingUrl({
      reference: order.cargoBarcode ?? null,
      shipmentDate: order.cargoCreatedAt ?? order.createdAt,
    }),
    cargoStatus: (order.cargoStatus as CargoStatus | null) ?? null,
    cargoLastEvent: order.cargoLastEvent ?? null,
    cargoLastSyncedAt: order.cargoLastSyncedAt ? order.cargoLastSyncedAt.toISOString() : null,
    cargoEvents: readCargoEvents(order.cargoEvents),
    items: order.items.map((item: any) => ({
      id: item.id,
      productId: item.productId ?? null,
      productImage: pickPrimaryProductImage(item.product),
      productName: item.productName,
      packageLabel: item.packageLabel ?? null,
      quantity: item.quantity,
      unitPrice: decimalToNumber(item.unitPrice),
      lineTotal: decimalToNumber(item.lineTotal),
      refundedQuantity: itemRefundTotals.get(item.id)?.completed ?? 0,
      pendingRefundQuantity: itemRefundTotals.get(item.id)?.pending ?? 0,
      refundableQuantity: Math.max(0, item.quantity - (itemRefundTotals.get(item.id)?.completed ?? 0) - (itemRefundTotals.get(item.id)?.pending ?? 0)),
      refundableAmount:
        Math.max(0, item.quantity - (itemRefundTotals.get(item.id)?.completed ?? 0) - (itemRefundTotals.get(item.id)?.pending ?? 0)) *
        decimalToNumber(item.unitPrice),
    })),
    refunds: Array.isArray(order.refunds)
      ? order.refunds.map((refund: any) => ({
          id: refund.id,
          amount: decimalToNumber(refund.amount),
          status: refund.status.toLowerCase(),
          reason: refund.reason ?? null,
          source: refund.source === 'customer' ? 'customer' : 'admin',
          requestedByUserId: refund.requestedByUserId ?? null,
          requestedByEmail: refund.requestedByEmail ?? null,
          customerReason: refund.customerReason ?? null,
          customerNote: refund.customerNote ?? null,
          requestedAt: refund.requestedAt ? refund.requestedAt.toISOString() : null,
          restock: refund.restock,
          paytrReference: refund.paytrReference ?? null,
          failureReason: refund.failureReason ?? null,
          returnCode: refund.returnCode ?? null,
          returnCodeValidUntil: refund.returnCodeValidUntil ? refund.returnCodeValidUntil.toISOString() : null,
          createdAt: refund.createdAt.toISOString(),
          completedAt: refund.completedAt ? refund.completedAt.toISOString() : null,
          items: Array.isArray(refund.items)
            ? refund.items.map((item: any) => ({
                id: item.id,
                orderItemId: item.orderItemId,
                productId: item.productId,
                quantity: item.quantity,
                unitPrice: decimalToNumber(item.unitPrice),
                lineTotal: decimalToNumber(item.lineTotal),
              }))
            : [],
        }))
      : undefined,
  };
}

export function serializeUser(user: {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
}): User {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    role: user.role.toLowerCase() as 'customer' | 'admin',
  };
}

export function serializeDashboardMetrics(metrics: DashboardMetrics) {
  return metrics;
}
