import { appConfig } from '@bora/config';
import type {
  Address,
  AddressPayload,
  AdminUploadKind,
  AuthResponse,
  Campaign,
  Cart,
  CatalogListResponse,
  Category,
  DashboardMetrics,
  HeroSlide,
  MessageResponse,
  Order,
  PaymentStatusResponse,
  PaytrTokenResponse,
  Product,
  ShipmentInfo,
  ShipmentReturnCode,
  SiteSettings,
  SupportTicket,
  CreateSupportTicketPayload,
  UpdateSupportTicketPayload,
  ThemeMode,
  User,
  Wishlist,
} from '@bora/types';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? appConfig.apiBaseUrl;

interface AdminMediaUploadResponse {
  url: string;
  key: string;
  mimeType: string;
  size: number;
}

export type AdminCategory = Category & { _count?: { products: number } };

export interface AdminBrand {
  brand: string;
  productCount: number;
}

export interface CheckoutPayload {
  email?: string;
  items?: Array<{ productId: string; quantity: number; packageOptionId?: string }>;
  shippingName: string;
  shippingPhone: string;
  shippingCity: string;
  shippingDistrict: string;
  shippingAddressLine: string;
  billingSameAsShipping?: boolean;
  billingType: 'individual' | 'corporate';
  billingName?: string;
  billingPhone?: string;
  billingCity?: string;
  billingDistrict?: string;
  billingAddressLine?: string;
  companyName?: string;
  taxOffice?: string;
  taxNumber?: string;
  identityNumber: string;
  contractsAccepted: boolean;
  notes?: string;
}

export interface RefundRequestPayload {
  items: Array<{ orderItemId: string; quantity: number }>;
  reason: string;
  note: string;
}

export interface AdminRefundPayload {
  refundId?: string;
  amount?: number;
  manualAmount?: number;
  items?: Array<{ orderItemId: string; quantity: number }>;
  reason?: string;
  restock: boolean;
}

interface ApiErrorPayload {
  message?: string;
  fieldErrors?: Record<string, string[]>;
}

export class ApiError extends Error {
  status: number;
  fieldErrors?: Record<string, string[]>;

  constructor(message: string, status: number, fieldErrors?: Record<string, string[]>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

// --- Access token sessiz yenileme (refresh cookie tabanlı) -----------------
// Access token 15 dk ömürlüdür; refresh token ise httpOnly çerezde taşınır ve
// backend her yenilemede rotasyon yapar. Çerez tarayıcıda kaldığı sürece
// süresi dolan access token burada sessizce yenilenip istek tek kez tekrar
// edilir — kullanıcı hiçbir zaman "15 dakika sonra oturum bozulması" yaşamaz.

interface RefreshedSession {
  accessToken: string;
  user: User;
}

let refreshInFlight: Promise<string> | null = null;
const tokenRefreshListeners = new Set<(next: RefreshedSession) => void>();

/**
 * Tek uçuşlu (single-flight) refresh: paralel birden çok 401 aynı promise'i
 * paylaşır; aynı refresh cookie'siyle eşzamanlı iki rotasyon isteği diğerinin
 * token'ını iptal edeceğinden (reuse-detection) bu paylaşım zorunludur.
 */
function refreshAccessToken(): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });

      if (!response.ok) {
        throw new ApiError('Oturumunuz sona erdi. Lütfen tekrar giriş yapın.', response.status);
      }

      const body = (await response.json()) as RefreshedSession;
      tokenRefreshListeners.forEach((listener) => listener(body));
      return body.accessToken;
    })().finally(() => {
      refreshInFlight = null;
    });
  }

  return refreshInFlight;
}

/**
 * SessionProvider, yenilenen oturumu React state'ine ve localStorage'a
 * taşımak için buraya abone olur.
 */
export function onAccessTokenRefreshed(listener: (next: RefreshedSession) => void) {
  tokenRefreshListeners.add(listener);
  return () => {
    tokenRefreshListeners.delete(listener);
  };
}

/** Etkin sekmelerde periyodik sessiz yenileme için: bekleyen 401 olmadan token'ı tazeler. */
export function refreshSession(): Promise<void> {
  return refreshAccessToken().then(() => undefined);
}

async function request<T>(path: string, options: RequestInit = {}, token?: string, isRetry = false): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
    credentials: 'include',
  });

  if (!response.ok) {
    // Access token süresi dolduysa (401) çerezdeki refresh token ile bir kez
    // yenile ve isteği yeni token'la tekrarla. Refresh uçunun kendisi ve
    // zaten tekrarlanmış bir istek döngüye girmesin diye muaf tutulur.
    if (response.status === 401 && token && !isRetry) {
      try {
        const freshToken = await refreshAccessToken();
        return request<T>(path, options, freshToken, true);
      } catch {
        // Yenileme başarısız (çerez yok/iptal): orijinal 401 aşağıya düşer.
      }
    }

    const body = (await response.json().catch(() => ({}))) as ApiErrorPayload;
    throw new ApiError(body.message ?? 'Beklenmeyen bir hata olustu.', response.status, body.fieldErrors);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const api = {
  listProducts(params?: Record<string, string> | URLSearchParams) {
    const search = new URLSearchParams(params);
    return request<CatalogListResponse>(`/products${search.toString() ? `?${search.toString()}` : ''}`);
  },
  getProduct(slug: string) {
    return request<Product>(`/products/${slug}`);
  },
  listCategories() {
    return request<Category[]>('/categories');
  },
  listCampaigns() {
    return request<Campaign[]>('/campaigns');
  },
  listHeroSlides() {
    return request<HeroSlide[]>('/hero-slides');
  },
  listAdminCampaigns(token: string) {
    return request<Campaign[]>('/admin/campaigns', {}, token);
  },
  createAdminCampaign(token: string, payload: Record<string, unknown>) {
    return request<Campaign>('/admin/campaigns', { method: 'POST', body: JSON.stringify(payload) }, token);
  },
  updateAdminCampaign(token: string, campaignId: string, payload: Record<string, unknown>) {
    return request<Campaign>(`/admin/campaigns/${campaignId}`, { method: 'PATCH', body: JSON.stringify(payload) }, token);
  },
  deleteAdminCampaign(token: string, campaignId: string) {
    return request<void>(`/admin/campaigns/${campaignId}`, { method: 'DELETE' }, token);
  },
  listAdminHeroSlides(token: string) {
    return request<HeroSlide[]>('/admin/hero-slides', {}, token);
  },
  createAdminHeroSlide(token: string, payload: Record<string, unknown>) {
    return request<HeroSlide>('/admin/hero-slides', { method: 'POST', body: JSON.stringify(payload) }, token);
  },
  updateAdminHeroSlide(token: string, slideId: string, payload: Record<string, unknown>) {
    return request<HeroSlide>(`/admin/hero-slides/${slideId}`, { method: 'PATCH', body: JSON.stringify(payload) }, token);
  },
  deleteAdminHeroSlide(token: string, slideId: string) {
    return request<void>(`/admin/hero-slides/${slideId}`, { method: 'DELETE' }, token);
  },
  register(payload: { firstName: string; lastName: string; email: string; password: string }) {
    return request<MessageResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  verifyEmail(token: string) {
    return request<AuthResponse>('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  },
  resendVerification(email: string) {
    return request<MessageResponse>('/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },
  login(payload: { email: string; password: string }) {
    return request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  logout(token?: string) {
    return request<void>('/auth/logout', { method: 'POST' }, token);
  },
  getProfile(token: string) {
    return request<User & { themeMode: ThemeMode }>('/users/me', {}, token);
  },
  listAddresses(token: string) {
    return request<Address[]>('/users/addresses', {}, token);
  },
  createAddress(token: string, payload: AddressPayload) {
    return request<Address>('/users/addresses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  updateAddress(token: string, addressId: string, payload: Partial<AddressPayload>) {
    return request<Address>(`/users/addresses/${addressId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }, token);
  },
  deleteAddress(token: string, addressId: string) {
    return request<void>(`/users/addresses/${addressId}`, { method: 'DELETE' }, token);
  },
  getCart(token: string) {
    return request<Cart>('/cart', {}, token);
  },
  getFavorites(token: string) {
    return request<Wishlist>('/users/favorites', {}, token);
  },
  addFavorite(token: string, payload: { productId: string }) {
    return request<Wishlist>('/users/favorites/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  removeFavorite(token: string, productId: string) {
    return request<Wishlist>(`/users/favorites/items/${productId}`, { method: 'DELETE' }, token);
  },
  // packageOptionId yalnizca paketli satirlarda gonderilir; taban urunde alan hic yer almasin.
  addToCart(token: string, payload: { productId: string; quantity: number; packageOptionId?: string }) {
    return request<Cart>('/cart/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  updateCartItem(token: string, itemId: string, quantity: number) {
    return request<Cart>(`/cart/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }, token);
  },
  removeCartItem(token: string, itemId: string) {
    return request<Cart>(`/cart/items/${itemId}`, { method: 'DELETE' }, token);
  },
  startPayment(token: string | null, payload: CheckoutPayload) {
    return request<PaytrTokenResponse>('/payments/paytr/checkout', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token ?? undefined);
  },
  getPaymentStatus(merchantOid: string, token?: string | null, trackingToken?: string | null) {
    const search = new URLSearchParams(trackingToken ? { t: trackingToken } : {});
    const query = search.toString();
    return request<PaymentStatusResponse>(`/payments/paytr/status/${merchantOid}${query ? `?${query}` : ''}`, {}, token ?? undefined);
  },
  getMyOrders(token: string) {
    return request<Order[]>('/orders/me', {}, token);
  },
  getMyOrder(token: string, orderId: string) {
    return request<Order>(`/orders/me/${orderId}`, {}, token);
  },
  trackOrder(trackingToken: string) {
    return request<Order>(`/orders/track/${trackingToken}`);
  },
  createMyRefundRequest(token: string, orderId: string, payload: RefundRequestPayload) {
    return request<Order>(`/orders/me/${orderId}/refund-requests`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  createTrackedRefundRequest(trackingToken: string, payload: RefundRequestPayload) {
    return request<Order>(`/orders/track/${trackingToken}/refund-requests`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getSiteStatus() {
    return request<{ maintenanceMode: boolean; maintenanceMessage: string | null }>('/site-status');
  },
  getContactInfo() {
    return request<SiteSettings>('/contact-info');
  },
  createSupportTicket(payload: CreateSupportTicketPayload, token?: string) {
    return request<SupportTicket & { trackingToken: string; trackingUrl: string }>('/support/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  getSupportTicketByToken(trackingToken: string) {
    const query = new URLSearchParams({ t: trackingToken });
    return request<SupportTicket>(`/support/tickets/by-token?${query.toString()}`);
  },
  getMySupportTickets(token: string) {
    return request<SupportTicket[]>('/support/my-tickets', {}, token);
  },
  getAdminSiteSettings(token: string) {
    return request<SiteSettings>('/admin/site-settings', {}, token);
  },
  getAdminSupportTickets(token: string, status?: string, category?: 'teklif') {
    const query = new URLSearchParams();
    if (status && status !== 'all') query.set('status', status);
    if (category) query.set('category', category);
    return request<SupportTicket[]>(`/admin/support-tickets${query.size ? `?${query}` : ''}`, {}, token);
  },
  updateAdminSupportTicket(token: string, ticketId: string, payload: UpdateSupportTicketPayload) {
    return request<SupportTicket>(`/admin/support-tickets/${ticketId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }, token);
  },
  updateAdminSiteSettings(token: string, payload: Partial<SiteSettings>) {
    return request<SiteSettings>('/admin/site-settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }, token);
  },
  getAdminDashboard(token: string) {
    return request<DashboardMetrics>('/admin/dashboard', {}, token);
  },
  getAdminProducts(token: string) {
    return request<Product[]>('/admin/products', {}, token);
  },
  getAdminCategories(token: string) {
    return request<AdminCategory[]>('/admin/categories', {}, token);
  },
  createAdminCategory(token: string, payload: { name: string; slug: string; description?: string; heroTitle?: string | null; heroDescription?: string | null; heroImageUrl?: string | null; sortOrder?: number }) {
    return request<Category>('/admin/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  updateAdminCategory(token: string, categoryId: string, payload: { name?: string; slug?: string; description?: string; heroTitle?: string | null; heroDescription?: string | null; heroImageUrl?: string | null; sortOrder?: number }) {
    return request<Category>(`/admin/categories/${categoryId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }, token);
  },
  deleteAdminCategory(token: string, categoryId: string) {
    return request<void>(`/admin/categories/${categoryId}`, { method: 'DELETE' }, token);
  },
  getAdminBrands(token: string) {
    return request<AdminBrand[]>('/admin/brands', {}, token);
  },
  createAdminBrand(token: string, payload: { name: string }) {
    return request<AdminBrand>('/admin/brands', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  renameAdminBrand(token: string, payload: { from: string; to: string }) {
    return request<{ updated: number }>('/admin/brands/rename', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  deleteAdminBrand(token: string, name: string) {
    return request<void>(`/admin/brands/${encodeURIComponent(name)}`, { method: 'DELETE' }, token);
  },
  uploadAdminMedia(token: string, payload: { kind: AdminUploadKind; fileName: string; mimeType: string; base64: string }) {
    return request<AdminMediaUploadResponse>('/admin/media/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  createAdminProduct(token: string, payload: Record<string, unknown>) {
    return request<Product>('/admin/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  updateAdminProduct(token: string, productId: string, payload: Record<string, unknown>) {
    return request<Product>(`/admin/products/${productId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }, token);
  },
  deleteAdminProduct(token: string, productId: string) {
    return request<void>(`/admin/products/${productId}`, { method: 'DELETE' }, token);
  },
  updateSaleStatus(token: string, productId: string, isPurchasable: boolean) {
    return request<Product>(`/admin/products/${productId}/sale-status`, {
      method: 'PATCH',
      body: JSON.stringify({ isPurchasable }),
    }, token);
  },
  updateBestsellerStatus(token: string, productId: string, isBestseller: boolean) {
    return request<Product>(`/admin/products/${productId}/bestseller-status`, {
      method: 'PATCH',
      body: JSON.stringify({ isBestseller }),
    }, token);
  },
  async getAdminOrders(token: string) {
    const orders = await request<Array<Order & { customer: string; email: string }>>('/admin/orders', {}, token);
    return orders.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },
  // Tek sipariş detayı: tam TC kimlik numarası yalnızca bu uçtan gelir;
  // liste yanıtlarında minimizasyon gereği yalnızca son 4 hane vardır.
  getAdminOrder(token: string, orderId: string) {
    return request<Order & { customer: string; email: string }>(`/admin/orders/${orderId}`, {}, token);
  },
  updateAdminOrderStatus(token: string, orderId: string, status: string) {
    return request<Order>(`/admin/orders/${orderId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }, token);
  },
  refundAdminOrder(token: string, orderId: string, payload: AdminRefundPayload) {
    return request<Order>(`/admin/orders/${orderId}/refunds`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  uploadAdminOrderInvoice(token: string, orderId: string, payload: { fileName: string; mimeType: 'application/pdf'; base64: string }) {
    return request<Order>(`/admin/orders/${orderId}/invoice`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },
  createAdminOrderShipment(token: string, orderId: string) {
    return request<ShipmentInfo>(`/admin/orders/${orderId}/shipment`, {
      method: 'POST',
    }, token);
  },
  syncAdminOrderShipment(token: string, orderId: string) {
    return request<ShipmentInfo>(`/admin/orders/${orderId}/shipment/sync`, {
      method: 'POST',
    }, token);
  },
  cancelAdminOrderShipment(token: string, orderId: string) {
    return request<ShipmentInfo>(`/admin/orders/${orderId}/shipment/cancel`, {
      method: 'POST',
    }, token);
  },
  createAdminRefundReturnCode(token: string, refundId: string) {
    return request<ShipmentReturnCode>(`/admin/refunds/${refundId}/return-code`, {
      method: 'POST',
    }, token);
  },
  getAdminUsers(token: string) {
    return request<User[]>('/admin/users', {}, token);
  },
};
