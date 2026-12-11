export type ThemeMode = 'light' | 'dark' | 'system';

export type UserRole = 'customer' | 'admin';

export type OrderStatus = 'pending' | 'processing' | 'shipped' | 'delivered';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'partially_refunded' | 'refunded';

/** Products are no longer DJI-only; the brand is a free-form label. */
export type BrandName = string;

export function normalizeCatalogBrand(brand: BrandName): string {
  return brand.trim().normalize('NFC').toLowerCase();
}

/** Category slugs are user-managed now, so any string is valid. */
export type CatalogSectionSlug = string;

export type ProductMediaKind = 'image' | 'video';

export type AdminUploadKind = 'image' | 'video' | 'poster';

export const PRODUCT_MEDIA_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'] as const;
export const PRODUCT_MEDIA_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'] as const;
export const PRODUCT_MEDIA_POSTER_MIME_TYPES = PRODUCT_MEDIA_IMAGE_MIME_TYPES;

export const PRODUCT_MEDIA_LIMITS = {
  imageBytes: 10 * 1024 * 1024,
  posterBytes: 3 * 1024 * 1024,
  videoBytes: 100 * 1024 * 1024,
  invoicePdfBytes: 10 * 1024 * 1024,
} as const;

export interface ProductMediaInput {
  url: string;
  alt?: string;
  isPrimary: boolean;
  kind: ProductMediaKind;
  thumbnailUrl?: string | null;
  mimeType?: string | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  heroTitle?: string | null;
  heroDescription?: string | null;
  heroImageUrl?: string | null;
  sortOrder?: number;
  productCount?: number;
  series?: string[];
  featureTags?: string[];
}

export interface ProductImage {
  id: string;
  url: string;
  alt: string;
  isPrimary: boolean;
  kind: ProductMediaKind;
  thumbnailUrl?: string | null;
  mimeType?: string | null;
}

export interface ProductSpec {
  id: string;
  name: string;
  value: string;
}

export interface ProductPackageOption {
  id: string;
  name: string;
  price: number;
  description?: string;
  isDefault?: boolean;
}

export interface ProductDetailSection {
  id: string;
  label: string;
  heading?: string;
  body?: string;
  bullets?: string[];
  imageUrl?: string | null;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  brand: BrandName;
  categoryId: string;
  category: Category;
  section?: CatalogSectionSlug;
  series?: string | null;
  shortDescription: string;
  description: string;
  price: number | null;
  /** 0-100. */
  discountPercent: number;
  /** Null when the product has no public price. */
  effectivePrice: number | null;
  stock: number;
  sku: string;
  badge?: string | null;
  heroTag?: string | null;
  isPublished: boolean;
  isPurchasable: boolean;
  isBestseller: boolean;
  ratingAverage?: number;
  reviewCount?: number;
  featureTags?: string[];
  heroImageUrl?: string | null;
  heroTitle?: string | null;
  heroDescription?: string | null;
  images: ProductImage[];
  specs: ProductSpec[];
  packageOptions?: ProductPackageOption[];
  detailSections?: ProductDetailSection[];
}

export interface CatalogAvailableFilterOption {
  value: string;
  count: number;
}

export interface CatalogAvailableFilters {
  brands: (CatalogAvailableFilterOption & { label: string })[];
  series: CatalogAvailableFilterOption[];
  features: CatalogAvailableFilterOption[];
  priceRange: {
    min: number;
    max: number;
  };
  sorts: string[];
}

export interface CatalogListResponse {
  items: Product[];
  total: number;
  page: number;
  limit: number;
  availableFilters: CatalogAvailableFilters;
}

export interface CartItem {
  id: string;
  productId: string;
  /** null = taban urun (paket secilmemis); ayni urunun farkli paketleri ayri satirlardir. */
  packageOptionId?: string | null;
  /** Urunun paket adi; urun duzenlense bile sepette aynen gorunur. */
  packageLabel?: string | null;
  quantity: number;
  /** Null when this line can no longer be purchased. */
  lineTotal: number | null;
  product: Product;
}

export interface Cart {
  id: string;
  items: CartItem[];
  subtotal: number;
  itemCount: number;
}

export interface Address {
  id: string;
  title: string;
  line1: string;
  city: string;
  district: string;
  postalCode: string;
  country: string;
  phone: string;
  createdAt: string;
  updatedAt: string;
}

export type AddressPayload = Omit<Address, 'id' | 'createdAt' | 'updatedAt'>;

export interface WishlistItem {
  id: string;
  productId: string;
  createdAt: string;
  product: Product;
}

export interface Wishlist {
  id: string;
  items: WishlistItem[];
  itemCount: number;
}

export interface OrderItem {
  id: string;
  productId?: string | null;
  /** Siparis satirindaki urunun kapak gorseli; eski kayitlarda null. */
  productImage?: string | null;
  productName: string;
  /** Siparis anindaki paket adi; null = taban urun. */
  packageLabel?: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  refundedQuantity: number;
  pendingRefundQuantity: number;
  refundableQuantity: number;
  refundableAmount: number;
}

export interface OrderBillingSummary {
  type: 'individual' | 'corporate';
  name: string;
  phone: string;
  city: string;
  district: string;
  addressLine: string;
  companyName?: string | null;
  taxOffice?: string | null;
  taxNumber?: string | null;
  identityNumberLast4: string;
  identityNumber?: string | null;
}

export interface Refund {
  id: string;
  amount: number;
  status: 'pending' | 'completed' | 'failed' | 'expired';
  reason?: string | null;
  source: 'customer' | 'admin';
  requestedByUserId?: string | null;
  requestedByEmail?: string | null;
  customerReason?: string | null;
  customerNote?: string | null;
  requestedAt?: string | null;
  restock: boolean;
  paytrReference?: string | null;
  failureReason?: string | null;
  /** Yurtiçi Kargo RMA iade onay kodu; müşteri şubeye bunu ibraz eder. */
  returnCode?: string | null;
  /** İade kodunun geçerlilik bitişi. */
  returnCodeValidUntil?: string | null;
  createdAt: string;
  completedAt?: string | null;
  items?: RefundItem[];
}

/** Destek talebi durumu. */
export type TicketStatus = 'open' | 'in_progress' | 'closed';

export interface ProductQuoteDetails {
  productId: string;
  slug: string;
  name: string;
  sku: string;
  quantity: number;
}

/** Musteri destek talebi (public form + admin yonetimi + token'li takip). */
export interface SupportTicket {
  id: string;
  ticketNumber: string;
  name: string;
  email: string;
  orderNumber: string | null;
  subject: string;
  category: string;
  message: string;
  status: TicketStatus;
  adminReply: string | null;
  repliedAt: string | null;
  quoteDetails?: ProductQuoteDetails | null;
  replyEmailSentAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Destek talebi olusturma formu govdesi. */
interface SupportContactDetails {
  name: string;
  email: string;
}

export type CreateSupportTicketPayload = SupportContactDetails & (
  { orderNumber?: string; subject: string; category: string; message: string }
  | { category: 'teklif'; productId: string; quantity: number; message?: string }
);

/** Admin destek talebi guncelleme govdesi. */
export interface UpdateSupportTicketPayload {
  status?: Uppercase<TicketStatus>;
  reply?: string;
  resendReply?: boolean;
}

/** Site geneli iletişim ayarları (singleton, admin panelinden yönetilir). */
export interface SiteSettings {
  contactHeroTitle: string | null;
  contactHeroDescription: string | null;
  contactAddress: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  contactWhatsapp: string | null;
  contactMapUrl: string | null;
  contactHoursDays: string | null;
  contactHoursTime: string | null;
  contactRemoteNote: string | null;
  contactCorporateNote: string | null;
  /** true iken storefront bakım sayfası gösterilir ve müşteri API'si 503 döner. */
  maintenanceMode: boolean;
  /** Bakım sayfasında gösterilen mesaj. */
  maintenanceMessage: string | null;
}

/** Admin'in iade için Yurtiçi Kargo kodu üretmesinin yanıtı. */
export interface ShipmentReturnCode {
  refundId: string;
  returnCode: string;
  validUntil: string | null;
}

export interface RefundItem {
  id: string;
  orderItemId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  createdAt: string;
  paidAt: string | null;
  total: number;
  customerEmail: string;
  refundedAmount: number;
  refundableAmount: number;
  shippingName: string;
  shippingPhone: string;
  shippingCity: string;
  shippingDistrict: string;
  shippingAddressLine: string;
  billing: OrderBillingSummary;
  notes?: string | null;
  invoicePdfUrl?: string | null;
  invoiceFileName?: string | null;
  invoiceUploadedAt?: string | null;
  invoiceSentAt?: string | null;
  items: OrderItem[];
  refunds?: Refund[];
  /** Odemesi alindigi halde siparise donemeyen denemelerde dolu gelir (admin incelemesi). */
  paidWithoutOrderAt?: string | null;
  /** Odemesi alinip siparis olusmayan denemeler icin operator notu. */
  reviewNote?: string | null;
  /** true ise bu satir gercek bir Order degil, inceleme icin listelenen
   *  PaymentAttempt'tir; durum/kargo/iade islemleri uygulanamaz. */
  isAttemptReview?: boolean;
  // --- Kargo (Yurtiçi) -----------------------------------------------------
  // Alanlar opsiyoneldir: eski serileştiriciler bunları doldurmayabilir.
  /** Yurtiçi Kargo takip numarası (barkod); kargo kaydı oluşturulunca dolar. */
  cargoBarcode?: string | null;
  /** Kargo firması adı; varsayılan "Yurtiçi Kargo". */
  cargoCompany?: string | null;
  /** Yurtiçi Kargo kaydının oluşturulduğu zaman; parametrik takip linki için kullanılır. */
  cargoCreatedAt?: string | null;
  /** Yurtiçi Kargo parametrik takip linki; API müşteri kodunu gizleyerek üretir. */
  cargoTrackingUrl?: string | null;
  /** Normalize edilmiş kargo durumu; senkronize edilmeden null. */
  cargoStatus?: CargoStatus | null;
  /** Satıcının bildirdiği son hareket açıklaması. */
  cargoLastEvent?: string | null;
  /** Son takip senkronizasyonu zamanı. */
  cargoLastSyncedAt?: string | null;
  /** Son ~20 hareket kaydı. */
  cargoEvents?: CargoEvent[] | null;
}

/**
 * Yurtiçi Kargo entegrasyonunun normalize edilmiş kargo durumları. Satıcının
 * ham hareket kodları bu tabloda eşlenir; eşleşmeyen kodlar UNKNOWN olur.
 */
export type CargoStatus = 'DELIVERED' | 'OUT_FOR_DELIVERY' | 'IN_TRANSIT' | 'AT_BRANCH' | 'EXCEPTION' | 'CANCELLED' | 'UNKNOWN';

/** Kargo hareket kaydı (takip listesi öğesi). */
export interface CargoEvent {
  /** Satıcının ham hareket kodu. */
  code: string;
  /** Hareket açıklaması (ham metin). */
  description: string;
  /** Hareket zamanı (ISO 8601); satıcıdan okunamadıysa null. */
  occurredAt: string | null;
  /** Hareketin gerçekleştiği birim/şube; bilinmiyorsa null. */
  location: string | null;
}

/** Admin kargo kaydı oluşturma ve senkronizasyon uç noktalarının yanıtı. */
export interface ShipmentInfo {
  orderId: string;
  orderNumber: string;
  cargoCompany: string | null;
  cargoBarcode: string | null;
  cargoCreatedAt?: string | null;
  cargoTrackingUrl?: string | null;
  cargoStatus: CargoStatus | null;
  cargoLastEvent: string | null;
  cargoLastSyncedAt: string | null;
  cargoEvents: CargoEvent[];
}

export interface PaytrTokenResponse {
  iframeToken: string;
  merchantOid: string;
  /** Durum sorgusunun sahiplik kaniti: /paytr/status/:merchantOid?t=... cagrisinda kullanilir. */
  trackingToken: string;
  trackingUrl?: string;
}

export interface PaymentStatusResponse {
  merchantOid: string;
  status: 'pending' | 'completed' | 'failed' | 'expired';
  orderId?: string;
  trackingUrl?: string;
  /** Odeme bir hesaba bagli ise true; misafirse takip linkine yonlendirilir. */
  belongsToAccount?: boolean;
}

export interface User {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: UserRole;
}

export interface DashboardMetrics {
  totalSales: number;
  activeInventory: number;
  newOrders: number;
  lowStockCount: number;
  totalOrders: number;
  paidOrders: number;
  pendingRefundRequests: number;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
}

export interface ProductFilters {
  category?: string;
  section?: string;
  series?: string;
  search?: string;
  brand?: string | string[];
  minPrice?: string;
  maxPrice?: string;
  features?: string;
  sort?: string;
  page?: string;
  limit?: string;
  saleMode?: 'purchasable' | 'all';
}

export interface Campaign {
  id: string;
  title: string;
  description?: string | null;
  badge?: string | null;
  imageUrl?: string | null;
  linkUrl?: string | null;
  isActive: boolean;
  sortOrder: number;
}

export interface HeroSlide {
  id: string;
  title: string;
  subtitle?: string | null;
  ctaText?: string | null;
  ctaLink?: string | null;
  imageUrl: string;
  isActive: boolean;
  sortOrder: number;
}

export interface MessageResponse {
  message: string;
}
