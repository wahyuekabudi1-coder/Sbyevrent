import express, { Request, Response, RequestHandler } from 'express';
import crypto from 'crypto';
import { dbAdapter, requirePersistentStorage } from './db.ts';
import { createRateLimiter } from './rateLimit.ts';
import {
  TRAVEL_FIXED_ORIGIN,
  calculateTravelFare,
  formatDurationId,
} from './travelRouting.ts';

interface AssistantRouterDeps {
  checkAdminAuth: RequestHandler;
  adminLimiter: RequestHandler;
  getLocalDateString: (offsetDays?: number) => string;
}

export interface AssistantChatContext {
  flow?: 'travel' | 'rental' | null;
  cityId?: string;
  cityName?: string;
  provinceId?: string;
  tripType?: 'one_way' | 'round_trip';
  passengerCount?: number;
  rentalCity?: string;
  rentalDate?: string;
}

export interface AssistantBookingAction {
  type: 'book_travel' | 'book_rental' | 'open_tracker' | 'contact_cs';
  label: string;
  prefill?: {
    provinceId?: string;
    cityId?: string;
    cityName?: string;
    tripType?: 'one_way' | 'round_trip';
    passengerCount?: number;
    city?: string;
    model?: string;
    date?: string;
  };
}

export interface AssistantCardRow {
  label: string;
  value: string;
  highlight?: boolean;
}

export interface AssistantResponseCard {
  title: string;
  subtitle?: string;
  badge?: string;
  rows: AssistantCardRow[];
}

export interface AssistantChatReply {
  reply: string;
  intent: string;
  context: AssistantChatContext;
  quickReplies: string[];
  card?: AssistantResponseCard;
  action?: AssistantBookingAction;
  secondaryAction?: AssistantBookingAction;
}

const FALLBACK_MESSAGE =
  'Maaf, saya belum memahami pertanyaan tersebut. Silakan pilih layanan di bawah ini atau lanjutkan pemesanan melalui website kami.';

const FALLBACK_OPTIONS = [
  'Travel',
  'Rental Mobil',
  'Informasi Pembayaran',
  'Cara Pemesanan',
  'Hubungi Customer Service',
];

const DEFAULT_QUICK_QUESTIONS = [
  'Berapa tarif Travel?',
  'Rute Travel tersedia?',
  'Saya ingin booking Travel.',
  'Berapa harga Rental Mobil?',
  'Bagaimana cara pembayaran?',
  'Bagaimana cara booking?',
];

function formatRupiah(amount: number): string {
  return `Rp${Math.round(Number(amount) || 0).toLocaleString('id-ID')}`;
}

function normalizeText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s/-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripCityPrefix(name: string): string {
  return normalizeText(name)
    .replace(/^(kota|kabupaten|kab)\s+/i, '')
    .trim();
}

function tokenize(text: string): string[] {
  const stopWords = new Set([
    'yang',
    'di',
    'ke',
    'dari',
    'dan',
    'atau',
    'untuk',
    'saya',
    'mau',
    'ingin',
    'bisa',
    'apa',
    'ada',
    'ya',
    'dong',
    'kak',
    'min',
    'admin',
    'halo',
    'hai',
    'tolong',
    'tanya',
    'bagaimana',
    'gimana',
    'berapa',
    'apakah',
    'itu',
    'ini',
  ]);
  return normalizeText(text)
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));
}

function extractTripType(text: string): 'one_way' | 'round_trip' | null {
  const norm = normalizeText(text);
  if (
    /\b(pp|pulang[\s-]*pergi|pergi[\s-]*pulang|round[\s-]*trip|bolak[\s-]*balik|2\s*arah|dua\s*arah)\b/i.test(
      norm
    )
  ) {
    return 'round_trip';
  }
  if (
    /\b(sekali\s*jalan|one[\s-]*way|1\s*arah|satu\s*arah|pergi\s*saja|berangkat\s*saja)\b/i.test(
      norm
    )
  ) {
    return 'one_way';
  }
  return null;
}

const INDONESIAN_NUMBERS: Record<string, number> = {
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sepuluh: 10,
};

function extractPassengerCount(text: string, expectingNumber: boolean): number | null {
  const norm = normalizeText(text);

  // Explicit passenger phrases: "3 orang", "2 penumpang", "4 org", "3 kursi", "3 pax"
  const explicitMatch = norm.match(/\b(\d{1,2})\s*(orang|org|penumpang|pax|kursi|seat)\b/i);
  if (explicitMatch) {
    const val = Number(explicitMatch[1]);
    if (Number.isInteger(val) && val >= 0 && val <= 99) return val;
  }

  // Word-number passenger phrases: "tiga orang", "dua penumpang"
  const wordExplicit = norm.match(
    /\b(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)\s*(orang|org|penumpang|pax|kursi|seat)\b/i
  );
  if (wordExplicit) {
    return INDONESIAN_NUMBERS[wordExplicit[1].toLowerCase()] ?? null;
  }

  // Standalone number when assistant just asked for passenger count
  if (expectingNumber) {
    const standalone = norm.match(/^\s*(\d{1,2})\s*$/);
    if (standalone) {
      const val = Number(standalone[1]);
      if (Number.isInteger(val) && val >= 0 && val <= 99) return val;
    }
    const wordOnly = norm.match(/^(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh)$/i);
    if (wordOnly) {
      return INDONESIAN_NUMBERS[wordOnly[1].toLowerCase()] ?? null;
    }
  }

  return null;
}

function extractRequestedDate(text: string, getLocalDateString: (offset?: number) => string): string | null {
  const norm = normalizeText(text);
  if (/\bbesok\b/.test(norm)) return getLocalDateString(1);
  if (/\blusa\b/.test(norm)) return getLocalDateString(2);
  if (/\bhari\s*ini\b/.test(norm)) return getLocalDateString(0);

  const iso = norm.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const dmy = norm.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${mm}-${dd}`;
  }
  return null;
}

interface DbCityRow {
  id: string;
  province_id: string;
  province_name: string;
  province_active: number;
  name: string;
  office_name: string;
  office_address: string;
  base_fare: number;
  city_active: number;
  route_id: string | null;
  outbound_distance_km: number | null;
  outbound_duration_min: number | null;
  return_distance_km: number | null;
  return_duration_min: number | null;
  round_trip_distance_km: number | null;
  round_trip_duration_min: number | null;
  approval_status: string | null;
  route_active: number | null;
}

function findMatchingDbCity(message: string, cities: DbCityRow[]): DbCityRow | null {
  const norm = normalizeText(message);
  if (!norm) return null;

  // Prefer exact / longest match first so "Kota Malang" beats shorter partial substrings
  const scored: Array<{ city: DbCityRow; score: number }> = [];
  for (const c of cities) {
    const full = normalizeText(c.name);
    const core = stripCityPrefix(c.name);
    if (!core || core.length < 3) continue;

    // Avoid matching origin "surabaya" as destination when user writes "dari surabaya ke ..."
    const withoutOrigin = norm.replace(/\bdari\s+surabaya\b/g, ' ').replace(/\bsurabaya\s+ev\s+rent\b/g, ' ');

    const fullRegex = new RegExp(`\\b${full.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    const coreRegex = new RegExp(`\\b${core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');

    if (fullRegex.test(withoutOrigin)) {
      scored.push({ city: c, score: 100 + full.length + (c.approval_status === 'approved' && c.route_active === 1 ? 10 : 0) });
    } else if (coreRegex.test(withoutOrigin)) {
      scored.push({ city: c, score: 60 + core.length + (c.approval_status === 'approved' && c.route_active === 1 ? 10 : 0) });
    }
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);
  return scored[0].city;
}

const KNOWN_JAVA_DESTINATIONS = [
  'malang',
  'batu',
  'sidoarjo',
  'gresik',
  'mojokerto',
  'jombang',
  'kediri',
  'blitar',
  'tulungagung',
  'trenggalek',
  'nganjuk',
  'madiun',
  'magetan',
  'ngawi',
  'ponorogo',
  'pacitan',
  'pasuruan',
  'probolinggo',
  'lumajang',
  'jember',
  'bondowoso',
  'situbondo',
  'banyuwangi',
  'lamongan',
  'tuban',
  'bojonegoro',
  'bangkalan',
  'sampang',
  'pamekasan',
  'sumenep',
  'semarang',
  'solo',
  'surakarta',
  'yogyakarta',
  'jogja',
  'magelang',
  'salatiga',
  'kudus',
  'jepara',
  'pati',
  'rembang',
  'blora',
  'pekalongan',
  'tegal',
  'purwokerto',
  'cilacap',
  'klaten',
  'sragen',
  'wonogiri',
  'karanganyar',
  'boyolali',
  'demak',
  'kendal',
  'ungaran',
  'kebumen',
  'purworejo',
];

function extractUnlistedDestinationName(message: string): string | null {
  const norm = normalizeText(message)
    .replace(/\bdari\s+surabaya\b/g, ' ')
    .replace(/\bsurabaya\s+ev\s+rent\b/g, ' ');

  for (const city of KNOWN_JAVA_DESTINATIONS) {
    const rx = new RegExp(`\\b${city}\\b`, 'i');
    if (rx.test(norm)) {
      return city.charAt(0).toUpperCase() + city.slice(1);
    }
  }

  // Fallback pattern: "ke <kata>" or "menuju <kata>" when clearly asking travel
  const destPattern = norm.match(
    /\b(?:ke|menuju|tujuan)\s+(?:kota\s+|kabupaten\s+|kab\s+)?([a-z]{3,24})\b/i
  );
  if (destPattern) {
    const candidate = destPattern[1].toLowerCase();
    const ignored = new Set([
      'bandara',
      'halaman',
      'website',
      'admin',
      'sana',
      'sini',
      'mana',
      'luar',
      'dalam',
      'surabaya',
      'tempat',
      'lokasi',
      'rumah',
      'hotel',
      'kantor',
    ]);
    if (!ignored.has(candidate)) {
      return candidate.charAt(0).toUpperCase() + candidate.slice(1);
    }
  }

  return null;
}

function sanitizeIncomingContext(raw: unknown): AssistantChatContext {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const ctx: AssistantChatContext = {};
  if (obj.flow === 'travel' || obj.flow === 'rental') ctx.flow = obj.flow;
  if (typeof obj.cityId === 'string' && obj.cityId.length <= 80) ctx.cityId = obj.cityId;
  if (typeof obj.cityName === 'string' && obj.cityName.length <= 80) ctx.cityName = obj.cityName;
  if (typeof obj.provinceId === 'string' && obj.provinceId.length <= 80) ctx.provinceId = obj.provinceId;
  if (obj.tripType === 'one_way' || obj.tripType === 'round_trip') ctx.tripType = obj.tripType;
  if (typeof obj.passengerCount === 'number' && Number.isInteger(obj.passengerCount) && obj.passengerCount >= 1 && obj.passengerCount <= 50) {
    ctx.passengerCount = obj.passengerCount;
  }
  if (typeof obj.rentalCity === 'string' && obj.rentalCity.length <= 50) ctx.rentalCity = obj.rentalCity;
  if (typeof obj.rentalDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.rentalDate)) {
    ctx.rentalDate = obj.rentalDate;
  }
  return ctx;
}

async function getTravelSettings() {
  const row = await dbAdapter.get<any>(`SELECT * FROM travel_settings WHERE id = 'default'`);
  return {
    isActive: row ? Boolean(row.is_active) : true,
    serviceName: row?.service_name || 'Travel Surabaya EV',
    minPassengers: Math.max(1, Number(row?.min_passengers || 1)),
    maxPassengers: Math.max(1, Number(row?.max_passengers || 4)),
    defaultBaseFare: Math.max(0, Number(row?.base_fare || 0)),
    ratePerKm: Math.max(0, Number(row?.rate_per_km || 0)),
    allowOneWay: row ? Boolean(row.allow_one_way) : true,
    allowRoundTrip: row ? Boolean(row.allow_round_trip) : true,
  };
}

async function getAllCitiesWithRoutes(): Promise<DbCityRow[]> {
  return dbAdapter.all<DbCityRow>(
    `SELECT
       c.id,
       c.province_id,
       p.name AS province_name,
       p.is_active AS province_active,
       c.name,
       c.office_name,
       c.office_address,
       c.base_fare,
       c.is_active AS city_active,
       r.id AS route_id,
       r.outbound_distance_km,
       r.outbound_duration_min,
       r.return_distance_km,
       r.return_duration_min,
       r.round_trip_distance_km,
       r.round_trip_duration_min,
       r.approval_status,
       r.is_active AS route_active
     FROM travel_cities c
     INNER JOIN travel_provinces p ON p.id = c.province_id
     LEFT JOIN travel_city_routes r ON r.city_id = c.id
     ORDER BY p.name ASC, c.name ASC`
  );
}

async function buildRentalInfoReply(
  message: string,
  prevCtx: AssistantChatContext,
  getLocalDateString: (offset?: number) => string
): Promise<AssistantChatReply> {
  const norm = normalizeText(message);
  const requestedDate = extractRequestedDate(message, getLocalDateString) || prevCtx.rentalDate;
  const requestedCity = /\bsidoarjo\b/i.test(norm)
    ? 'Sidoarjo'
    : /\bsurabaya\b/i.test(norm)
    ? 'Surabaya'
    : prevCtx.rentalCity || undefined;

  // Query ONLY active non-maintenance vehicles & official rental_pricing from DB
  const vehicles = await dbAdapter.all<{
    model: string;
    total_units: number;
  }>(
    `SELECT
       model,
       COUNT(*) AS total_units
     FROM vehicles
     WHERE is_active = 1 AND in_maintenance = 0
     GROUP BY model
     ORDER BY model ASC`
  );

  const pricing = await dbAdapter.all<{
    vehicle_model: string;
    city: string;
    duration_hours: number;
    km_limit: number;
    price: number;
  }>(
    `SELECT vehicle_model, city, duration_hours, km_limit, price
     FROM rental_pricing
     WHERE is_active = 1
     ORDER BY city ASC, duration_hours ASC`
  );

  const filteredPricing = requestedCity
    ? pricing.filter((p) => p.city.toLowerCase() === requestedCity.toLowerCase())
    : pricing;

  const activeTotalUnits = vehicles.reduce((acc, v) => acc + Number(v.total_units || 0), 0);

  let availabilityText = '';
  if (requestedDate) {
    const bookedRow = await dbAdapter.get<{ booked: number }>(
      `SELECT COUNT(*) AS booked
       FROM bookings
       WHERE service_type = 'rental'
         AND booking_date = ?
         AND booking_status != 'cancelled'
         AND payment_status NOT IN ('failed', 'expired', 'cancelled')`,
      [requestedDate]
    );
    const bookedCount = Number(bookedRow?.booked || 0);
    const remaining = Math.max(0, activeTotalUnits - bookedCount);
    availabilityText =
      remaining > 0
        ? `\n\nKetersediaan tanggal ${requestedDate}: tersedia ${remaining} unit mobil listrik siap jalan.`
        : `\n\nKetersediaan tanggal ${requestedDate}: saat ini seluruh unit sedang penuh pada tanggal tersebut. Anda dapat memilih tanggal lain di halaman pemesanan.`;
  }

  if (vehicles.length === 0 || pricing.length === 0) {
    return {
      intent: 'rental_info',
      context: { flow: 'rental', rentalCity: requestedCity, rentalDate: requestedDate },
      reply:
        'Saat ini data kendaraan atau paket harga Rental Mobil sedang diperbarui oleh admin. Anda dapat menghubungi Customer Service kami untuk informasi ketersediaan terbaru.',
      quickReplies: ['Hubungi Customer Service', 'Berapa tarif Travel?', 'Bagaimana cara pembayaran?'],
      action: { type: 'contact_cs', label: 'Hubungi CS Ana' },
    };
  }

  const fleetSummary = vehicles
    .map((v) => `${v.model} (${v.total_units} unit siap jalan)`)
    .join(', ');

  const cardRows: AssistantCardRow[] = [
    { label: 'Armada Listrik', value: vehicles.map((v) => `${v.model} (${v.total_units} unit)`).join(', ') },
    { label: 'Area Layanan', value: requestedCity || 'Surabaya & Sidoarjo (Termasuk Driver)' },
  ];

  const groupedByCity = new Map<string, typeof filteredPricing>();
  for (const p of filteredPricing) {
    const list = groupedByCity.get(p.city) || [];
    list.push(p);
    groupedByCity.set(p.city, list);
  }

  for (const [cityName, items] of groupedByCity.entries()) {
    const summary = items
      .map((i) => `${i.duration_hours} jam: ${formatRupiah(i.price)}`)
      .join(' · ');
    cardRows.push({ label: `Tarif ${cityName}`, value: summary, highlight: true });
  }

  const replyText =
    `Surabaya EV Rent menyediakan layanan Rental Mobil Listrik dengan driver profesional untuk wilayah Surabaya & Sidoarjo.\n\n` +
    `Armada tersedia: ${fleetSummary}.` +
    availabilityText +
    `\n\nJika ingin mengecek ketersediaan tanggal tertentu, silakan ketik tanggal penggunaan (misalnya "besok" atau "2026-12-10"), atau klik Pesan Sekarang untuk langsung memilih paket.`;

  return {
    intent: 'rental_info',
    context: {
      flow: 'rental',
      rentalCity: requestedCity,
      rentalDate: requestedDate,
    },
    reply: replyText,
    quickReplies: requestedCity
      ? ['Cek ketersediaan besok', 'Bagaimana cara pembayaran?', 'Berapa tarif Travel?']
      : ['Tarif Rental Surabaya', 'Tarif Rental Sidoarjo', 'Cek ketersediaan besok'],
    card: {
      title: 'Layanan Rental Mobil Listrik',
      subtitle: 'Harga resmi dari sistem (sudah termasuk driver & baterai penuh)',
      badge: `${activeTotalUnits} Unit Aktif`,
      rows: cardRows,
    },
    action: {
      type: 'book_rental',
      label: 'Pesan Sekarang',
      prefill: {
        city: requestedCity || 'Surabaya',
        model: vehicles[0]?.model,
        date: requestedDate,
      },
    },
  };
}

async function handleTravelConversation(
  message: string,
  prevCtx: AssistantChatContext,
  matchedCity: DbCityRow | null,
  unlistedCityName: string | null
): Promise<AssistantChatReply> {
  const settings = await getTravelSettings();
  if (!settings.isActive) {
    return {
      intent: 'travel_unavailable',
      context: {},
      reply:
        'Mohon maaf, layanan Travel Surabaya EV Rent saat ini sedang tidak aktif. Anda tetap dapat menggunakan layanan Rental Mobil Listrik kami.',
      quickReplies: ['Berapa harga Rental Mobil?', 'Hubungi Customer Service'],
      action: { type: 'book_rental', label: 'Lihat Rental Mobil' },
    };
  }

  const allCities = await getAllCitiesWithRoutes();
  const approvedCities = allCities.filter(
    (c) =>
      c.province_active === 1 &&
      c.city_active === 1 &&
      c.approval_status === 'approved' &&
      c.route_active === 1
  );

  // Resolve target city from current message or carried context
  let activeCity: DbCityRow | null = matchedCity;
  if (!activeCity && prevCtx.flow === 'travel' && prevCtx.cityId) {
    activeCity = allCities.find((c) => c.id === prevCtx.cityId) || null;
  }

  const expectingPassengers =
    prevCtx.flow === 'travel' && Boolean(activeCity) && Boolean(prevCtx.tripType) && !prevCtx.passengerCount;

  const extractedTrip = extractTripType(message);
  const extractedPax = extractPassengerCount(message, expectingPassengers);

  // Reset trip/pax if user explicitly switches to a brand-new city
  const switchedCity = Boolean(matchedCity && prevCtx.cityId && matchedCity.id !== prevCtx.cityId);
  const tripType = extractedTrip || (switchedCity ? undefined : prevCtx.tripType);
  const passengerCount =
    extractedPax !== null ? extractedPax : switchedCity ? undefined : prevCtx.passengerCount;

  // Case 1: User mentioned a city that is NOT in our database yet
  if (!matchedCity && unlistedCityName) {
    const availableNames = approvedCities.slice(0, 5).map((c) => c.name);
    const availableHint =
      availableNames.length > 0
        ? `\n\nRute Travel resmi yang saat ini tersedia: ${availableNames.join(', ')}.`
        : '\n\nSaat ini belum ada rute Travel yang aktif disetujui admin.';

    return {
      intent: 'travel_route_not_found',
      context: { flow: 'travel' },
      reply: `Maaf, rute atau tarif Travel dari Surabaya menuju ${unlistedCityName} saat ini belum tersedia di sistem kami.${availableHint}`,
      quickReplies:
        availableNames.length > 0
          ? [...availableNames.slice(0, 3).map((n) => `Travel ke ${n}`), 'Berapa harga Rental Mobil?']
          : ['Berapa harga Rental Mobil?', 'Hubungi Customer Service'],
      action:
        approvedCities.length > 0
          ? { type: 'book_travel', label: 'Lihat Halaman Travel' }
          : { type: 'contact_cs', label: 'Hubungi CS Ana' },
    };
  }

  // Case 2: No destination city selected yet — show available approved routes from DB
  if (!activeCity) {
    if (approvedCities.length === 0) {
      return {
        intent: 'travel_routes_empty',
        context: { flow: 'travel' },
        reply:
          'Saat ini belum ada rute Travel yang aktif dan disetujui admin sehingga daftar tarif Travel belum dapat ditampilkan. Silakan cek kembali nanti atau hubungi Customer Service kami.',
        quickReplies: ['Berapa harga Rental Mobil?', 'Bagaimana cara pembayaran?', 'Hubungi Customer Service'],
        action: { type: 'contact_cs', label: 'Hubungi CS Ana' },
      };
    }

    const routeRows: AssistantCardRow[] = approvedCities.slice(0, 8).map((c) => {
      const sampleFare = calculateTravelFare({
        cityBaseFare: c.base_fare,
        defaultBaseFare: settings.defaultBaseFare,
        ratePerKm: settings.ratePerKm,
        outboundDistanceKm: Number(c.outbound_distance_km || 0),
        returnDistanceKm: Number(c.return_distance_km || 0),
        passengerCount: 1,
        tripType: 'one_way',
      });
      return {
        label: `Surabaya → ${c.name}`,
        value:
          sampleFare.perPassengerOneWay > 0
            ? `${formatRupiah(sampleFare.perPassengerOneWay)}/org · ${Number(c.outbound_distance_km || 0).toFixed(0)} km`
            : 'Tarif belum tersedia',
        highlight: sampleFare.perPassengerOneWay > 0,
      };
    });

    return {
      intent: 'travel_route_list',
      context: { flow: 'travel', tripType, passengerCount },
      reply:
        `Layanan Travel Surabaya EV Rent berangkat dari ${TRAVEL_FIXED_ORIGIN.shortName}. ` +
        `Minimal pemesanan saat ini ${settings.minPassengers} penumpang (maks. ${settings.maxPassengers} penumpang).\n\n` +
        `Kota/kabupaten tujuan mana yang ingin Anda tuju? Silakan pilih di bawah atau ketik nama kotanya.`,
      quickReplies: approvedCities.slice(0, 5).map((c) => `Travel ke ${c.name}`),
      card: {
        title: `Rute Travel Aktif (${approvedCities.length} Tujuan)`,
        subtitle: 'Tarif resmi per penumpang sekali jalan',
        badge: `Min. ${settings.minPassengers} Org`,
        rows: routeRows,
      },
      action: { type: 'book_travel', label: 'Buka Halaman Travel' },
    };
  }

  // Case 3: City exists in DB, verify approval & active status strictly!
  const isRouteApproved =
    activeCity.province_active === 1 &&
    activeCity.city_active === 1 &&
    activeCity.approval_status === 'approved' &&
    activeCity.route_active === 1 &&
    Boolean(activeCity.route_id);

  if (!isRouteApproved) {
    return {
      intent: 'travel_route_unapproved',
      context: { flow: 'travel' },
      reply:
        `Maaf, rute Travel Surabaya menuju ${activeCity.name} (${activeCity.province_name}) saat ini belum disetujui admin sehingga tarif belum dapat ditampilkan. ` +
        `Silakan pilih kota tujuan lain yang sudah aktif atau hubungi Customer Service kami.`,
      quickReplies: [
        ...approvedCities.slice(0, 3).map((c) => `Travel ke ${c.name}`),
        'Hubungi Customer Service',
      ],
      action: { type: 'contact_cs', label: 'Hubungi CS Ana' },
    };
  }

  // Case 4: Verify official selling fare is configured (> 0) — NEVER fall back to internal taxi rate!
  const probeFare = calculateTravelFare({
    cityBaseFare: activeCity.base_fare,
    defaultBaseFare: settings.defaultBaseFare,
    ratePerKm: settings.ratePerKm,
    outboundDistanceKm: Number(activeCity.outbound_distance_km || 0),
    returnDistanceKm: Number(activeCity.return_distance_km || 0),
    passengerCount: settings.minPassengers,
    tripType: 'one_way',
  });

  if (probeFare.finalTotalAmount <= 0 || probeFare.perPassengerOneWay <= 0) {
    return {
      intent: 'travel_fare_unavailable',
      context: { flow: 'travel' },
      reply:
        `Maaf, tarif resmi untuk rute Surabaya menuju ${activeCity.name} saat ini belum tersedia sehingga estimasi harga belum dapat ditampilkan. Silakan hubungi Customer Service kami untuk informasi lebih lanjut.`,
      quickReplies: ['Rute Travel tersedia?', 'Berapa harga Rental Mobil?', 'Hubungi Customer Service'],
      action: { type: 'contact_cs', label: 'Hubungi CS Ana' },
    };
  }

  // Case 5: Ask for Trip Type (Sekali Jalan vs Pulang-Pergi) if missing
  if (!tripType) {
    const tripQuickReplies: string[] = [];
    if (settings.allowOneWay) tripQuickReplies.push('Sekali Jalan');
    if (settings.allowRoundTrip) tripQuickReplies.push('Pulang-Pergi (PP)');

    return {
      intent: 'travel_ask_trip_type',
      context: {
        flow: 'travel',
        provinceId: activeCity.province_id,
        cityId: activeCity.id,
        cityName: activeCity.name,
        passengerCount,
      },
      reply: `Baik, untuk perjalanan Travel Surabaya menuju ${activeCity.name}, apakah Anda ingin melakukan perjalanan Sekali Jalan atau Pulang-Pergi (PP)?`,
      quickReplies: tripQuickReplies.length > 0 ? tripQuickReplies : ['Sekali Jalan', 'Pulang-Pergi (PP)'],
    };
  }

  // Verify selected trip type is allowed by admin settings
  if (tripType === 'one_way' && !settings.allowOneWay) {
    return {
      intent: 'travel_trip_type_disabled',
      context: {
        flow: 'travel',
        provinceId: activeCity.province_id,
        cityId: activeCity.id,
        cityName: activeCity.name,
      },
      reply: 'Saat ini layanan Travel hanya melayani perjalanan Pulang-Pergi (PP). Apakah Anda ingin menghitung tarif Pulang-Pergi?',
      quickReplies: ['Pulang-Pergi (PP)', 'Berapa harga Rental Mobil?'],
    };
  }
  if (tripType === 'round_trip' && !settings.allowRoundTrip) {
    return {
      intent: 'travel_trip_type_disabled',
      context: {
        flow: 'travel',
        provinceId: activeCity.province_id,
        cityId: activeCity.id,
        cityName: activeCity.name,
      },
      reply: 'Saat ini layanan Travel hanya melayani perjalanan Sekali Jalan. Apakah Anda ingin menghitung tarif Sekali Jalan?',
      quickReplies: ['Sekali Jalan', 'Berapa harga Rental Mobil?'],
    };
  }

  // Case 6: Ask for Passenger Count if missing
  if (passengerCount === undefined) {
    const paxOptions: string[] = [];
    for (let n = settings.minPassengers; n <= Math.min(settings.maxPassengers, settings.minPassengers + 3); n++) {
      paxOptions.push(`${n} orang`);
    }
    const tripLabel = tripType === 'round_trip' ? 'Pulang-Pergi (PP)' : 'Sekali Jalan';
    return {
      intent: 'travel_ask_passengers',
      context: {
        flow: 'travel',
        provinceId: activeCity.province_id,
        cityId: activeCity.id,
        cityName: activeCity.name,
        tripType,
      },
      reply:
        `Baik, untuk perjalanan ${tripLabel} Surabaya menuju ${activeCity.name}, berapa jumlah penumpangnya? ` +
        `(Minimal ${settings.minPassengers} orang, maksimal ${settings.maxPassengers} orang)`,
      quickReplies: paxOptions,
    };
  }

  // Case 7: Enforce Backend Minimum & Maximum Passenger Validation!
  if (passengerCount < settings.minPassengers) {
    const paxOptions: string[] = [];
    for (let n = settings.minPassengers; n <= Math.min(settings.maxPassengers, settings.minPassengers + 2); n++) {
      paxOptions.push(`${n} orang`);
    }
    return {
      intent: 'travel_passengers_below_min',
      context: {
        flow: 'travel',
        provinceId: activeCity.province_id,
        cityId: activeCity.id,
        cityName: activeCity.name,
        tripType,
      },
      reply:
        `Mohon maaf, jumlah minimal pemesanan Travel saat ini adalah ${settings.minPassengers} penumpang ` +
        `(Anda memasukkan ${passengerCount} penumpang). Silakan masukkan minimal ${settings.minPassengers} penumpang agar saya dapat menghitung tarif resminya.`,
      quickReplies: paxOptions,
    };
  }

  if (passengerCount > settings.maxPassengers) {
    return {
      intent: 'travel_passengers_above_max',
      context: {
        flow: 'travel',
        provinceId: activeCity.province_id,
        cityId: activeCity.id,
        cityName: activeCity.name,
        tripType,
      },
      reply:
        `Maksimal pemesanan dalam satu transaksi Travel adalah ${settings.maxPassengers} penumpang. ` +
        `Silakan masukkan jumlah antara ${settings.minPassengers} hingga ${settings.maxPassengers} penumpang.`,
      quickReplies: [`${settings.maxPassengers} orang`, `${settings.minPassengers} orang`],
    };
  }

  // Case 8: Authoritative Backend Fare Calculation (Zero internal taxi data exposed!)
  const outboundKm = Number(activeCity.outbound_distance_km || 0);
  const returnKm = Number(activeCity.return_distance_km || outboundKm);
  const outboundMin = Number(activeCity.outbound_duration_min || 0);
  const returnMin = Number(activeCity.return_duration_min || outboundMin);

  const fare = calculateTravelFare({
    cityBaseFare: activeCity.base_fare,
    defaultBaseFare: settings.defaultBaseFare,
    ratePerKm: settings.ratePerKm,
    outboundDistanceKm: outboundKm,
    returnDistanceKm: returnKm,
    passengerCount,
    tripType,
  });

  const totalDistanceKm =
    tripType === 'round_trip'
      ? Number(activeCity.round_trip_distance_km || outboundKm + returnKm)
      : outboundKm;
  const totalDurationMin =
    tripType === 'round_trip'
      ? Number(activeCity.round_trip_duration_min || outboundMin + returnMin)
      : outboundMin;
  const tripLabel = tripType === 'round_trip' ? 'Pulang-Pergi (PP)' : 'Sekali Jalan';
  const perPassengerDisplay =
    tripType === 'round_trip'
      ? fare.perPassengerOneWay + fare.perPassengerReturn
      : fare.perPassengerOneWay;

  return {
    intent: 'travel_quote_result',
    context: {
      flow: 'travel',
      provinceId: activeCity.province_id,
      cityId: activeCity.id,
      cityName: activeCity.name,
      tripType,
      passengerCount,
    },
    reply:
      `Baik, berikut informasi tarif resmi Travel Surabaya menuju ${activeCity.name} (${tripLabel}) untuk ${passengerCount} penumpang.\n\n` +
      `Total tarif resmi: ${formatRupiah(fare.finalTotalAmount)}. Klik tombol "Pesan Sekarang" di bawah untuk melanjutkan ke formulir pemesanan — data tujuan, jenis perjalanan, dan jumlah penumpang akan terisi otomatis dan masih dapat Anda ubah sebelum konfirmasi.`,
    quickReplies: [
      tripType === 'one_way' ? 'Ubah ke Pulang-Pergi (PP)' : 'Ubah ke Sekali Jalan',
      'Bagaimana cara pembayaran?',
      'Rute Travel tersedia?',
    ],
    card: {
      title: `Surabaya → ${activeCity.name}`,
      subtitle: `${activeCity.province_name} · Berangkat dari ${TRAVEL_FIXED_ORIGIN.shortName}`,
      badge: tripLabel,
      rows: [
        { label: 'Jenis Perjalanan', value: tripLabel },
        { label: 'Jumlah Penumpang', value: `${passengerCount} orang` },
        { label: 'Jarak & Estimasi', value: `${totalDistanceKm.toFixed(1)} km · ${formatDurationId(totalDurationMin)}` },
        { label: 'Tarif / Penumpang', value: formatRupiah(perPassengerDisplay) },
        { label: 'Total Tarif Resmi', value: formatRupiah(fare.finalTotalAmount), highlight: true },
      ],
    },
    action: {
      type: 'book_travel',
      label: 'Pesan Sekarang',
      prefill: {
        provinceId: activeCity.province_id,
        cityId: activeCity.id,
        cityName: activeCity.name,
        tripType,
        passengerCount,
      },
    },
  };
}

async function matchAdminFaq(message: string): Promise<{
  id: string;
  question: string;
  answer: string;
  category: string;
  score: number;
} | null> {
  const normMsg = normalizeText(message);
  const msgTokens = tokenize(message);
  if (!normMsg) return null;

  const faqs = await dbAdapter.all<{
    id: string;
    question: string;
    keywords: string;
    answer: string;
    category: string;
  }>(
    `SELECT id, question, keywords, answer, category
     FROM assistant_faqs
     WHERE is_active = 1
     ORDER BY sort_order ASC, created_at ASC`
  );

  let best: { id: string; question: string; answer: string; category: string; score: number } | null = null;

  for (const faq of faqs) {
    let score = 0;
    const normQ = normalizeText(faq.question);

    // Exact or strong question match
    if (normQ && (normMsg === normQ || normMsg.includes(normQ) || normQ.includes(normMsg))) {
      score += 50;
    }

    // Comma-separated keyword phrase matching
    const keywordPhrases = String(faq.keywords || '')
      .split(/[,;\n]+/)
      .map((k) => normalizeText(k))
      .filter((k) => k.length >= 2);

    for (const phrase of keywordPhrases) {
      if (phrase.includes(' ')) {
        if (normMsg.includes(phrase)) score += 30;
      } else {
        const rx = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        if (rx.test(normMsg)) score += 18;
      }
    }

    // Token overlap against FAQ question
    const qTokens = tokenize(faq.question);
    let overlap = 0;
    for (const t of msgTokens) {
      if (qTokens.includes(t)) overlap++;
    }
    if (qTokens.length > 0 && overlap > 0) {
      score += Math.round((overlap / Math.max(2, qTokens.length)) * 28);
    }

    if (score >= 18 && (!best || score > best.score)) {
      best = {
        id: faq.id,
        question: faq.question,
        answer: faq.answer,
        category: faq.category,
        score,
      };
    }
  }

  return best;
}

export function createAssistantRouter(deps: AssistantRouterDeps) {
  const router = express.Router();

  const chatLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 90,
    keyPrefix: 'assistant_chat',
    message: 'Terlalu banyak pesan dalam waktu singkat. Mohon tunggu sebentar.',
  });

  // =========================================================================
  // 1. PUBLIC CHATBOT ENDPOINT (100% Free Rule/Intent + Live Database Engine)
  // =========================================================================
  router.post('/assistant/chat', chatLimiter, async (req: Request, res: Response) => {
    try {
      const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      if (!rawMessage) {
        return res.status(400).json({
          success: false,
          message: 'Pesan tidak boleh kosong.',
        });
      }
      if (rawMessage.length > 500) {
        return res.status(400).json({
          success: false,
          message: 'Pesan terlalu panjang (maksimal 500 karakter).',
        });
      }

      const prevCtx = sanitizeIncomingContext(req.body?.context);
      const norm = normalizeText(rawMessage);

      // Greeting check (only when pure greeting without service intent)
      const isPureGreeting =
        /^(halo|hai|hello|hi|selamat\s+(pagi|siang|sore|malam)|assalamualaikum|permisi|p|tes|test)$/i.test(
          norm
        );
      if (isPureGreeting) {
        const reply: AssistantChatReply = {
          intent: 'greeting',
          context: {},
          reply:
            'Halo! Selamat datang di EV Rent Assistant dari Surabaya EV Rent. Saya siap membantu cek tarif Travel, ketersediaan Rental Mobil Listrik, cara pemesanan, dan pembayaran ArtoPay. Ada yang bisa saya bantu hari ini?',
          quickReplies: DEFAULT_QUICK_QUESTIONS,
        };
        return res.json({ success: true, data: reply });
      }

      // Direct CS escalation intent
      if (
        /\b(hubungi\s*(cs|customer\s*service|admin)|bicara\s*dengan\s*(cs|admin)|whatsapp|wa\s*cs|nomor\s*(cs|wa|telepon)|kontak\s*cs|cs\s*ana)\b/i.test(
          norm
        )
      ) {
        const reply: AssistantChatReply = {
          intent: 'contact_cs',
          context: {},
          reply:
            'Anda dapat langsung menghubungi Customer Service resmi kami (CS Ana · Smart Journey) di nomor 0852-1234-7289 atau melalui tombol WhatsApp di bawah ini.',
          quickReplies: ['Berapa tarif Travel?', 'Berapa harga Rental Mobil?', 'Bagaimana cara pembayaran?'],
          action: { type: 'contact_cs', label: 'Chat CS Ana via WhatsApp' },
        };
        return res.json({ success: true, data: reply });
      }

      // Check Booking / Tracker intent
      if (/\b(cek\s*booking|lacak\s*(booking|pesanan|order)|status\s*(booking|pesanan|bayar)|unduh\s*invoice|download\s*invoice)\b/i.test(norm)) {
        const faqMatch = await matchAdminFaq(rawMessage);
        const reply: AssistantChatReply = {
          intent: 'booking_tracker',
          context: {},
          reply:
            faqMatch?.answer ||
            'Anda dapat mengecek status pemesanan dan mengunduh Invoice PDF resmi melalui fitur Cek Booking dengan memasukkan nomor booking Anda.',
          quickReplies: ['Berapa tarif Travel?', 'Berapa harga Rental Mobil?', 'Hubungi Customer Service'],
          action: { type: 'open_tracker', label: 'Buka Cek Booking' },
        };
        return res.json({ success: true, data: reply });
      }

      // Payment / ArtoPay intent (prioritize Admin FAQ if active)
      const isPaymentIntent =
        /\b(pembayaran|bayar|artopay|qris|virtual\s*account|transfer|metode\s*bayar|informasi\s*pembayaran)\b/i.test(
          norm
        );
      if (isPaymentIntent) {
        const faqMatch = await matchAdminFaq(rawMessage);
        const reply: AssistantChatReply = {
          intent: 'payment_info',
          context: {},
          reply:
            faqMatch?.answer ||
            'Pembayaran Rental Mobil dan Travel di Surabaya EV Rent diproses secara resmi dan otomatis melalui Payment Link ArtoPay (QRIS, Virtual Account Bank, dan e-Wallet). Status pesanan langsung terverifikasi otomatis dan Invoice PDF siap diunduh setelah lunas.',
          quickReplies: ['Bagaimana cara booking?', 'Berapa tarif Travel?', 'Berapa harga Rental Mobil?'],
        };
        return res.json({ success: true, data: reply });
      }

      // How-to-book intent
      const isHowToBookIntent =
        /\b(cara\s*(booking|pesan|pemesanan|sewa|order)|langkah\s*(booking|pemesanan)|bagaimana\s*cara\s*(booking|pesan))\b/i.test(
          norm
        );
      if (isHowToBookIntent) {
        const faqMatch = await matchAdminFaq(rawMessage);
        const reply: AssistantChatReply = {
          intent: 'how_to_book',
          context: {},
          reply:
            faqMatch?.answer ||
            'Anda dapat memesan Rental Mobil atau Travel langsung melalui website: pilih layanan, tentukan rute/paket dan jadwal, isi data kontak, lalu selesaikan pembayaran melalui ArtoPay Payment Link.',
          quickReplies: ['Saya ingin booking Travel.', 'Berapa harga Rental Mobil?', 'Bagaimana cara pembayaran?'],
          action: { type: 'book_travel', label: 'Pesan Travel' },
          secondaryAction: { type: 'book_rental', label: 'Pesan Rental' },
        };
        return res.json({ success: true, data: reply });
      }

      // Load cities for destination matching
      const allCities = await getAllCitiesWithRoutes();
      const matchedDbCity = findMatchingDbCity(rawMessage, allCities);
      const unlistedCity = matchedDbCity ? null : extractUnlistedDestinationName(rawMessage);

      // Detect Rental Mobil vs Travel intents
      const isExplicitRental =
        /\b(rental|sewa\s*mobil|mobil\s*listrik|armada|vinfast|vf\s*e34|paket\s*(3|5|8|12)\s*jam|durasi\s*sewa|lepas\s*kunci|dengan\s*driver|ketersediaan\s*(mobil|unit|besok))\b/i.test(
          norm
        );

      const isExplicitTravel =
        /\b(travel|rute\s*travel|tarif\s*travel|booking\s*travel|pesan\s*travel|bungurasih|antar\s*kota|tujuan\s*travel|jadwal\s*travel|penumpang)\b/i.test(
          norm
        ) ||
        extractTripType(rawMessage) !== null ||
        extractPassengerCount(rawMessage, false) !== null ||
        Boolean(matchedDbCity && !isExplicitRental) ||
        Boolean(unlistedCity && !isExplicitRental && /\b(ke|menuju|tujuan|tarif|harga|travel|pergi|berangkat)\b/i.test(norm));

      // Check active Rental follow-up (e.g. customer typed a date after asking Rental)
      if (isExplicitRental || (prevCtx.flow === 'rental' && extractRequestedDate(rawMessage, deps.getLocalDateString))) {
        const rentalReply = await buildRentalInfoReply(rawMessage, prevCtx, deps.getLocalDateString);
        return res.json({ success: true, data: rentalReply });
      }

      // Check active Travel conversation (slot-filling continuation or new Travel query)
      const isTravelSlotReply =
        prevCtx.flow === 'travel' &&
        (extractTripType(rawMessage) !== null ||
          extractPassengerCount(rawMessage, true) !== null ||
          Boolean(matchedDbCity) ||
          Boolean(unlistedCity));

      if (isExplicitTravel || isTravelSlotReply) {
        const travelReply = await handleTravelConversation(
          rawMessage,
          prevCtx,
          matchedDbCity,
          unlistedCity
        );
        return res.json({ success: true, data: travelReply });
      }

      // Dynamic Admin FAQ Matching (company info, schedules, custom admin FAQs)
      const faqMatch = await matchAdminFaq(rawMessage);
      if (faqMatch) {
        const reply: AssistantChatReply = {
          intent: `faq_${faqMatch.category || 'umum'}`,
          context: {},
          reply: faqMatch.answer,
          quickReplies: ['Berapa tarif Travel?', 'Berapa harga Rental Mobil?', 'Bagaimana cara pembayaran?'],
        };
        return res.json({ success: true, data: reply });
      }

      // Unrecognized fallback (Exact required message & 5 choices)
      const fallbackReply: AssistantChatReply = {
        intent: 'fallback',
        context: {},
        reply: FALLBACK_MESSAGE,
        quickReplies: FALLBACK_OPTIONS,
      };
      return res.json({ success: true, data: fallbackReply });
    } catch (error: any) {
      console.error('[Assistant Chat Error]:', error);
      return res.status(500).json({
        success: false,
        message: 'Maaf, asisten sedang mengalami gangguan sementara. Silakan coba lagi beberapa saat.',
      });
    }
  });

  // =========================================================================
  // 2. ADMIN PROTECTED FAQ MANAGEMENT (CRUD + Toggle Active)
  // =========================================================================
  router.get('/admin/faqs', deps.adminLimiter, deps.checkAdminAuth, async (_req: Request, res: Response) => {
    try {
      const rows = await dbAdapter.all<any>(
        `SELECT id, question, keywords, answer, category, is_active, sort_order, created_at, updated_at
         FROM assistant_faqs
         ORDER BY sort_order ASC, created_at ASC`
      );
      const data = rows.map((r) => ({
        id: r.id,
        question: r.question,
        keywords: r.keywords || '',
        answer: r.answer,
        category: r.category || 'umum',
        isActive: Boolean(r.is_active),
        sortOrder: Number(r.sort_order || 0),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || 'Gagal memuat daftar FAQ.' });
    }
  });

  router.post(
    '/admin/faqs',
    deps.adminLimiter,
    deps.checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    try {
      const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
      const answer = typeof req.body?.answer === 'string' ? req.body.answer.trim() : '';
      const keywords = typeof req.body?.keywords === 'string' ? req.body.keywords.trim() : '';
      const category = typeof req.body?.category === 'string' && req.body.category.trim()
        ? req.body.category.trim().toLowerCase().slice(0, 40)
        : 'umum';
      const isActive = req.body?.isActive === false ? 0 : 1;

      if (question.length < 4 || question.length > 250) {
        return res.status(400).json({
          success: false,
          message: 'Pertanyaan FAQ harus diisi (4 hingga 250 karakter).',
        });
      }
      if (answer.length < 4 || answer.length > 2000) {
        return res.status(400).json({
          success: false,
          message: 'Jawaban FAQ harus diisi (4 hingga 2000 karakter).',
        });
      }

      const maxOrderRow = await dbAdapter.get<{ m: number }>(
        `SELECT COALESCE(MAX(sort_order), 0) AS m FROM assistant_faqs`
      );
      const sortOrder = Number(maxOrderRow?.m || 0) + 1;
      const id = `FAQ-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      await dbAdapter.run(
        `INSERT INTO assistant_faqs (id, question, keywords, answer, category, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, question, keywords.slice(0, 500), answer, category, isActive, sortOrder]
      );

      res.status(201).json({
        success: true,
        message: 'FAQ baru berhasil ditambahkan.',
        data: { id, question, keywords, answer, category, isActive: Boolean(isActive), sortOrder },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || 'Gagal menambah FAQ.' });
    }
  });

  router.put(
    '/admin/faqs/:id',
    deps.adminLimiter,
    deps.checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      const existing = await dbAdapter.get<any>(`SELECT * FROM assistant_faqs WHERE id = ?`, [id]);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'FAQ tidak ditemukan.' });
      }

      const question =
        typeof req.body?.question === 'string' ? req.body.question.trim() : existing.question;
      const answer =
        typeof req.body?.answer === 'string' ? req.body.answer.trim() : existing.answer;
      const keywords =
        typeof req.body?.keywords === 'string' ? req.body.keywords.trim() : existing.keywords || '';
      const category =
        typeof req.body?.category === 'string' && req.body.category.trim()
          ? req.body.category.trim().toLowerCase().slice(0, 40)
          : existing.category || 'umum';
      const isActive =
        typeof req.body?.isActive === 'boolean'
          ? req.body.isActive
            ? 1
            : 0
          : existing.is_active;

      if (question.length < 4 || question.length > 250) {
        return res.status(400).json({
          success: false,
          message: 'Pertanyaan FAQ harus diisi (4 hingga 250 karakter).',
        });
      }
      if (answer.length < 4 || answer.length > 2000) {
        return res.status(400).json({
          success: false,
          message: 'Jawaban FAQ harus diisi (4 hingga 2000 karakter).',
        });
      }

      await dbAdapter.run(
        `UPDATE assistant_faqs
         SET question = ?, keywords = ?, answer = ?, category = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [question, keywords.slice(0, 500), answer, category, isActive, id]
      );

      res.json({
        success: true,
        message: 'FAQ berhasil diperbarui.',
        data: { id, question, keywords, answer, category, isActive: Boolean(isActive) },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || 'Gagal memperbarui FAQ.' });
    }
  });

  router.delete(
    '/admin/faqs/:id',
    deps.adminLimiter,
    deps.checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      const result = await dbAdapter.run(`DELETE FROM assistant_faqs WHERE id = ?`, [id]);
      if (result.changes === 0) {
        return res.status(404).json({ success: false, message: 'FAQ tidak ditemukan.' });
      }
      res.json({ success: true, message: 'FAQ berhasil dihapus.' });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || 'Gagal menghapus FAQ.' });
    }
  });

  return router;
}
