import {
  ArtoPayLinkResponse,
  AvailabilitySummary,
  PaymentDetails,
  RentalPricingItem,
  SystemSettings,
} from '../types';

const BOOKING_TOKEN_PREFIX = 'sjt_booking_token_';

/**
 * Resolves the backend API base URL cleanly:
 * - Defaults to '' (same-origin relative '/api/*') so dev server & Vercel same-origin work out of the box.
 * - Supports optional VITE_API_BASE_URL or VITE_API_URL (e.g. 'https://api.example.com').
 * - Strips trailing slashes and trailing '/api' to prevent accidental '/api/api/*' double-prefixing.
 */
function resolveApiBaseUrl(): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const raw = env?.VITE_API_BASE_URL || env?.VITE_API_URL || '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.endsWith('/api') ? trimmed.slice(0, -4) : trimmed;
}

export const API_BASE_URL = resolveApiBaseUrl();

export function buildApiUrl(endpoint: string): string {
  const normalizedPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly endpoint: string;
  public readonly code?: string;
  public readonly contentType: string;
  public readonly isHtmlResponse: boolean;

  constructor(params: {
    message: string;
    status: number;
    endpoint: string;
    code?: string;
    contentType?: string;
    isHtmlResponse?: boolean;
  }) {
    super(params.message);
    this.name = 'ApiRequestError';
    this.status = params.status;
    this.endpoint = params.endpoint;
    this.code = params.code;
    this.contentType = params.contentType || '';
    this.isHtmlResponse = Boolean(params.isHtmlResponse);
  }
}

/**
 * Safe JSON fetch wrapper for ALL backend API calls:
 * - Verifies Content-Type and raw body BEFORE JSON.parse (never throws raw "Unexpected token '<'").
 * - Produces explicit diagnostic errors containing endpoint & HTTP status when HTML/non-JSON is returned.
 * - Never hides failures behind dummy JSON or mock responses.
 */
async function apiRequest<T = any>(
  endpoint: string,
  init: RequestInit = {},
  fallbackError = 'Terjadi kesalahan saat menghubungi server API.'
): Promise<T> {
  const url = buildApiUrl(endpoint);
  const headers = new Headers(init.headers || {});
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers,
    });
  } catch (networkErr: any) {
    throw new ApiRequestError({
      message: `Gagal terhubung ke server API (${endpoint}): ${networkErr?.message || 'Koneksi jaringan terputus'}.`,
      status: 0,
      endpoint,
      code: 'NETWORK_ERROR',
    });
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trim();

  const looksLikeHtml =
    contentType.includes('text/html') ||
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed);

  if (looksLikeHtml) {
    throw new ApiRequestError({
      message: `Server mengembalikan halaman HTML, bukan JSON pada endpoint ${endpoint} (HTTP ${res.status}). Periksa routing /api pada backend atau konfigurasi vercel.json.`,
      status: res.status,
      endpoint,
      code: 'HTML_RESPONSE_RECEIVED',
      contentType,
      isHtmlResponse: true,
    });
  }

  if (!trimmed) {
    if (!res.ok) {
      throw new ApiRequestError({
        message: `${fallbackError} (HTTP ${res.status} pada ${endpoint})`,
        status: res.status,
        endpoint,
        code: 'EMPTY_ERROR_RESPONSE',
        contentType,
      });
    }
    throw new ApiRequestError({
      message: `Server mengembalikan respons kosong pada endpoint ${endpoint} (HTTP ${res.status}).`,
      status: res.status,
      endpoint,
      code: 'EMPTY_RESPONSE',
      contentType,
    });
  }

  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const snippet = trimmed.slice(0, 120).replace(/\s+/g, ' ');
    throw new ApiRequestError({
      message: `Respons non-JSON tidak valid dari endpoint ${endpoint} (HTTP ${res.status}, Content-Type: ${contentType || 'tidak diketahui'}). Cuplikan: "${snippet}"`,
      status: res.status,
      endpoint,
      code: 'INVALID_JSON_RESPONSE',
      contentType,
    });
  }

  if (!res.ok) {
    throw new ApiRequestError({
      message: parsed?.message || `${fallbackError} (HTTP ${res.status} pada ${endpoint})`,
      status: res.status,
      endpoint,
      code: parsed?.code,
      contentType,
    });
  }

  return parsed as T;
}

const bookingTokenMemoryStore = new Map<string, string>();

export function saveBookingAccessToken(bookingNumber: string, token?: string) {
  if (!bookingNumber || !token) return;
  const key = bookingNumber.trim().toUpperCase();
  bookingTokenMemoryStore.set(key, token);
  try {
    sessionStorage.setItem(`${BOOKING_TOKEN_PREFIX}${key}`, token);
  } catch {
    // Memory store still holds the token in restricted/private iframe contexts
  }
}

export function getBookingAccessToken(bookingNumber: string): string {
  if (!bookingNumber) return '';
  const key = bookingNumber.trim().toUpperCase();
  const memToken = bookingTokenMemoryStore.get(key);
  if (memToken) return memToken;
  try {
    const stored =
      sessionStorage.getItem(`${BOOKING_TOKEN_PREFIX}${key}`) ||
      sessionStorage.getItem(`${BOOKING_TOKEN_PREFIX}${bookingNumber}`) ||
      '';
    if (stored) {
      bookingTokenMemoryStore.set(key, stored);
    }
    return stored;
  } catch {
    return '';
  }
}

export const api = {
  async getSettings(): Promise<SystemSettings> {
    const json = await apiRequest<{ success: boolean; data: SystemSettings }>(
      '/api/settings',
      {},
      'Gagal memuat pengaturan sistem'
    );
    return json.data;
  },

  async getPricing(): Promise<RentalPricingItem[]> {
    const json = await apiRequest<{ success: boolean; data: RentalPricingItem[] }>(
      '/api/pricing',
      {},
      'Gagal memuat daftar tarif rental'
    );
    return json.data;
  },

  async getAvailability(city: string, date: string): Promise<AvailabilitySummary> {
    const endpoint = `/api/availability?city=${encodeURIComponent(city)}&date=${encodeURIComponent(date)}`;
    return apiRequest<AvailabilitySummary>(endpoint, {}, 'Gagal memeriksa ketersediaan armada');
  },

  async createRentalBooking(payload: {
    city: string;
    date: string;
    time: string;
    vehicleModel: string;
    durationHours: number;
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    passengerCount: number;
    pickupAddress: string;
    dropoffAddress?: string;
    notes?: string;
  }) {
    const json = await apiRequest<{ success: boolean; data: any }>(
      '/api/bookings/rental',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      'Gagal membuat booking rental'
    );
    if (!json?.data?.bookingNumber) {
      throw new ApiRequestError({
        message: 'Respons pembuatan booking rental dari server tidak lengkap.',
        status: 502,
        endpoint: '/api/bookings/rental',
        code: 'INCOMPLETE_BOOKING_RESPONSE',
      });
    }
    if (json.data.bookingAccessToken) {
      saveBookingAccessToken(json.data.bookingNumber, json.data.bookingAccessToken);
    }
    return json.data;
  },

  async createTaxiBooking(payload: {
    city: string;
    date?: string;
    time?: string;
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    passengerCount?: number;
    pickupAddress: string;
    dropoffAddress: string;
    pickupLat?: number;
    pickupLng?: number;
    dropoffLat?: number;
    dropoffLng?: number;
    distanceKm?: number;
    notes?: string;
  }) {
    const json = await apiRequest<{ success: boolean; data: any }>(
      '/api/bookings/taxi',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      'Gagal membuat booking taksi listrik'
    );
    if (!json?.data?.bookingNumber) {
      throw new ApiRequestError({
        message: 'Respons pembuatan booking taksi dari server tidak lengkap.',
        status: 502,
        endpoint: '/api/bookings/taxi',
        code: 'INCOMPLETE_BOOKING_RESPONSE',
      });
    }
    if (json.data.bookingAccessToken) {
      saveBookingAccessToken(json.data.bookingNumber, json.data.bookingAccessToken);
    }
    return json.data;
  },

  async getPaymentDetails(bookingNumber: string): Promise<PaymentDetails> {
    const endpoint = `/api/payment/${encodeURIComponent(bookingNumber)}`;
    const json = await apiRequest<{ success: boolean; booking: PaymentDetails }>(
      endpoint,
      {},
      'Gagal memuat info pembayaran'
    );
    if (!json?.booking) {
      throw new ApiRequestError({
        message: 'Data detail pembayaran tidak tersedia pada respons server.',
        status: 502,
        endpoint,
        code: 'INCOMPLETE_PAYMENT_DETAILS',
      });
    }
    return json.booking;
  },

  async createArtoPayLink(
    bookingNumber: string,
    options?: { regenerate?: boolean; customerPhone?: string }
  ): Promise<ArtoPayLinkResponse> {
    const token = getBookingAccessToken(bookingNumber);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      headers['x-booking-token'] = token;
    }

    const endpoint = `/api/payments/${encodeURIComponent(bookingNumber)}/create-link`;
    const json = await apiRequest<{ success: boolean; data: ArtoPayLinkResponse }>(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          regenerate: Boolean(options?.regenerate),
          customerPhone: options?.customerPhone,
        }),
      },
      'Gagal membuat link pembayaran ArtoPay'
    );

    if (!json?.success || !json?.data?.paymentUrl || !json?.data?.paymentLinkId) {
      throw new ApiRequestError({
        message: 'Backend tidak mengembalikan ArtoPay Payment Link yang valid. Pembayaran belum dapat dilanjutkan.',
        status: 502,
        endpoint,
        code: 'INVALID_PAYMENT_LINK_RESPONSE',
      });
    }

    return json.data;
  },

  async getPaymentStatus(bookingNumber: string) {
    const endpoint = `/api/payments/${encodeURIComponent(bookingNumber)}/status`;
    const json = await apiRequest<{ success: boolean; data: any }>(
      endpoint,
      {},
      'Gagal memeriksa status pembayaran'
    );
    return json.data;
  },

  async trackBooking(bookingNumber: string) {
    const endpoint = `/api/bookings/track/${encodeURIComponent(bookingNumber)}`;
    const json = await apiRequest<{ success: boolean; booking: any }>(
      endpoint,
      {},
      'Nomor booking tidak ditemukan'
    );
    return json.booking;
  },

  // Admin APIs
  async getAdminOverview(adminPin: string) {
    const json = await apiRequest<{ success: boolean; stats: any }>(
      '/api/admin/overview',
      { headers: { 'x-admin-key': adminPin } },
      'Akses ditolak'
    );
    return json.stats;
  },

  async getAdminVehicles(adminPin: string) {
    const json = await apiRequest<{ success: boolean; data: any }>(
      '/api/admin/vehicles',
      { headers: { 'x-admin-key': adminPin } },
      'Gagal memuat data armada'
    );
    return json.data;
  },

  async addAdminVehicle(adminPin: string, data: any) {
    return apiRequest(
      '/api/admin/vehicles',
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(data),
      },
      'Gagal menambahkan armada'
    );
  },

  async updateAdminVehicle(adminPin: string, id: string, data: any) {
    return apiRequest(
      `/api/admin/vehicles/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(data),
      },
      'Gagal memperbarui data armada'
    );
  },

  async deleteAdminVehicle(adminPin: string, id: string) {
    return apiRequest(
      `/api/admin/vehicles/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: { 'x-admin-key': adminPin },
      },
      'Gagal menghapus armada'
    );
  },

  async getAdminDrivers(adminPin: string) {
    const json = await apiRequest<{ success: boolean; data: any }>(
      '/api/admin/drivers',
      { headers: { 'x-admin-key': adminPin } },
      'Gagal memuat daftar driver'
    );
    return json.data;
  },

  async addAdminDriver(adminPin: string, data: any) {
    return apiRequest(
      '/api/admin/drivers',
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(data),
      },
      'Gagal menambahkan driver'
    );
  },

  async updateAdminDriver(adminPin: string, id: string, data: any) {
    return apiRequest(
      `/api/admin/drivers/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(data),
      },
      'Gagal memperbarui data driver'
    );
  },

  async getAdminCalendar(adminPin: string, date: string) {
    return apiRequest(
      `/api/admin/calendar?date=${encodeURIComponent(date)}`,
      { headers: { 'x-admin-key': adminPin } },
      'Gagal memuat kalender operasional'
    );
  },

  async getAdminBookings(
    adminPin: string,
    filters: { search?: string; status?: string; paymentStatus?: string; service?: string; city?: string }
  ) {
    const cleanParams: Record<string, string> = {};
    for (const [k, v] of Object.entries(filters)) {
      if (v) cleanParams[k] = v;
    }
    const query = new URLSearchParams(cleanParams).toString();
    const endpoint = query ? `/api/admin/bookings?${query}` : '/api/admin/bookings';
    const json = await apiRequest<{ success: boolean; data: any }>(
      endpoint,
      { headers: { 'x-admin-key': adminPin } },
      'Gagal memuat daftar booking'
    );
    return json.data;
  },

  async updateAdminBooking(adminPin: string, id: string, data: any) {
    return apiRequest(
      `/api/admin/bookings/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(data),
      },
      'Gagal memperbarui status booking'
    );
  },

  async cancelAdminBooking(adminPin: string, id: string, reason?: string) {
    return apiRequest(
      `/api/admin/bookings/${encodeURIComponent(id)}/cancel`,
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify({ reason }),
      },
      'Gagal membatalkan booking'
    );
  },

  async getAdminDispatches(adminPin: string, date?: string) {
    const endpoint = date
      ? `/api/admin/driver-dispatch?date=${encodeURIComponent(date)}`
      : '/api/admin/driver-dispatch';
    const json = await apiRequest<{ success: boolean; data: any }>(
      endpoint,
      { headers: { 'x-admin-key': adminPin } },
      'Gagal memuat jadwal penugasan driver'
    );
    return json.data;
  },

  async updatePricing(
    adminPin: string,
    id: string,
    price: number,
    overtimeRate?: number,
    extraKmRate?: number
  ) {
    return apiRequest(
      '/api/admin/pricing/update',
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify({ id, price, overtimeRate, extraKmRate }),
      },
      'Gagal memperbarui tarif'
    );
  },

  async updateSetting(adminPin: string, key: string, value: string) {
    return apiRequest(
      '/api/admin/settings/update',
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify({ key, value }),
      },
      'Gagal menyimpan pengaturan'
    );
  },

  async getAdminReports(adminPin: string) {
    return apiRequest(
      '/api/admin/reports',
      { headers: { 'x-admin-key': adminPin } },
      'Gagal memuat laporan operasional'
    );
  },

  // Driver Portal APIs
  async driverLogin(phone: string, pin: string) {
    const json = await apiRequest<{ success: boolean; driver: any }>(
      '/api/driver/login',
      {
        method: 'POST',
        body: JSON.stringify({ phone, pin }),
      },
      'Gagal masuk ke portal driver'
    );
    return json.driver;
  },

  async getDriverTrips(driverId: string) {
    const json = await apiRequest<{ success: boolean; data: any }>(
      `/api/driver/${encodeURIComponent(driverId)}/trips`,
      {},
      'Gagal memuat daftar perjalanan driver'
    );
    return json.data;
  },

  async confirmDriverReady(bookingId: string, driverId: string, status: 'ready' | 'unable') {
    return apiRequest(
      '/api/driver/confirm-ready',
      {
        method: 'POST',
        body: JSON.stringify({ bookingId, driverId, status }),
      },
      'Gagal mengirim konfirmasi kesiapan driver'
    );
  },

  // Customer Reviews & Admin Moderation APIs
  async getPublishedReviews() {
    const json = await apiRequest<{ success: boolean; data: any }>(
      '/api/reviews',
      {},
      'Gagal memuat ulasan'
    );
    return json.data;
  },

  async submitReview(payload: {
    customerName: string;
    location: string;
    rating: number;
    comment: string;
  }) {
    return apiRequest(
      '/api/reviews',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      'Gagal mengirim ulasan'
    );
  },

  async getAdminReviews(adminPin: string) {
    const json = await apiRequest<{ success: boolean; data: any }>(
      '/api/admin/reviews',
      { headers: { 'x-admin-key': adminPin } },
      'Gagal memuat daftar ulasan'
    );
    return json.data;
  },

  async publishAdminReview(
    adminPin: string,
    id: string,
    status: 'published' | 'pending' = 'published'
  ) {
    return apiRequest(
      `/api/admin/reviews/${encodeURIComponent(id)}/publish`,
      {
        method: 'PATCH',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify({ status }),
      },
      'Gagal memperbarui status ulasan'
    );
  },

  async deleteAdminReview(adminPin: string, id: string) {
    return apiRequest(
      `/api/admin/reviews/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: { 'x-admin-key': adminPin },
      },
      'Gagal menghapus ulasan'
    );
  },
};
