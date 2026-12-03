import express, { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import {
  DatabaseConfigurationError,
  dbAdapter,
  dbTransaction,
  ensureDatabaseReady,
  getDatabaseDiagnostics,
  getDatabaseMode,
  getSchemaVersion,
  isPersistentDatabase,
  requirePersistentStorage,
  sanitizeDbErrorMessage,
} from './db.ts';
import {
  ArtoPayError,
  SafePaymentUrlDiagnostic,
  buildPaymentResultReturnUrl,
  cancelArtoPayPaymentLink,
  createArtoPayPaymentLink,
  getArtoPayPaymentLinkDetail,
  getArtoPayStatusSummary,
  isSafeArtoPayUrl,
  verifyArtoPayWebhookSignature,
} from './artopay.ts';
import { createRateLimiter } from './rateLimit.ts';
import { generateInvoicePdfBuffer, ServerInvoiceData } from './invoicePdf.ts';
import { createTravelRouter } from './travelRoutes.ts';
import { createAssistantRouter } from './assistantRoutes.ts';

export const apiRouter = express.Router();

// Ensure DB schema & migrations are always initialized before handling any API request.
// GET /health handles its own probe so fail-closed diagnostics are always observable cleanly.
apiRouter.use(async (req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'GET' && req.path === '/health') {
    return next();
  }
  try {
    await ensureDatabaseReady();
    next();
  } catch (err: any) {
    if (err instanceof DatabaseConfigurationError) {
      console.error('[DB Fail-Closed]:', err.code);
      return res.status(err.status).json({
        success: false,
        code: err.code,
        message: err.message,
      });
    }
    console.error('[DB Init Error]:', sanitizeDbErrorMessage(err));
    return res.status(503).json({
      success: false,
      code: 'DB_INIT_FAILED',
      message: 'Gagal menginisialisasi koneksi database.',
    });
  }
});

// Rate limiters for sensitive endpoints
const bookingLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 30,
  keyPrefix: 'booking',
  message: 'Terlalu banyak percobaan pemesanan. Silakan tunggu beberapa menit.',
});

const paymentLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 60,
  keyPrefix: 'payment',
  message: 'Terlalu banyak permintaan pembayaran. Silakan coba lagi sebentar.',
});

const webhookLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 180,
  keyPrefix: 'webhook',
  message: 'Webhook rate limit exceeded.',
});

const adminLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 120,
  keyPrefix: 'admin',
  message: 'Terlalu banyak permintaan admin. Silakan tunggu sebentar.',
});

// Helper: Format tanggal lokal YYYY-MM-DD (WIB UTC+7)
function getLocalDateString(offsetDays = 0): string {
  const wibNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  wibNow.setUTCDate(wibNow.getUTCDate() + offsetDays);
  return wibNow.toISOString().split('T')[0];
}

// Helper: Normalize Indonesian phone number for comparison
function normalizePhone(phone: string): string {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (digits.startsWith('62')) return '0' + digits.slice(2);
  if (digits.startsWith('8')) return '0' + digits;
  return digits;
}

// Helper: Read consistent payment lock timeout (minutes) across Rental & Taxi
async function getPaymentTimeoutMinutes(): Promise<number> {
  const row = await dbAdapter.get<{ value: string }>(
    `SELECT value FROM system_settings WHERE key = 'lock_timeout_minutes'`
  );
  const parsed = Number(row?.value);
  if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 1440) {
    return Math.round(parsed);
  }
  return 15;
}

// Helper: Consistent backend expiry enforcement (NEVER cancels paid bookings or writes on ephemeral DB!)
export async function cleanExpiredBookings(): Promise<number> {
  if (!isPersistentDatabase()) {
    return 0;
  }
  const now = new Date().toISOString();
  const result = await dbAdapter.run(
    `UPDATE bookings
     SET payment_status = 'expired',
         booking_status = 'cancelled',
         updated_at = ?
     WHERE payment_status = 'pending'
       AND COALESCE(payment_expires_at, expires_at) IS NOT NULL
       AND COALESCE(payment_expires_at, expires_at) < ?`,
    [now, now]
  );
  return result.changes;
}

// Helper: Timing-safe string comparison
function safeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Helper: Server-side authoritative Taxi fare calculation (never trusts frontend price)
const TAXI_BASE_FARE = 15000;
const TAXI_RATE_PER_KM = 7000;
const TAXI_MIN_FARE = 35000;

function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (v: number) => (v * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  // Multiply road factor ~1.25 for urban routes
  return Math.round(R * c * 1.25 * 10) / 10;
}

function calculateAuthoritativeTaxiFare(distanceKm: number): { distanceKm: number; totalAmount: number } {
  const cleanDist = Math.max(1, Math.min(500, Math.round(distanceKm * 10) / 10));
  const rawFare = Math.round((TAXI_BASE_FARE + cleanDist * TAXI_RATE_PER_KM) / 1000) * 1000;
  return {
    distanceKm: cleanDist,
    totalAmount: Math.max(TAXI_MIN_FARE, rawFare),
  };
}

// Helper: Format ArtoPay payment method string cleanly
function formatWebhookPaymentMethod(data: any): string {
  const method = String(data?.paymentMethod || data?.paymentMethodSlug || '').trim();
  const bank = String(data?.bank || data?.bankCode || '').trim();
  if (method && bank && !method.toLowerCase().includes(bank.toLowerCase())) {
    return `${method} (${bank})`;
  }
  return method || bank || 'ArtoPay';
}

// Helper: Deterministic 1-to-1 unique invoice number per booking (prevents duplicate invoices)
function buildInvoiceNumber(bookingNumber: string): string {
  const clean = String(bookingNumber || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  return `INV-${clean}`;
}

// Helper: Extract safe HTTP(S) origin from request headers (never trusts malformed hosts)
function getSafeRequestOrigin(req: Request): string | undefined {
  const protoRaw = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const hostRaw = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (!hostRaw || /[\s/@\\]/.test(hostRaw)) return undefined;
  const proto = protoRaw === 'http' ? 'http' : 'https';
  try {
    const parsed = new URL(`${proto}://${hostRaw}`);
    return parsed.origin;
  } catch {
    return undefined;
  }
}

// Helper: Look up a booking by booking_number, payment_reference (incl. retry -A2), payment_link_id, or id
async function findBookingByPaymentIdentifier(rawIdentifier: string): Promise<any | undefined> {
  const raw = String(rawIdentifier || '').trim();
  if (!raw) return undefined;
  const upper = raw.toUpperCase();
  const baseUpper = upper.replace(/-A\d+$/, '');

  return dbAdapter.get<any>(
    `SELECT b.*,
            v.model as vehicle_model_name,
            v.plate_number as real_plate_number,
            COALESCE(v.driver_name, d.name) as resolved_driver_name,
            p.price as official_price,
            tb.origin_name as trv_origin_name,
            tb.province_name as trv_province_name,
            tb.city_name as trv_city_name,
            tb.city_office_name as trv_city_office_name,
            tb.trip_type as trv_trip_type,
            tb.return_date as trv_return_date,
            tb.return_time as trv_return_time,
            tb.passenger_count as trv_passenger_count,
            tb.outbound_distance_km as trv_outbound_distance_km,
            tb.outbound_duration_min as trv_outbound_duration_min,
            tb.return_distance_km as trv_return_distance_km,
            tb.return_duration_min as trv_return_duration_min,
            tb.total_distance_km as trv_total_distance_km,
            tb.total_duration_min as trv_total_duration_min,
            tb.base_fare as trv_base_fare,
            tb.distance_fare as trv_distance_fare,
            tb.one_way_total as trv_one_way_total,
            tb.round_trip_total as trv_round_trip_total
     FROM bookings b
     LEFT JOIN vehicles v ON b.assigned_vehicle_id = v.id
     LEFT JOIN drivers d ON b.assigned_driver_id = d.id
     LEFT JOIN rental_pricing p ON (p.vehicle_model = b.vehicle_model AND p.city = b.city AND p.duration_hours = b.duration_hours)
     LEFT JOIN travel_bookings tb ON tb.booking_id = b.id
     WHERE b.booking_number = ?
        OR b.payment_reference = ?
        OR b.booking_number = ?
        OR b.payment_link_id = ?
        OR b.id = ?
     LIMIT 1`,
    [upper, upper, baseUpper, raw, raw]
  );
}

// Helper: Idempotently ensure paid bookings always have invoice_number, invoice_issued_at, and invoice_access_token
// CRITICAL: Never runs on unpaid bookings.
async function ensurePaidInvoiceMetadata(booking: any): Promise<{
  invoiceNumber: string;
  invoiceIssuedAt: string;
  invoiceAccessToken: string;
}> {
  if (!booking || booking.payment_status !== 'paid') {
    throw new Error('INVOICE_NOT_AVAILABLE_UNPAID');
  }

  const invoiceNumber = booking.invoice_number || buildInvoiceNumber(booking.booking_number);
  const invoiceIssuedAt =
    booking.invoice_issued_at || booking.payment_paid_at || booking.paid_at || new Date().toISOString();
  const invoiceAccessToken =
    booking.invoice_access_token || crypto.randomBytes(32).toString('hex');

  if (!booking.invoice_number || !booking.invoice_issued_at || !booking.invoice_access_token) {
    await dbAdapter.run(
      `UPDATE bookings
       SET invoice_number = COALESCE(invoice_number, ?),
           invoice_issued_at = COALESCE(invoice_issued_at, ?),
           invoice_access_token = COALESCE(invoice_access_token, ?),
           updated_at = ?
       WHERE id = ? AND payment_status = 'paid'`,
      [invoiceNumber, invoiceIssuedAt, invoiceAccessToken, new Date().toISOString(), booking.id]
    );

    const refreshed = await dbAdapter.get<{
      invoice_number: string | null;
      invoice_issued_at: string | null;
      invoice_access_token: string | null;
    }>(
      `SELECT invoice_number, invoice_issued_at, invoice_access_token FROM bookings WHERE id = ?`,
      [booking.id]
    );

    return {
      invoiceNumber: refreshed?.invoice_number || invoiceNumber,
      invoiceIssuedAt: refreshed?.invoice_issued_at || invoiceIssuedAt,
      invoiceAccessToken: refreshed?.invoice_access_token || invoiceAccessToken,
    };
  }

  return {
    invoiceNumber,
    invoiceIssuedAt,
    invoiceAccessToken,
  };
}

// Helper: Check if caller holds a valid booking_access_token or invoice_access_token (timing-safe)
function hasValidBookingOwnershipToken(
  booking: { booking_access_token?: string | null; invoice_access_token?: string | null },
  req: Request
): boolean {
  const candidates = [
    String(req.headers['x-invoice-token'] || '').trim(),
    String(req.headers['x-booking-token'] || '').trim(),
    typeof req.query.token === 'string' ? req.query.token.trim() : '',
  ].filter(Boolean);

  if (candidates.length === 0) return false;

  for (const candidate of candidates) {
    if (booking.invoice_access_token && safeStringEqual(candidate, booking.invoice_access_token)) {
      return true;
    }
    if (booking.booking_access_token && safeStringEqual(candidate, booking.booking_access_token)) {
      return true;
    }
  }
  return false;
}

// Helper: Build authoritative server-side invoice payload strictly from DB transaction data
function buildServerInvoiceData(
  booking: any,
  invoiceNumber: string,
  invoiceIssuedAt: string
): ServerInvoiceData {
  const totalAmount = Number(booking.total_amount) || 0;
  const travelDetails =
    booking.service_type === 'travel' && (booking.trv_city_name || booking.city)
      ? {
          originName: booking.trv_origin_name || booking.pickup_address || '-',
          provinceName: booking.trv_province_name || '-',
          cityName: booking.trv_city_name || booking.city || '-',
          cityOfficeName: booking.trv_city_office_name || '-',
          tripType: booking.trv_trip_type || 'one_way',
          returnDate: booking.trv_trip_type === 'round_trip' ? booking.trv_return_date || null : null,
          returnTime: booking.trv_trip_type === 'round_trip' ? booking.trv_return_time || null : null,
          passengerCount: Number(booking.trv_passenger_count || booking.passenger_count || 1),
          outboundDistanceKm: Number(booking.trv_outbound_distance_km || 0),
          outboundDurationMin: Number(booking.trv_outbound_duration_min || 0),
          returnDistanceKm: Number(booking.trv_return_distance_km || 0),
          returnDurationMin: Number(booking.trv_return_duration_min || 0),
          totalDistanceKm: Number(booking.trv_total_distance_km || booking.distance_km || 0),
          totalDurationMin: Number(booking.trv_total_duration_min || 0),
          baseFare: Number(booking.trv_base_fare || 0),
          distanceFare: Number(booking.trv_distance_fare || 0),
          oneWayTotal: Number(booking.trv_one_way_total || totalAmount),
          roundTripTotal: Number(booking.trv_round_trip_total || totalAmount),
        }
      : null;

  return {
    invoiceNumber,
    invoiceIssuedAt,
    bookingNumber: String(booking.booking_number),
    serviceType: booking.service_type || 'rental',
    city: booking.city || 'Surabaya',
    bookingDate: booking.booking_date || '-',
    bookingTime: booking.booking_time || '08:00',
    vehicleModel: booking.vehicle_model || booking.vehicle_model_name || 'VinFast VF e34',
    plateNumber: booking.real_plate_number || null,
    driverName: booking.resolved_driver_name || null,
    durationHours: booking.duration_hours ? Number(booking.duration_hours) : null,
    kmLimit: booking.km_limit ? Number(booking.km_limit) : null,
    distanceKm: booking.distance_km ? Number(booking.distance_km) : null,
    pickupAddress: booking.pickup_address || '-',
    dropoffAddress: booking.dropoff_address || null,
    passengerCount: booking.passenger_count ? Number(booking.passenger_count) : null,
    customerName: booking.customer_name || '-',
    customerPhone: booking.customer_phone || '-',
    customerEmail: booking.customer_email || null,
    totalAmount,
    paidAmount: totalAmount,
    paymentStatus: 'PAID',
    paymentMethod: booking.payment_method || 'ArtoPay Digital Payment',
    paymentProvider: booking.payment_provider || 'artopay',
    providerTransactionId: booking.provider_transaction_id || booking.transaction_ref || null,
    paymentReference: booking.payment_reference || booking.booking_number,
    paidAt: booking.payment_paid_at || booking.paid_at || invoiceIssuedAt,
    travelDetails,
  };
}

// -------------------------------------------------------------
// 0. HEALTH & GATEWAY STATUS (NO SECRETS EXPOSED)
// -------------------------------------------------------------
apiRouter.get('/health', async (_req: Request, res: Response) => {
  let diag = getDatabaseDiagnostics();
  let databaseConnected = false;
  let connectionError: string | null = null;

  if (!diag.failClosedTriggered) {
    try {
      await ensureDatabaseReady();
      const probe = await dbAdapter.get<{ ok: number }>(`SELECT 1 AS ok`);
      databaseConnected = Number(probe?.ok) === 1;
      diag = getDatabaseDiagnostics();
    } catch (err: any) {
      databaseConnected = false;
      connectionError =
        err instanceof DatabaseConfigurationError
          ? err.message
          : sanitizeDbErrorMessage(err);
    }
  } else {
    connectionError = diag.configErrorMessage;
  }

  const handlerHeader = String(res.getHeader('X-SJT-API-Handler') || 'express');
  const runtimeVersion = process.env.VERCEL
    ? process.env.VERCEL_ENV || 'production'
    : process.env.NODE_ENV || 'development';

  const isHealthy = databaseConnected && !diag.failClosedTriggered;
  const healthStatus = !isHealthy
    ? 'error'
    : diag.persistent
    ? 'ok'
    : 'degraded';

  res.status(isHealthy ? 200 : 503).json({
    status: healthStatus,
    handler: handlerHeader,
    version: runtimeVersion,
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development',
    databaseMode: diag.mode,
    persistentDatabase: diag.persistent,
    productionVerifiedPersistent: diag.productionVerifiedPersistent,
    databaseConnected,
    schemaVersion: getSchemaVersion(),
    databaseDiagnostics: {
      isVercel: diag.isVercel,
      isVercelProduction: diag.isVercelProduction,
      isServerless: diag.isServerless,
      tursoUrlConfigured: diag.tursoUrlConfigured,
      tursoUrlSource: diag.tursoUrlSource,
      tursoUrlProtocolValid: diag.tursoUrlProtocolValid,
      tursoAuthTokenConfigured: diag.tursoAuthTokenConfigured,
      tursoAuthTokenSource: diag.tursoAuthTokenSource,
      tursoConfigValid: diag.tursoConfigValid,
      failClosedTriggered: diag.failClosedTriggered,
      configErrorCode: diag.configErrorCode,
      configErrorMessage: diag.configErrorMessage,
      connectionError,
    },
    paymentGateway: {
      provider: 'artopay',
      ...getArtoPayStatusSummary(),
    },
  });
});

// -------------------------------------------------------------
// 1. PUBLIC APIS: PRICING & SETTINGS
// -------------------------------------------------------------

apiRouter.get('/settings', async (_req: Request, res: Response) => {
  try {
    const rows = await dbAdapter.all<{ key: string; value: string }>(
      `SELECT key, value FROM system_settings WHERE key NOT IN ('admin_pin', 'qris_image_url')`
    );
    const settings: Record<string, string> = {};
    for (const r of rows) {
      settings[r.key] = r.value;
    }
    if (!settings.payment_gateway) {
      settings.payment_gateway = 'artopay';
    }
    res.json({ success: true, data: settings });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

apiRouter.get('/pricing', async (_req: Request, res: Response) => {
  try {
    const rows = await dbAdapter.all(
      `SELECT id, vehicle_model, city, duration_hours, km_limit, price, overtime_rate_per_hour, extra_km_rate
       FROM rental_pricing
       WHERE is_active = 1
       ORDER BY vehicle_model, duration_hours ASC`
    );
    res.json({ success: true, data: rows });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// 2. AVAILABILITY ENGINE (H-1 Rule & Dynamic Fleet Count)
// -------------------------------------------------------------

apiRouter.get('/availability', async (req: Request, res: Response) => {
  await cleanExpiredBookings();

  const { city, date } = req.query as { city?: string; date?: string };

  if (!city || !date) {
    return res.status(400).json({ success: false, message: 'Kota dan tanggal wajib ditentukan.' });
  }

  const todayStr = getLocalDateString(0);
  if (date <= todayStr) {
    return res.status(400).json({
      success: false,
      message: 'Pemesanan rental mobil listrik minimal H-1. Tidak dapat memesan untuk hari ini atau tanggal lampau.',
    });
  }

  try {
    const totalVehicles = await dbAdapter.all<{ id: string; model: string; city: string }>(
      `SELECT id, model, city
       FROM vehicles
       WHERE (city = ? OR city IN ('Surabaya', 'Sidoarjo'))
         AND is_active = 1
         AND in_maintenance = 0`,
      [city]
    );

    const bookedRows = await dbAdapter.all<{ assigned_vehicle_id: string }>(
      `SELECT assigned_vehicle_id
       FROM bookings
       WHERE booking_date = ?
         AND service_type = 'rental'
         AND booking_status NOT IN ('cancelled')
         AND payment_status NOT IN ('failed', 'expired', 'cancelled')
         AND assigned_vehicle_id IS NOT NULL`,
      [date]
    );

    const bookedVehicleIds = new Set(bookedRows.map((b) => b.assigned_vehicle_id));

    const summary: Record<string, { total: number; booked: number; available: number }> = {
      'VinFast VF e34': { total: 0, booked: 0, available: 0 },
    };

    for (const v of totalVehicles) {
      if (!summary[v.model]) {
        summary[v.model] = { total: 0, booked: 0, available: 0 };
      }
      summary[v.model].total += 1;
      if (bookedVehicleIds.has(v.id)) {
        summary[v.model].booked += 1;
      } else {
        summary[v.model].available += 1;
      }
    }

    res.json({
      success: true,
      city,
      date,
      inventory: summary,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// 3. BOOKING ENGINE: RENTAL & TAXI (Server-Recalculated Price, ArtoPay Ready)
// -------------------------------------------------------------

apiRouter.post('/bookings/rental', bookingLimiter, requirePersistentStorage, async (req: Request, res: Response) => {
  await cleanExpiredBookings();

  const {
    city,
    date,
    time,
    vehicleModel,
    durationHours,
    customerName,
    customerPhone,
    customerEmail,
    passengerCount,
    pickupAddress,
    dropoffAddress,
    notes,
  } = req.body || {};

  if (!city || !date || !vehicleModel || !durationHours || !customerName || !customerPhone || !pickupAddress) {
    return res.status(400).json({ success: false, message: 'Semua data wajib harus diisi lengkap.' });
  }

  const todayStr = getLocalDateString(0);
  if (date <= todayStr) {
    return res.status(400).json({
      success: false,
      message: 'Booking rental minimal H-1. Tidak dapat memesan hari ini atau tanggal lampau.',
    });
  }

  const phoneClean = String(customerPhone).replace(/[\s-]/g, '');
  if (!/^(\+62|62|08)[0-9]{8,13}$/.test(phoneClean)) {
    return res.status(400).json({ success: false, message: 'Nomor WhatsApp Indonesia tidak valid.' });
  }

  const pCount = Number(passengerCount) || 1;
  if (pCount > 3 || pCount < 1) {
    return res.status(400).json({
      success: false,
      message: 'Kapasitas kendaraan listrik maksimal 3 penumpang untuk kenyamanan prima.',
    });
  }

  // Authoritative server-side price lookup (NEVER trusts frontend price or unique code)
  const pricing = await dbAdapter.get<{ price: number; km_limit: number }>(
    `SELECT price, km_limit
     FROM rental_pricing
     WHERE vehicle_model = ? AND city = ? AND duration_hours = ? AND is_active = 1`,
    [vehicleModel, city, Number(durationHours)]
  );

  if (!pricing) {
    return res.status(400).json({
      success: false,
      message: `Tarif belum dikonfigurasi untuk ${vehicleModel} di ${city} dengan paket ${durationHours} jam.`,
    });
  }

  const lockTimeoutMinutes = await getPaymentTimeoutMinutes();
  const expiresAtDate = new Date(Date.now() + lockTimeoutMinutes * 60 * 1000);
  const expiresAt = expiresAtDate.toISOString();

  try {
    const result = await dbTransaction(async (tx) => {
      // Ensure expired locks are cleared inside transaction
      const nowIso = new Date().toISOString();
      await tx.run(
        `UPDATE bookings
         SET payment_status = 'expired', booking_status = 'cancelled', updated_at = ?
         WHERE payment_status = 'pending'
           AND COALESCE(payment_expires_at, expires_at) IS NOT NULL
           AND COALESCE(payment_expires_at, expires_at) < ?`,
        [nowIso, nowIso]
      );

      const availableVehicle = await tx.get<{ id: string; dedicated_driver_id: string | null; city: string }>(
        `SELECT v.id, v.dedicated_driver_id, v.city
         FROM vehicles v
         WHERE (v.city = ? OR v.city IN ('Surabaya', 'Sidoarjo'))
           AND v.model = ?
           AND v.is_active = 1
           AND v.in_maintenance = 0
           AND v.id NOT IN (
             SELECT b.assigned_vehicle_id
             FROM bookings b
             WHERE b.booking_date = ?
               AND b.service_type = 'rental'
               AND b.assigned_vehicle_id IS NOT NULL
               AND b.booking_status NOT IN ('cancelled')
               AND b.payment_status NOT IN ('failed', 'expired', 'cancelled')
           )
         ORDER BY (CASE WHEN v.city = ? THEN 0 ELSE 1 END) ASC
         LIMIT 1`,
        [city, vehicleModel, date, city]
      );

      if (!availableVehicle) {
        throw new Error(
          'Maaf, seluruh armada pada tanggal dan kota yang Anda pilih sudah terpesan. Silakan pilih tanggal lain.'
        );
      }

      const randomSuffix = crypto.randomInt(1000, 9999);
      const dateCompact = String(date).replace(/-/g, '');
      const bookingNumber = `SJT-${dateCompact}-${randomSuffix}`;
      const bookingId = `BKG-${crypto.randomUUID()}`;
      const bookingAccessToken = crypto.randomBytes(24).toString('hex');

      // Exact official package price — NO unique code added!
      const totalAmount = Number(pricing.price);

      await tx.run(
        `INSERT INTO bookings (
          id, booking_number, service_type, city, booking_date, booking_time,
          vehicle_model, duration_hours, km_limit, assigned_vehicle_id,
          pickup_address, dropoff_address, customer_name, customer_phone, customer_email,
          passenger_count, notes, total_amount, unique_code,
          payment_provider, payment_reference, payment_status,
          booking_status, assigned_driver_id, expires_at, payment_expires_at,
          webhook_status, payment_attempt_count, booking_access_token
        ) VALUES (
          ?, ?, 'rental', ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, 0,
          'artopay', ?, 'pending',
          'pending_payment', ?, ?, ?,
          'waiting', 0, ?
        )`,
        [
          bookingId,
          bookingNumber,
          city,
          date,
          time || '08:00',
          vehicleModel,
          Number(durationHours),
          pricing.km_limit,
          availableVehicle.id,
          String(pickupAddress).trim(),
          String(dropoffAddress || '-').trim(),
          String(customerName).trim(),
          phoneClean,
          customerEmail ? String(customerEmail).trim() : '',
          pCount,
          notes ? String(notes).trim() : '',
          totalAmount,
          bookingNumber,
          availableVehicle.dedicated_driver_id || null,
          expiresAt,
          expiresAt,
          bookingAccessToken,
        ]
      );

      return {
        bookingId,
        bookingNumber,
        serviceType: 'rental',
        basePrice: totalAmount,
        totalAmount,
        amount: totalAmount,
        paymentProvider: 'artopay',
        paymentStatus: 'pending',
        bookingStatus: 'pending_payment',
        expiresAt,
        paymentExpiresAt: expiresAt,
        bookingAccessToken,
      };
    });

    res.status(201).json({
      success: true,
      message: 'Booking rental berhasil dibuat. Silakan lanjutkan pembayaran melalui ArtoPay Payment Link.',
      data: result,
    });
  } catch (error: any) {
    res.status(409).json({ success: false, message: error.message });
  }
});

// Taxi Electric Booking Engine (Unified ArtoPay Payment Link & Consistent Expiry)
apiRouter.post('/bookings/taxi', bookingLimiter, requirePersistentStorage, async (req: Request, res: Response) => {
  await cleanExpiredBookings();

  const {
    city,
    date,
    time,
    customerName,
    customerPhone,
    customerEmail,
    passengerCount,
    pickupAddress,
    dropoffAddress,
    pickupLat,
    pickupLng,
    dropoffLat,
    dropoffLng,
    distanceKm,
    notes,
  } = req.body || {};

  if (!city || !customerName || !customerPhone || !pickupAddress || !dropoffAddress) {
    return res.status(400).json({
      success: false,
      message: 'Kota, nama, WhatsApp, alamat jemput, dan alamat tujuan wajib diisi.',
    });
  }

  const phoneClean = String(customerPhone).replace(/[\s-]/g, '');
  if (!/^(\+62|62|08)[0-9]{8,13}$/.test(phoneClean)) {
    return res.status(400).json({ success: false, message: 'Nomor WhatsApp Indonesia tidak valid.' });
  }

  const pCount = Number(passengerCount) || 1;
  if (pCount > 3 || pCount < 1) {
    return res.status(400).json({ success: false, message: 'Kapasitas taksi listrik maksimal 3 penumpang.' });
  }

  // Server-side distance & authoritative fare calculation (NEVER trusts frontend total)
  let computedDist = Number(distanceKm);
  if (
    Number.isFinite(Number(pickupLat)) &&
    Number.isFinite(Number(pickupLng)) &&
    Number.isFinite(Number(dropoffLat)) &&
    Number.isFinite(Number(dropoffLng))
  ) {
    computedDist = haversineDistanceKm(
      Number(pickupLat),
      Number(pickupLng),
      Number(dropoffLat),
      Number(dropoffLng)
    );
  }
  if (!Number.isFinite(computedDist) || computedDist <= 0) {
    return res.status(400).json({
      success: false,
      message: 'Jarak tempuh atau koordinat penjemputan dan tujuan wajib valid.',
    });
  }

  const fare = calculateAuthoritativeTaxiFare(computedDist);
  const bookingDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getLocalDateString(0);
  const bookingTime = time || '08:00';

  const lockTimeoutMinutes = await getPaymentTimeoutMinutes();
  const expiresAt = new Date(Date.now() + lockTimeoutMinutes * 60 * 1000).toISOString();

  try {
    const result = await dbTransaction(async (tx) => {
      const assignedVehicle = await tx.get<{ id: string; model: string; dedicated_driver_id: string | null }>(
        `SELECT id, model, dedicated_driver_id
         FROM vehicles
         WHERE (city = ? OR city IN ('Surabaya', 'Sidoarjo'))
           AND is_active = 1
           AND in_maintenance = 0
         ORDER BY (CASE WHEN city = ? THEN 0 ELSE 1 END) ASC
         LIMIT 1`,
        [city, city]
      );

      const randomSuffix = crypto.randomInt(1000, 9999);
      const dateCompact = bookingDate.replace(/-/g, '');
      const bookingNumber = `TXI-${dateCompact}-${randomSuffix}`;
      const bookingId = `BKG-${crypto.randomUUID()}`;
      const bookingAccessToken = crypto.randomBytes(24).toString('hex');

      await tx.run(
        `INSERT INTO bookings (
          id, booking_number, service_type, city, booking_date, booking_time,
          vehicle_model, assigned_vehicle_id,
          pickup_address, dropoff_address, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, distance_km,
          customer_name, customer_phone, customer_email, passenger_count, notes,
          total_amount, unique_code, payment_provider, payment_reference, payment_status,
          booking_status, assigned_driver_id, expires_at, payment_expires_at,
          webhook_status, payment_attempt_count, booking_access_token
        ) VALUES (
          ?, ?, 'taxi', ?, ?, ?,
          ?, ?,
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, 0, 'artopay', ?, 'pending',
          'pending_payment', ?, ?, ?,
          'waiting', 0, ?
        )`,
        [
          bookingId,
          bookingNumber,
          city,
          bookingDate,
          bookingTime,
          assignedVehicle?.model || 'VinFast VF e34',
          assignedVehicle?.id || null,
          String(pickupAddress).trim(),
          String(dropoffAddress).trim(),
          Number.isFinite(Number(pickupLat)) ? Number(pickupLat) : null,
          Number.isFinite(Number(pickupLng)) ? Number(pickupLng) : null,
          Number.isFinite(Number(dropoffLat)) ? Number(dropoffLat) : null,
          Number.isFinite(Number(dropoffLng)) ? Number(dropoffLng) : null,
          fare.distanceKm,
          String(customerName).trim(),
          phoneClean,
          customerEmail ? String(customerEmail).trim() : '',
          pCount,
          notes ? String(notes).trim() : '',
          fare.totalAmount,
          bookingNumber,
          assignedVehicle?.dedicated_driver_id || null,
          expiresAt,
          expiresAt,
          bookingAccessToken,
        ]
      );

      return {
        bookingId,
        bookingNumber,
        serviceType: 'taxi',
        distanceKm: fare.distanceKm,
        basePrice: fare.totalAmount,
        totalAmount: fare.totalAmount,
        amount: fare.totalAmount,
        paymentProvider: 'artopay',
        paymentStatus: 'pending',
        bookingStatus: 'pending_payment',
        expiresAt,
        paymentExpiresAt: expiresAt,
        bookingAccessToken,
      };
    });

    res.status(201).json({
      success: true,
      message: 'Booking taksi listrik berhasil dibuat. Silakan selesaikan pembayaran melalui ArtoPay Payment Link.',
      data: result,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// 4. ARTOPAY PAYMENT LINK ENGINE (CHECKOUT, CREATE/REGENERATE, STATUS)
// -------------------------------------------------------------

// Ambil status & data checkout untuk layar pembayaran, Payment Result, & E-Receipt
apiRouter.get('/payment/:bookingNumber', paymentLimiter, async (req: Request, res: Response) => {
  await cleanExpiredBookings();
  const rawIdentifier = String(req.params.bookingNumber || '').trim();

  try {
    const booking = await findBookingByPaymentIdentifier(rawIdentifier);

    if (!booking) {
      return res.status(404).json({
        success: false,
        code: getDatabaseMode() === 'ephemeral-tmp-sqlite' ? 'EPHEMERAL_DB_BOOKING_NOT_FOUND' : 'BOOKING_NOT_FOUND',
        message:
          getDatabaseMode() === 'ephemeral-tmp-sqlite'
            ? 'Nomor pesanan tidak ditemukan pada instance serverless sementara. Pastikan TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN sudah dikonfigurasi di Vercel.'
            : 'Nomor pesanan tidak ditemukan.',
      });
    }

    const effectiveExpiresAt = booking.payment_expires_at || booking.expires_at;
    let secondsLeft = 0;
    if (effectiveExpiresAt && booking.payment_status === 'pending') {
      const exp = new Date(effectiveExpiresAt).getTime();
      secondsLeft = Math.max(0, Math.floor((exp - Date.now()) / 1000));
    }

    const isLegacyManual = booking.payment_provider === 'manual_qris';
    const isVerifiedPaid = booking.payment_status === 'paid';
    const isExpired =
      booking.payment_status === 'expired' ||
      (booking.payment_status === 'pending' && Boolean(effectiveExpiresAt) && secondsLeft <= 0);
    const isFailed = booking.payment_status === 'failed';

    let invoiceMeta: { invoiceNumber: string; invoiceIssuedAt: string; invoiceAccessToken: string } | null = null;
    if (isVerifiedPaid) {
      invoiceMeta = await ensurePaidInvoiceMetadata(booking);
    }

    const callerOwnsBooking = hasValidBookingOwnershipToken(
      {
        booking_access_token: booking.booking_access_token,
        invoice_access_token: invoiceMeta?.invoiceAccessToken || booking.invoice_access_token,
      },
      req
    );

    const gatewaySummary = getArtoPayStatusSummary();
    const activePaymentEnv =
      gatewaySummary.env === 'production' || gatewaySummary.env === 'sandbox'
        ? gatewaySummary.env
        : undefined;

    // Only expose safe ArtoPay payment URL matching active mode (sandbox vs production)
    const safePaymentUrl =
      booking.payment_url && isSafeArtoPayUrl(booking.payment_url, activePaymentEnv)
        ? booking.payment_url
        : null;

    // Can regenerate payment link if failed or expired (and schedule is still valid)
    const todayStr = getLocalDateString(0);
    const scheduleStillValid =
      booking.service_type === 'taxi'
        ? true
        : booking.service_type === 'travel'
        ? Boolean(booking.booking_date && booking.booking_date >= todayStr)
        : Boolean(booking.booking_date && booking.booking_date > todayStr);
    const canRegenerateLink =
      !isVerifiedPaid && !isLegacyManual && (isExpired || isFailed) && scheduleStillValid;

    const travelDetails =
      booking.service_type === 'travel' && (booking.trv_city_name || booking.city)
        ? {
            originName: booking.trv_origin_name || booking.pickup_address,
            provinceName: booking.trv_province_name || '',
            cityName: booking.trv_city_name || booking.city,
            cityOfficeName: booking.trv_city_office_name || '',
            tripType: booking.trv_trip_type || 'one_way',
            returnDate: booking.trv_trip_type === 'round_trip' ? booking.trv_return_date || null : null,
            returnTime: booking.trv_trip_type === 'round_trip' ? booking.trv_return_time || null : null,
            passengerCount: Number(booking.trv_passenger_count || booking.passenger_count || 1),
            outboundDistanceKm: Number(booking.trv_outbound_distance_km || 0),
            outboundDurationMin: Number(booking.trv_outbound_duration_min || 0),
            returnDistanceKm: Number(booking.trv_return_distance_km || 0),
            returnDurationMin: Number(booking.trv_return_duration_min || 0),
            totalDistanceKm: Number(booking.trv_total_distance_km || booking.distance_km || 0),
            totalDurationMin: Number(booking.trv_total_duration_min || 0),
            baseFare: Number(booking.trv_base_fare || 0),
            distanceFare: Number(booking.trv_distance_fare || 0),
            oneWayTotal: Number(booking.trv_one_way_total || 0),
            roundTripTotal: Number(booking.trv_round_trip_total || 0),
          }
        : null;

    res.json({
      success: true,
      booking: {
        bookingNumber: booking.booking_number,
        serviceType: booking.service_type,
        city: booking.city,
        bookingDate: booking.booking_date,
        bookingTime: booking.booking_time,
        vehicleModel: booking.vehicle_model || booking.vehicle_model_name || 'VinFast VF e34',
        plateNumber: isVerifiedPaid ? booking.real_plate_number || null : null,
        driverName: isVerifiedPaid ? booking.resolved_driver_name || null : null,
        durationHours: booking.duration_hours,
        kmLimit: booking.km_limit,
        pickupAddress: booking.pickup_address,
        dropoffAddress: booking.dropoff_address,
        distanceKm: booking.distance_km,
        passengerCount: booking.passenger_count,
        customerName: booking.customer_name,
        customerPhone: booking.customer_phone,
        totalAmount: booking.total_amount,
        basePrice: isLegacyManual
          ? booking.total_amount - (booking.unique_code || 0)
          : booking.total_amount,
        uniqueCode: isLegacyManual ? booking.unique_code || 0 : 0,
        paymentProvider: booking.payment_provider || 'artopay',
        paymentLinkId: booking.payment_link_id || null,
        paymentUrl: booking.payment_status === 'pending' && !isExpired ? safePaymentUrl : null,
        paymentReference: booking.payment_reference || booking.booking_number,
        paymentMethod: booking.payment_method || null,
        providerTransactionId: booking.provider_transaction_id || booking.transaction_ref || null,
        paidAt: booking.payment_paid_at || booking.paid_at || null,
        paymentPaidAt: booking.payment_paid_at || booking.paid_at || null,
        invoiceNumber: isVerifiedPaid ? invoiceMeta?.invoiceNumber || null : null,
        invoiceIssuedAt: isVerifiedPaid ? invoiceMeta?.invoiceIssuedAt || null : null,
        hasInvoiceAccess: isVerifiedPaid && callerOwnsBooking,
        invoiceAccessToken: isVerifiedPaid && callerOwnsBooking ? invoiceMeta?.invoiceAccessToken || null : null,
        paymentStatus: isExpired && booking.payment_status === 'pending' ? 'expired' : booking.payment_status,
        bookingStatus: booking.booking_status,
        webhookStatus: booking.webhook_status || 'waiting',
        expiresAt: effectiveExpiresAt || null,
        paymentExpiresAt: effectiveExpiresAt || null,
        secondsLeft,
        isExpired,
        isFailed,
        isVerifiedPaid,
        receiptEligible: isVerifiedPaid,
        canRegenerateLink,
        gatewayConfigured: gatewaySummary.ready,
        paymentEnv: activePaymentEnv,
        travelDetails,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Buat atau ambil ArtoPay Payment Link resmi (mendukung regenerasi jika failed/expired tanpa duplikasi booking)
apiRouter.post('/payments/:bookingNumber/create-link', paymentLimiter, requirePersistentStorage, async (req: Request, res: Response) => {
  await cleanExpiredBookings();
  const bookingNumber = String(req.params.bookingNumber || '').trim().toUpperCase();
  const headerToken = (req.headers['x-booking-token'] as string) || req.body?.bookingAccessToken || '';
  const verifyPhone = (req.body?.customerPhone as string) || '';
  const forceRegenerate = Boolean(req.body?.regenerate);
  const dbMode = getDatabaseMode();

  console.info(
    `[PaymentFlow] Stage 1: create-link request received (booking=${bookingNumber || 'EMPTY'}, regenerate=${forceRegenerate}, hasToken=${Boolean(headerToken)}, hasPhone=${Boolean(verifyPhone)}, dbMode=${dbMode})`
  );

  if (!bookingNumber) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_BOOKING_NUMBER',
      message: 'Nomor booking tidak valid.',
    });
  }

  try {
    const existing = await dbAdapter.get<any>(
      `SELECT * FROM bookings WHERE booking_number = ?`,
      [bookingNumber]
    );

    if (!existing) {
      const isEphemeral = dbMode === 'ephemeral-tmp-sqlite';
      console.warn(
        `[PaymentFlow] Stage 2: Booking not found (booking=${bookingNumber}, dbMode=${dbMode}, persistent=${isPersistentDatabase()})`
      );
      return res.status(404).json({
        success: false,
        code: isEphemeral ? 'EPHEMERAL_DB_BOOKING_NOT_FOUND' : 'BOOKING_NOT_FOUND',
        message: isEphemeral
          ? 'Nomor booking tidak ditemukan karena server serverless masih memakai SQLite sementara (/tmp). Konfigurasikan TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN pada Vercel agar data booking tersimpan permanen.'
          : 'Nomor booking tidak ditemukan.',
      });
    }

    console.info(
      `[PaymentFlow] Stage 2: Booking found (booking=${existing.booking_number}, service=${existing.service_type}, paymentStatus=${existing.payment_status}, total=${existing.total_amount})`
    );

    // Ownership verification: require either valid booking_access_token OR matching customer_phone
    if (existing.booking_access_token) {
      const tokenMatches = Boolean(headerToken && safeStringEqual(headerToken, existing.booking_access_token));
      const phoneMatches = Boolean(
        verifyPhone && normalizePhone(verifyPhone) === normalizePhone(existing.customer_phone)
      );

      if (!tokenMatches && !phoneMatches) {
        console.warn(
          `[PaymentFlow] Stage 3: Ownership verification failed (booking=${existing.booking_number}, hasToken=${Boolean(headerToken)}, hasPhone=${Boolean(verifyPhone)})`
        );
        return res.status(401).json({
          success: false,
          code: 'BOOKING_OWNERSHIP_REQUIRED',
          message: 'Verifikasi kepemilikan pesanan diperlukan. Pastikan nomor WhatsApp pemesan sesuai.',
        });
      }
    }

    // Never create a new Payment Link for an already paid booking!
    if (existing.payment_status === 'paid') {
      console.info(`[PaymentFlow] Stage 4: Rejected because booking already paid (booking=${existing.booking_number})`);
      return res.status(400).json({
        success: false,
        code: 'BOOKING_ALREADY_PAID',
        message: 'Pesanan ini sudah lunas dan terverifikasi. Tidak perlu membuat link pembayaran baru.',
      });
    }

    // If an active, unexpired ArtoPay Payment Link already exists for the CURRENT mode (sandbox vs production)
    // and regenerate is not forced, reuse it safely (never reuse a sandbox link in production or vice versa)
    const gatewaySummary = getArtoPayStatusSummary();
    const activeEnv =
      gatewaySummary.env === 'production' || gatewaySummary.env === 'sandbox'
        ? gatewaySummary.env
        : undefined;
    const currentExpStr = existing.payment_expires_at || existing.expires_at;
    const isStillUnexpired =
      currentExpStr && new Date(currentExpStr).getTime() > Date.now() + 30_000;

    const requestOrigin = getSafeRequestOrigin(req);
    const returnUrl = buildPaymentResultReturnUrl(existing.booking_number, requestOrigin);

    if (
      !forceRegenerate &&
      gatewaySummary.ready &&
      activeEnv &&
      existing.payment_status === 'pending' &&
      existing.payment_url &&
      isSafeArtoPayUrl(existing.payment_url, activeEnv) &&
      isStillUnexpired
    ) {
      console.info(
        `[PaymentFlow] Stage 5: Reusing active ArtoPay link (env=${activeEnv}, booking=${existing.booking_number}, linkId=${existing.payment_link_id || '-'})`
      );
      return res.json({
        success: true,
        reused: true,
        data: {
          bookingNumber: existing.booking_number,
          paymentLinkId: existing.payment_link_id,
          paymentUrl: existing.payment_url,
          checkoutUrl: existing.payment_url,
          returnUrl,
          referenceCode: existing.payment_reference || existing.booking_number,
          expiresAt: currentExpStr,
          totalAmount: Number(existing.total_amount),
          paymentEnv: activeEnv,
        },
      });
    }

    // Validate schedule & re-lock vehicle atomically if booking was expired/failed/cancelled
    const timeoutMinutes = await getPaymentTimeoutMinutes();
    const newExpiresAtDate = new Date(Date.now() + timeoutMinutes * 60 * 1000);
    const newExpiresAtIso = newExpiresAtDate.toISOString();
    const nextAttempt = Number(existing.payment_attempt_count || 0) + 1;
    const nextReferenceCode =
      nextAttempt === 1 ? existing.booking_number : `${existing.booking_number}-A${nextAttempt}`;

    // Validate H-1 rule for rental regeneration & >= today for travel regeneration
    if (existing.service_type === 'rental') {
      const todayStr = getLocalDateString(0);
      if (!existing.booking_date || existing.booking_date <= todayStr) {
        return res.status(400).json({
          success: false,
          code: 'SCHEDULE_PASSED',
          message: 'Jadwal pemesanan rental sudah melewati batas H-1. Silakan buat pemesanan untuk tanggal baru.',
        });
      }
    } else if (existing.service_type === 'travel') {
      const todayStr = getLocalDateString(0);
      if (!existing.booking_date || existing.booking_date < todayStr) {
        return res.status(400).json({
          success: false,
          code: 'SCHEDULE_PASSED',
          message: 'Tanggal keberangkatan Travel sudah lewat. Silakan buat pemesanan baru.',
        });
      }
    }

    // Re-check vehicle availability if booking had released its lock (expired/failed/cancelled)
    let lockedVehicleId = existing.assigned_vehicle_id;
    let lockedDriverId = existing.assigned_driver_id;

    if (
      existing.service_type === 'rental' &&
      (existing.payment_status !== 'pending' || existing.booking_status === 'cancelled')
    ) {
      const relocked = await dbTransaction(async (tx) => {
        // Check if original vehicle or another same-model vehicle is available
        const candidate = await tx.get<{ id: string; dedicated_driver_id: string | null }>(
          `SELECT v.id, v.dedicated_driver_id
           FROM vehicles v
           WHERE (v.city = ? OR v.city IN ('Surabaya', 'Sidoarjo'))
             AND v.model = ?
             AND v.is_active = 1
             AND v.in_maintenance = 0
             AND v.id NOT IN (
               SELECT b.assigned_vehicle_id
               FROM bookings b
               WHERE b.booking_date = ?
                 AND b.service_type = 'rental'
                 AND b.id <> ?
                 AND b.assigned_vehicle_id IS NOT NULL
                 AND b.booking_status NOT IN ('cancelled')
                 AND b.payment_status NOT IN ('failed', 'expired', 'cancelled')
             )
           ORDER BY (CASE WHEN v.id = ? THEN 0 WHEN v.city = ? THEN 1 ELSE 2 END) ASC
           LIMIT 1`,
          [
            existing.city,
            existing.vehicle_model || 'VinFast VF e34',
            existing.booking_date,
            existing.id,
            existing.assigned_vehicle_id || '',
            existing.city,
          ]
        );

        if (!candidate) {
          throw new Error(
            'Slot armada pada tanggal tersebut sudah diambil pelanggan lain setelah pembayaran kedaluwarsa. Silakan buat pemesanan baru di tanggal lain.'
          );
        }

        await tx.run(
          `UPDATE bookings
           SET assigned_vehicle_id = ?,
               assigned_driver_id = COALESCE(?, assigned_driver_id),
               payment_status = 'pending',
               booking_status = 'pending_payment',
               expires_at = ?,
               payment_expires_at = ?,
               updated_at = ?
           WHERE id = ? AND payment_status <> 'paid'`,
          [
            candidate.id,
            candidate.dedicated_driver_id,
            newExpiresAtIso,
            newExpiresAtIso,
            new Date().toISOString(),
            existing.id,
          ]
        );

        return candidate;
      });

      lockedVehicleId = relocked.id;
      lockedDriverId = relocked.dedicated_driver_id || lockedDriverId;
    }

    // Cancel old unpaid payment link in ArtoPay if regenerating
    if (existing.payment_link_id && forceRegenerate) {
      await cancelArtoPayPaymentLink(existing.payment_link_id);
    }

    // Build clear payment description
    const travelTripDesc = existing.trv_trip_type === 'round_trip' ? 'Pulang-Pergi (PP)' : 'Sekali Jalan';
    const description =
      existing.service_type === 'travel'
        ? `Travel EV ${travelTripDesc} Surabaya -> ${existing.city} (${existing.passenger_count || 1} Penumpang, ${existing.booking_date}) - ${existing.booking_number}`
        : existing.service_type === 'taxi'
        ? `Taksi Listrik ${existing.city} (${existing.distance_km || '-'} km) - ${existing.booking_number}`
        : `Rental ${existing.vehicle_model || 'VinFast VF e34'} ${existing.duration_hours || 3} Jam (${existing.city}, ${existing.booking_date}) - ${existing.booking_number}`;

    console.info(
      `[PaymentFlow] Stage 6: Calling ArtoPay API (booking=${existing.booking_number}, ref=${nextReferenceCode}, attempt=${nextAttempt}, total=${existing.total_amount})`
    );

    // Create official ArtoPay Payment Link using server-stored total_amount (NEVER client price)
    const linkResult = await createArtoPayPaymentLink({
      referenceCode: nextReferenceCode,
      total: Number(existing.total_amount),
      description,
      customerName: existing.customer_name,
      customerPhone: existing.customer_phone,
      customerEmail: existing.customer_email || '',
      customerId: `CUST-${normalizePhone(existing.customer_phone)}`,
      expiresAt: newExpiresAtDate,
    });

    const nowIso = new Date().toISOString();
    await dbAdapter.run(
      `UPDATE bookings
       SET payment_provider = 'artopay',
           payment_link_id = ?,
           payment_url = ?,
           payment_reference = ?,
           payment_status = 'pending',
           booking_status = 'pending_payment',
           expires_at = ?,
           payment_expires_at = ?,
           payment_attempt_count = ?,
           webhook_status = 'waiting',
           updated_at = ?
       WHERE id = ? AND payment_status <> 'paid'`,
      [
        linkResult.paymentLinkId,
        linkResult.paymentUrl,
        linkResult.referenceCode,
        linkResult.expiresAtIso,
        linkResult.expiresAtIso,
        nextAttempt,
        nowIso,
        existing.id,
      ]
    );

    await dbAdapter.run(
      `INSERT INTO audit_logs (id, actor, action, details) VALUES (?, ?, ?, ?)`,
      [
        `LOG-${crypto.randomUUID()}`,
        'ArtoPay Engine',
        'PAYMENT_LINK_CREATED',
        `Payment Link ${linkResult.paymentLinkId} (Ref: ${linkResult.referenceCode}) dibuat untuk booking ${existing.booking_number} nominal Rp${Number(existing.total_amount).toLocaleString('id-ID')} (Unit: ${lockedVehicleId || '-'})`,
      ]
    );

    console.info(
      `[PaymentFlow] Stage 7: Payment link saved & responding JSON (booking=${existing.booking_number}, linkId=${linkResult.paymentLinkId})`
    );

    res.json({
      success: true,
      reused: false,
      data: {
        bookingNumber: existing.booking_number,
        paymentLinkId: linkResult.paymentLinkId,
        paymentUrl: linkResult.paymentUrl,
        checkoutUrl: linkResult.paymentUrl,
        returnUrl,
        referenceCode: linkResult.referenceCode,
        expiresAt: linkResult.expiresAtIso,
        totalAmount: Number(existing.total_amount),
        paymentEnv: linkResult.paymentEnv,
      },
    });
  } catch (error: any) {
    if (error instanceof ArtoPayError) {
      const providerStatus =
        typeof error.details === 'object' &&
        error.details !== null &&
        'providerHttpStatus' in error.details &&
        typeof (error.details as { providerHttpStatus?: unknown }).providerHttpStatus === 'number'
          ? (error.details as { providerHttpStatus: number }).providerHttpStatus
          : undefined;

      const isUrlDiagnosticError =
        error.code === 'PAYMENT_URL_MISSING' ||
        error.code === 'PAYMENT_URL_INVALID' ||
        error.code === 'PAYMENT_URL_PROTOCOL_REJECTED' ||
        error.code === 'PAYMENT_URL_HOST_REJECTED' ||
        error.code === 'ARTOPAY_RESPONSE_INVALID';

      if (isUrlDiagnosticError && error.details && typeof error.details === 'object') {
        const rawDiag = error.details as Partial<SafePaymentUrlDiagnostic>;
        // Strictly whitelist safe diagnostic fields ONLY (NEVER secret key, token, query, or full URL)
        const safeDiagRecord = {
          bookingNumber,
          code: error.code,
          urlFieldName: typeof rawDiag.urlFieldName === 'string' ? rawDiag.urlFieldName : null,
          hostname: typeof rawDiag.hostname === 'string' ? rawDiag.hostname : null,
          protocol: typeof rawDiag.protocol === 'string' ? rawDiag.protocol : null,
          reason: typeof rawDiag.reason === 'string' ? rawDiag.reason : error.message,
          providerHttpStatus: providerStatus ?? null,
        };

        try {
          await dbAdapter.run(
            `INSERT INTO audit_logs (id, actor, action, details) VALUES (?, ?, ?, ?)`,
            [
              `LOG-${crypto.randomUUID()}`,
              'ArtoPay Validator',
              'PAYMENT_URL_VALIDATION_FAILED',
              JSON.stringify(safeDiagRecord),
            ]
          );
        } catch (auditErr: any) {
          console.error(
            `[PaymentFlow] Failed to write safe URL validation audit log: ${auditErr?.message || 'Unknown error'}`
          );
        }

        console.error(
          `[PaymentFlow] Stage 6 FAILED (${error.code}): booking=${bookingNumber} httpStatus=${error.httpStatus} providerHttpStatus=${providerStatus ?? 'N/A'} urlField=${safeDiagRecord.urlFieldName ?? 'none'} protocol=${safeDiagRecord.protocol ?? 'none'} hostname=${safeDiagRecord.hostname ?? 'none'} reason=${safeDiagRecord.reason}`
        );
      } else {
        console.error(
          `[PaymentFlow] Stage 6 FAILED (ArtoPayError): booking=${bookingNumber} code=${error.code} httpStatus=${error.httpStatus} providerHttpStatus=${providerStatus ?? 'N/A'}`
        );
      }

      return res.status(error.httpStatus).json({
        success: false,
        code: error.code,
        message: error.message,
        ...(providerStatus ? { providerStatus } : {}),
      });
    }
    console.error(
      `[PaymentFlow] FAILED (Unhandled): booking=${bookingNumber} message=${error?.message || 'Unknown error'}`
    );
    res.status(409).json({
      success: false,
      code: 'PAYMENT_LINK_ERROR',
      message: error.message || 'Gagal membuat link pembayaran ArtoPay.',
    });
  }
});

// Authoritative server-side status check & reconciliation against ArtoPay API (GET /v1.0/payment-link/{id}).
// NEVER trusts client URL parameters; only marks PAID if webhook confirmed OR direct ArtoPay server-to-server
// response confirms status=PAID with matching paymentLinkId, referenceCode, currency=IDR, and exact totalAmount.
apiRouter.get('/payments/:bookingNumber/status', paymentLimiter, async (req: Request, res: Response) => {
  await cleanExpiredBookings();
  const rawIdentifier = String(req.params.bookingNumber || '').trim();

  try {
    const booking = await findBookingByPaymentIdentifier(rawIdentifier);

    if (!booking) {
      return res.status(404).json({
        success: false,
        code: 'BOOKING_NOT_FOUND',
        message: 'Booking tidak ditemukan.',
      });
    }

    let providerStatus: string | null = null;
    if (booking.payment_status === 'pending' && booking.payment_link_id && getArtoPayStatusSummary().ready) {
      try {
        const detail = await getArtoPayPaymentLinkDetail(booking.payment_link_id);
        providerStatus = detail.status;
        const nowIso = new Date().toISOString();

        if (detail.status === 'PAID') {
          // Strict server-to-server reconciliation checks before accepting PAID
          const idMatches =
            !detail.paymentLinkId || detail.paymentLinkId === booking.payment_link_id;
          const refRaw = String(detail.referenceCode || '').trim().toUpperCase();
          const refBase = refRaw.replace(/-A\d+$/, '');
          const expectedRef = String(booking.payment_reference || booking.booking_number).trim().toUpperCase();
          const expectedBookingNum = String(booking.booking_number).trim().toUpperCase();
          const refMatches =
            Boolean(refRaw) && (refRaw === expectedRef || refRaw === expectedBookingNum || refBase === expectedBookingNum);
          const currencyMatches = (detail.currency || 'IDR').toUpperCase() === 'IDR';
          const amountMatches =
            typeof detail.totalAmount === 'number' &&
            Number.isFinite(detail.totalAmount) &&
            Math.round(detail.totalAmount) === Math.round(Number(booking.total_amount));

          if (idMatches && refMatches && currencyMatches && amountMatches) {
            if (!isPersistentDatabase()) {
              return res.status(503).json({
                success: false,
                code: 'PERSISTENT_DATABASE_REQUIRED',
                message:
                  'Status pembayaran tidak dapat disimpan karena server masih menggunakan database sementara (/tmp).',
              });
            }
            const paidAtFinal = detail.paidAt || nowIso;
            const paymentMethodFinal = detail.paidWith || 'ArtoPay Digital Payment';
            const txIdFinal = detail.paymentIntentId || detail.paymentLinkId || booking.payment_link_id;
            const invoiceNumberFinal = booking.invoice_number || buildInvoiceNumber(booking.booking_number);
            const invoiceIssuedAtFinal = booking.invoice_issued_at || paidAtFinal;
            const invoiceAccessTokenFinal =
              booking.invoice_access_token || crypto.randomBytes(32).toString('hex');

            await dbTransaction(async (tx) => {
              const current = await tx.get<any>(`SELECT * FROM bookings WHERE id = ?`, [booking.id]);
              if (!current || current.payment_status === 'paid') return;

              await tx.run(
                `UPDATE bookings
                 SET payment_status = 'paid',
                     booking_status = 'confirmed',
                     payment_method = COALESCE(?, payment_method),
                     provider_transaction_id = COALESCE(?, provider_transaction_id),
                     transaction_ref = COALESCE(?, transaction_ref),
                     payment_paid_at = COALESCE(?, payment_paid_at),
                     paid_at = COALESCE(?, paid_at),
                     invoice_number = COALESCE(invoice_number, ?),
                     invoice_issued_at = COALESCE(invoice_issued_at, ?),
                     invoice_access_token = COALESCE(invoice_access_token, ?),
                     webhook_status = CASE WHEN webhook_status = 'processed' THEN 'processed' ELSE 'verified_api_sync' END,
                     updated_at = ?
                 WHERE id = ? AND payment_status <> 'paid'`,
                [
                  paymentMethodFinal,
                  txIdFinal,
                  txIdFinal,
                  paidAtFinal,
                  paidAtFinal,
                  invoiceNumberFinal,
                  invoiceIssuedAtFinal,
                  invoiceAccessTokenFinal,
                  nowIso,
                  current.id,
                ]
              );

              await tx.run(
                `INSERT INTO audit_logs (id, actor, action, details) VALUES (?, ?, ?, ?)`,
                [
                  `LOG-${crypto.randomUUID()}`,
                  'ArtoPay Status Sync',
                  'ARTOPAY_PAYMENT_VERIFIED_SYNC',
                  `Booking ${current.booking_number} diverifikasi PAID via ArtoPay GET /v1.0/payment-link/${booking.payment_link_id} -> Invoice=${invoiceNumberFinal}, Method=${paymentMethodFinal}, Amount=Rp${Math.round(Number(booking.total_amount)).toLocaleString('id-ID')}`,
                ]
              );
            });

            booking.payment_status = 'paid';
            booking.booking_status = 'confirmed';
            booking.payment_method = booking.payment_method || paymentMethodFinal;
            booking.provider_transaction_id = booking.provider_transaction_id || txIdFinal;
            booking.payment_paid_at = booking.payment_paid_at || paidAtFinal;
            booking.paid_at = booking.paid_at || paidAtFinal;
            booking.invoice_number = booking.invoice_number || invoiceNumberFinal;
            booking.invoice_issued_at = booking.invoice_issued_at || invoiceIssuedAtFinal;
            booking.invoice_access_token = booking.invoice_access_token || invoiceAccessTokenFinal;
            if (booking.webhook_status !== 'processed') {
              booking.webhook_status = 'verified_api_sync';
            }
          } else {
            console.warn(
              `[PaymentStatusSync] Ignored PAID mismatch for booking=${booking.booking_number}: idMatches=${idMatches}, refMatches=${refMatches}, currencyMatches=${currencyMatches}, amountMatches=${amountMatches}`
            );
          }
        } else if (detail.status === 'CANCELLED') {
          await dbAdapter.run(
            `UPDATE bookings
             SET payment_status = 'cancelled',
                 booking_status = 'cancelled',
                 updated_at = ?
             WHERE id = ? AND payment_status = 'pending'`,
            [nowIso, booking.id]
          );
          booking.payment_status = 'cancelled';
          booking.booking_status = 'cancelled';
        } else if (detail.status === 'EXPIRED') {
          await dbAdapter.run(
            `UPDATE bookings
             SET payment_status = 'expired',
                 booking_status = 'cancelled',
                 updated_at = ?
             WHERE id = ? AND payment_status = 'pending'`,
            [nowIso, booking.id]
          );
          booking.payment_status = 'expired';
          booking.booking_status = 'cancelled';
        } else if (detail.status === 'FAILED') {
          await dbAdapter.run(
            `UPDATE bookings
             SET payment_status = 'failed',
                 booking_status = 'pending_payment',
                 updated_at = ?
             WHERE id = ? AND payment_status = 'pending'`,
            [nowIso, booking.id]
          );
          booking.payment_status = 'failed';
          booking.booking_status = 'pending_payment';
        }
      } catch {
        // Non-fatal network notice during status poll; booking keeps current DB state
      }
    }

    let invoiceNumber: string | null = null;
    let invoiceIssuedAt: string | null = null;
    if (booking.payment_status === 'paid') {
      const meta = await ensurePaidInvoiceMetadata(booking);
      invoiceNumber = meta.invoiceNumber;
      invoiceIssuedAt = meta.invoiceIssuedAt;
    }

    res.json({
      success: true,
      data: {
        bookingNumber: booking.booking_number,
        paymentStatus: booking.payment_status,
        bookingStatus: booking.booking_status,
        providerTransactionId: booking.provider_transaction_id || booking.transaction_ref || null,
        paymentMethod: booking.payment_method || null,
        paidAt: booking.payment_paid_at || booking.paid_at || null,
        invoiceNumber,
        invoiceIssuedAt,
        expiresAt: booking.payment_expires_at || booking.expires_at || null,
        webhookStatus: booking.webhook_status || 'waiting',
        totalAmount: booking.total_amount,
        providerLinkStatus: providerStatus,
        receiptEligible: booking.payment_status === 'paid',
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// 5. ARTOPAY WEBHOOK CALLBACK ENDPOINT (HMAC-SHA256 VERIFIED)
// -------------------------------------------------------------

apiRouter.post('/webhooks/artopay', webhookLimiter, requirePersistentStorage, async (req: Request, res: Response) => {
  const nowIso = new Date().toISOString();
  const signatureHeader = (req.headers['x-signature'] as string) || '';
  const callbackIdHeader = ((req.headers['x-callback-id'] as string) || '').trim();
  const timestampHeader = ((req.headers['x-timestamp'] as string) || '').trim();

  // Extract raw unmodified bytes for strict HMAC-SHA256 verification
  let rawBody: Buffer;
  if (Buffer.isBuffer(req.body)) {
    rawBody = req.body;
  } else if (Buffer.isBuffer((req as any).rawBody)) {
    rawBody = (req as any).rawBody;
  } else if (typeof req.body === 'string') {
    rawBody = Buffer.from(req.body, 'utf8');
  } else {
    rawBody = Buffer.alloc(0);
  }

  const rawPayloadText = rawBody.toString('utf8');
  const headersSummary = JSON.stringify({
    'x-callback-id': callbackIdHeader || null,
    'x-timestamp': timestampHeader || null,
    'has-signature': Boolean(signatureHeader),
    'content-type': req.headers['content-type'] || null,
  });

  // 1. Verify HMAC-SHA256 signature on raw body BEFORE parsing JSON
  const isSignatureValid = verifyArtoPayWebhookSignature(rawBody, signatureHeader);
  if (!isSignatureValid) {
    await dbAdapter.run(
      `INSERT INTO payment_callbacks (
        id, callback_id, provider, signature_valid, processing_status, raw_payload, headers_summary, received_at
      ) VALUES (?, ?, 'artopay', 0, 'invalid_signature', ?, ?, ?)`,
      [
        `CB-${crypto.randomUUID()}`,
        callbackIdHeader ? `INVALID-${callbackIdHeader}-${Date.now()}` : null,
        rawPayloadText.slice(0, 8000),
        headersSummary,
        nowIso,
      ]
    );

    await dbAdapter.run(
      `INSERT INTO audit_logs (id, actor, action, details) VALUES (?, ?, ?, ?)`,
      [
        `LOG-${crypto.randomUUID()}`,
        'ArtoPay Webhook',
        'WEBHOOK_INVALID_SIGNATURE',
        `Callback ditolak (401): X-Signature tidak valid. X-Callback-Id=${callbackIdHeader || '-'}`,
      ]
    );

    return res.status(401).json({
      success: false,
      message: 'Unauthorized: invalid X-Signature.',
    });
  }

  // 2. Parse verified raw JSON payload
  let payload: any;
  try {
    payload = JSON.parse(rawPayloadText);
  } catch {
    return res.status(400).json({ success: false, message: 'Invalid JSON payload.' });
  }

  const data = payload?.data || payload || {};
  const transactionId = String(data.transactionId || data.transaction_id || '').trim();
  const referenceCode = String(data.referenceCode || data.reference_code || '').trim();
  const orderId = String(data.orderId || data.partnerReferenceNo || '').trim();
  const rawStatus = String(data.status || '').trim().toUpperCase();
  const currency = String(data.currency || 'IDR').trim().toUpperCase();
  const parsedAmount = Number(data.amount);
  const paidAtFromProvider = data.paidAt ? String(data.paidAt) : null;
  const formattedMethod = formatWebhookPaymentMethod(data);

  // Deduplication key: X-Callback-Id (primary per ArtoPay spec)
  const effectiveCallbackId =
    callbackIdHeader ||
    (transactionId && rawStatus ? `TX-${transactionId}-${rawStatus}` : null);

  // 3. Idempotency Check #1: Check if X-Callback-Id was already received & processed
  if (effectiveCallbackId) {
    const duplicateCb = await dbAdapter.get<{ id: string; processing_status: string; booking_number: string | null }>(
      `SELECT id, processing_status, booking_number FROM payment_callbacks WHERE callback_id = ?`,
      [effectiveCallbackId]
    );

    if (duplicateCb) {
      return res.status(200).json({
        success: true,
        duplicate: true,
        message: 'Callback sudah pernah diproses sebelumnya (idempotent).',
        bookingNumber: duplicateCb.booking_number,
      });
    }
  }

  // 4. Match booking by referenceCode, orderId, or partnerReferenceNo
  const lookupKeys = [referenceCode, orderId].filter(Boolean);
  let booking: any = undefined;

  for (const key of lookupKeys) {
    booking = await dbAdapter.get<any>(
      `SELECT * FROM bookings WHERE payment_reference = ? OR booking_number = ? LIMIT 1`,
      [key, key]
    );
    if (booking) break;

    // Also handle retry references like SJT-20261201-1234-A2 -> base SJT-20261201-1234
    const baseKey = key.replace(/-A\d+$/, '');
    if (baseKey !== key) {
      booking = await dbAdapter.get<any>(
        `SELECT * FROM bookings WHERE booking_number = ? LIMIT 1`,
        [baseKey]
      );
      if (booking) break;
    }
  }

  if (!booking) {
    await dbAdapter.run(
      `INSERT INTO payment_callbacks (
        id, callback_id, provider, reference_code, provider_transaction_id, event_status,
        amount, currency, signature_valid, processing_status, raw_payload, headers_summary, received_at, processed_at
      ) VALUES (?, ?, 'artopay', ?, ?, ?, ?, ?, 1, 'booking_not_found', ?, ?, ?, ?)`,
      [
        `CB-${crypto.randomUUID()}`,
        effectiveCallbackId,
        referenceCode || orderId || null,
        transactionId || null,
        rawStatus || null,
        Number.isFinite(parsedAmount) ? Math.round(parsedAmount) : null,
        currency,
        rawPayloadText.slice(0, 16000),
        headersSummary,
        nowIso,
        nowIso,
      ]
    );

    return res.status(404).json({
      success: false,
      message: 'Booking dengan referenceCode terkait tidak ditemukan.',
    });
  }

  // 5. Strict currency & amount validation (NEVER confirm payment if nominal mismatches!)
  const expectedAmount = Number(booking.total_amount);
  const amountMatches =
    Number.isFinite(parsedAmount) && Math.round(parsedAmount) === Math.round(expectedAmount);
  const currencyMatches = currency === 'IDR';

  if (!currencyMatches || !amountMatches) {
    await dbTransaction(async (tx) => {
      await tx.run(
        `INSERT INTO payment_callbacks (
          id, callback_id, provider, reference_code, provider_transaction_id, booking_number,
          event_status, amount, currency, signature_valid, processing_status, raw_payload, headers_summary, received_at, processed_at
        ) VALUES (?, ?, 'artopay', ?, ?, ?, ?, ?, ?, 1, 'amount_mismatch', ?, ?, ?, ?)`,
        [
          `CB-${crypto.randomUUID()}`,
          effectiveCallbackId,
          referenceCode || orderId || null,
          transactionId || null,
          booking.booking_number,
          rawStatus || null,
          Number.isFinite(parsedAmount) ? Math.round(parsedAmount) : null,
          currency,
          rawPayloadText.slice(0, 16000),
          headersSummary,
          nowIso,
          nowIso,
        ]
      );

      await tx.run(
        `UPDATE bookings
         SET webhook_status = 'amount_mismatch',
             webhook_received_at = ?,
             updated_at = ?
         WHERE id = ? AND payment_status <> 'paid'`,
        [nowIso, nowIso, booking.id]
      );

      await tx.run(
        `INSERT INTO audit_logs (id, actor, action, details) VALUES (?, ?, ?, ?)`,
        [
          `LOG-${crypto.randomUUID()}`,
          'ArtoPay Webhook',
          'WEBHOOK_AMOUNT_MISMATCH',
          `Nominal/mata uang tidak cocok untuk ${booking.booking_number}: diterima ${currency} ${parsedAmount}, seharusnya IDR ${expectedAmount}. Pembayaran DITOLAK.`,
        ]
      );
    });

    return res.status(400).json({
      success: false,
      message: 'Nominal atau mata uang callback tidak sesuai dengan total tagihan pesanan.',
    });
  }

  // 6. Atomic Conditional Status Transition + Idempotency Layer #2
  try {
    const outcome = await dbTransaction(async (tx) => {
      const current = await tx.get<any>(`SELECT * FROM bookings WHERE id = ?`, [booking.id]);
      if (!current) {
        return { status: 'booking_not_found' as const };
      }

      // Never downgrade an already paid booking!
      if (current.payment_status === 'paid') {
        await tx.run(
          `INSERT OR IGNORE INTO payment_callbacks (
            id, callback_id, provider, reference_code, provider_transaction_id, booking_number,
            event_status, amount, currency, signature_valid, processing_status, raw_payload, headers_summary, received_at, processed_at
          ) VALUES (?, ?, 'artopay', ?, ?, ?, ?, ?, ?, 1, 'ignored_already_paid', ?, ?, ?, ?)`,
          [
            `CB-${crypto.randomUUID()}`,
            effectiveCallbackId,
            referenceCode || orderId || null,
            transactionId || null,
            current.booking_number,
            rawStatus,
            Math.round(parsedAmount),
            currency,
            rawPayloadText.slice(0, 16000),
            headersSummary,
            nowIso,
            nowIso,
          ]
        );
        return { status: 'already_paid' as const, bookingNumber: current.booking_number };
      }

      let nextPaymentStatus: string | null = null;
      let nextBookingStatus: string | null = null;
      let auditAction = 'WEBHOOK_RECEIVED';

      if (rawStatus === 'SUCCESS' || rawStatus === 'PAID' || rawStatus === 'SETTLED') {
        nextPaymentStatus = 'paid';
        nextBookingStatus = 'confirmed';
        auditAction = 'ARTOPAY_PAYMENT_SUCCESS';
      } else if (rawStatus === 'FAILED' || rawStatus === 'DENY' || rawStatus === 'FAILURE') {
        nextPaymentStatus = 'failed';
        nextBookingStatus = 'pending_payment';
        auditAction = 'ARTOPAY_PAYMENT_FAILED';
      } else if (rawStatus === 'CANCELLED' || rawStatus === 'CANCELED') {
        nextPaymentStatus = 'cancelled';
        nextBookingStatus = 'cancelled';
        auditAction = 'ARTOPAY_PAYMENT_CANCELLED';
      } else if (rawStatus === 'EXPIRED') {
        nextPaymentStatus = 'expired';
        nextBookingStatus = 'cancelled';
        auditAction = 'ARTOPAY_PAYMENT_EXPIRED';
      } else if (rawStatus === 'PENDING') {
        nextPaymentStatus = 'pending';
        nextBookingStatus = 'pending_payment';
        auditAction = 'ARTOPAY_PAYMENT_PENDING';
      }

      const paidAtFinal = nextPaymentStatus === 'paid' ? paidAtFromProvider || nowIso : null;
      const invoiceNumberFinal =
        nextPaymentStatus === 'paid'
          ? current.invoice_number || buildInvoiceNumber(current.booking_number)
          : null;
      const invoiceIssuedAtFinal =
        nextPaymentStatus === 'paid' ? current.invoice_issued_at || paidAtFinal || nowIso : null;
      const invoiceAccessTokenFinal =
        nextPaymentStatus === 'paid'
          ? current.invoice_access_token || crypto.randomBytes(32).toString('hex')
          : null;

      if (nextPaymentStatus) {
        await tx.run(
          `UPDATE bookings
           SET payment_status = ?,
               booking_status = COALESCE(?, booking_status),
               payment_method = COALESCE(?, payment_method),
               provider_transaction_id = COALESCE(?, provider_transaction_id),
               transaction_ref = COALESCE(?, transaction_ref),
               payment_paid_at = COALESCE(?, payment_paid_at),
               paid_at = COALESCE(?, paid_at),
               invoice_number = COALESCE(invoice_number, ?),
               invoice_issued_at = COALESCE(invoice_issued_at, ?),
               invoice_access_token = COALESCE(invoice_access_token, ?),
               payment_callback_data = ?,
               webhook_status = 'processed',
               webhook_received_at = ?,
               updated_at = ?
           WHERE id = ? AND payment_status <> 'paid'`,
          [
            nextPaymentStatus,
            nextBookingStatus,
            formattedMethod,
            transactionId || null,
            transactionId || null,
            paidAtFinal,
            paidAtFinal,
            invoiceNumberFinal,
            invoiceIssuedAtFinal,
            invoiceAccessTokenFinal,
            rawPayloadText.slice(0, 16000),
            nowIso,
            nowIso,
            current.id,
          ]
        );
      }

      await tx.run(
        `INSERT INTO payment_callbacks (
          id, callback_id, provider, reference_code, provider_transaction_id, booking_number,
          event_status, amount, currency, signature_valid, processing_status, raw_payload, headers_summary, received_at, processed_at
        ) VALUES (?, ?, 'artopay', ?, ?, ?, ?, ?, ?, 1, 'processed', ?, ?, ?, ?)`,
        [
          `CB-${crypto.randomUUID()}`,
          effectiveCallbackId,
          referenceCode || orderId || null,
          transactionId || null,
          current.booking_number,
          rawStatus,
          Math.round(parsedAmount),
          currency,
          rawPayloadText.slice(0, 16000),
          headersSummary,
          nowIso,
          nowIso,
        ]
      );

      await tx.run(
        `INSERT INTO audit_logs (id, actor, action, details) VALUES (?, ?, ?, ?)`,
        [
          `LOG-${crypto.randomUUID()}`,
          'ArtoPay Webhook',
          auditAction,
          `Booking ${current.booking_number} status ArtoPay=${rawStatus} -> payment_status=${nextPaymentStatus || current.payment_status}${invoiceNumberFinal ? `, Invoice=${invoiceNumberFinal}` : ''}, TxID=${transactionId || '-'}, Method=${formattedMethod}, Amount=Rp${Math.round(parsedAmount).toLocaleString('id-ID')}`,
        ]
      );

      return {
        status: 'processed' as const,
        bookingNumber: current.booking_number,
        paymentStatus: nextPaymentStatus || current.payment_status,
        bookingStatus: nextBookingStatus || current.booking_status,
        ...(invoiceNumberFinal ? { invoiceNumber: invoiceNumberFinal } : {}),
      };
    });

    return res.status(200).json({
      success: true,
      ...outcome,
    });
  } catch (error: any) {
    console.error('[ArtoPay Webhook Error]:', error);
    return res.status(500).json({ success: false, message: 'Gagal memproses callback ArtoPay.' });
  }
});

// -------------------------------------------------------------
// 5B. SERVER-SIDE PDF INVOICE ENGINE (PAID-ONLY & OWNERSHIP VERIFIED)
// -------------------------------------------------------------

// Verifikasi kepemilikan booking via nomor WhatsApp pemesan untuk membuka akses unduh invoice pada perangkat baru
apiRouter.post('/invoices/:bookingNumber/verify-access', paymentLimiter, async (req: Request, res: Response) => {
  const rawIdentifier = String(req.params.bookingNumber || '').trim();
  const customerPhone = String(req.body?.customerPhone || '').trim();

  if (!rawIdentifier || !customerPhone) {
    return res.status(400).json({
      success: false,
      code: 'PHONE_REQUIRED',
      message: 'Nomor booking dan nomor WhatsApp pemesan wajib diisi.',
    });
  }

  try {
    const booking = await findBookingByPaymentIdentifier(rawIdentifier);
    if (!booking) {
      return res.status(404).json({
        success: false,
        code: 'BOOKING_NOT_FOUND',
        message: 'Nomor pesanan tidak ditemukan.',
      });
    }

    if (booking.payment_status !== 'paid') {
      return res.status(409).json({
        success: false,
        code: 'INVOICE_NOT_AVAILABLE_UNPAID',
        message: 'Invoice resmi hanya tersedia setelah pembayaran terverifikasi PAID melalui ArtoPay.',
      });
    }

    const inputPhoneNorm = normalizePhone(customerPhone);
    const storedPhoneNorm = normalizePhone(booking.customer_phone || '');

    if (!inputPhoneNorm || !storedPhoneNorm || !safeStringEqual(inputPhoneNorm, storedPhoneNorm)) {
      return res.status(401).json({
        success: false,
        code: 'INVOICE_ACCESS_DENIED',
        message: 'Nomor WhatsApp tidak sesuai dengan data pemesan untuk pesanan ini.',
      });
    }

    const invoiceMeta = await ensurePaidInvoiceMetadata(booking);

    return res.json({
      success: true,
      data: {
        bookingNumber: booking.booking_number,
        invoiceNumber: invoiceMeta.invoiceNumber,
        invoiceIssuedAt: invoiceMeta.invoiceIssuedAt,
        invoiceAccessToken: invoiceMeta.invoiceAccessToken,
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Gagal memverifikasi akses invoice.' });
  }
});

// Unduh Invoice PDF resmi pelanggan (strictly server-generated from DB, PAID-only, ownership token required)
apiRouter.get('/invoices/:bookingNumber/pdf', paymentLimiter, async (req: Request, res: Response) => {
  await cleanExpiredBookings();
  const rawIdentifier = String(req.params.bookingNumber || '').trim();

  try {
    const booking = await findBookingByPaymentIdentifier(rawIdentifier);
    if (!booking) {
      return res.status(404).json({
        success: false,
        code: 'BOOKING_NOT_FOUND',
        message: 'Pesanan tidak ditemukan.',
      });
    }

    // Strict server-side enforcement: NEVER issue a PAID invoice unless backend DB confirms payment_status === 'paid'
    if (booking.payment_status !== 'paid') {
      return res.status(409).json({
        success: false,
        code: 'INVOICE_NOT_AVAILABLE_UNPAID',
        message: 'Invoice PDF belum dapat diterbitkan karena pembayaran belum berstatus PAID.',
      });
    }

    const invoiceMeta = await ensurePaidInvoiceMetadata(booking);

    // Strict ownership enforcement: caller MUST present valid invoice_access_token or booking_access_token
    const isAuthorized = hasValidBookingOwnershipToken(
      {
        booking_access_token: booking.booking_access_token,
        invoice_access_token: invoiceMeta.invoiceAccessToken,
      },
      req
    );

    if (!isAuthorized) {
      return res.status(401).json({
        success: false,
        code: 'INVOICE_ACCESS_REQUIRED',
        message: 'Akses ditolak. Verifikasi kepemilikan pesanan diperlukan untuk mengunduh invoice ini.',
      });
    }

    const invoiceData = buildServerInvoiceData(
      booking,
      invoiceMeta.invoiceNumber,
      invoiceMeta.invoiceIssuedAt
    );
    const pdfBuffer = await generateInvoicePdfBuffer(invoiceData);
    const safeFilename = `Invoice-${invoiceMeta.invoiceNumber.replace(/[^A-Z0-9-]/gi, '')}.pdf`;
    const disposition = req.query.view === '1' ? 'inline' : 'attachment';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeFilename}"`);
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Invoice-Number', invoiceMeta.invoiceNumber);
    return res.status(200).send(pdfBuffer);
  } catch (error: any) {
    console.error('[Invoice PDF Error]:', error?.message || error);
    return res.status(500).json({
      success: false,
      code: 'INVOICE_GENERATION_FAILED',
      message: 'Gagal membuat dokumen Invoice PDF di server.',
    });
  }
});

// Deprecated legacy manual payment endpoints — blocked to prevent payment bypass
apiRouter.post('/payment/process', (_req: Request, res: Response) => {
  return res.status(410).json({
    success: false,
    message: 'Pembayaran QRIS statis dan verifikasi manual sudah dinonaktifkan. Gunakan ArtoPay Payment Link.',
  });
});

apiRouter.post('/payment/upload-proof', (_req: Request, res: Response) => {
  return res.status(410).json({
    success: false,
    message: 'Unggah bukti transfer manual sudah dinonaktifkan. Pembayaran diverifikasi otomatis melalui ArtoPay.',
  });
});

apiRouter.post('/settings/upload-qris', (_req: Request, res: Response) => {
  return res.status(410).json({
    success: false,
    message: 'Pengaturan QRIS statis sudah dinonaktifkan dan diganti dengan ArtoPay Payment Link.',
  });
});

// -------------------------------------------------------------
// 6. CUSTOMER TRACKING (Driver & Plate Info Disclosed Only After Paid)
// -------------------------------------------------------------

apiRouter.get('/bookings/track/:bookingNumber', paymentLimiter, async (req: Request, res: Response) => {
  await cleanExpiredBookings();
  const { bookingNumber } = req.params;

  try {
    const booking = await dbAdapter.get<any>(
      `SELECT b.*,
              v.model as vehicle_model_name,
              v.plate_number as real_plate_number,
              COALESCE(v.driver_name, d.name, 'Driver Sawah Jaya Trans') as driver_name,
              COALESCE(v.driver_phone, d.phone, '085212347289') as driver_phone,
              tb.origin_name as trv_origin_name,
              tb.province_name as trv_province_name,
              tb.city_name as trv_city_name,
              tb.city_office_name as trv_city_office_name,
              tb.trip_type as trv_trip_type,
              tb.return_date as trv_return_date,
              tb.return_time as trv_return_time,
              tb.total_distance_km as trv_total_distance_km,
              tb.total_duration_min as trv_total_duration_min
       FROM bookings b
       LEFT JOIN vehicles v ON b.assigned_vehicle_id = v.id
       LEFT JOIN drivers d ON b.assigned_driver_id = d.id
       LEFT JOIN travel_bookings tb ON tb.booking_id = b.id
       WHERE b.booking_number = ?`,
      [bookingNumber]
    );

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Nomor pesanan tidak ditemukan.' });
    }

    const isPaid = booking.payment_status === 'paid';

    res.json({
      success: true,
      booking: {
        bookingNumber: booking.booking_number,
        serviceType: booking.service_type,
        city: booking.city,
        bookingDate: booking.booking_date,
        bookingTime: booking.booking_time,
        vehicleModel: booking.vehicle_model || booking.vehicle_model_name,
        durationHours: booking.duration_hours,
        kmLimit: booking.km_limit,
        pickupAddress: booking.pickup_address,
        dropoffAddress: booking.dropoff_address,
        distanceKm: booking.distance_km,
        customerName: booking.customer_name,
        customerPhone: booking.customer_phone,
        passengerCount: booking.passenger_count,
        totalAmount: booking.total_amount,
        paymentProvider: booking.payment_provider || 'artopay',
        paymentMethod: booking.payment_method || null,
        providerTransactionId: booking.provider_transaction_id || null,
        paidAt: booking.payment_paid_at || booking.paid_at || null,
        expiresAt: booking.payment_expires_at || booking.expires_at || null,
        paymentStatus: booking.payment_status,
        bookingStatus: booking.booking_status,
        driverStatus: isPaid ? booking.driver_status || 'ready' : 'waiting_payment',
        driverConfirmedAt: booking.driver_confirmed_at,
        plateNumber: isPaid ? booking.real_plate_number || 'Armada Mobil Listrik Terjadwal' : null,
        driverName: isPaid ? booking.driver_name || 'Driver Resmi Terjadwal' : null,
        driverPhone: isPaid ? booking.driver_phone : null,
        isDriverAssigned: isPaid && Boolean(booking.assigned_vehicle_id || booking.assigned_driver_id),
        travelDetails:
          booking.service_type === 'travel' && (booking.trv_city_name || booking.city)
            ? {
                originName: booking.trv_origin_name || booking.pickup_address,
                provinceName: booking.trv_province_name || '',
                cityName: booking.trv_city_name || booking.city,
                cityOfficeName: booking.trv_city_office_name || '',
                tripType: booking.trv_trip_type || 'one_way',
                returnDate: booking.trv_trip_type === 'round_trip' ? booking.trv_return_date || null : null,
                returnTime: booking.trv_trip_type === 'round_trip' ? booking.trv_return_time || null : null,
                passengerCount: Number(booking.passenger_count || 1),
                totalDistanceKm: Number(booking.trv_total_distance_km || 0),
                totalDurationMin: Number(booking.trv_total_duration_min || 0),
              }
            : null,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// 7. DRIVER PORTAL APIS (Mobile-First)
// -------------------------------------------------------------

apiRouter.post('/driver/login', async (req: Request, res: Response) => {
  const { phone, pin } = req.body || {};
  if (!phone || !pin) {
    return res.status(400).json({ success: false, message: 'Nomor telepon dan PIN wajib diisi.' });
  }

  const cleanPhone = String(phone).replace(/[\s-]/g, '');
  const driver = await dbAdapter.get<any>(
    `SELECT d.*, v.model as assigned_vehicle_model, v.plate_number as assigned_vehicle_plate
     FROM drivers d
     LEFT JOIN vehicles v ON d.assigned_vehicle_id = v.id
     WHERE (d.phone = ? OR d.phone = ?) AND d.auth_pin = ? AND d.is_active = 1`,
    [cleanPhone, cleanPhone.startsWith('0') ? '62' + cleanPhone.slice(1) : cleanPhone, String(pin)]
  );

  if (!driver) {
    return res.status(401).json({ success: false, message: 'Nomor telepon atau PIN driver salah.' });
  }

  res.json({
    success: true,
    driver: {
      id: driver.id,
      name: driver.name,
      phone: driver.phone,
      vehicleModel: driver.assigned_vehicle_model,
      plateNumber: driver.assigned_vehicle_plate,
    },
  });
});

apiRouter.get('/driver/list-public', async (_req: Request, res: Response) => {
  try {
    const list = await dbAdapter.all(
      `SELECT d.id, d.name, d.phone, v.model as vehicle_model, v.plate_number
       FROM drivers d
       LEFT JOIN vehicles v ON d.assigned_vehicle_id = v.id
       WHERE d.is_active = 1
       ORDER BY d.name ASC`
    );
    res.json({ success: true, data: list });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

apiRouter.get('/driver/:driverId/trips', async (req: Request, res: Response) => {
  const { driverId } = req.params;
  try {
    const trips = await dbAdapter.all(
      `SELECT b.*, v.plate_number, v.model as vehicle_model
       FROM bookings b
       LEFT JOIN vehicles v ON b.assigned_vehicle_id = v.id
       WHERE b.assigned_driver_id = ?
         AND b.booking_status NOT IN ('cancelled')
         AND b.payment_status = 'paid'
       ORDER BY b.booking_date ASC, b.booking_time ASC`,
      [driverId]
    );
    res.json({ success: true, data: trips });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

apiRouter.post('/driver/confirm-ready', requirePersistentStorage, async (req: Request, res: Response) => {
  const { bookingId, driverId, status } = req.body || {};
  if (!bookingId || !driverId) {
    return res.status(400).json({ success: false, message: 'Data booking dan driver wajib disertakan.' });
  }

  const now = new Date().toISOString();
  const driverStatus = status === 'unable' ? 'unable' : 'ready';
  const bookingStatus = driverStatus === 'ready' ? 'driver_ready' : 'driver_pending';

  try {
    await dbAdapter.run(
      `UPDATE bookings
       SET driver_status = ?,
           booking_status = ?,
           driver_confirmed_at = ?,
           updated_at = ?
       WHERE id = ? AND assigned_driver_id = ? AND payment_status = 'paid'`,
      [driverStatus, bookingStatus, now, now, bookingId, driverId]
    );

    await dbAdapter.run(
      `INSERT INTO audit_logs (id, actor, action, details) VALUES (?, ?, ?, ?)`,
      [
        `LOG-${crypto.randomUUID()}`,
        `Driver ${driverId}`,
        'DRIVER_CONFIRMATION',
        `Driver mengonfirmasi status: ${driverStatus} untuk tugas ${bookingId}`,
      ]
    );

    res.json({
      success: true,
      message:
        driverStatus === 'ready'
          ? 'Terima kasih, konfirmasi siap bertugas telah disimpan. Detail kendaraan dibuka untuk pelanggan.'
          : 'Status ketidaksediaan telah dicatat, admin akan menugaskan driver pengganti.',
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// 8. ADMIN DASHBOARD APIS (Timing-Safe Auth, ArtoPay Metrics, No Manual Paid Override)
// -------------------------------------------------------------

async function checkAdminAuth(req: Request, res: Response, next: NextFunction) {
  const adminPinHeader = String(req.headers['x-admin-key'] || '');
  const dbPinRow = await dbAdapter.get<{ value: string }>(
    `SELECT value FROM system_settings WHERE key = 'admin_pin'`
  );
  const configuredPin =
    (process.env.ADMIN_PIN || '').trim() ||
    (process.env.ADMIN_DEFAULT_PASSWORD || '').trim() ||
    dbPinRow?.value ||
    'admin2026';

  if (!adminPinHeader || !safeStringEqual(adminPinHeader, configuredPin)) {
    return res.status(401).json({ success: false, message: 'Akses ditolak. PIN Admin tidak valid.' });
  }
  next();
}

apiRouter.use('/admin', adminLimiter);

function computeRentalEndDateWib(
  bookingDate: string,
  bookingTime?: string | null,
  durationHours?: number | null
): string {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(bookingDate || '').trim().slice(0, 10));
  if (!dateMatch) return String(bookingDate || '');
  const dur = Number(durationHours || 0);
  if (!Number.isFinite(dur) || dur <= 0) return `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;

  const timeMatch = /^(\d{1,2}):(\d{2})/.exec(String(bookingTime || '08:00').trim());
  const h = timeMatch ? Math.min(23, Math.max(0, Number(timeMatch[1]))) : 8;
  const m = timeMatch ? Math.min(59, Math.max(0, Number(timeMatch[2]))) : 0;
  const endTotalMins = h * 60 + m + dur * 60;
  if (endTotalMins <= 24 * 60) {
    return `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
  }

  const extraDays = Math.min(3650, Math.floor((endTotalMins - 1) / (24 * 60)));
  const dt = new Date(
    Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]), 12, 0, 0)
  );
  dt.setUTCDate(dt.getUTCDate() + extraDays);
  return dt.toISOString().split('T')[0];
}

function getBookingAttentionReasonWib(row: any): string | null {
  const paymentStatus = String(row?.payment_status || 'pending').toLowerCase();
  const bookingStatus = String(row?.booking_status || 'pending_payment').toLowerCase();
  const driverStatus = String(row?.driver_status || 'waiting_confirmation').toLowerCase();
  const serviceType = String(row?.service_type || 'rental').toLowerCase();

  const isCancelled =
    bookingStatus === 'cancelled' ||
    paymentStatus === 'cancelled' ||
    (paymentStatus === 'expired' && bookingStatus === 'cancelled');

  if (isCancelled) return null;
  if (paymentStatus === 'failed') return 'Pembayaran gagal di ArtoPay';
  if (paymentStatus === 'waiting_verification') return 'Menunggu verifikasi pembayaran';
  if (paymentStatus === 'expired') return 'Pembayaran kedaluwarsa (perlu tindak lanjut)';
  if (driverStatus === 'unable') return 'Driver berhalangan — perlu penugasan ulang';
  if (paymentStatus === 'paid' && bookingStatus === 'pending_payment') {
    return 'Sudah lunas — perlu konfirmasi operasional';
  }
  if (
    serviceType === 'rental' &&
    paymentStatus === 'paid' &&
    !row?.assigned_vehicle_id &&
    bookingStatus !== 'completed'
  ) {
    return 'Rental lunas — unit kendaraan belum ditugaskan';
  }
  return null;
}

function formatAuditLogActivity(row: {
  id: string;
  actor: string;
  action: string;
  details: string | null;
  created_at: string;
}) {
  let cleanDetails = String(row.details || '').trim();
  if (row.action === 'PAYMENT_URL_VALIDATION_FAILED' && cleanDetails.startsWith('{')) {
    try {
      const parsed = JSON.parse(cleanDetails);
      const bn = typeof parsed?.bookingNumber === 'string' ? parsed.bookingNumber : '-';
      const reason = typeof parsed?.reason === 'string' ? parsed.reason : 'Validasi URL gagal';
      cleanDetails = `Validasi URL ArtoPay (${bn}): ${reason}`;
    } catch {
      cleanDetails = 'Validasi URL ArtoPay gagal';
    }
  }
  return {
    id: row.id,
    actor: row.actor,
    action: row.action,
    details: cleanDetails,
    created_at: row.created_at,
  };
}

// Module 1: Dashboard Overview & ArtoPay Payment Metrics
apiRouter.get('/admin/overview', checkAdminAuth, async (_req: Request, res: Response) => {
  await cleanExpiredBookings();
  try {
    const todayStr = getLocalDateString(0);
    const tomorrowStr = getLocalDateString(1);

    const bookingProjection = `
      SELECT b.*,
             v.model as vehicle_model_name,
             v.plate_number as real_plate_number,
             v.plate_number as plate_number,
             COALESCE(v.driver_name, d.name) as assigned_driver_name,
             COALESCE(v.driver_name, d.name) as driver_name,
             COALESCE(v.driver_phone, d.phone) as driver_phone,
             tb.origin_name as travel_origin_name,
             tb.province_name as travel_province_name,
             tb.city_name as travel_city_name,
             tb.city_office_name as travel_city_office_name,
             tb.trip_type as travel_trip_type,
             tb.return_date as travel_return_date,
             tb.return_time as travel_return_time,
             tb.outbound_distance_km as travel_outbound_distance_km,
             tb.outbound_duration_min as travel_outbound_duration_min,
             tb.return_distance_km as travel_return_distance_km,
             tb.return_duration_min as travel_return_duration_min,
             tb.total_distance_km as travel_total_distance_km,
             tb.total_duration_min as travel_total_duration_min
      FROM bookings b
      LEFT JOIN vehicles v ON b.assigned_vehicle_id = v.id
      LEFT JOIN drivers d ON b.assigned_driver_id = d.id
      LEFT JOIN travel_bookings tb ON tb.booking_id = b.id
    `;

    const allBookingsForMetrics = await dbAdapter.all<any>(
      `${bookingProjection}
       ORDER BY b.created_at DESC
       LIMIT 2000`
    );

    const activeVehicles = await dbAdapter.all<any>(
      `SELECT v.*,
              COALESCE(v.driver_name, d.name, 'Driver Siaga') as driver_name,
              COALESCE(v.driver_phone, d.phone, '-') as driver_phone
       FROM vehicles v
       LEFT JOIN drivers d ON v.dedicated_driver_id = d.id
       WHERE v.is_active = 1
       ORDER BY v.city ASC, v.code ASC`
    );

    const totalBookings = allBookingsForMetrics.length;
    const statusCounts: Record<string, number> = {
      pending: 0,
      waiting_verification: 0,
      paid: 0,
      failed: 0,
      expired: 0,
      cancelled: 0,
    };

    let activeBookings = 0;
    let totalRevenue = 0;
    let rentalRevenue = 0;
    let taxiRevenue = 0;
    let travelRevenue = 0;
    let totalRentalBookings = 0;
    let totalTravelBookings = 0;
    let activeRentalBookings = 0;
    let activeTravelBookings = 0;
    let todayBookings = 0;
    let todayRentalBookings = 0;
    let todayTravelBookings = 0;
    let tomorrowBookings = 0;

    const rentedVehicleMap = new Map<string, any>();
    const upcomingCandidates: Array<{ sortKey: string; row: any }> = [];
    const attentionBookings: any[] = [];

    for (const b of allBookingsForMetrics) {
      const payStatus = String(b.payment_status || 'pending').toLowerCase();
      const bStatus = String(b.booking_status || 'pending_payment').toLowerCase();
      const svc = String(b.service_type || 'rental').toLowerCase();
      const amount = Number(b.total_amount || 0);

      if (payStatus in statusCounts) {
        statusCounts[payStatus] += 1;
      }

      if (svc === 'rental') totalRentalBookings += 1;
      if (svc === 'travel') totalTravelBookings += 1;

      if (payStatus === 'paid') {
        totalRevenue += amount;
        if (svc === 'rental') rentalRevenue += amount;
        else if (svc === 'taxi') taxiRevenue += amount;
        else if (svc === 'travel') travelRevenue += amount;
      }

      const isCancelled = bStatus === 'cancelled' || payStatus === 'cancelled';
      const isOperationalActive = !isCancelled && !['expired', 'failed'].includes(payStatus);

      if (isOperationalActive) {
        activeBookings += 1;
        if (svc === 'rental') activeRentalBookings += 1;
        if (svc === 'travel') activeTravelBookings += 1;
      }

      const endDate =
        svc === 'rental'
          ? computeRentalEndDateWib(b.booking_date, b.booking_time, b.duration_hours)
          : String(b.booking_date || '');

      const isRoundTripReturnToday =
        svc === 'travel' &&
        b.travel_trip_type === 'round_trip' &&
        b.travel_return_date === todayStr;

      const isScheduledToday =
        isOperationalActive &&
        (b.booking_date === todayStr ||
          (svc === 'rental' && b.booking_date <= todayStr && endDate >= todayStr) ||
          isRoundTripReturnToday);

      if (isScheduledToday) {
        todayBookings += 1;
        if (svc === 'rental') todayRentalBookings += 1;
        if (svc === 'travel') todayTravelBookings += 1;
      }

      const isScheduledTomorrow =
        isOperationalActive &&
        (b.booking_date === tomorrowStr ||
          (svc === 'rental' && b.booking_date <= tomorrowStr && endDate >= tomorrowStr) ||
          (svc === 'travel' &&
            b.travel_trip_type === 'round_trip' &&
            b.travel_return_date === tomorrowStr));

      if (isScheduledTomorrow) {
        tomorrowBookings += 1;
      }

      // Read-only live vehicle occupancy on todayStr (WIB) or active in_progress trip
      if (
        isOperationalActive &&
        b.assigned_vehicle_id &&
        bStatus !== 'completed' &&
        (bStatus === 'in_progress' || (b.booking_date <= todayStr && endDate >= todayStr))
      ) {
        if (!rentedVehicleMap.has(b.assigned_vehicle_id)) {
          rentedVehicleMap.set(b.assigned_vehicle_id, b);
        }
      }

      // Upcoming schedule (>= todayStr WIB or currently running multi-day / returning PP)
      if (isOperationalActive && bStatus !== 'completed') {
        const hasUpcomingReturn =
          svc === 'travel' &&
          b.travel_trip_type === 'round_trip' &&
          typeof b.travel_return_date === 'string' &&
          b.travel_return_date >= todayStr;

        if (endDate >= todayStr || hasUpcomingReturn) {
          const effectiveDate =
            b.booking_date >= todayStr
              ? b.booking_date
              : svc === 'rental' && endDate >= todayStr
              ? todayStr
              : b.travel_return_date || todayStr;
          const sortTime = String(b.booking_time || '08:00').padStart(5, '0');
          upcomingCandidates.push({
            sortKey: `${effectiveDate}_${sortTime}_${b.booking_number}`,
            row: b,
          });
        }
      }

      const attentionReason = getBookingAttentionReasonWib(b);
      if (attentionReason) {
        attentionBookings.push({ ...b, attention_reason: attentionReason });
      }
    }

    upcomingCandidates.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    const upcomingBookings = upcomingCandidates.slice(0, 10).map((item) => item.row);
    const recentBookings = allBookingsForMetrics.slice(0, 8);

    // Read-only fleet summary (NEVER mutates vehicles table)
    let maintenanceFleet = 0;
    let rentedFleet = 0;
    let availableFleetNow = 0;
    const fleetUnits = activeVehicles.map((v) => {
      const inMaint = Boolean(v.in_maintenance);
      const activeBooking = rentedVehicleMap.get(v.id) || null;
      let operationalStatus: 'available' | 'rented' | 'maintenance' = 'available';
      if (inMaint) {
        operationalStatus = 'maintenance';
        maintenanceFleet += 1;
      } else if (activeBooking) {
        operationalStatus = 'rented';
        rentedFleet += 1;
      } else {
        operationalStatus = 'available';
        availableFleetNow += 1;
      }
      return {
        id: v.id,
        code: v.code,
        model: v.model,
        plate_number: v.plate_number,
        city: v.city,
        driver_name: v.driver_name,
        operationalStatus,
        currentBookingNumber: activeBooking?.booking_number || null,
        currentCustomerName: activeBooking?.customer_name || null,
      };
    });

    const totalFleet = activeVehicles.length;

    const tomorrowTrips = await dbAdapter.all(
      `SELECT b.id, b.booking_number, b.driver_status, b.customer_name, b.booking_time,
              v.model as vehicle_model, v.plate_number, d.name as driver_name
       FROM bookings b
       LEFT JOIN vehicles v ON b.assigned_vehicle_id = v.id
       LEFT JOIN drivers d ON b.assigned_driver_id = d.id
       WHERE b.booking_date = ? AND b.payment_status = 'paid' AND b.booking_status != 'cancelled'`,
      [tomorrowStr]
    );

    const recentCallbacks = await dbAdapter.all(
      `SELECT id, callback_id, booking_number, provider_transaction_id, event_status, amount,
              signature_valid, processing_status, received_at
       FROM payment_callbacks
       ORDER BY received_at DESC
       LIMIT 15`
    );

    const rawAuditRows = await dbAdapter.all<{
      id: string;
      actor: string;
      action: string;
      details: string | null;
      created_at: string;
    }>(
      `SELECT id, actor, action, details, created_at
       FROM audit_logs
       ORDER BY created_at DESC
       LIMIT 10`
    );
    const recentActivities = rawAuditRows.map(formatAuditLogActivity);

    const rawUrlDiagnosticRows = await dbAdapter.all<{
      id: string;
      details: string | null;
      created_at: string;
    }>(
      `SELECT id, details, created_at
       FROM audit_logs
       WHERE action = 'PAYMENT_URL_VALIDATION_FAILED'
       ORDER BY created_at DESC
       LIMIT 10`
    );

    // Expose to admin ONLY: URL field name, hostname, protocol, failure reason, and error code
    const paymentUrlDiagnostics = rawUrlDiagnosticRows.map((row) => {
      let parsed: Record<string, unknown> = {};
      try {
        if (row.details) {
          const obj = JSON.parse(row.details);
          if (obj && typeof obj === 'object') parsed = obj as Record<string, unknown>;
        }
      } catch {
        parsed = {};
      }
      return {
        id: row.id,
        createdAt: row.created_at,
        bookingNumber: typeof parsed.bookingNumber === 'string' ? parsed.bookingNumber : null,
        code: typeof parsed.code === 'string' ? parsed.code : 'ARTOPAY_RESPONSE_INVALID',
        urlFieldName: typeof parsed.urlFieldName === 'string' ? parsed.urlFieldName : null,
        hostname: typeof parsed.hostname === 'string' ? parsed.hostname : null,
        protocol: typeof parsed.protocol === 'string' ? parsed.protocol : null,
        reason: typeof parsed.reason === 'string' ? parsed.reason : 'Validasi URL pembayaran gagal.',
        providerHttpStatus:
          typeof parsed.providerHttpStatus === 'number' ? parsed.providerHttpStatus : null,
      };
    });

    res.json({
      success: true,
      stats: {
        todayStr,
        totalBookings,
        activeBookings,
        todayBookings,
        tomorrowBookings,
        totalFleet,
        rentedFleet,
        maintenanceFleet,
        availableFleetNow,
        totalRevenue,
        rentalRevenue,
        taxiRevenue,
        travelRevenue,
        travelBookingsCount: totalTravelBookings,
        tomorrowTrips,
        operationalMetrics: {
          todayStr,
          todayBookings,
          todayRentalBookings,
          todayTravelBookings,
          activeRentalBookings,
          activeTravelBookings,
          totalRentalBookings,
          totalTravelBookings,
          attentionCount: attentionBookings.length,
        },
        fleetMetrics: {
          totalActive: totalFleet,
          available: availableFleetNow,
          rented: rentedFleet,
          maintenance: maintenanceFleet,
          units: fleetUnits,
        },
        paymentMetrics: {
          totalTransactions: totalBookings,
          pending: statusCounts.pending + statusCounts.waiting_verification,
          waitingPayment: statusCounts.pending,
          waitingVerification: statusCounts.waiting_verification,
          paid: statusCounts.paid,
          failed: statusCounts.failed,
          expired: statusCounts.expired,
          cancelled: statusCounts.cancelled,
          verifiedRevenue: totalRevenue,
        },
        recentBookings,
        upcomingBookings,
        attentionBookings: attentionBookings.slice(0, 12),
        recentActivities,
        gatewayStatus: getArtoPayStatusSummary(),
        databaseMode: getDatabaseMode(),
        persistentDatabase: isPersistentDatabase(),
        recentCallbacks,
        paymentUrlDiagnostics,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Module 2: Manajemen Armada Mobil & Driver
apiRouter.get('/admin/vehicles', checkAdminAuth, async (_req: Request, res: Response) => {
  try {
    const vehicles = await dbAdapter.all(
      `SELECT v.*,
              COALESCE(v.driver_name, d.name, 'Driver Siaga') as driver_name,
              COALESCE(v.driver_phone, d.phone, '-') as driver_phone
       FROM vehicles v
       LEFT JOIN drivers d ON v.dedicated_driver_id = d.id
       ORDER BY v.created_at DESC`
    );
    res.json({ success: true, data: vehicles });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

apiRouter.post('/admin/vehicles', checkAdminAuth, requirePersistentStorage, async (req: Request, res: Response) => {
  const { code, model, plateNumber, city, driverName, driverPhone, inMaintenance, notes } = req.body || {};
  if (!model || !plateNumber || !city) {
    return res.status(400).json({ success: false, message: 'Model kendaraan, nomor plat, dan kota wajib diisi.' });
  }

  const generatedCode = code?.trim() || `SJT-VFE34-${crypto.randomInt(10, 99)}`;
  const id = `VEH-${Date.now().toString().slice(-4)}-${crypto.randomInt(10, 99)}`;
  const cleanDriverName = driverName?.trim() || 'Driver Siaga';
  const cleanDriverPhone = driverPhone?.trim() || '-';
  const cleanPlate = String(plateNumber).trim().toUpperCase();

  try {
    await dbAdapter.run(
      `INSERT INTO vehicles (id, code, model, plate_number, city, driver_name, driver_phone, in_maintenance, is_active, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [id, generatedCode, model, cleanPlate, city, cleanDriverName, cleanDriverPhone, inMaintenance ? 1 : 0, notes || '']
    );
    res.json({ success: true, message: 'Armada mobil beserta data driver berhasil didaftarkan.' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

apiRouter.put('/admin/vehicles/:id', checkAdminAuth, requirePersistentStorage, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { code, model, plateNumber, city, driverName, driverPhone, inMaintenance, isActive, notes } = req.body || {};

  try {
    await dbAdapter.run(
      `UPDATE vehicles
       SET code = ?, model = ?, plate_number = ?, city = ?,
           driver_name = ?, driver_phone = ?, in_maintenance = ?, is_active = ?, notes = ?
       WHERE id = ?`,
      [
        code,
        model,
        plateNumber ? String(plateNumber).trim().toUpperCase() : '',
        city,
        driverName?.trim() || 'Driver Siaga',
        driverPhone?.trim() || '-',
        inMaintenance ? 1 : 0,
        isActive !== undefined ? (isActive ? 1 : 0) : 1,
        notes || '',
        id,
      ]
    );
    res.json({ success: true, message: 'Data mobil dan driver berhasil diperbarui.' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

apiRouter.delete('/admin/vehicles/:id', checkAdminAuth, requirePersistentStorage, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const activeBooking = await dbAdapter.get<{ c: number }>(
      `SELECT count(*) as c FROM bookings
       WHERE assigned_vehicle_id = ? AND booking_status NOT IN ('cancelled', 'completed')`,
      [id]
    );

    if ((activeBooking?.c || 0) > 0) {
      await dbAdapter.run(`UPDATE vehicles SET is_active = 0 WHERE id = ?`, [id]);
      return res.json({
        success: true,
        message: 'Armada memiliki pemesanan aktif. Status dinonaktifkan dari sistem.',
      });
    }

    await dbAdapter.run(`DELETE FROM vehicles WHERE id = ?`, [id]);
    res.json({ success: true, message: 'Armada mobil berhasil dihapus.' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

// Module 3: Manajemen Driver
apiRouter.get('/admin/drivers', checkAdminAuth, async (_req: Request, res: Response) => {
  try {
    const drivers = await dbAdapter.all(
      `SELECT d.*, v.model as assigned_vehicle_model, v.plate_number as assigned_vehicle_plate
       FROM drivers d
       LEFT JOIN vehicles v ON d.assigned_vehicle_id = v.id
       ORDER BY d.created_at DESC`
    );
    res.json({ success: true, data: drivers });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

apiRouter.post('/admin/drivers', checkAdminAuth, requirePersistentStorage, async (req: Request, res: Response) => {
  const { name, phone, idCardNumber, authPin, notes } = req.body || {};
  if (!name || !phone) {
    return res.status(400).json({ success: false, message: 'Nama dan nomor telepon driver wajib diisi.' });
  }

  const id = `DRV-${Date.now().toString().slice(-4)}`;
  try {
    await dbAdapter.run(
      `INSERT INTO drivers (id, name, phone, id_card_number, auth_pin, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, name, phone, idCardNumber || '', authPin || '123456', notes || '']
    );
    res.json({ success: true, message: 'Driver berhasil didaftarkan.' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

apiRouter.put('/admin/drivers/:id', checkAdminAuth, requirePersistentStorage, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { name, phone, idCardNumber, authPin, isActive, assignedVehicleId, notes } = req.body || {};

  try {
    await dbAdapter.run(
      `UPDATE drivers
       SET name = ?, phone = ?, id_card_number = ?, auth_pin = ?,
           is_active = ?, assigned_vehicle_id = ?, notes = ?
       WHERE id = ?`,
      [name, phone, idCardNumber || '', authPin || '123456', isActive ? 1 : 0, assignedVehicleId || null, notes || '', id]
    );
    res.json({ success: true, message: 'Data driver berhasil diperbarui.' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

// Module 4: Kalender Booking
apiRouter.get('/admin/calendar', checkAdminAuth, async (req: Request, res: Response) => {
  await cleanExpiredBookings();
  const { date } = req.query as { date?: string };
  const targetDate = date || getLocalDateString(0);

  try {
    const allVehicles = await dbAdapter.all<any>(
      `SELECT v.*, COALESCE(v.driver_name, d.name) as driver_name, COALESCE(v.driver_phone, d.phone) as driver_phone
       FROM vehicles v
       LEFT JOIN drivers d ON v.dedicated_driver_id = d.id
       WHERE v.is_active = 1
       ORDER BY v.city, v.model`
    );

    const activeBookings = await dbAdapter.all<any>(
      `SELECT b.*, d.name as assigned_driver_name
       FROM bookings b
       LEFT JOIN drivers d ON b.assigned_driver_id = d.id
       WHERE b.booking_date = ?
         AND b.booking_status != 'cancelled'
         AND b.payment_status NOT IN ('expired', 'failed', 'cancelled')`,
      [targetDate]
    );

    const bookingMap = new Map();
    for (const b of activeBookings) {
      if (b.assigned_vehicle_id) {
        bookingMap.set(b.assigned_vehicle_id, b);
      }
    }

    const calendarFleet = allVehicles.map((veh) => {
      const b = bookingMap.get(veh.id);
      return {
        ...veh,
        booking: b || null,
        isBooked: Boolean(b),
        statusLabel: veh.in_maintenance ? 'Perawatan' : b ? 'Dipesan' : 'Tersedia',
      };
    });

    res.json({
      success: true,
      date: targetDate,
      totalFleet: allVehicles.length,
      bookedCount: activeBookings.length,
      availableCount: allVehicles.filter((v) => !v.in_maintenance && !bookingMap.has(v.id)).length,
      fleet: calendarFleet,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Module 5: Manajemen Booking & Pencarian
apiRouter.get('/admin/bookings', checkAdminAuth, async (req: Request, res: Response) => {
  await cleanExpiredBookings();
  const { search, status, paymentStatus, service, city, dateFrom, dateTo } = req.query as {
    search?: string;
    status?: string;
    paymentStatus?: string;
    service?: string;
    city?: string;
    dateFrom?: string;
    dateTo?: string;
  };

  try {
    let query = `
      SELECT b.*,
             v.model as vehicle_model_name,
             v.plate_number as real_plate_number,
             v.plate_number as plate_number,
             COALESCE(v.driver_name, d.name) as assigned_driver_name,
             COALESCE(v.driver_name, d.name) as driver_name,
             COALESCE(v.driver_phone, d.phone) as driver_phone,
             tb.origin_name as travel_origin_name,
             tb.province_name as travel_province_name,
             tb.city_name as travel_city_name,
             tb.city_office_name as travel_city_office_name,
             tb.trip_type as travel_trip_type,
             tb.return_date as travel_return_date,
             tb.return_time as travel_return_time,
             tb.outbound_distance_km as travel_outbound_distance_km,
             tb.outbound_duration_min as travel_outbound_duration_min,
             tb.return_distance_km as travel_return_distance_km,
             tb.return_duration_min as travel_return_duration_min,
             tb.total_distance_km as travel_total_distance_km,
             tb.total_duration_min as travel_total_duration_min,
             tb.base_fare as travel_base_fare,
             tb.distance_fare as travel_distance_fare,
             tb.one_way_total as travel_one_way_total,
             tb.round_trip_total as travel_round_trip_total
      FROM bookings b
      LEFT JOIN vehicles v ON b.assigned_vehicle_id = v.id
      LEFT JOIN drivers d ON b.assigned_driver_id = d.id
      LEFT JOIN travel_bookings tb ON tb.booking_id = b.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (search) {
      query += ` AND (b.booking_number LIKE ? OR b.customer_name LIKE ? OR b.customer_phone LIKE ? OR b.provider_transaction_id LIKE ? OR tb.province_name LIKE ? OR tb.city_name LIKE ?)`;
      const s = `%${search}%`;
      params.push(s, s, s, s, s, s);
    }
    if (status) {
      query += ` AND b.booking_status = ?`;
      params.push(status);
    }
    if (paymentStatus) {
      query += ` AND b.payment_status = ?`;
      params.push(paymentStatus);
    }
    if (service) {
      query += ` AND b.service_type = ?`;
      params.push(service);
    }
    if (city) {
      query += ` AND b.city = ?`;
      params.push(city);
    }

    const isDateRangeValid =
      typeof dateFrom === 'string' &&
      typeof dateTo === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(dateFrom) &&
      /^\d{4}-\d{2}-\d{2}$/.test(dateTo);

    if (isDateRangeValid) {
      query += ` AND (
        b.booking_date BETWEEN ? AND ?
        OR (
          b.service_type = 'rental'
          AND b.booking_date < ?
          AND COALESCE(b.duration_hours, 0) > 0
          AND date(b.booking_date, '+' || CAST(((COALESCE(b.duration_hours, 0) + 23) / 24 + 1) AS TEXT) || ' days') >= ?
        )
        OR (tb.return_date IS NOT NULL AND tb.return_date BETWEEN ? AND ?)
      )`;
      params.push(dateFrom, dateTo, dateFrom, dateFrom, dateFrom, dateTo);
      query += ` ORDER BY b.booking_date ASC, b.booking_time ASC, b.created_at DESC LIMIT 1000`;
    } else {
      query += ` ORDER BY b.created_at DESC LIMIT 150`;
    }

    const rows = await dbAdapter.all(query, params);
    res.json({ success: true, data: rows });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Admin: Lihat atau unduh Invoice PDF resmi (hanya untuk transaksi berstatus PAID)
apiRouter.get('/admin/invoices/:bookingNumber/pdf', checkAdminAuth, async (req: Request, res: Response) => {
  await cleanExpiredBookings();
  const rawIdentifier = String(req.params.bookingNumber || '').trim();

  try {
    const booking = await findBookingByPaymentIdentifier(rawIdentifier);
    if (!booking) {
      return res.status(404).json({
        success: false,
        code: 'BOOKING_NOT_FOUND',
        message: 'Pesanan tidak ditemukan.',
      });
    }

    if (booking.payment_status !== 'paid') {
      return res.status(409).json({
        success: false,
        code: 'INVOICE_NOT_AVAILABLE_UNPAID',
        message: 'Invoice resmi hanya tersedia untuk pesanan dengan status pembayaran PAID.',
      });
    }

    const invoiceMeta = await ensurePaidInvoiceMetadata(booking);
    const invoiceData = buildServerInvoiceData(
      booking,
      invoiceMeta.invoiceNumber,
      invoiceMeta.invoiceIssuedAt
    );
    const pdfBuffer = await generateInvoicePdfBuffer(invoiceData);
    const safeFilename = `Invoice-${invoiceMeta.invoiceNumber.replace(/[^A-Z0-9-]/gi, '')}.pdf`;
    const disposition = req.query.view === '1' ? 'inline' : 'attachment';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeFilename}"`);
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Invoice-Number', invoiceMeta.invoiceNumber);
    return res.status(200).send(pdfBuffer);
  } catch (error: any) {
    console.error('[Admin Invoice PDF Error]:', error?.message || error);
    return res.status(500).json({
      success: false,
      code: 'INVOICE_GENERATION_FAILED',
      message: 'Gagal membuat dokumen Invoice PDF di server.',
    });
  }
});

// Admin: Ubah status operasional / assign driver / batalkan booking (TIDAK boleh ubah payment_status ke 'paid' secara manual!)
apiRouter.patch('/admin/bookings/:id', checkAdminAuth, requirePersistentStorage, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { bookingStatus, paymentStatus, assignedDriverId, assignedVehicleId, adminNotes } = req.body || {};

  try {
    const existing = await dbAdapter.get<any>(
      `SELECT * FROM bookings WHERE id = ? OR booking_number = ?`,
      [id, id]
    );
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Booking tidak ditemukan.' });
    }

    // Security safeguard (Section 7): Admin CANNOT arbitrarily flip an unpaid booking to 'paid'
    if (paymentStatus === 'paid' && existing.payment_status !== 'paid') {
      return res.status(400).json({
        success: false,
        code: 'WEBHOOK_REQUIRED_FOR_PAID',
        message:
          'Status pembayaran LUNAS (paid) hanya dapat diubah secara otomatis melalui webhook resmi ArtoPay yang terverifikasi.',
      });
    }

    const fields: string[] = [];
    const params: any[] = [];

    if (bookingStatus !== undefined) {
      // Allow operational updates & authorized cancellation
      if (bookingStatus === 'confirmed' && existing.payment_status !== 'paid') {
        return res.status(400).json({
          success: false,
          code: 'UNPAID_BOOKING_CANNOT_CONFIRM',
          message: 'Booking belum lunas di ArtoPay sehingga tidak dapat dikonfirmasi secara manual.',
        });
      }
      fields.push('booking_status = ?');
      params.push(bookingStatus);

      // If admin cancels an unpaid booking, cancel its ArtoPay Payment Link too
      if (bookingStatus === 'cancelled' && existing.payment_status !== 'paid') {
        fields.push('payment_status = ?');
        params.push('cancelled');
        if (existing.payment_link_id) {
          await cancelArtoPayPaymentLink(existing.payment_link_id);
        }
      }
    }

    if (assignedDriverId !== undefined) {
      fields.push('assigned_driver_id = ?');
      params.push(assignedDriverId);
    }
    if (assignedVehicleId !== undefined) {
      fields.push('assigned_vehicle_id = ?');
      params.push(assignedVehicleId);
    }
    if (adminNotes !== undefined) {
      fields.push('admin_notes = ?');
      params.push(adminNotes);
    }

    if (fields.length === 0) {
      return res.status(400).json({ success: false, message: 'Tidak ada perubahan yang valid untuk disimpan.' });
    }

    fields.push('updated_at = ?');
    params.push(new Date().toISOString());
    params.push(existing.id);

    await dbAdapter.run(`UPDATE bookings SET ${fields.join(', ')} WHERE id = ?`, params);

    await dbAdapter.run(
      `INSERT INTO audit_logs (id, actor, action, details) VALUES (?, ?, ?, ?)`,
      [
        `LOG-${crypto.randomUUID()}`,
        'Admin',
        'ADMIN_BOOKING_UPDATE',
        `Admin memperbarui booking ${existing.booking_number}: bookingStatus=${bookingStatus || '-'}, notes=${adminNotes || '-'}`,
      ]
    );

    res.json({ success: true, message: 'Status booking berhasil diperbarui.' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Admin: Batalkan Booking secara sah (melepas unit & membatalkan Payment Link jika belum dibayar)
apiRouter.post('/admin/bookings/:id/cancel', checkAdminAuth, requirePersistentStorage, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { reason } = req.body || {};

  try {
    const existing = await dbAdapter.get<any>(
      `SELECT * FROM bookings WHERE id = ? OR booking_number = ?`,
      [id, id]
    );
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Booking tidak ditemukan.' });
    }

    if (existing.payment_status !== 'paid' && existing.payment_link_id) {
      await cancelArtoPayPaymentLink(existing.payment_link_id);
    }

    const nowIso = new Date().toISOString();
    const nextPaymentStatus = existing.payment_status === 'paid' ? 'paid' : 'cancelled';
    await dbAdapter.run(
      `UPDATE bookings
       SET booking_status = 'cancelled',
           payment_status = ?,
           admin_notes = ?,
           updated_at = ?
       WHERE id = ?`,
      [nextPaymentStatus, reason || 'Dibatalkan oleh Admin', nowIso, existing.id]
    );

    await dbAdapter.run(
      `INSERT INTO audit_logs (id, actor, action, details) VALUES (?, ?, ?, ?)`,
      [
        `LOG-${crypto.randomUUID()}`,
        'Admin',
        'ADMIN_BOOKING_CANCELLED',
        `Admin membatalkan booking ${existing.booking_number}. Alasan: ${reason || '-'}`,
      ]
    );

    res.json({ success: true, message: 'Booking berhasil dibatalkan dan jadwal armada dilepaskan.' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Blocked legacy manual payment verification endpoint (Section 7 & 10)
apiRouter.post('/admin/bookings/:id/confirm-payment', checkAdminAuth, async (_req: Request, res: Response) => {
  return res.status(400).json({
    success: false,
    code: 'MANUAL_CONFIRMATION_DISABLED',
    message:
      'Konfirmasi pembayaran manual oleh admin telah dinonaktifkan. Status lunas hanya ditetapkan otomatis setelah webhook ArtoPay terverifikasi.',
  });
});

// Module 6: Konfirmasi Driver Board
apiRouter.get('/admin/driver-dispatch', checkAdminAuth, async (req: Request, res: Response) => {
  const tomorrowStr = getLocalDateString(1);
  const { date } = req.query as { date?: string };
  const targetDate = date || tomorrowStr;

  try {
    const dispatches = await dbAdapter.all(
      `SELECT b.id, b.booking_number, b.service_type, b.city, b.booking_date, b.booking_time,
              b.customer_name, b.customer_phone, b.pickup_address, b.dropoff_address,
              b.duration_hours, b.booking_status, b.driver_status, b.driver_confirmed_at,
              v.model as vehicle_model, v.plate_number,
              d.id as driver_id, d.name as driver_name, d.phone as driver_phone
       FROM bookings b
       LEFT JOIN vehicles v ON b.assigned_vehicle_id = v.id
       LEFT JOIN drivers d ON b.assigned_driver_id = d.id
       WHERE b.booking_date = ?
         AND b.payment_status = 'paid'
         AND b.booking_status != 'cancelled'
       ORDER BY b.booking_time ASC`,
      [targetDate]
    );

    res.json({ success: true, date: targetDate, data: dispatches });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Module 7: Pengaturan Harga & Sistem
apiRouter.post('/admin/pricing/update', checkAdminAuth, requirePersistentStorage, async (req: Request, res: Response) => {
  const { id, price, overtimeRate, extraKmRate } = req.body || {};
  if (!id || price === undefined || Number(price) <= 0) {
    return res.status(400).json({ success: false, message: 'ID tarif dan harga baru yang valid wajib diisi.' });
  }

  try {
    await dbAdapter.run(
      `UPDATE rental_pricing
       SET price = ?,
           overtime_rate_per_hour = COALESCE(?, overtime_rate_per_hour),
           extra_km_rate = COALESCE(?, extra_km_rate)
       WHERE id = ?`,
      [Number(price), overtimeRate ? Number(overtimeRate) : null, extraKmRate ? Number(extraKmRate) : null, id]
    );
    res.json({ success: true, message: 'Harga rental berhasil diperbarui.' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

apiRouter.post('/admin/settings/update', checkAdminAuth, requirePersistentStorage, async (req: Request, res: Response) => {
  const { key, value } = req.body || {};
  if (!key || value === undefined) {
    return res.status(400).json({ success: false, message: 'Key dan Value wajib diisi.' });
  }

  try {
    await dbAdapter.run(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
      [String(key), String(value)]
    );
    res.json({ success: true, message: `Pengaturan ${key} berhasil disimpan.` });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Module 8: Laporan & Ekspor
apiRouter.get('/admin/reports', checkAdminAuth, async (_req: Request, res: Response) => {
  try {
    const vehicleStats = await dbAdapter.all(
      `SELECT v.model, count(b.id) as trip_count, COALESCE(SUM(b.total_amount), 0) as total_revenue
       FROM vehicles v
       LEFT JOIN bookings b ON v.id = b.assigned_vehicle_id AND b.payment_status = 'paid'
       GROUP BY v.model`
    );

    const cityStats = await dbAdapter.all(
      `SELECT city, count(id) as count, COALESCE(SUM(total_amount), 0) as revenue
       FROM bookings
       WHERE payment_status = 'paid'
       GROUP BY city`
    );

    const transactions = await dbAdapter.all(
      `SELECT booking_number, service_type, customer_name, total_amount, payment_provider,
              payment_method, provider_transaction_id, payment_status, booking_status,
              webhook_status, created_at, COALESCE(payment_paid_at, paid_at) as paid_at
       FROM bookings
       ORDER BY created_at DESC
       LIMIT 50`
    );

    res.json({
      success: true,
      vehicleStats,
      cityStats,
      transactions,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// 9. ULASAN PELANGGAN & MODERASI ADMIN
// -------------------------------------------------------------

apiRouter.get('/reviews', async (_req: Request, res: Response) => {
  try {
    const reviews = await dbAdapter.all(
      `SELECT id, customer_name, location, rating, comment, status, created_at
       FROM reviews
       WHERE status = 'published'
       ORDER BY created_at DESC`
    );
    res.json({ success: true, data: reviews });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

apiRouter.post('/reviews', requirePersistentStorage, async (req: Request, res: Response) => {
  try {
    const { customerName, location, rating, comment } = req.body || {};
    const cleanName = typeof customerName === 'string' ? customerName.trim() : '';
    const cleanLocation = typeof location === 'string' && location.trim() ? location.trim() : 'Surabaya';
    const cleanComment = typeof comment === 'string' ? comment.trim() : '';
    const cleanRating = Math.min(5, Math.max(1, parseInt(String(rating ?? 5), 10) || 5));

    if (cleanName.length < 2 || cleanName.length > 80) {
      return res.status(400).json({ success: false, message: 'Nama lengkap harus antara 2 hingga 80 karakter.' });
    }
    if (cleanLocation.length > 60) {
      return res.status(400).json({ success: false, message: 'Lokasi maksimal 60 karakter.' });
    }
    if (cleanComment.length < 10 || cleanComment.length > 500) {
      return res.status(400).json({ success: false, message: 'Ulasan minimal 10 karakter dan maksimal 500 karakter.' });
    }

    const id = `REV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    await dbAdapter.run(
      `INSERT INTO reviews (id, customer_name, location, rating, comment, status)
       VALUES (?, ?, ?, ?, ?, 'pending')`,
      [id, cleanName, cleanLocation, cleanRating, cleanComment]
    );

    res.json({
      success: true,
      message: 'Terima kasih! Ulasan Anda telah dikirim dan menunggu persetujuan admin sebelum ditampilkan.',
      data: { id, status: 'pending' },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

apiRouter.get('/admin/reviews', checkAdminAuth, async (_req: Request, res: Response) => {
  try {
    const reviews = await dbAdapter.all(
      `SELECT id, customer_name, location, rating, comment, status, created_at
       FROM reviews
       ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC`
    );
    res.json({ success: true, data: reviews });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

apiRouter.patch('/admin/reviews/:id/publish', checkAdminAuth, requirePersistentStorage, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const targetStatus = req.body?.status === 'pending' ? 'pending' : 'published';
    const result = await dbAdapter.run(`UPDATE reviews SET status = ? WHERE id = ?`, [targetStatus, id]);

    if (result.changes === 0) {
      return res.status(404).json({ success: false, message: 'Ulasan tidak ditemukan.' });
    }

    res.json({
      success: true,
      message: targetStatus === 'published' ? 'Ulasan berhasil dipublish.' : 'Ulasan dikembalikan ke daftar tunggu.',
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

apiRouter.delete('/admin/reviews/:id', checkAdminAuth, requirePersistentStorage, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const result = await dbAdapter.run(`DELETE FROM reviews WHERE id = ?`, [id]);
    if (result.changes === 0) {
      return res.status(404).json({ success: false, message: 'Ulasan tidak ditemukan.' });
    }
    res.json({ success: true, message: 'Ulasan berhasil dihapus.' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// 10. TRAVEL SERVICE ROUTES (Customer + Protected Admin CRUD & Route Approval)
// -------------------------------------------------------------
apiRouter.use(
  createTravelRouter({
    checkAdminAuth,
    bookingLimiter,
    adminLimiter,
    getPaymentTimeoutMinutes,
    getLocalDateString,
  })
);

// -------------------------------------------------------------
// 11. EV RENT ASSISTANT (Free DB-Driven Chatbot + Admin FAQ CRUD)
// -------------------------------------------------------------
apiRouter.use(
  createAssistantRouter({
    checkAdminAuth,
    adminLimiter,
    getLocalDateString,
  })
);
