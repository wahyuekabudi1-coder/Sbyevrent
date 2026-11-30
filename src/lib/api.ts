import {
  ArtoPayLinkResponse,
  AvailabilitySummary,
  PaymentDetails,
  RentalPricingItem,
  SystemSettings,
} from '../types';

const BOOKING_TOKEN_PREFIX = 'sjt_booking_token_';

export function saveBookingAccessToken(bookingNumber: string, token?: string) {
  if (!bookingNumber || !token) return;
  try {
    sessionStorage.setItem(`${BOOKING_TOKEN_PREFIX}${bookingNumber}`, token);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function getBookingAccessToken(bookingNumber: string): string {
  if (!bookingNumber) return '';
  try {
    return sessionStorage.getItem(`${BOOKING_TOKEN_PREFIX}${bookingNumber}`) || '';
  } catch {
    return '';
  }
}

export const api = {
  async getSettings(): Promise<SystemSettings> {
    const res = await fetch('/api/settings');
    const json = await res.json();
    return json.data;
  },

  async getPricing(): Promise<RentalPricingItem[]> {
    const res = await fetch('/api/pricing');
    const json = await res.json();
    return json.data;
  },

  async getAvailability(city: string, date: string): Promise<AvailabilitySummary> {
    const res = await fetch(
      `/api/availability?city=${encodeURIComponent(city)}&date=${encodeURIComponent(date)}`
    );
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.message || 'Gagal memeriksa ketersediaan armada');
    }
    return json;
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
    const res = await fetch('/api/bookings/rental', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.message || 'Gagal membuat booking rental');
    }
    if (json.data?.bookingNumber && json.data?.bookingAccessToken) {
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
    const res = await fetch('/api/bookings/taxi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.message || 'Gagal membuat booking taksi listrik');
    }
    if (json.data?.bookingNumber && json.data?.bookingAccessToken) {
      saveBookingAccessToken(json.data.bookingNumber, json.data.bookingAccessToken);
    }
    return json.data;
  },

  async getPaymentDetails(bookingNumber: string): Promise<PaymentDetails> {
    const res = await fetch(`/api/payment/${encodeURIComponent(bookingNumber)}`);
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.message || 'Gagal memuat info pembayaran');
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

    const res = await fetch(`/api/payments/${encodeURIComponent(bookingNumber)}/create-link`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        regenerate: Boolean(options?.regenerate),
        customerPhone: options?.customerPhone,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      const err: any = new Error(json.message || 'Gagal membuat link pembayaran ArtoPay');
      err.status = res.status;
      err.code = json.code;
      throw err;
    }
    return json.data;
  },

  async getPaymentStatus(bookingNumber: string) {
    const res = await fetch(`/api/payments/${encodeURIComponent(bookingNumber)}/status`);
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.message || 'Gagal memeriksa status pembayaran');
    }
    return json.data;
  },

  async trackBooking(bookingNumber: string) {
    const res = await fetch(`/api/bookings/track/${encodeURIComponent(bookingNumber)}`);
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.message || 'Nomor booking tidak ditemukan');
    }
    return json.booking;
  },

  // Admin APIs
  async getAdminOverview(adminPin: string) {
    const res = await fetch('/api/admin/overview', {
      headers: { 'x-admin-key': adminPin },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message || 'Akses ditolak');
    return json.stats;
  },

  async getAdminVehicles(adminPin: string) {
    const res = await fetch('/api/admin/vehicles', {
      headers: { 'x-admin-key': adminPin },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json.data;
  },

  async addAdminVehicle(adminPin: string, data: any) {
    const res = await fetch('/api/admin/vehicles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': adminPin },
      body: JSON.stringify(data),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  },

  async updateAdminVehicle(adminPin: string, id: string, data: any) {
    const res = await fetch(`/api/admin/vehicles/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': adminPin },
      body: JSON.stringify(data),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  },

  async deleteAdminVehicle(adminPin: string, id: string) {
    const res = await fetch(`/api/admin/vehicles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'x-admin-key': adminPin },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  },

  async getAdminDrivers(adminPin: string) {
    const res = await fetch('/api/admin/drivers', {
      headers: { 'x-admin-key': adminPin },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json.data;
  },

  async addAdminDriver(adminPin: string, data: any) {
    const res = await fetch('/api/admin/drivers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': adminPin },
      body: JSON.stringify(data),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  },

  async updateAdminDriver(adminPin: string, id: string, data: any) {
    const res = await fetch(`/api/admin/drivers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': adminPin },
      body: JSON.stringify(data),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  },

  async getAdminCalendar(adminPin: string, date: string) {
    const res = await fetch(`/api/admin/calendar?date=${encodeURIComponent(date)}`, {
      headers: { 'x-admin-key': adminPin },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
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
    const res = await fetch(`/api/admin/bookings?${query}`, {
      headers: { 'x-admin-key': adminPin },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json.data;
  },

  async updateAdminBooking(adminPin: string, id: string, data: any) {
    const res = await fetch(`/api/admin/bookings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': adminPin },
      body: JSON.stringify(data),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  },

  async cancelAdminBooking(adminPin: string, id: string, reason?: string) {
    const res = await fetch(`/api/admin/bookings/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': adminPin },
      body: JSON.stringify({ reason }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  },

  async getAdminDispatches(adminPin: string, date?: string) {
    const url = date
      ? `/api/admin/driver-dispatch?date=${encodeURIComponent(date)}`
      : '/api/admin/driver-dispatch';
    const res = await fetch(url, {
      headers: { 'x-admin-key': adminPin },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json.data;
  },

  async updatePricing(
    adminPin: string,
    id: string,
    price: number,
    overtimeRate?: number,
    extraKmRate?: number
  ) {
    const res = await fetch('/api/admin/pricing/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': adminPin },
      body: JSON.stringify({ id, price, overtimeRate, extraKmRate }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  },

  async updateSetting(adminPin: string, key: string, value: string) {
    const res = await fetch('/api/admin/settings/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': adminPin },
      body: JSON.stringify({ key, value }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  },

  async getAdminReports(adminPin: string) {
    const res = await fetch('/api/admin/reports', {
      headers: { 'x-admin-key': adminPin },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  },

  // Driver Portal APIs
  async driverLogin(phone: string, pin: string) {
    const res = await fetch('/api/driver/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, pin }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json.driver;
  },

  async getDriverTrips(driverId: string) {
    const res = await fetch(`/api/driver/${encodeURIComponent(driverId)}/trips`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json.data;
  },

  async confirmDriverReady(bookingId: string, driverId: string, status: 'ready' | 'unable') {
    const res = await fetch('/api/driver/confirm-ready', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingId, driverId, status }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message);
    return json;
  },

  // Customer Reviews & Admin Moderation APIs
  async getPublishedReviews() {
    const res = await fetch('/api/reviews');
    const json = await res.json();
    if (!res.ok) throw new Error(json.message || 'Gagal memuat ulasan');
    return json.data;
  },

  async submitReview(payload: {
    customerName: string;
    location: string;
    rating: number;
    comment: string;
  }) {
    const res = await fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message || 'Gagal mengirim ulasan');
    return json;
  },

  async getAdminReviews(adminPin: string) {
    const res = await fetch('/api/admin/reviews', {
      headers: { 'x-admin-key': adminPin },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message || 'Gagal memuat daftar ulasan');
    return json.data;
  },

  async publishAdminReview(
    adminPin: string,
    id: string,
    status: 'published' | 'pending' = 'published'
  ) {
    const res = await fetch(`/api/admin/reviews/${encodeURIComponent(id)}/publish`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': adminPin },
      body: JSON.stringify({ status }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message || 'Gagal memperbarui status ulasan');
    return json;
  },

  async deleteAdminReview(adminPin: string, id: string) {
    const res = await fetch(`/api/admin/reviews/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'x-admin-key': adminPin },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.message || 'Gagal menghapus ulasan');
    return json;
  },
};
