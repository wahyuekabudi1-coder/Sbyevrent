import {
  ArtoPayLinkResponse,
  AssistantChatContext,
  AssistantChatReply,
  AssistantFaqItem,
  AvailabilitySummary,
  PaymentDetails,
  RentalPricingItem,
  SystemSettings,
  TravelAdminOverview,
  TravelCityItem,
  TravelConfigResponse,
  TravelInternalTaxiCalculatorData,
  TravelInternalTaxiEstimate,
  TravelProvinceItem,
  TravelQuoteResult,
  TravelRouteData,
  TravelRoutePreviewResult,
} from '../types';

const BOOKING_TOKEN_PREFIX = 'sjt_booking_token_';
const INVOICE_TOKEN_PREFIX = 'sjt_invoice_token_';
const LAST_PAYMENT_BOOKING_KEY = 'sjt_last_payment_booking';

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
      cache: init.cache ?? 'no-store',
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
    const titleMatch = trimmed.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
    const htmlTitle = titleMatch ? titleMatch[1].trim() : '';
    const isProxyWarmup = /warmup|starting|502|503|504/i.test(`${htmlTitle} ${trimmed.slice(0, 600)}`);
    const isProxyForbidden = /forbidden|403/i.test(htmlTitle);
    const isAuthCookieRedirect = /__cookie_check|302 found/i.test(`${htmlTitle} ${trimmed.slice(0, 600)}`);

    let diagnosticDetail =
      'Periksa routing /api pada backend atau konfigurasi vercel.json (SPA index.html fallback).';
    if (isProxyWarmup) {
      diagnosticDetail =
        'Reverse proxy mencegat respons backend menjadi halaman HTML warmup/gateway error (502/503/504).';
    } else if (isProxyForbidden) {
      diagnosticDetail =
        'Reverse proxy mencegat status 403 menjadi halaman HTML Forbidden.';
    } else if (isAuthCookieRedirect) {
      diagnosticDetail =
        'Sesi preview memerlukan muat ulang halaman agar cookie autentikasi kembali aktif.';
    }

    throw new ApiRequestError({
      message: `Server mengembalikan halaman HTML${htmlTitle ? ` ("${htmlTitle}")` : ''}, bukan JSON pada endpoint ${endpoint} (HTTP ${res.status}). ${diagnosticDetail}`,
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
const invoiceTokenMemoryStore = new Map<string, string>();
let lastPaymentBookingMemory = '';

export function saveLastPaymentBooking(bookingNumber?: string | null) {
  const clean = String(bookingNumber || '').trim().toUpperCase();
  if (!clean) return;
  lastPaymentBookingMemory = clean;
  try {
    sessionStorage.setItem(LAST_PAYMENT_BOOKING_KEY, clean);
    localStorage.setItem(LAST_PAYMENT_BOOKING_KEY, clean);
  } catch {
    // Fallback to memory store in restricted contexts
  }
}

export function getLastPaymentBooking(): string {
  if (lastPaymentBookingMemory) return lastPaymentBookingMemory;
  try {
    const stored =
      sessionStorage.getItem(LAST_PAYMENT_BOOKING_KEY) ||
      localStorage.getItem(LAST_PAYMENT_BOOKING_KEY) ||
      '';
    if (stored) {
      lastPaymentBookingMemory = stored.trim().toUpperCase();
    }
    return lastPaymentBookingMemory;
  } catch {
    return '';
  }
}

export function saveBookingAccessToken(bookingNumber: string, token?: string) {
  if (!bookingNumber || !token) return;
  const key = bookingNumber.trim().toUpperCase();
  bookingTokenMemoryStore.set(key, token);
  try {
    sessionStorage.setItem(`${BOOKING_TOKEN_PREFIX}${key}`, token);
    localStorage.setItem(`${BOOKING_TOKEN_PREFIX}${key}`, token);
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
      localStorage.getItem(`${BOOKING_TOKEN_PREFIX}${key}`) ||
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

export function saveInvoiceAccessToken(bookingNumber: string, token?: string) {
  if (!bookingNumber || !token) return;
  const key = bookingNumber.trim().toUpperCase();
  invoiceTokenMemoryStore.set(key, token);
  try {
    sessionStorage.setItem(`${INVOICE_TOKEN_PREFIX}${key}`, token);
    localStorage.setItem(`${INVOICE_TOKEN_PREFIX}${key}`, token);
  } catch {
    // Fallback to memory store
  }
}

export function getInvoiceAccessToken(bookingNumber: string): string {
  if (!bookingNumber) return '';
  const key = bookingNumber.trim().toUpperCase();
  const memToken = invoiceTokenMemoryStore.get(key);
  if (memToken) return memToken;
  try {
    const stored =
      sessionStorage.getItem(`${INVOICE_TOKEN_PREFIX}${key}`) ||
      localStorage.getItem(`${INVOICE_TOKEN_PREFIX}${key}`) ||
      '';
    if (stored) {
      invoiceTokenMemoryStore.set(key, stored);
    }
    return stored;
  } catch {
    return '';
  }
}

async function fetchPdfBlob(
  endpoint: string,
  headers: Record<string, string>,
  fallbackError: string
): Promise<{ blob: Blob; filename: string; invoiceNumber: string | null }> {
  const url = buildApiUrl(endpoint);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/pdf, application/json',
        ...headers,
      },
    });
  } catch (networkErr: any) {
    throw new ApiRequestError({
      message: `Gagal terhubung ke server untuk mengunduh Invoice PDF: ${networkErr?.message || 'Koneksi terputus'}.`,
      status: 0,
      endpoint,
      code: 'NETWORK_ERROR',
    });
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!res.ok || !contentType.includes('application/pdf')) {
    const rawText = await res.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
    throw new ApiRequestError({
      message:
        parsed?.message ||
        `${fallbackError} (HTTP ${res.status}${contentType ? `, ${contentType}` : ''})`,
      status: res.status,
      endpoint,
      code: parsed?.code || 'PDF_DOWNLOAD_FAILED',
      contentType,
    });
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^";\n]+)"?/i);
  const invoiceNumber = res.headers.get('x-invoice-number');
  const filename =
    (match && match[1]) ||
    `Invoice-${(invoiceNumber || 'SurabayaEVRent').replace(/[^A-Z0-9-]/gi, '')}.pdf`;

  return { blob, filename, invoiceNumber };
}

function triggerBlobFileAction(blob: Blob, filename: string, mode: 'download' | 'view' = 'download') {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  if (mode === 'view') {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  } else {
    link.download = filename;
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 60_000);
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
    const normalizedBookingNumber = bookingNumber.trim().toUpperCase();
    const endpoint = `/api/payment/${encodeURIComponent(normalizedBookingNumber)}`;
    const headers: Record<string, string> = {};
    const bookingToken = getBookingAccessToken(normalizedBookingNumber);
    const invoiceToken = getInvoiceAccessToken(normalizedBookingNumber);
    if (bookingToken) headers['x-booking-token'] = bookingToken;
    if (invoiceToken) headers['x-invoice-token'] = invoiceToken;

    const json = await apiRequest<{ success: boolean; booking: PaymentDetails }>(
      endpoint,
      { headers },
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
    if (json.booking.invoiceAccessToken) {
      saveInvoiceAccessToken(json.booking.bookingNumber, json.booking.invoiceAccessToken);
    }
    return json.booking;
  },

  async createArtoPayLink(
    bookingNumber: string,
    options?: { regenerate?: boolean; customerPhone?: string }
  ): Promise<ArtoPayLinkResponse> {
    const normalizedBookingNumber = bookingNumber.trim().toUpperCase();
    const token = getBookingAccessToken(normalizedBookingNumber);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      headers['x-booking-token'] = token;
    }

    const endpoint = `/api/payments/${encodeURIComponent(normalizedBookingNumber)}/create-link`;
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
    const normalizedBookingNumber = bookingNumber.trim().toUpperCase();
    const endpoint = `/api/payments/${encodeURIComponent(normalizedBookingNumber)}/status`;
    const json = await apiRequest<{ success: boolean; data: any }>(
      endpoint,
      {},
      'Gagal memeriksa status pembayaran'
    );
    return json.data;
  },

  async verifyInvoiceAccess(bookingNumber: string, customerPhone: string) {
    const normalizedBookingNumber = bookingNumber.trim().toUpperCase();
    const endpoint = `/api/invoices/${encodeURIComponent(normalizedBookingNumber)}/verify-access`;
    const json = await apiRequest<{
      success: boolean;
      data: {
        bookingNumber: string;
        invoiceNumber: string;
        invoiceIssuedAt: string;
        invoiceAccessToken: string;
      };
    }>(
      endpoint,
      {
        method: 'POST',
        body: JSON.stringify({ customerPhone }),
      },
      'Gagal memverifikasi kepemilikan invoice'
    );
    if (json?.data?.invoiceAccessToken) {
      saveInvoiceAccessToken(json.data.bookingNumber, json.data.invoiceAccessToken);
    }
    return json.data;
  },

  async downloadCustomerInvoicePdf(
    bookingNumber: string,
    options?: { overrideToken?: string; mode?: 'download' | 'view' }
  ) {
    const normalizedBookingNumber = bookingNumber.trim().toUpperCase();
    const headers: Record<string, string> = {};
    const invoiceToken = options?.overrideToken || getInvoiceAccessToken(normalizedBookingNumber);
    const bookingToken = getBookingAccessToken(normalizedBookingNumber);
    if (invoiceToken) headers['x-invoice-token'] = invoiceToken;
    if (bookingToken) headers['x-booking-token'] = bookingToken;

    const mode = options?.mode || 'download';
    const endpoint = `/api/invoices/${encodeURIComponent(normalizedBookingNumber)}/pdf${
      mode === 'view' ? '?view=1' : ''
    }`;
    const { blob, filename, invoiceNumber } = await fetchPdfBlob(
      endpoint,
      headers,
      'Gagal mengunduh Invoice PDF resmi'
    );
    triggerBlobFileAction(blob, filename, mode);
    return { filename, invoiceNumber };
  },

  async downloadAdminInvoicePdf(
    adminPin: string,
    bookingNumber: string,
    mode: 'download' | 'view' = 'download'
  ) {
    const normalizedBookingNumber = bookingNumber.trim().toUpperCase();
    const endpoint = `/api/admin/invoices/${encodeURIComponent(normalizedBookingNumber)}/pdf${
      mode === 'view' ? '?view=1' : ''
    }`;
    const { blob, filename, invoiceNumber } = await fetchPdfBlob(
      endpoint,
      { 'x-admin-key': adminPin },
      'Gagal mengunduh Invoice PDF admin'
    );
    triggerBlobFileAction(blob, filename, mode);
    return { filename, invoiceNumber };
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
    filters: {
      search?: string;
      status?: string;
      paymentStatus?: string;
      service?: string;
      city?: string;
      dateFrom?: string;
      dateTo?: string;
    }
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

  // =========================================================
  // TRAVEL SERVICE APIS (CUSTOMER + ADMIN)
  // =========================================================
  async getTravelConfig(): Promise<TravelConfigResponse> {
    const json = await apiRequest<{ success: boolean; data: TravelConfigResponse }>(
      '/api/travel/config',
      {},
      'Gagal memuat konfigurasi layanan Travel'
    );
    return json.data;
  },

  async getTravelProvinces(): Promise<TravelProvinceItem[]> {
    const json = await apiRequest<{ success: boolean; data: TravelProvinceItem[] }>(
      '/api/travel/provinces',
      {},
      'Gagal memuat daftar provinsi tujuan'
    );
    return json.data;
  },

  async getTravelCities(provinceId: string): Promise<TravelCityItem[]> {
    const json = await apiRequest<{ success: boolean; data: TravelCityItem[] }>(
      `/api/travel/cities?provinceId=${encodeURIComponent(provinceId)}`,
      {},
      'Gagal memuat daftar kota/kabupaten tujuan'
    );
    return json.data;
  },

  async getTravelQuote(payload: {
    provinceId: string;
    cityId: string;
    tripType: 'one_way' | 'round_trip';
    departureDate: string;
    departureTime: string;
    returnDate?: string;
    returnTime?: string;
    passengerCount: number;
  }): Promise<TravelQuoteResult> {
    const json = await apiRequest<{ success: boolean; data: TravelQuoteResult }>(
      '/api/travel/quote',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      'Gagal menghitung rute dan tarif Travel'
    );
    return json.data;
  },

  async createTravelBooking(payload: {
    provinceId: string;
    cityId: string;
    tripType: 'one_way' | 'round_trip';
    departureDate: string;
    departureTime: string;
    returnDate?: string;
    returnTime?: string;
    passengerCount: number;
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    notes?: string;
  }) {
    const json = await apiRequest<{ success: boolean; data: any }>(
      '/api/bookings/travel',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      'Gagal membuat pemesanan Travel'
    );
    if (!json?.data?.bookingNumber) {
      throw new ApiRequestError({
        message: 'Respons pembuatan booking Travel dari server tidak lengkap.',
        status: 502,
        endpoint: '/api/bookings/travel',
        code: 'INCOMPLETE_BOOKING_RESPONSE',
      });
    }
    if (json.data.bookingAccessToken) {
      saveBookingAccessToken(json.data.bookingNumber, json.data.bookingAccessToken);
    }
    return json.data;
  },

  // Admin Travel Management APIs
  async getAdminTravelOverview(adminPin: string): Promise<TravelAdminOverview> {
    const json = await apiRequest<{ success: boolean; data: TravelAdminOverview }>(
      '/api/admin/travel/overview',
      { headers: { 'x-admin-key': adminPin } },
      'Gagal memuat data Manajemen Travel'
    );
    return json.data;
  },

  async geocodeAdminTravelLocation(
    adminPin: string,
    query: string
  ): Promise<Array<{ displayName: string; lat: number; lng: number }>> {
    const json = await apiRequest<{
      success: boolean;
      data: Array<{ displayName: string; lat: number; lng: number }>;
    }>(
      `/api/admin/travel/geocode?q=${encodeURIComponent(query)}`,
      { headers: { 'x-admin-key': adminPin } },
      'Gagal mencari lokasi pada OpenStreetMap'
    );
    return json.data;
  },

  async reverseGeocodeAdminTravelLocation(
    adminPin: string,
    lat: number,
    lng: number
  ): Promise<{ lat: number; lng: number; displayName: string | null; shortName: string | null }> {
    const json = await apiRequest<{
      success: boolean;
      data: { lat: number; lng: number; displayName: string | null; shortName: string | null };
    }>(
      `/api/admin/travel/reverse-geocode?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`,
      { headers: { 'x-admin-key': adminPin } },
      'Gagal memuat alamat dari koordinat'
    );
    return json.data;
  },

  async updateAdminTravelSettings(adminPin: string, payload: any) {
    return apiRequest(
      '/api/admin/travel/settings',
      {
        method: 'PUT',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal menyimpan pengaturan Travel'
    );
  },

  async updateAdminTravelMinPassengers(adminPin: string, minPassengers: number) {
    return apiRequest<{
      success: boolean;
      message: string;
      data: TravelAdminOverview['settings'];
    }>(
      '/api/admin/travel/settings/min-passengers',
      {
        method: 'PATCH',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify({ minPassengers }),
      },
      'Gagal menyimpan jumlah minimal penumpang Travel'
    );
  },

  async addAdminTravelSchedule(adminPin: string, payload: { departureTime: string; label: string; sortOrder?: number }) {
    return apiRequest(
      '/api/admin/travel/schedules',
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal menambah jadwal keberangkatan'
    );
  },

  async updateAdminTravelSchedule(adminPin: string, id: string, payload: any) {
    return apiRequest(
      `/api/admin/travel/schedules/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal memperbarui jadwal keberangkatan'
    );
  },

  async deleteAdminTravelSchedule(adminPin: string, id: string) {
    return apiRequest(
      `/api/admin/travel/schedules/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: { 'x-admin-key': adminPin },
      },
      'Gagal menghapus jadwal keberangkatan'
    );
  },

  async addAdminTravelProvince(adminPin: string, payload: { name: string; code?: string; isActive?: boolean }) {
    return apiRequest(
      '/api/admin/travel/provinces',
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal menambahkan provinsi'
    );
  },

  async updateAdminTravelProvince(adminPin: string, id: string, payload: any) {
    return apiRequest(
      `/api/admin/travel/provinces/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal memperbarui provinsi'
    );
  },

  async deleteAdminTravelProvince(adminPin: string, id: string) {
    return apiRequest(
      `/api/admin/travel/provinces/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: { 'x-admin-key': adminPin },
      },
      'Gagal menghapus provinsi'
    );
  },

  async addAdminTravelCity(adminPin: string, payload: any) {
    return apiRequest<{ success: boolean; message: string; routingWarning?: string | null; data: any }>(
      '/api/admin/travel/cities',
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal menambahkan Kota/Kabupaten'
    );
  },

  async updateAdminTravelCity(adminPin: string, id: string, payload: any) {
    return apiRequest<{ success: boolean; message: string; routingWarning?: string | null; data?: any }>(
      `/api/admin/travel/cities/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal memperbarui Kota/Kabupaten'
    );
  },

  async deleteAdminTravelCity(adminPin: string, id: string) {
    return apiRequest(
      `/api/admin/travel/cities/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: { 'x-admin-key': adminPin },
      },
      'Gagal menghapus Kota/Kabupaten'
    );
  },

  async calculateAdminTravelRoute(adminPin: string, cityId: string): Promise<{ message: string; data: TravelRouteData }> {
    return apiRequest<{ success: boolean; message: string; data: TravelRouteData }>(
      `/api/admin/travel/cities/${encodeURIComponent(cityId)}/calculate-route`,
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
      },
      'Perhitungan rute jalan belum tersedia'
    );
  },

  async approveAdminTravelRoute(adminPin: string, cityId: string) {
    return apiRequest(
      `/api/admin/travel/cities/${encodeURIComponent(cityId)}/approve-route`,
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
      },
      'Gagal menyetujui dan mengaktifkan rute'
    );
  },

  async deactivateAdminTravelRoute(adminPin: string, cityId: string) {
    return apiRequest(
      `/api/admin/travel/cities/${encodeURIComponent(cityId)}/deactivate-route`,
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
      },
      'Gagal menonaktifkan rute'
    );
  },

  async getAdminTravelInternalTaxiCalculator(adminPin: string): Promise<TravelInternalTaxiCalculatorData> {
    const json = await apiRequest<{ success: boolean; data: TravelInternalTaxiCalculatorData }>(
      '/api/admin/travel/internal-taxi-calculator',
      { headers: { 'x-admin-key': adminPin } },
      'Gagal memuat data Kalkulator Tarif Taksi internal'
    );
    return json.data;
  },

  async updateAdminTravelInternalTaxiSettings(
    adminPin: string,
    payload: { taxiRatePerKm: number; defaultPassengers: number }
  ) {
    return apiRequest<{
      success: boolean;
      message: string;
      data: { taxiRatePerKm: number; defaultPassengers: number; updatedAt: string };
    }>(
      '/api/admin/travel/internal-taxi-calculator/settings',
      {
        method: 'PUT',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal menyimpan pengaturan tarif taksi internal'
    );
  },

  async previewAdminTravelRoute(
    adminPin: string,
    payload: {
      address?: string;
      cityName?: string;
      provinceName?: string;
      lat?: number | null;
      lng?: number | null;
      tripType?: 'one_way' | 'round_trip';
      taxiRatePerKm?: number;
      passengerCount?: number;
    }
  ): Promise<TravelRoutePreviewResult> {
    const json = await apiRequest<{ success: boolean; data: TravelRoutePreviewResult }>(
      '/api/admin/travel/routes/preview-calculate',
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal menghitung rute OSRM'
    );
    return json.data;
  },

  async calculateAdminInternalTaxiFare(
    adminPin: string,
    payload: {
      outboundDistanceKm: number;
      returnDistanceKm: number;
      tripType: 'one_way' | 'round_trip';
      taxiRatePerKm: number;
      passengerCount: number;
    }
  ): Promise<TravelInternalTaxiEstimate> {
    const json = await apiRequest<{ success: boolean; data: TravelInternalTaxiEstimate }>(
      '/api/admin/travel/internal-taxi-calculator/calculate',
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal menghitung tarif taksi internal'
    );
    return json.data;
  },

  // --- EV Rent Assistant (Free DB-Driven Chatbot + Admin FAQ CRUD) ---
  async sendAssistantMessage(
    message: string,
    context?: AssistantChatContext
  ): Promise<AssistantChatReply> {
    const json = await apiRequest<{ success: boolean; data: AssistantChatReply }>(
      '/api/assistant/chat',
      {
        method: 'POST',
        body: JSON.stringify({ message, context }),
      },
      'Gagal memproses pesan EV Rent Assistant'
    );
    return json.data;
  },

  async getAdminFaqs(adminPin: string): Promise<AssistantFaqItem[]> {
    const json = await apiRequest<{ success: boolean; data: AssistantFaqItem[] }>(
      '/api/admin/faqs',
      { headers: { 'x-admin-key': adminPin } },
      'Gagal memuat daftar FAQ'
    );
    return json.data || [];
  },

  async createAdminFaq(
    adminPin: string,
    payload: { question: string; keywords?: string; answer: string; category?: string; isActive?: boolean }
  ): Promise<AssistantFaqItem> {
    const json = await apiRequest<{ success: boolean; data: AssistantFaqItem }>(
      '/api/admin/faqs',
      {
        method: 'POST',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal menambahkan FAQ'
    );
    return json.data;
  },

  async updateAdminFaq(
    adminPin: string,
    id: string,
    payload: { question?: string; keywords?: string; answer?: string; category?: string; isActive?: boolean }
  ): Promise<AssistantFaqItem> {
    const json = await apiRequest<{ success: boolean; data: AssistantFaqItem }>(
      `/api/admin/faqs/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        headers: { 'x-admin-key': adminPin },
        body: JSON.stringify(payload),
      },
      'Gagal memperbarui FAQ'
    );
    return json.data;
  },

  async deleteAdminFaq(adminPin: string, id: string): Promise<{ success: boolean; message?: string }> {
    return apiRequest(
      `/api/admin/faqs/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: { 'x-admin-key': adminPin },
      },
      'Gagal menghapus FAQ'
    );
  },
};
