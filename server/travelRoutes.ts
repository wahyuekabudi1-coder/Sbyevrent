import express, { Request, Response, RequestHandler } from 'express';
import crypto from 'crypto';
import {
  dbAdapter,
  dbTransaction,
  getDatabaseMode,
  isPersistentDatabase,
  requirePersistentStorage,
} from './db.ts';
import {
  TRAVEL_FIXED_ORIGIN,
  TravelRoutingUnavailableError,
  calculateTravelFare,
  calculateTravelRoadRoute,
  isValidCoordinate,
} from './travelRouting.ts';

function normalizeCityTripType(raw: unknown): 'one_way' | 'round_trip' | 'both' {
  if (raw === 'one_way' || raw === 'round_trip' || raw === 'both') return raw;
  return 'both';
}

interface ValidatedCalculatedRoute {
  outboundDistanceKm: number;
  outboundDurationMin: number;
  outboundGeometry: Array<[number, number]>;
  returnDistanceKm: number;
  returnDurationMin: number;
  returnGeometry: Array<[number, number]>;
  roundTripDistanceKm: number;
  roundTripDurationMin: number;
  routingProvider: string;
  calculatedAt: string;
}

function validateCalculatedRoutePayload(raw: any): ValidatedCalculatedRoute | null {
  if (!raw || typeof raw !== 'object') return null;
  const outDist = Number(raw.outboundDistanceKm);
  const outDur = Math.round(Number(raw.outboundDurationMin));
  const retDist = Number(raw.returnDistanceKm);
  const retDur = Math.round(Number(raw.returnDurationMin));
  if (
    !Number.isFinite(outDist) ||
    outDist <= 0 ||
    outDist > 5000 ||
    !Number.isFinite(outDur) ||
    outDur <= 0 ||
    outDur > 10000 ||
    !Number.isFinite(retDist) ||
    retDist <= 0 ||
    retDist > 5000 ||
    !Number.isFinite(retDur) ||
    retDur <= 0 ||
    retDur > 10000
  ) {
    return null;
  }

  const sanitizeGeom = (arr: unknown): Array<[number, number]> => {
    if (!Array.isArray(arr) || arr.length < 2 || arr.length > 5000) return [];
    const pts: Array<[number, number]> = [];
    for (const pt of arr) {
      if (!Array.isArray(pt) || pt.length < 2) return [];
      const lat = Number(pt[0]);
      const lng = Number(pt[1]);
      if (!isValidCoordinate(lat, lng)) return [];
      pts.push([Math.round(lat * 1_000_000) / 1_000_000, Math.round(lng * 1_000_000) / 1_000_000]);
    }
    return pts;
  };

  const outGeom = sanitizeGeom(raw.outboundGeometry);
  const retGeom = sanitizeGeom(raw.returnGeometry);
  if (outGeom.length < 2 || retGeom.length < 2) return null;

  const roundedOutDist = Math.round(outDist * 10) / 10;
  const roundedRetDist = Math.round(retDist * 10) / 10;
  const roundTripDist = Math.round((roundedOutDist + roundedRetDist) * 10) / 10;
  const roundTripDur = outDur + retDur;

  return {
    outboundDistanceKm: roundedOutDist,
    outboundDurationMin: outDur,
    outboundGeometry: outGeom,
    returnDistanceKm: roundedRetDist,
    returnDurationMin: retDur,
    returnGeometry: retGeom,
    roundTripDistanceKm: roundTripDist,
    roundTripDurationMin: roundTripDur,
    routingProvider: String(raw.routingProvider || 'osrm-driving').slice(0, 60),
    calculatedAt:
      typeof raw.calculatedAt === 'string' && raw.calculatedAt.trim()
        ? raw.calculatedAt.trim().slice(0, 64)
        : new Date().toISOString(),
  };
}

interface TravelRouterDeps {
  checkAdminAuth: RequestHandler;
  bookingLimiter: RequestHandler;
  adminLimiter: RequestHandler;
  getPaymentTimeoutMinutes: () => Promise<number>;
  getLocalDateString: (offsetDays?: number) => string;
}

function parseJsonGeometry(raw: unknown): Array<[number, number]> {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (pt): pt is [number, number] =>
        Array.isArray(pt) &&
        pt.length >= 2 &&
        Number.isFinite(Number(pt[0])) &&
        Number.isFinite(Number(pt[1]))
    );
  } catch {
    return [];
  }
}

async function getTravelSettingsRow() {
  const row = await dbAdapter.get<any>(`SELECT * FROM travel_settings WHERE id = 'default'`);
  if (row) return row;
  return {
    id: 'default',
    is_active: 1,
    service_name: 'Travel Surabaya EV',
    min_passengers: 1,
    max_passengers: 4,
    base_fare: 0,
    extra_fare: 0,
    rate_per_km: 0,
    allow_one_way: 1,
    allow_round_trip: 1,
    booking_terms:
      'Titik keberangkatan resmi berada di Surabaya – Terminal Bungurasih (Bungur Ase), WARKOP BJS.',
    updated_at: new Date().toISOString(),
  };
}

function formatSettingsResponse(row: any) {
  return {
    id: row.id || 'default',
    isActive: Number(row.is_active) === 1,
    serviceName: String(row.service_name || 'Travel Surabaya EV'),
    minPassengers: Math.max(1, Number(row.min_passengers) || 1),
    maxPassengers: Math.max(1, Number(row.max_passengers) || 4),
    baseFare: Math.max(0, Number(row.base_fare) || 0),
    ratePerKm: Math.max(0, Number(row.rate_per_km) || 0),
    allowOneWay: Number(row.allow_one_way) === 1,
    allowRoundTrip: Number(row.allow_round_trip) === 1,
    bookingTerms: String(row.booking_terms || ''),
    updatedAt: row.updated_at || null,
  };
}

function buildCityRouteObject(row: any) {
  if (!row || !row.route_id) return null;
  return {
    id: row.route_id,
    cityId: row.city_id || row.id,
    originName: row.origin_name || TRAVEL_FIXED_ORIGIN.name,
    originAddress: row.origin_address || TRAVEL_FIXED_ORIGIN.address,
    originLat: Number(row.origin_lat ?? TRAVEL_FIXED_ORIGIN.lat),
    originLng: Number(row.origin_lng ?? TRAVEL_FIXED_ORIGIN.lng),
    outboundDistanceKm: Number(row.outbound_distance_km || 0),
    outboundDurationMin: Number(row.outbound_duration_min || 0),
    outboundGeometry: parseJsonGeometry(row.outbound_geometry),
    returnDistanceKm: Number(row.return_distance_km || 0),
    returnDurationMin: Number(row.return_duration_min || 0),
    returnGeometry: parseJsonGeometry(row.return_geometry),
    roundTripDistanceKm: Number(row.round_trip_distance_km || 0),
    roundTripDurationMin: Number(row.round_trip_duration_min || 0),
    routingProvider: row.routing_provider || 'osrm-driving',
    calculatedAt: row.calculated_at || null,
    approvalStatus: row.approval_status || 'pending',
    approvedAt: row.approved_at || null,
    approvedBy: row.approved_by || null,
    isActive: Number(row.route_is_active ?? row.is_active) === 1,
    updatedAt: row.route_updated_at || row.updated_at || null,
  };
}

async function calculateAndSaveCityRoute(cityId: string): Promise<{
  route: ReturnType<typeof buildCityRouteObject>;
  calculated: Awaited<ReturnType<typeof calculateTravelRoadRoute>>;
}> {
  const row = await dbAdapter.get<any>(
    `SELECT * FROM travel_cities WHERE id = ?`,
    [cityId]
  );

  if (!row) {
    throw new Error('Kota/Kabupaten tidak ditemukan.');
  }

  const calculated = await calculateTravelRoadRoute({
    cityLat: Number(row.office_lat),
    cityLng: Number(row.office_lng),
  });

  const existingRoute = await dbAdapter.get<{ id: string }>(
    `SELECT id FROM travel_city_routes WHERE city_id = ?`,
    [cityId]
  );

  const routeId =
    existingRoute?.id || `TRV-CRT-${Date.now().toString().slice(-6)}-${crypto.randomInt(10, 99)}`;
  const nowIso = new Date().toISOString();

  await dbAdapter.run(
    `INSERT INTO travel_city_routes (
      id, city_id, origin_name, origin_address, origin_lat, origin_lng,
      outbound_distance_km, outbound_duration_min, outbound_geometry,
      return_distance_km, return_duration_min, return_geometry,
      round_trip_distance_km, round_trip_duration_min,
      routing_provider, calculated_at, approval_status, approved_at, approved_by, is_active, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, 0, ?)
    ON CONFLICT(city_id) DO UPDATE SET
      origin_name = excluded.origin_name,
      origin_address = excluded.origin_address,
      origin_lat = excluded.origin_lat,
      origin_lng = excluded.origin_lng,
      outbound_distance_km = excluded.outbound_distance_km,
      outbound_duration_min = excluded.outbound_duration_min,
      outbound_geometry = excluded.outbound_geometry,
      return_distance_km = excluded.return_distance_km,
      return_duration_min = excluded.return_duration_min,
      return_geometry = excluded.return_geometry,
      round_trip_distance_km = excluded.round_trip_distance_km,
      round_trip_duration_min = excluded.round_trip_duration_min,
      routing_provider = excluded.routing_provider,
      calculated_at = excluded.calculated_at,
      approval_status = 'pending',
      approved_at = NULL,
      approved_by = NULL,
      is_active = 0,
      updated_at = excluded.updated_at`,
    [
      routeId,
      cityId,
      TRAVEL_FIXED_ORIGIN.name,
      TRAVEL_FIXED_ORIGIN.address,
      TRAVEL_FIXED_ORIGIN.lat,
      TRAVEL_FIXED_ORIGIN.lng,
      calculated.outboundDistanceKm,
      calculated.outboundDurationMin,
      JSON.stringify(calculated.outboundGeometry),
      calculated.returnDistanceKm,
      calculated.returnDurationMin,
      JSON.stringify(calculated.returnGeometry),
      calculated.roundTripDistanceKm,
      calculated.roundTripDurationMin,
      calculated.routingProvider,
      calculated.calculatedAt,
      nowIso,
    ]
  );

  const savedRow = await dbAdapter.get<any>(
    `SELECT r.*, r.id as route_id, r.is_active as route_is_active, r.updated_at as route_updated_at
     FROM travel_city_routes r WHERE r.city_id = ?`,
    [cityId]
  );

  return {
    route: buildCityRouteObject(savedRow),
    calculated,
  };
}

async function loadPersistedAdminCity(cityId: string) {
  const c = await dbAdapter.get<any>(
    `SELECT c.*,
            p.name as province_name, p.is_active as province_is_active,
            r.id as route_id, r.origin_name, r.origin_address, r.origin_lat, r.origin_lng,
            r.outbound_distance_km, r.outbound_duration_min, r.outbound_geometry,
            r.return_distance_km, r.return_duration_min, r.return_geometry,
            r.round_trip_distance_km, r.round_trip_duration_min,
            r.routing_provider, r.calculated_at, r.approval_status, r.approved_at, r.approved_by,
            r.is_active as route_is_active, r.updated_at as route_updated_at
     FROM travel_cities c
     INNER JOIN travel_provinces p ON c.province_id = p.id
     LEFT JOIN travel_city_routes r ON r.city_id = c.id
     WHERE c.id = ?`,
    [cityId]
  );
  if (!c) return null;
  return {
    id: c.id,
    provinceId: c.province_id,
    provinceName: c.province_name,
    provinceIsActive: Number(c.province_is_active) === 1,
    name: c.name,
    officeType: c.office_type,
    officeName: c.office_name,
    officeAddress: c.office_address,
    officeLat: Number(c.office_lat),
    officeLng: Number(c.office_lng),
    baseFare: Number(c.base_fare || 0),
    ratePerKm: Number(c.rate_per_km || 0),
    tripType: normalizeCityTripType(c.trip_type),
    isActive: Number(c.is_active) === 1,
    route: buildCityRouteObject(c),
  };
}

export function createTravelRouter(deps: TravelRouterDeps) {
  const router = express.Router();
  const { checkAdminAuth, bookingLimiter, adminLimiter, getPaymentTimeoutMinutes, getLocalDateString } = deps;

  // =========================================================================
  // 1. PUBLIC CUSTOMER TRAVEL ENDPOINTS (2-LEVEL: PROVINCE -> CITY/KABUPATEN)
  // =========================================================================

  // Konfigurasi publik layanan Travel: titik keberangkatan permanen, aturan penumpang, jadwal aktif, provinsi aktif
  router.get('/travel/config', async (_req: Request, res: Response) => {
    try {
      const settingsRow = await getTravelSettingsRow();
      const settings = formatSettingsResponse(settingsRow);

      const schedules = await dbAdapter.all<any>(
        `SELECT id, departure_time, label, is_active, sort_order
         FROM travel_schedules
         WHERE is_active = 1
         ORDER BY sort_order ASC, departure_time ASC`
      );

      const provinces = await dbAdapter.all<any>(
        `SELECT p.id, p.name, p.code, p.is_active,
                (
                  SELECT COUNT(*)
                  FROM travel_cities c
                  INNER JOIN travel_city_routes r ON r.city_id = c.id
                  WHERE c.province_id = p.id
                    AND c.is_active = 1
                    AND r.approval_status = 'approved'
                    AND r.is_active = 1
                ) as approved_route_count
         FROM travel_provinces p
         WHERE p.is_active = 1
         ORDER BY p.name ASC`
      );

      res.json({
        success: true,
        data: {
          origin: TRAVEL_FIXED_ORIGIN,
          settings,
          schedules: schedules.map((s) => ({
            id: s.id,
            departureTime: s.departure_time,
            label: s.label,
            isActive: Number(s.is_active) === 1,
            sortOrder: Number(s.sort_order || 0),
          })),
          provinces: provinces.map((p) => ({
            id: p.id,
            name: p.name,
            code: p.code,
            isActive: Number(p.is_active) === 1,
            approvedRouteCount: Number(p.approved_route_count || 0),
          })),
        },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || 'Gagal memuat konfigurasi Travel.' });
    }
  });

  // Daftar provinsi aktif
  router.get('/travel/provinces', async (_req: Request, res: Response) => {
    try {
      const rows = await dbAdapter.all<any>(
        `SELECT p.id, p.name, p.code,
                (
                  SELECT COUNT(*)
                  FROM travel_cities c
                  INNER JOIN travel_city_routes r ON r.city_id = c.id
                  WHERE c.province_id = p.id
                    AND c.is_active = 1
                    AND r.approval_status = 'approved'
                    AND r.is_active = 1
                ) as approved_route_count
         FROM travel_provinces p
         WHERE p.is_active = 1
         ORDER BY p.name ASC`
      );

      res.json({
        success: true,
        data: rows.map((p) => ({
          id: p.id,
          name: p.name,
          code: p.code,
          approvedRouteCount: Number(p.approved_route_count || 0),
        })),
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Daftar kota/kabupaten aktif berdasarkan provinsi terpilih (STRICT: hanya yang rutenya disetujui & aktif)
  router.get('/travel/cities', async (req: Request, res: Response) => {
    const provinceId = String(req.query.provinceId || '').trim();
    if (!provinceId) {
      return res.status(400).json({ success: false, message: 'Parameter provinceId wajib diisi.' });
    }

    try {
      const rows = await dbAdapter.all<any>(
        `SELECT c.id, c.province_id, c.name, c.office_type, c.office_name, c.office_address,
                c.office_lat, c.office_lng, c.base_fare,
                r.id as route_id, r.outbound_distance_km, r.outbound_duration_min,
                r.round_trip_distance_km, r.round_trip_duration_min
         FROM travel_cities c
         INNER JOIN travel_provinces p ON c.province_id = p.id
         INNER JOIN travel_city_routes r ON r.city_id = c.id
         WHERE c.province_id = ?
           AND p.is_active = 1
           AND c.is_active = 1
           AND r.approval_status = 'approved'
           AND r.is_active = 1
         ORDER BY c.name ASC`,
        [provinceId]
      );

      res.json({
        success: true,
        data: rows.map((c) => ({
          id: c.id,
          provinceId: c.province_id,
          name: c.name,
          officeType: c.office_type,
          officeName: c.office_name,
          officeAddress: c.office_address,
          officeLat: Number(c.office_lat),
          officeLng: Number(c.office_lng),
          baseFare: Number(c.base_fare || 0),
          routeId: c.route_id,
          outboundDistanceKm: Number(c.outbound_distance_km || 0),
          outboundDurationMin: Number(c.outbound_duration_min || 0),
          roundTripDistanceKm: Number(c.round_trip_distance_km || 0),
          roundTripDurationMin: Number(c.round_trip_duration_min || 0),
        })),
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Helper: Validate customer travel selection & build authoritative 2-level quote
  async function resolveAuthoritativeTravelQuote(body: any) {
    const settingsRow = await getTravelSettingsRow();
    const settings = formatSettingsResponse(settingsRow);

    if (!settings.isActive) {
      return {
        ok: false as const,
        status: 400,
        code: 'TRAVEL_SERVICE_INACTIVE',
        message: 'Layanan Travel sedang tidak aktif sementara waktu.',
      };
    }

    const provinceId = String(body?.provinceId || '').trim();
    const cityId = String(body?.cityId || '').trim();
    const tripType = body?.tripType === 'round_trip' ? 'round_trip' : body?.tripType === 'one_way' ? 'one_way' : '';
    const departureDate = String(body?.departureDate || '').trim();
    const departureTime = String(body?.departureTime || '').trim();
    const rawReturnDate = String(body?.returnDate || '').trim();
    const rawReturnTime = String(body?.returnTime || '').trim();
    const passengerCount = Number(body?.passengerCount);

    if (!provinceId || !cityId) {
      return {
        ok: false as const,
        status: 400,
        code: 'DESTINATION_REQUIRED',
        message: 'Provinsi dan Kota/Kabupaten tujuan wajib dipilih.',
      };
    }

    if (!tripType) {
      return {
        ok: false as const,
        status: 400,
        code: 'INVALID_TRIP_TYPE',
        message: 'Jenis perjalanan harus Sekali Jalan atau Pulang-Pergi (PP).',
      };
    }

    if (tripType === 'one_way' && !settings.allowOneWay) {
      return {
        ok: false as const,
        status: 400,
        code: 'ONE_WAY_DISABLED',
        message: 'Perjalanan Sekali Jalan sedang dinonaktifkan oleh admin.',
      };
    }

    if (tripType === 'round_trip' && !settings.allowRoundTrip) {
      return {
        ok: false as const,
        status: 400,
        code: 'ROUND_TRIP_DISABLED',
        message: 'Perjalanan Pulang-Pergi (PP) sedang dinonaktifkan oleh admin.',
      };
    }

    if (!Number.isInteger(passengerCount) || passengerCount < 1) {
      return {
        ok: false as const,
        status: 400,
        code: 'INVALID_PASSENGER_COUNT',
        message: `Jumlah penumpang harus berupa angka bulat (minimal ${settings.minPassengers} penumpang).`,
        minPassengers: settings.minPassengers,
        maxPassengers: settings.maxPassengers,
      };
    }

    if (passengerCount < settings.minPassengers) {
      return {
        ok: false as const,
        status: 400,
        code: 'PASSENGER_BELOW_MINIMUM',
        message: `Jumlah minimal pemesanan Travel adalah ${settings.minPassengers} penumpang. Silakan tambah jumlah penumpang menjadi minimal ${settings.minPassengers} orang.`,
        minPassengers: settings.minPassengers,
        maxPassengers: settings.maxPassengers,
      };
    }

    if (passengerCount > settings.maxPassengers) {
      return {
        ok: false as const,
        status: 400,
        code: 'PASSENGER_ABOVE_MAXIMUM',
        message: `Jumlah maksimal pemesanan Travel adalah ${settings.maxPassengers} penumpang.`,
        minPassengers: settings.minPassengers,
        maxPassengers: settings.maxPassengers,
      };
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(departureDate)) {
      return {
        ok: false as const,
        status: 400,
        code: 'INVALID_DEPARTURE_DATE',
        message: 'Tanggal keberangkatan tidak valid (gunakan format YYYY-MM-DD).',
      };
    }

    const todayStr = getLocalDateString(0);
    if (departureDate < todayStr) {
      return {
        ok: false as const,
        status: 400,
        code: 'PAST_DEPARTURE_DATE',
        message: 'Tanggal keberangkatan tidak boleh di masa lalu.',
      };
    }

    const activeSchedules = await dbAdapter.all<{ departure_time: string; label: string }>(
      `SELECT departure_time, label FROM travel_schedules WHERE is_active = 1`
    );
    const matchedSchedule = activeSchedules.find((s) => s.departure_time === departureTime);
    if (!departureTime || (activeSchedules.length > 0 && !matchedSchedule)) {
      return {
        ok: false as const,
        status: 400,
        code: 'INVALID_DEPARTURE_TIME',
        message: 'Jam keberangkatan tidak tersedia pada jadwal aktif.',
      };
    }

    // Strict PP vs One-Way isolation: NEVER carry return schedule data into one_way trips
    let returnDate: string | null = null;
    let returnTime: string | null = null;
    if (tripType === 'round_trip') {
      if (rawReturnDate) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(rawReturnDate)) {
          return {
            ok: false as const,
            status: 400,
            code: 'INVALID_RETURN_DATE',
            message: 'Tanggal kepulangan tidak valid (gunakan format YYYY-MM-DD).',
          };
        }
        if (rawReturnDate < departureDate) {
          return {
            ok: false as const,
            status: 400,
            code: 'RETURN_BEFORE_DEPARTURE',
            message: 'Tanggal kepulangan tidak boleh lebih awal dari tanggal keberangkatan.',
          };
        }
        returnDate = rawReturnDate;
      }
      if (rawReturnTime) {
        const matchedReturnSchedule = activeSchedules.find((s) => s.departure_time === rawReturnTime);
        if (activeSchedules.length > 0 && !matchedReturnSchedule && !/^\d{2}:\d{2}$/.test(rawReturnTime)) {
          return {
            ok: false as const,
            status: 400,
            code: 'INVALID_RETURN_TIME',
            message: 'Jam kepulangan tidak valid atau tidak tersedia pada jadwal aktif.',
          };
        }
        returnTime = rawReturnTime;
      }
    }

    // Strict DB join: province active, city active, city route APPROVED & active
    const row = await dbAdapter.get<any>(
      `SELECT p.id as province_id, p.name as province_name, p.code as province_code,
              c.id as city_id, c.name as city_name, c.office_type as city_office_type,
              c.office_name as city_office_name, c.office_address as city_office_address,
              c.office_lat as city_office_lat, c.office_lng as city_office_lng,
              c.base_fare as city_base_fare,
              r.id as route_id,
              r.origin_name, r.origin_address, r.origin_lat, r.origin_lng,
              r.outbound_distance_km, r.outbound_duration_min, r.outbound_geometry,
              r.return_distance_km, r.return_duration_min, r.return_geometry,
              r.round_trip_distance_km, r.round_trip_duration_min,
              r.routing_provider, r.calculated_at, r.approval_status, r.approved_at, r.is_active as route_is_active
       FROM travel_cities c
       INNER JOIN travel_provinces p ON c.province_id = p.id
       INNER JOIN travel_city_routes r ON r.city_id = c.id
       WHERE p.id = ?
         AND c.id = ?
         AND p.is_active = 1
         AND c.is_active = 1
         AND r.approval_status = 'approved'
         AND r.is_active = 1`,
      [provinceId, cityId]
    );

    if (!row) {
      return {
        ok: false as const,
        status: 404,
        code: 'ROUTE_NOT_APPROVED_OR_INACTIVE',
        message:
          'Rute Kota/Kabupaten tujuan belum disetujui atau sedang tidak aktif. Silakan pilih tujuan lain yang tersedia.',
      };
    }

    const outboundGeometry = parseJsonGeometry(row.outbound_geometry);
    const returnGeometry = parseJsonGeometry(row.return_geometry);
    if (outboundGeometry.length < 2 || Number(row.outbound_distance_km) <= 0) {
      return {
        ok: false as const,
        status: 503,
        code: 'ROUTING_UNAVAILABLE',
        message: 'Perhitungan rute belum tersedia untuk tujuan ini.',
      };
    }

    if (tripType === 'round_trip' && (returnGeometry.length < 2 || Number(row.return_distance_km) <= 0)) {
      return {
        ok: false as const,
        status: 503,
        code: 'ROUTING_UNAVAILABLE',
        message: 'Perhitungan rute perjalanan pulang (PP) belum tersedia untuk tujuan ini.',
      };
    }

    const fare = calculateTravelFare({
      cityBaseFare: Number(row.city_base_fare || 0),
      defaultBaseFare: settings.baseFare,
      ratePerKm: settings.ratePerKm,
      outboundDistanceKm: Number(row.outbound_distance_km),
      returnDistanceKm: Number(row.return_distance_km),
      passengerCount,
      tripType,
    });

    if (fare.finalTotalAmount <= 0) {
      return {
        ok: false as const,
        status: 400,
        code: 'FARE_NOT_CONFIGURED',
        message: 'Tarif untuk rute tujuan ini belum dikonfigurasi oleh admin.',
      };
    }

    const totalDistanceKm =
      tripType === 'round_trip' ? Number(row.round_trip_distance_km) : Number(row.outbound_distance_km);
    const totalDurationMin =
      tripType === 'round_trip' ? Number(row.round_trip_duration_min) : Number(row.outbound_duration_min);

    return {
      ok: true as const,
      settings,
      row,
      tripType: tripType as 'one_way' | 'round_trip',
      departureDate,
      departureTime,
      returnDate,
      returnTime,
      passengerCount,
      fare,
      totalDistanceKm,
      totalDurationMin,
      outboundGeometry,
      returnGeometry,
    };
  }

  // Cek Rute & Tarif (Customer)
  router.post('/travel/quote', async (req: Request, res: Response) => {
    try {
      const resolved = await resolveAuthoritativeTravelQuote(req.body || {});
      if (!resolved.ok) {
        return res.status(resolved.status).json({
          success: false,
          code: resolved.code,
          message: resolved.message,
          ...('minPassengers' in resolved ? { minPassengers: resolved.minPassengers } : {}),
          ...('maxPassengers' in resolved ? { maxPassengers: resolved.maxPassengers } : {}),
        });
      }

      const {
        row,
        tripType,
        departureDate,
        departureTime,
        returnDate,
        returnTime,
        passengerCount,
        fare,
        totalDistanceKm,
        totalDurationMin,
        outboundGeometry,
        returnGeometry,
      } = resolved;

      const isRoundTrip = tripType === 'round_trip';

      res.json({
        success: true,
        data: {
          origin: {
            name: TRAVEL_FIXED_ORIGIN.name,
            address: TRAVEL_FIXED_ORIGIN.address,
            lat: TRAVEL_FIXED_ORIGIN.lat,
            lng: TRAVEL_FIXED_ORIGIN.lng,
          },
          destination: {
            provinceId: row.province_id,
            provinceName: row.province_name,
            cityId: row.city_id,
            cityName: row.city_name,
            cityOfficeType: row.city_office_type,
            cityOfficeName: row.city_office_name,
            cityOfficeAddress: row.city_office_address,
            cityOfficeLat: Number(row.city_office_lat),
            cityOfficeLng: Number(row.city_office_lng),
          },
          route: {
            routeId: row.route_id,
            routingProvider: row.routing_provider || 'osrm-driving',
            outboundDistanceKm: Number(row.outbound_distance_km),
            outboundDurationMin: Number(row.outbound_duration_min),
            outboundGeometry,
            returnDistanceKm: isRoundTrip ? Number(row.return_distance_km) : 0,
            returnDurationMin: isRoundTrip ? Number(row.return_duration_min) : 0,
            returnGeometry: isRoundTrip ? returnGeometry : [],
            roundTripDistanceKm: isRoundTrip
              ? Number(row.round_trip_distance_km)
              : Number(row.outbound_distance_km),
            roundTripDurationMin: isRoundTrip
              ? Number(row.round_trip_duration_min)
              : Number(row.outbound_duration_min),
            totalDistanceKm,
            totalDurationMin,
          },
          schedule: {
            tripType,
            departureDate,
            departureTime,
            returnDate: isRoundTrip ? returnDate : null,
            returnTime: isRoundTrip ? returnTime : null,
            passengerCount,
          },
          fare,
        },
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || 'Gagal menghitung rute dan tarif Travel.',
      });
    }
  });

  // Buat Booking Travel (Server-Authoritative Fare & Separate service_type='travel' + travel_bookings)
  router.post('/bookings/travel', bookingLimiter, requirePersistentStorage, async (req: Request, res: Response) => {
    try {
      const { customerName, customerPhone, customerEmail, notes } = req.body || {};

      const cleanName = String(customerName || '').trim();
      const cleanPhone = String(customerPhone || '').trim();
      const cleanEmail = String(customerEmail || '').trim();
      const cleanNotes = String(notes || '').trim().slice(0, 600);

      if (!cleanName || cleanName.length < 2) {
        return res.status(400).json({
          success: false,
          message: 'Nama pemesan wajib diisi (minimal 2 karakter).',
        });
      }
      if (!cleanPhone || cleanPhone.replace(/[^0-9]/g, '').length < 8) {
        return res.status(400).json({
          success: false,
          message: 'Nomor WhatsApp pemesan tidak valid.',
        });
      }

      // Strictly recompute route, schedule, passenger limits & fare on backend (NEVER trust frontend price)
      const resolved = await resolveAuthoritativeTravelQuote(req.body || {});
      if (!resolved.ok) {
        return res.status(resolved.status).json({
          success: false,
          code: resolved.code,
          message: resolved.message,
          ...('minPassengers' in resolved ? { minPassengers: resolved.minPassengers } : {}),
          ...('maxPassengers' in resolved ? { maxPassengers: resolved.maxPassengers } : {}),
        });
      }

      const {
        row,
        tripType,
        departureDate,
        departureTime,
        returnDate,
        returnTime,
        passengerCount,
        fare,
        totalDistanceKm,
        totalDurationMin,
      } = resolved;

      const timeoutMinutes = await getPaymentTimeoutMinutes();
      const now = new Date();
      const nowIso = now.toISOString();
      const expiresAtIso = new Date(now.getTime() + timeoutMinutes * 60 * 1000).toISOString();

      const dateTag = getLocalDateString(0).replace(/-/g, '');
      const randomNum = crypto.randomInt(1000, 9999);
      const bookingNumber = `SJT-TRV-${dateTag}-${randomNum}`;
      const bookingId = `BKG-TRV-${crypto.randomUUID()}`;
      const travelBookingId = `TRVB-${crypto.randomUUID()}`;
      const bookingAccessToken = crypto.randomBytes(24).toString('hex');

      const tripLabel = tripType === 'round_trip' ? 'Pulang-Pergi (PP)' : 'Sekali Jalan';
      const destinationSummary = `${row.city_name}, ${row.province_name} (${row.city_office_name})`;
      const safeReturnDate = tripType === 'round_trip' ? returnDate : null;
      const safeReturnTime = tripType === 'round_trip' ? returnTime : null;

      await dbTransaction(async (tx) => {
        await tx.run(
          `INSERT INTO bookings (
            id, booking_number, service_type, city, booking_date, booking_time,
            vehicle_model, duration_hours, km_limit, assigned_vehicle_id,
            pickup_address, dropoff_address, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, distance_km,
            customer_name, customer_phone, customer_email, passenger_count, notes,
            total_amount, unique_code, payment_provider, payment_reference, payment_status,
            expires_at, payment_expires_at, webhook_status, booking_access_token,
            booking_status, driver_status, created_at, updated_at
          ) VALUES (?, ?, 'travel', ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'artopay', ?, 'pending', ?, ?, 'waiting', ?, 'pending_payment', 'waiting_confirmation', ?, ?)`,
          [
            bookingId,
            bookingNumber,
            row.city_name,
            departureDate,
            departureTime,
            `Travel EV (${tripLabel})`,
            TRAVEL_FIXED_ORIGIN.name,
            destinationSummary,
            TRAVEL_FIXED_ORIGIN.lat,
            TRAVEL_FIXED_ORIGIN.lng,
            Number(row.city_office_lat),
            Number(row.city_office_lng),
            totalDistanceKm,
            cleanName,
            cleanPhone,
            cleanEmail || null,
            passengerCount,
            cleanNotes,
            fare.finalTotalAmount,
            bookingNumber,
            expiresAtIso,
            expiresAtIso,
            bookingAccessToken,
            nowIso,
            nowIso,
          ]
        );

        await tx.run(
          `INSERT INTO travel_bookings (
            id, booking_id, booking_number,
            origin_name, origin_address, origin_lat, origin_lng,
            province_id, province_name,
            city_id, city_name, city_office_name,
            district_id, district_name, district_office_name,
            route_id, trip_type, departure_date, departure_time, return_date, return_time, passenger_count,
            seg1_distance_km, seg1_duration_min, seg2_distance_km, seg2_duration_min,
            outbound_distance_km, outbound_duration_min,
            return_distance_km, return_duration_min,
            total_distance_km, total_duration_min,
            base_fare, district_extra_fare, distance_fare,
            one_way_total, round_trip_total, final_total_amount,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
          [
            travelBookingId,
            bookingId,
            bookingNumber,
            TRAVEL_FIXED_ORIGIN.name,
            TRAVEL_FIXED_ORIGIN.address,
            TRAVEL_FIXED_ORIGIN.lat,
            TRAVEL_FIXED_ORIGIN.lng,
            row.province_id,
            row.province_name,
            row.city_id,
            row.city_name,
            row.city_office_name,
            row.route_id,
            tripType,
            departureDate,
            departureTime,
            safeReturnDate,
            safeReturnTime,
            passengerCount,
            Number(row.outbound_distance_km),
            Number(row.outbound_duration_min),
            Number(row.outbound_distance_km),
            Number(row.outbound_duration_min),
            tripType === 'round_trip' ? Number(row.return_distance_km) : 0,
            tripType === 'round_trip' ? Number(row.return_duration_min) : 0,
            totalDistanceKm,
            totalDurationMin,
            fare.baseFareTotal,
            fare.distanceFareTotal,
            fare.oneWayTotal,
            tripType === 'round_trip' ? fare.roundTripTotal : 0,
            fare.finalTotalAmount,
            nowIso,
            nowIso,
          ]
        );

        await tx.run(
          `INSERT INTO audit_logs (id, actor, action, details) VALUES (?, ?, ?, ?)`,
          [
            `LOG-${crypto.randomUUID()}`,
            'Customer Travel',
            'TRAVEL_BOOKING_CREATED',
            `Booking Travel ${bookingNumber} dibuat (${TRAVEL_FIXED_ORIGIN.shortName} -> ${row.city_name}, ${row.province_name}, ${tripLabel}${safeReturnDate ? `, Pulang ${safeReturnDate}${safeReturnTime ? ` ${safeReturnTime} WIB` : ''}` : ''}, ${passengerCount} penumpang, Rp${fare.finalTotalAmount.toLocaleString('id-ID')})`,
          ]
        );
      });

      res.status(201).json({
        success: true,
        message: 'Pemesanan Travel berhasil dibuat. Silakan lanjutkan pembayaran melalui ArtoPay.',
        data: {
          bookingId,
          bookingNumber,
          bookingAccessToken,
          serviceType: 'travel',
          totalAmount: fare.finalTotalAmount,
          expiresAt: expiresAtIso,
          tripType,
          returnDate: safeReturnDate,
          returnTime: safeReturnTime,
          passengerCount,
          routeSummary: `${TRAVEL_FIXED_ORIGIN.shortName} → ${row.city_name}`,
        },
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || 'Gagal membuat pemesanan Travel.',
      });
    }
  });

  // =========================================================================
  // 2. ADMIN TRAVEL MANAGEMENT ENDPOINTS (PROTECTED BY checkAdminAuth)
  // =========================================================================

  // Overview lengkap Manajemen Travel Admin (2-Level: Provinsi & Kota/Kabupaten + Rute)
  router.get('/admin/travel/overview', adminLimiter, checkAdminAuth, async (_req: Request, res: Response) => {
    try {
      const settingsRow = await getTravelSettingsRow();
      const settings = formatSettingsResponse(settingsRow);

      const schedules = await dbAdapter.all<any>(
        `SELECT * FROM travel_schedules ORDER BY sort_order ASC, departure_time ASC`
      );

      const provinces = await dbAdapter.all<any>(
        `SELECT p.*,
                (SELECT COUNT(*) FROM travel_cities c WHERE c.province_id = p.id) as city_count,
                (
                  SELECT COUNT(*)
                  FROM travel_cities c
                  INNER JOIN travel_city_routes r ON r.city_id = c.id
                  WHERE c.province_id = p.id
                    AND c.is_active = 1
                    AND r.approval_status = 'approved'
                    AND r.is_active = 1
                ) as approved_route_count
         FROM travel_provinces p
         ORDER BY p.name ASC`
      );

      const cities = await dbAdapter.all<any>(
        `SELECT c.*,
                p.name as province_name, p.is_active as province_is_active,
                r.id as route_id, r.origin_name, r.origin_address, r.origin_lat, r.origin_lng,
                r.outbound_distance_km, r.outbound_duration_min, r.outbound_geometry,
                r.return_distance_km, r.return_duration_min, r.return_geometry,
                r.round_trip_distance_km, r.round_trip_duration_min,
                r.routing_provider, r.calculated_at, r.approval_status, r.approved_at, r.approved_by,
                r.is_active as route_is_active, r.updated_at as route_updated_at
         FROM travel_cities c
         INNER JOIN travel_provinces p ON c.province_id = p.id
         LEFT JOIN travel_city_routes r ON r.city_id = c.id
         ORDER BY p.name ASC, c.name ASC`
      );

      const bookingStats = await dbAdapter.get<{ total: number; paid: number; revenue: number }>(
        `SELECT COUNT(*) as total,
                SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) as paid,
                COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_amount ELSE 0 END), 0) as revenue
         FROM bookings
         WHERE service_type = 'travel'`
      );

      res.json({
        success: true,
        data: {
          database: {
            mode: getDatabaseMode(),
            persistent: isPersistentDatabase(),
          },
          origin: TRAVEL_FIXED_ORIGIN,
          settings,
          schedules: schedules.map((s) => ({
            id: s.id,
            departureTime: s.departure_time,
            label: s.label,
            isActive: Number(s.is_active) === 1,
            sortOrder: Number(s.sort_order || 0),
          })),
          provinces: provinces.map((p) => ({
            id: p.id,
            name: p.name,
            code: p.code,
            isActive: Number(p.is_active) === 1,
            cityCount: Number(p.city_count || 0),
            approvedRouteCount: Number(p.approved_route_count || 0),
          })),
          cities: cities.map((c) => ({
            id: c.id,
            provinceId: c.province_id,
            provinceName: c.province_name,
            provinceIsActive: Number(c.province_is_active) === 1,
            name: c.name,
            officeType: c.office_type,
            officeName: c.office_name,
            officeAddress: c.office_address,
            officeLat: Number(c.office_lat),
            officeLng: Number(c.office_lng),
            baseFare: Number(c.base_fare || 0),
            ratePerKm: Number(c.rate_per_km || 0),
            tripType: normalizeCityTripType(c.trip_type),
            isActive: Number(c.is_active) === 1,
            route: buildCityRouteObject(c),
          })),
          summary: {
            totalProvinces: provinces.length,
            totalCities: cities.length,
            approvedRoutes: cities.filter(
              (c) =>
                c.approval_status === 'approved' &&
                Number(c.route_is_active) === 1 &&
                Number(c.is_active) === 1 &&
                Number(c.province_is_active) === 1
            ).length,
            pendingRoutes: cities.filter((c) => !c.route_id || c.approval_status !== 'approved').length,
            totalTravelBookings: Number(bookingStats?.total || 0),
            paidTravelBookings: Number(bookingStats?.paid || 0),
            travelRevenue: Number(bookingStats?.revenue || 0),
          },
        },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // Safe Server-Side OpenStreetMap Nominatim Geocode Helper for Admin (Indonesia only, no SSRF)
  router.get('/admin/travel/geocode', adminLimiter, checkAdminAuth, async (req: Request, res: Response) => {
    const query = String(req.query.q || '').trim().slice(0, 160);
    if (query.length < 3) {
      return res.status(400).json({ success: false, message: 'Masukkan minimal 3 karakter untuk mencari lokasi.' });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=id&q=${encodeURIComponent(
        query
      )}`;
      const r = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'SurabayaEVRent-AdminGeocoder/2.0',
        },
        signal: controller.signal,
      });

      if (!r.ok) {
        return res.status(502).json({
          success: false,
          message: 'Layanan pencarian alamat OpenStreetMap sedang sibuk. Anda tetap dapat memasukkan koordinat atau klik langsung pada peta.',
        });
      }

      const list = (await r.json()) as any[];
      const items = Array.isArray(list)
        ? list.map((item) => ({
            displayName: String(item.display_name || ''),
            lat: Number(item.lat),
            lng: Number(item.lon),
          }))
        : [];

      res.json({ success: true, data: items });
    } catch {
      res.status(502).json({
        success: false,
        message: 'Gagal menghubungi layanan pencarian koordinat OpenStreetMap.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Safe Server-Side OpenStreetMap Nominatim Reverse Geocode Helper for Admin (Optional, never blocks pin selection)
  router.get(
    '/admin/travel/reverse-geocode',
    adminLimiter,
    checkAdminAuth,
    async (req: Request, res: Response) => {
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);

      if (!isValidCoordinate(lat, lng)) {
        return res.status(400).json({
          success: false,
          message: 'Koordinat Latitude dan Longitude tidak valid.',
        });
      }

      const roundedLat = Math.round(lat * 1_000_000) / 1_000_000;
      const roundedLng = Math.round(lng * 1_000_000) / 1_000_000;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6500);
      try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
          String(roundedLat)
        )}&lon=${encodeURIComponent(String(roundedLng))}&zoom=18&addressdetails=1`;

        const r = await fetch(url, {
          headers: {
            Accept: 'application/json',
            'Accept-Language': 'id,en;q=0.8',
            'User-Agent': 'SurabayaEVRent-AdminGeocoder/2.0',
          },
          signal: controller.signal,
        });

        if (!r.ok) {
          return res.json({
            success: true,
            data: {
              lat: roundedLat,
              lng: roundedLng,
              displayName: null,
              shortName: null,
            },
          });
        }

        const payload = (await r.json()) as any;
        const displayName =
          typeof payload?.display_name === 'string' && payload.display_name.trim()
            ? payload.display_name.trim().slice(0, 240)
            : null;
        const shortName =
          typeof payload?.name === 'string' && payload.name.trim()
            ? payload.name.trim().slice(0, 120)
            : displayName
            ? displayName.split(',')[0].trim().slice(0, 120)
            : null;

        res.json({
          success: true,
          data: {
            lat: roundedLat,
            lng: roundedLng,
            displayName,
            shortName,
          },
        });
      } catch {
        // Non-blocking: coordinates remain the primary source of truth even if reverse geocoding is unavailable
        res.json({
          success: true,
          data: {
            lat: roundedLat,
            lng: roundedLng,
            displayName: null,
            shortName: null,
          },
        });
      } finally {
        clearTimeout(timeout);
      }
    }
  );

  // A. Pengaturan Layanan Travel
  router.put(
    '/admin/travel/settings',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    const {
      isActive,
      serviceName,
      minPassengers,
      maxPassengers,
      baseFare,
      ratePerKm,
      allowOneWay,
      allowRoundTrip,
      bookingTerms,
    } = req.body || {};

    const minP = Math.round(Number(minPassengers));
    const maxP = Math.round(Number(maxPassengers));
    const cleanBase = Math.max(0, Math.round(Number(baseFare) || 0));
    const cleanPerKm = Math.max(0, Math.round(Number(ratePerKm) || 0));
    const cleanName = String(serviceName || 'Travel Surabaya EV').trim().slice(0, 100);
    const cleanTerms = String(bookingTerms || '').trim().slice(0, 2000);

    if (!Number.isInteger(minP) || minP < 1 || minP > 50) {
      return res.status(400).json({ success: false, message: 'Minimum penumpang harus antara 1 hingga 50.' });
    }
    if (!Number.isInteger(maxP) || maxP < minP || maxP > 50) {
      return res.status(400).json({
        success: false,
        message: 'Maksimum penumpang harus lebih besar atau sama dengan minimum penumpang (maks 50).',
      });
    }
    if (!allowOneWay && !allowRoundTrip) {
      return res.status(400).json({
        success: false,
        message: 'Minimal salah satu jenis perjalanan (Sekali Jalan atau Pulang-Pergi) harus diaktifkan.',
      });
    }

    try {
      const nowIso = new Date().toISOString();
      await dbAdapter.run(
        `INSERT INTO travel_settings (
          id, is_active, service_name, min_passengers, max_passengers,
          base_fare, extra_fare, rate_per_km, allow_one_way, allow_round_trip, booking_terms, updated_at
        ) VALUES ('default', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          is_active = excluded.is_active,
          service_name = excluded.service_name,
          min_passengers = excluded.min_passengers,
          max_passengers = excluded.max_passengers,
          base_fare = excluded.base_fare,
          extra_fare = 0,
          rate_per_km = excluded.rate_per_km,
          allow_one_way = excluded.allow_one_way,
          allow_round_trip = excluded.allow_round_trip,
          booking_terms = excluded.booking_terms,
          updated_at = excluded.updated_at`,
        [
          isActive ? 1 : 0,
          cleanName,
          minP,
          maxP,
          cleanBase,
          cleanPerKm,
          allowOneWay ? 1 : 0,
          allowRoundTrip ? 1 : 0,
          cleanTerms,
          nowIso,
        ]
      );

      const updated = await getTravelSettingsRow();
      res.json({
        success: true,
        message: 'Pengaturan layanan Travel berhasil disimpan.',
        data: formatSettingsResponse(updated),
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  // A2. Pengaturan Cepat Jumlah Minimal Penumpang Travel (Persistent DB, berlaku untuk pemesanan baru)
  router.patch(
    '/admin/travel/settings/min-passengers',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
      const rawMin = req.body?.minPassengers;
      const parsedMin = typeof rawMin === 'number' ? rawMin : Number(String(rawMin ?? '').trim());

      if (!Number.isFinite(parsedMin) || !Number.isInteger(parsedMin) || parsedMin < 1 || parsedMin > 50) {
        return res.status(400).json({
          success: false,
          message: 'Jumlah minimal penumpang harus berupa angka bulat antara 1 hingga 50 orang.',
        });
      }

      try {
        const current = await getTravelSettingsRow();
        const currentFormatted = formatSettingsResponse(current);
        const nextMax = Math.min(50, Math.max(currentFormatted.maxPassengers, parsedMin));
        const nowIso = new Date().toISOString();

        await dbAdapter.run(
          `INSERT INTO travel_settings (
            id, is_active, service_name, min_passengers, max_passengers,
            base_fare, extra_fare, rate_per_km, allow_one_way, allow_round_trip, booking_terms, updated_at
          ) VALUES ('default', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            min_passengers = excluded.min_passengers,
            max_passengers = excluded.max_passengers,
            updated_at = excluded.updated_at`,
          [
            currentFormatted.isActive ? 1 : 0,
            currentFormatted.serviceName,
            parsedMin,
            nextMax,
            currentFormatted.baseFare,
            currentFormatted.ratePerKm,
            currentFormatted.allowOneWay ? 1 : 0,
            currentFormatted.allowRoundTrip ? 1 : 0,
            currentFormatted.bookingTerms,
            nowIso,
          ]
        );

        const updated = await getTravelSettingsRow();
        const formatted = formatSettingsResponse(updated);
        const maxAdjustedNote =
          nextMax > currentFormatted.maxPassengers
            ? ` Batas maksimal otomatis disesuaikan menjadi ${nextMax} orang.`
            : '';

        res.json({
          success: true,
          message: `Jumlah minimal penumpang Travel diperbarui menjadi ${parsedMin} orang.${maxAdjustedNote}`,
          data: formatted,
        });
      } catch (error: any) {
        res.status(500).json({
          success: false,
          message: error.message || 'Gagal menyimpan jumlah minimal penumpang.',
        });
      }
    }
  );

  // =========================================================================
  // KALKULATOR TARIF TAKSI INTERNAL (KHUSUS ADMIN — TERPISAH TOTAL DARI PUBLIK)
  // =========================================================================
  router.get(
    '/admin/travel/internal-taxi-calculator',
    adminLimiter,
    checkAdminAuth,
    async (_req: Request, res: Response) => {
      try {
        const settingsRow = await dbAdapter.get<{
          id: string;
          taxi_rate_per_km: number;
          default_passengers: number;
          updated_at: string | null;
        }>(`SELECT id, taxi_rate_per_km, default_passengers, updated_at FROM travel_internal_taxi_settings WHERE id = 'default'`);

        const cities = await dbAdapter.all<any>(
          `SELECT c.id, c.province_id, c.name, c.office_name, c.office_address, c.is_active,
                  p.name as province_name,
                  r.id as route_id,
                  r.outbound_distance_km, r.outbound_duration_min,
                  r.return_distance_km, r.return_duration_min,
                  r.round_trip_distance_km, r.round_trip_duration_min,
                  r.routing_provider, r.approval_status, r.is_active as route_is_active,
                  r.calculated_at
           FROM travel_cities c
           INNER JOIN travel_provinces p ON c.province_id = p.id
           LEFT JOIN travel_city_routes r ON r.city_id = c.id
           ORDER BY p.name ASC, c.name ASC`
        );

        res.json({
          success: true,
          data: {
            settings: {
              taxiRatePerKm: Math.max(0, Math.round(Number(settingsRow?.taxi_rate_per_km || 0))),
              defaultPassengers: Math.min(50, Math.max(1, Math.round(Number(settingsRow?.default_passengers || 4)))),
              updatedAt: settingsRow?.updated_at || null,
            },
            routes: cities.map((c) => ({
              cityId: c.id,
              provinceId: c.province_id,
              provinceName: c.province_name,
              cityName: c.name,
              officeName: c.office_name,
              officeAddress: c.office_address,
              cityIsActive: Number(c.is_active) === 1,
              hasOsrmRoute:
                Boolean(c.route_id) &&
                Number(c.outbound_distance_km || 0) > 0,
              outboundDistanceKm: Number(c.outbound_distance_km || 0),
              outboundDurationMin: Number(c.outbound_duration_min || 0),
              returnDistanceKm: Number(c.return_distance_km || 0),
              returnDurationMin: Number(c.return_duration_min || 0),
              roundTripDistanceKm: Number(c.round_trip_distance_km || 0),
              roundTripDurationMin: Number(c.round_trip_duration_min || 0),
              routingProvider: c.routing_provider || null,
              approvalStatus: c.approval_status || null,
              routeIsActive: Number(c.route_is_active || 0) === 1,
              calculatedAt: c.calculated_at || null,
            })),
          },
        });
      } catch (error: any) {
        res.status(500).json({
          success: false,
          message: error.message || 'Gagal memuat data Kalkulator Tarif Taksi internal.',
        });
      }
    }
  );

  router.put(
    '/admin/travel/internal-taxi-calculator/settings',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
      const rawRate = Number(req.body?.taxiRatePerKm);
      const rawPassengers =
        req.body?.defaultPassengers !== undefined ? Number(req.body.defaultPassengers) : 4;

      if (!Number.isFinite(rawRate) || rawRate < 0 || rawRate > 10_000_000) {
        return res.status(400).json({
          success: false,
          message: 'Tarif taksi per kilometer harus berupa angka valid antara Rp0 hingga Rp10.000.000.',
        });
      }

      const cleanRate = Math.round(rawRate);
      const cleanPassengers = Math.round(rawPassengers);
      if (!Number.isInteger(cleanPassengers) || cleanPassengers < 1 || cleanPassengers > 50) {
        return res.status(400).json({
          success: false,
          message: 'Jumlah penumpang simulasi harus antara 1 hingga 50 orang.',
        });
      }

      try {
        const nowIso = new Date().toISOString();
        await dbAdapter.run(
          `INSERT INTO travel_internal_taxi_settings (id, taxi_rate_per_km, default_passengers, updated_at)
           VALUES ('default', ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             taxi_rate_per_km = excluded.taxi_rate_per_km,
             default_passengers = excluded.default_passengers,
             updated_at = excluded.updated_at`,
          [cleanRate, cleanPassengers, nowIso]
        );

        res.json({
          success: true,
          message: 'Pengaturan tarif taksi internal berhasil disimpan.',
          data: {
            taxiRatePerKm: cleanRate,
            defaultPassengers: cleanPassengers,
            updatedAt: nowIso,
          },
        });
      } catch (error: any) {
        res.status(500).json({
          success: false,
          message: error.message || 'Gagal menyimpan pengaturan tarif taksi internal.',
        });
      }
    }
  );

  // Helper: Server-authoritative internal taxi fare formula (separate outbound & return distances)
  function computeInternalTaxiEstimate(params: {
    outboundDistanceKm: number;
    returnDistanceKm: number;
    tripType: 'one_way' | 'round_trip';
    taxiRatePerKm: number;
    passengerCount: number;
  }) {
    const outboundKm = Math.max(0, Number(params.outboundDistanceKm) || 0);
    const returnKm =
      params.tripType === 'round_trip' ? Math.max(0, Number(params.returnDistanceKm) || 0) : 0;
    const totalDistanceKm =
      params.tripType === 'round_trip'
        ? Math.round((outboundKm + returnKm) * 100) / 100
        : Math.round(outboundKm * 100) / 100;
    const rate = Math.max(0, Math.round(Number(params.taxiRatePerKm) || 0));
    const passengers = Math.min(50, Math.max(1, Math.round(Number(params.passengerCount) || 1)));

    const outboundTaxiFare = Math.round(outboundKm * rate);
    const returnTaxiFare =
      params.tripType === 'round_trip' ? Math.round(returnKm * rate) : 0;
    const totalTaxiFare =
      params.tripType === 'round_trip' ? outboundTaxiFare + returnTaxiFare : outboundTaxiFare;
    const farePerPassenger = Math.round(totalTaxiFare / passengers);

    return {
      tripType: params.tripType,
      outboundDistanceKm: Math.round(outboundKm * 100) / 100,
      returnDistanceKm: Math.round(returnKm * 100) / 100,
      totalDistanceKm,
      taxiRatePerKm: rate,
      outboundTaxiFare,
      returnTaxiFare,
      totalTaxiFare,
      passengerCount: passengers,
      farePerPassenger,
    };
  }

  // Preview & Hitung Rute OSRM + Estimasi Tarif Taksi Internal (Server-Authoritative, Admin Only)
  router.post(
    '/admin/travel/routes/preview-calculate',
    adminLimiter,
    checkAdminAuth,
    async (req: Request, res: Response) => {
      const rawAddress = String(req.body?.address || '').trim().slice(0, 240);
      const rawCityName = String(req.body?.cityName || '').trim().slice(0, 120);
      const rawProvinceName = String(req.body?.provinceName || '').trim().slice(0, 120);
      const tripType: 'one_way' | 'round_trip' =
        req.body?.tripType === 'round_trip' ? 'round_trip' : 'one_way';
      const rawRate = Number(req.body?.taxiRatePerKm ?? 0);
      const rawPassengers = Number(req.body?.passengerCount ?? 4);

      if (!Number.isFinite(rawRate) || rawRate < 0 || rawRate > 10_000_000) {
        return res.status(400).json({
          success: false,
          message: 'Tarif taksi per kilometer harus berupa angka valid (0 hingga 10.000.000).',
        });
      }
      if (!Number.isFinite(rawPassengers) || rawPassengers < 1 || rawPassengers > 50) {
        return res.status(400).json({
          success: false,
          message: 'Jumlah penumpang harus antara 1 hingga 50 orang.',
        });
      }

      const destLat = Number(req.body?.lat);
      const destLng = Number(req.body?.lng);
      const resolvedAddress = rawAddress;

      // Coordinates from the interactive map pin (or manual Lat/Lng input) are the primary source of truth.
      // Never require Nominatim text search to calculate OSRM road routes.
      if (!isValidCoordinate(destLat, destLng)) {
        return res.status(400).json({
          success: false,
          message:
            'Tentukan titik tujuan pada peta lalu klik "Gunakan Lokasi Ini", atau masukkan Latitude dan Longitude yang valid.',
        });
      }

      const roundedLat = Math.round(destLat * 1_000_000) / 1_000_000;
      const roundedLng = Math.round(destLng * 1_000_000) / 1_000_000;

      try {
        const calculated = await calculateTravelRoadRoute({
          cityLat: roundedLat,
          cityLng: roundedLng,
        });

        const taxiEstimate = computeInternalTaxiEstimate({
          outboundDistanceKm: calculated.outboundDistanceKm,
          returnDistanceKm: calculated.returnDistanceKm,
          tripType,
          taxiRatePerKm: rawRate,
          passengerCount: rawPassengers,
        });

        res.json({
          success: true,
          message: 'Rute jalan raya OSRM berhasil dihitung.',
          data: {
            resolvedLat: roundedLat,
            resolvedLng: roundedLng,
            resolvedAddress: resolvedAddress || `Koordinat ${roundedLat.toFixed(6)}, ${roundedLng.toFixed(6)}`,
            route: calculated,
            taxiEstimate,
          },
        });
      } catch (err: any) {
        if (err instanceof TravelRoutingUnavailableError) {
          return res.status(503).json({
            success: false,
            code: 'ROUTING_UNAVAILABLE',
            message: err.message,
          });
        }
        res.status(500).json({
          success: false,
          message: err?.message || 'Gagal menghitung rute OSRM.',
        });
      }
    }
  );

  // Hitung ulang tarif taksi internal secara authoritative di backend
  router.post(
    '/admin/travel/internal-taxi-calculator/calculate',
    adminLimiter,
    checkAdminAuth,
    async (req: Request, res: Response) => {
      const outboundDistanceKm = Number(req.body?.outboundDistanceKm);
      const returnDistanceKm = Number(req.body?.returnDistanceKm ?? 0);
      const tripType: 'one_way' | 'round_trip' =
        req.body?.tripType === 'round_trip' ? 'round_trip' : 'one_way';
      const taxiRatePerKm = Number(req.body?.taxiRatePerKm ?? 0);
      const passengerCount = Number(req.body?.passengerCount ?? 1);

      if (!Number.isFinite(outboundDistanceKm) || outboundDistanceKm <= 0 || outboundDistanceKm > 10_000) {
        return res.status(400).json({
          success: false,
          message: 'Jarak perjalanan pergi dari OSRM tidak valid.',
        });
      }
      if (!Number.isFinite(returnDistanceKm) || returnDistanceKm < 0 || returnDistanceKm > 10_000) {
        return res.status(400).json({
          success: false,
          message: 'Jarak perjalanan pulang dari OSRM tidak valid.',
        });
      }
      if (!Number.isFinite(taxiRatePerKm) || taxiRatePerKm < 0 || taxiRatePerKm > 10_000_000) {
        return res.status(400).json({
          success: false,
          message: 'Tarif taksi per kilometer harus berupa angka antara Rp0 hingga Rp10.000.000.',
        });
      }
      if (!Number.isFinite(passengerCount) || passengerCount < 1 || passengerCount > 50) {
        return res.status(400).json({
          success: false,
          message: 'Jumlah penumpang harus antara 1 hingga 50 orang.',
        });
      }

      const estimate = computeInternalTaxiEstimate({
        outboundDistanceKm,
        returnDistanceKm,
        tripType,
        taxiRatePerKm,
        passengerCount,
      });

      res.json({
        success: true,
        data: estimate,
      });
    }
  );

  // Jadwal Keberangkatan Travel CRUD
  router.post(
    '/admin/travel/schedules',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    const departureTime = String(req.body?.departureTime || '').trim();
    const label = String(req.body?.label || '').trim() || `Keberangkatan (${departureTime} WIB)`;
    const sortOrder = Number(req.body?.sortOrder || 0);

    if (!/^\d{2}:\d{2}$/.test(departureTime)) {
      return res.status(400).json({ success: false, message: 'Format jam keberangkatan harus HH:MM (contoh 08:00).' });
    }

    try {
      const id = `TRV-SCH-${departureTime.replace(':', '')}-${crypto.randomInt(10, 99)}`;
      await dbAdapter.run(
        `INSERT INTO travel_schedules (id, departure_time, label, is_active, sort_order) VALUES (?, ?, ?, 1, ?)`,
        [id, departureTime, label.slice(0, 80), Number.isFinite(sortOrder) ? Math.round(sortOrder) : 0]
      );
      res.status(201).json({ success: true, message: 'Jadwal keberangkatan berhasil ditambahkan.', data: { id } });
    } catch (error: any) {
      res.status(400).json({
        success: false,
        message: error.message?.includes('UNIQUE')
          ? 'Jam keberangkatan tersebut sudah ada.'
          : error.message || 'Gagal menambah jadwal.',
      });
    }
  });

  router.put(
    '/admin/travel/schedules/:id',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    const { id } = req.params;
    const departureTime = String(req.body?.departureTime || '').trim();
    const label = String(req.body?.label || '').trim();
    const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : 1;

    if (!/^\d{2}:\d{2}$/.test(departureTime)) {
      return res.status(400).json({ success: false, message: 'Format jam keberangkatan harus HH:MM.' });
    }

    try {
      await dbAdapter.run(
        `UPDATE travel_schedules SET departure_time = ?, label = ?, is_active = ? WHERE id = ?`,
        [departureTime, label || `Keberangkatan (${departureTime} WIB)`, isActive, id]
      );
      res.json({ success: true, message: 'Jadwal keberangkatan berhasil diperbarui.' });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  });

  router.delete(
    '/admin/travel/schedules/:id',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    const { id } = req.params;
    try {
      await dbAdapter.run(`DELETE FROM travel_schedules WHERE id = ?`, [id]);
      res.json({ success: true, message: 'Jadwal keberangkatan berhasil dihapus.' });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  });

  // B. Manajemen Provinsi CRUD
  router.post(
    '/admin/travel/provinces',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    const name = String(req.body?.name || '').trim();
    const code =
      String(req.body?.code || '').trim().toUpperCase() ||
      name.replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase();
    const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : 1;

    if (!name || name.length < 3) {
      return res.status(400).json({ success: false, message: 'Nama provinsi wajib diisi (minimal 3 karakter).' });
    }

    try {
      const id = `TRV-PROV-${code}-${crypto.randomInt(100, 999)}`;
      await dbAdapter.run(
        `INSERT INTO travel_provinces (id, name, code, is_active, updated_at) VALUES (?, ?, ?, ?, ?)`,
        [id, name, code, isActive, new Date().toISOString()]
      );
      const savedProv = await dbAdapter.get<any>(`SELECT id, name, code, is_active FROM travel_provinces WHERE id = ?`, [id]);
      if (!savedProv) {
        return res.status(500).json({ success: false, message: 'Provinsi gagal terverifikasi di database.' });
      }
      res.status(201).json({
        success: true,
        message: 'Provinsi berhasil disimpan permanen ke database.',
        data: { id: savedProv.id, name: savedProv.name, code: savedProv.code, isActive: Number(savedProv.is_active) === 1 },
      });
    } catch (error: any) {
      res.status(400).json({
        success: false,
        message: error.message?.includes('UNIQUE')
          ? 'Nama provinsi sudah terdaftar.'
          : error.message || 'Gagal menambah provinsi.',
      });
    }
  });

  router.put(
    '/admin/travel/provinces/:id',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    const { id } = req.params;
    const name = String(req.body?.name || '').trim();
    const code = String(req.body?.code || '').trim().toUpperCase();
    const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : 1;

    if (!name) {
      return res.status(400).json({ success: false, message: 'Nama provinsi wajib diisi.' });
    }

    try {
      const result = await dbAdapter.run(
        `UPDATE travel_provinces SET name = ?, code = COALESCE(NULLIF(?, ''), code), is_active = ?, updated_at = ? WHERE id = ?`,
        [name, code, isActive, new Date().toISOString(), id]
      );
      if (result.changes === 0) {
        return res.status(404).json({ success: false, message: 'Provinsi tidak ditemukan di database.' });
      }
      res.json({ success: true, message: 'Data provinsi berhasil diperbarui di database.' });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  });

  router.delete(
    '/admin/travel/provinces/:id',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    const { id } = req.params;
    try {
      const childCity = await dbAdapter.get<{ c: number }>(
        `SELECT COUNT(*) as c FROM travel_cities WHERE province_id = ?`,
        [id]
      );
      if ((childCity?.c || 0) > 0) {
        return res.status(409).json({
          success: false,
          message: `Provinsi tidak dapat dihapus karena masih digunakan oleh ${childCity?.c} Kota/Kabupaten. Nonaktifkan provinsi jika ingin menyembunyikannya dari pelanggan.`,
        });
      }

      const histBooking = await dbAdapter.get<{ c: number }>(
        `SELECT COUNT(*) as c FROM travel_bookings WHERE province_id = ?`,
        [id]
      );
      if ((histBooking?.c || 0) > 0) {
        await dbAdapter.run(`UPDATE travel_provinces SET is_active = 0, updated_at = ? WHERE id = ?`, [
          new Date().toISOString(),
          id,
        ]);
        return res.json({
          success: true,
          message: 'Provinsi memiliki riwayat booking sehingga dinonaktifkan agar data historis tetap aman.',
        });
      }

      await dbAdapter.run(`DELETE FROM travel_provinces WHERE id = ?`, [id]);
      res.json({ success: true, message: 'Provinsi berhasil dihapus dari database.' });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  });

  // C. Manajemen Kota / Kabupaten CRUD + Atomic OSRM Road Route Persistence & Read-Back Verification
  router.post(
    '/admin/travel/cities',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    const {
      provinceId,
      name,
      officeType,
      officeName,
      officeAddress,
      officeLat,
      officeLng,
      baseFare,
      ratePerKm,
      tripType,
      isActive,
      calculatedRoute,
    } = req.body || {};

    const cleanName = String(name || '').trim();
    const cleanOfficeType = String(officeType || 'Lokasi Tujuan Travel').trim();
    const lat = Number(officeLat);
    const lng = Number(officeLng);
    const cleanBaseFare = Math.max(0, Math.round(Number(baseFare) || 0));
    const cleanRatePerKm = Math.max(0, Math.round(Number(ratePerKm) || 0));
    const cleanTripType = normalizeCityTripType(tripType);
    const precomputedRoute = validateCalculatedRoutePayload(calculatedRoute);

    if (!provinceId || !cleanName) {
      return res.status(400).json({
        success: false,
        message: 'Provinsi dan nama Kota/Kabupaten wajib diisi.',
      });
    }
    if (!isValidCoordinate(lat, lng)) {
      return res.status(400).json({
        success: false,
        message: 'Koordinat Latitude dan Longitude lokasi tujuan tidak valid.',
      });
    }

    const roundedLat = Math.round(lat * 1_000_000) / 1_000_000;
    const roundedLng = Math.round(lng * 1_000_000) / 1_000_000;
    const cleanOfficeName = String(officeName || '').trim().slice(0, 120) || cleanName;
    const cleanOfficeAddress =
      String(officeAddress || '').trim().slice(0, 240) ||
      `Koordinat ${roundedLat.toFixed(6)}, ${roundedLng.toFixed(6)}`;

    try {
      const prov = await dbAdapter.get<{ id: string }>(`SELECT id FROM travel_provinces WHERE id = ?`, [provinceId]);
      if (!prov) {
        return res.status(404).json({ success: false, message: 'Provinsi induk tidak ditemukan.' });
      }

      const id = `TRV-CTY-${Date.now().toString().slice(-6)}-${crypto.randomInt(10, 99)}`;
      const nowIso = new Date().toISOString();

      await dbTransaction(async (tx) => {
        await tx.run(
          `INSERT INTO travel_cities (
            id, province_id, name, office_type, office_name, office_address,
            office_lat, office_lng, base_fare, rate_per_km, trip_type, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            provinceId,
            cleanName,
            cleanOfficeType,
            cleanOfficeName,
            cleanOfficeAddress,
            roundedLat,
            roundedLng,
            cleanBaseFare,
            cleanRatePerKm,
            cleanTripType,
            isActive !== undefined ? (isActive ? 1 : 0) : 1,
            nowIso,
            nowIso,
          ]
        );

        if (precomputedRoute) {
          const routeId = `TRV-CRT-${Date.now().toString().slice(-6)}-${crypto.randomInt(10, 99)}`;
          await tx.run(
            `INSERT INTO travel_city_routes (
              id, city_id, origin_name, origin_address, origin_lat, origin_lng,
              outbound_distance_km, outbound_duration_min, outbound_geometry,
              return_distance_km, return_duration_min, return_geometry,
              round_trip_distance_km, round_trip_duration_min,
              routing_provider, calculated_at, approval_status, approved_at, approved_by, is_active, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, 0, ?)`,
            [
              routeId,
              id,
              TRAVEL_FIXED_ORIGIN.name,
              TRAVEL_FIXED_ORIGIN.address,
              TRAVEL_FIXED_ORIGIN.lat,
              TRAVEL_FIXED_ORIGIN.lng,
              precomputedRoute.outboundDistanceKm,
              precomputedRoute.outboundDurationMin,
              JSON.stringify(precomputedRoute.outboundGeometry),
              precomputedRoute.returnDistanceKm,
              precomputedRoute.returnDurationMin,
              JSON.stringify(precomputedRoute.returnGeometry),
              precomputedRoute.roundTripDistanceKm,
              precomputedRoute.roundTripDurationMin,
              precomputedRoute.routingProvider,
              precomputedRoute.calculatedAt,
              nowIso,
            ]
          );
        }
      });

      // If no precomputed OSRM route was provided, calculate & save via server-side OSRM now
      let routingWarning: string | null = null;
      if (!precomputedRoute) {
        try {
          await calculateAndSaveCityRoute(id);
        } catch (routeErr: any) {
          routingWarning =
            routeErr instanceof TravelRoutingUnavailableError
              ? routeErr.message
              : 'Perhitungan rute belum tersedia. Silakan tekan Hitung Ulang Rute.';
        }
      }

      // Mandatory DB read-back verification before confirming success
      const persistedCity = await loadPersistedAdminCity(id);
      if (!persistedCity) {
        return res.status(500).json({
          success: false,
          code: 'PERSISTENCE_VERIFICATION_FAILED',
          message: 'Rute gagal diverifikasi pada database server setelah penyimpanan.',
        });
      }

      res.status(201).json({
        success: true,
        message: routingWarning
          ? `Kota/Kabupaten tersimpan di database, namun ${routingWarning}`
          : 'Rute berhasil disimpan permanen ke database. Tinjau peta lalu klik "Setujui Rute" agar tampil ke pelanggan.',
        routingWarning,
        data: persistedCity,
      });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message || 'Gagal menyimpan rute Travel ke database.' });
    }
  });

  router.put(
    '/admin/travel/cities/:id',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    const { id } = req.params;
    const {
      provinceId,
      name,
      officeType,
      officeName,
      officeAddress,
      officeLat,
      officeLng,
      baseFare,
      ratePerKm,
      tripType,
      isActive,
      calculatedRoute,
    } = req.body || {};

    const cleanName = String(name || '').trim();
    const cleanOfficeType = String(officeType || 'Lokasi Tujuan Travel').trim();
    const lat = Number(officeLat);
    const lng = Number(officeLng);
    const cleanBaseFare = Math.max(0, Math.round(Number(baseFare) || 0));
    const cleanRatePerKm = Math.max(0, Math.round(Number(ratePerKm) || 0));
    const cleanTripType = normalizeCityTripType(tripType);
    const precomputedRoute = validateCalculatedRoutePayload(calculatedRoute);

    if (!provinceId || !cleanName) {
      return res.status(400).json({ success: false, message: 'Provinsi dan nama Kota/Kabupaten wajib diisi.' });
    }
    if (!isValidCoordinate(lat, lng)) {
      return res.status(400).json({ success: false, message: 'Koordinat lokasi tujuan tidak valid.' });
    }

    const roundedLat = Math.round(lat * 1_000_000) / 1_000_000;
    const roundedLng = Math.round(lng * 1_000_000) / 1_000_000;
    const cleanOfficeName = String(officeName || '').trim().slice(0, 120) || cleanName;
    const cleanOfficeAddress =
      String(officeAddress || '').trim().slice(0, 240) ||
      `Koordinat ${roundedLat.toFixed(6)}, ${roundedLng.toFixed(6)}`;

    try {
      const existing = await dbAdapter.get<any>(`SELECT * FROM travel_cities WHERE id = ?`, [id]);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Kota/Kabupaten tidak ditemukan.' });
      }

      const coordsChanged =
        Math.abs(Number(existing.office_lat) - roundedLat) > 0.00001 ||
        Math.abs(Number(existing.office_lng) - roundedLng) > 0.00001;

      const existingRoute = await dbAdapter.get<{ id: string }>(
        `SELECT id FROM travel_city_routes WHERE city_id = ?`,
        [id]
      );

      const nowIso = new Date().toISOString();
      await dbTransaction(async (tx) => {
        await tx.run(
          `UPDATE travel_cities
           SET province_id = ?, name = ?, office_type = ?, office_name = ?, office_address = ?,
               office_lat = ?, office_lng = ?, base_fare = ?, rate_per_km = ?, trip_type = ?, is_active = ?, updated_at = ?
           WHERE id = ?`,
          [
            provinceId,
            cleanName,
            cleanOfficeType,
            cleanOfficeName,
            cleanOfficeAddress,
            roundedLat,
            roundedLng,
            cleanBaseFare,
            cleanRatePerKm,
            cleanTripType,
            isActive !== undefined ? (isActive ? 1 : 0) : 1,
            nowIso,
            id,
          ]
        );

        // If coordinates changed (or route did not yet exist) and valid precomputed OSRM route is supplied, upsert atomically
        if ((coordsChanged || !existingRoute) && precomputedRoute) {
          const routeId =
            existingRoute?.id || `TRV-CRT-${Date.now().toString().slice(-6)}-${crypto.randomInt(10, 99)}`;
          await tx.run(
            `INSERT INTO travel_city_routes (
              id, city_id, origin_name, origin_address, origin_lat, origin_lng,
              outbound_distance_km, outbound_duration_min, outbound_geometry,
              return_distance_km, return_duration_min, return_geometry,
              round_trip_distance_km, round_trip_duration_min,
              routing_provider, calculated_at, approval_status, approved_at, approved_by, is_active, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, 0, ?)
            ON CONFLICT(city_id) DO UPDATE SET
              origin_name = excluded.origin_name,
              origin_address = excluded.origin_address,
              origin_lat = excluded.origin_lat,
              origin_lng = excluded.origin_lng,
              outbound_distance_km = excluded.outbound_distance_km,
              outbound_duration_min = excluded.outbound_duration_min,
              outbound_geometry = excluded.outbound_geometry,
              return_distance_km = excluded.return_distance_km,
              return_duration_min = excluded.return_duration_min,
              return_geometry = excluded.return_geometry,
              round_trip_distance_km = excluded.round_trip_distance_km,
              round_trip_duration_min = excluded.round_trip_duration_min,
              routing_provider = excluded.routing_provider,
              calculated_at = excluded.calculated_at,
              approval_status = 'pending',
              approved_at = NULL,
              approved_by = NULL,
              is_active = 0,
              updated_at = excluded.updated_at`,
            [
              routeId,
              id,
              TRAVEL_FIXED_ORIGIN.name,
              TRAVEL_FIXED_ORIGIN.address,
              TRAVEL_FIXED_ORIGIN.lat,
              TRAVEL_FIXED_ORIGIN.lng,
              precomputedRoute.outboundDistanceKm,
              precomputedRoute.outboundDurationMin,
              JSON.stringify(precomputedRoute.outboundGeometry),
              precomputedRoute.returnDistanceKm,
              precomputedRoute.returnDurationMin,
              JSON.stringify(precomputedRoute.returnGeometry),
              precomputedRoute.roundTripDistanceKm,
              precomputedRoute.roundTripDurationMin,
              precomputedRoute.routingProvider,
              precomputedRoute.calculatedAt,
              nowIso,
            ]
          );
        } else if (coordsChanged) {
          // If coordinates changed without precomputed route, mark for recalculation
          await tx.run(
            `UPDATE travel_city_routes
             SET approval_status = 'needs_recalculation', is_active = 0, updated_at = ?
             WHERE city_id = ?`,
            [nowIso, id]
          );
        }
      });

      let routingWarning: string | null = null;
      if ((coordsChanged || !existingRoute) && !precomputedRoute) {
        try {
          await calculateAndSaveCityRoute(id);
        } catch (routeErr: any) {
          routingWarning =
            routeErr instanceof TravelRoutingUnavailableError
              ? routeErr.message
              : 'Perhitungan rute belum tersedia.';
        }
      }

      // Mandatory DB read-back verification before confirming success
      const persistedCity = await loadPersistedAdminCity(id);
      if (!persistedCity) {
        return res.status(500).json({
          success: false,
          code: 'PERSISTENCE_VERIFICATION_FAILED',
          message: 'Perubahan rute gagal diverifikasi pada database server.',
        });
      }

      res.json({
        success: true,
        coordsChanged,
        routingWarning,
        message: coordsChanged
          ? routingWarning
            ? `Kota/Kabupaten diperbarui, namun ${routingWarning}`
            : 'Data rute diperbarui permanen di database dan jalur jalan dihitung ulang. Silakan tinjau peta lalu setujui ulang rute.'
          : 'Perubahan rute berhasil disimpan permanen ke database.',
        data: persistedCity,
      });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message || 'Gagal memperbarui rute Travel.' });
    }
  });

  router.delete(
    '/admin/travel/cities/:id',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
    const { id } = req.params;
    try {
      const existing = await dbAdapter.get<{ id: string }>(`SELECT id FROM travel_cities WHERE id = ?`, [id]);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Rute Kota/Kabupaten tidak ditemukan di database.' });
      }

      const histBooking = await dbAdapter.get<{ c: number }>(
        `SELECT COUNT(*) as c FROM travel_bookings WHERE city_id = ?`,
        [id]
      );
      if ((histBooking?.c || 0) > 0) {
        const nowIso = new Date().toISOString();
        await dbTransaction(async (tx) => {
          await tx.run(`UPDATE travel_cities SET is_active = 0, updated_at = ? WHERE id = ?`, [nowIso, id]);
          await tx.run(`UPDATE travel_city_routes SET is_active = 0, updated_at = ? WHERE city_id = ?`, [nowIso, id]);
        });
        return res.json({
          success: true,
          archived: true,
          message: 'Kota/Kabupaten memiliki riwayat booking sehingga dinonaktifkan tanpa menghapus data historis.',
        });
      }

      await dbTransaction(async (tx) => {
        await tx.run(`DELETE FROM travel_city_routes WHERE city_id = ?`, [id]);
        // Clean up any legacy district/route rows if present in pre-migration DBs so FK constraints never block deletion
        try {
          await tx.run(
            `DELETE FROM travel_routes WHERE district_id IN (SELECT id FROM travel_districts WHERE city_id = ?)`,
            [id]
          );
          await tx.run(`DELETE FROM travel_districts WHERE city_id = ?`, [id]);
        } catch {
          // Legacy tables do not exist on fresh databases
        }
        await tx.run(`DELETE FROM travel_cities WHERE id = ?`, [id]);
      });

      // Verify deletion in DB
      const checkStillExists = await dbAdapter.get<{ id: string }>(`SELECT id FROM travel_cities WHERE id = ?`, [id]);
      if (checkStillExists) {
        return res.status(500).json({
          success: false,
          message: 'Penghapusan rute belum terkonfirmasi di database server.',
        });
      }

      res.json({ success: true, deletedId: id, message: 'Kota/Kabupaten dan rute terkait berhasil dihapus permanen dari database.' });
    } catch (error: any) {
      res.status(400).json({ success: false, message: error.message });
    }
  });

  // Hitung / Hitung Ulang Rute Jalan Otomatis untuk Kota/Kabupaten (OSRM Driving — Outbound & Return terpisah)
  router.post(
    '/admin/travel/cities/:id/calculate-route',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
      const { id } = req.params;
      try {
        const { route } = await calculateAndSaveCityRoute(id);
        res.json({
          success: true,
          message: 'Rute jalan berhasil dihitung otomatis (pergi & pulang) dan disimpan ke database. Silakan periksa peta lalu setujui rute.',
          data: route,
        });
      } catch (error: any) {
        if (error instanceof TravelRoutingUnavailableError) {
          return res.status(503).json({
            success: false,
            code: error.code,
            message: error.message,
          });
        }
        res.status(400).json({
          success: false,
          message: error.message || 'Perhitungan rute belum tersedia.',
        });
      }
    }
  );

  // Setujui dan Aktifkan Rute Kota/Kabupaten (Hanya setelah ini kota/kabupaten muncul di form pelanggan!)
  router.post(
    '/admin/travel/cities/:id/approve-route',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
      const { id } = req.params;
      try {
        const row = await dbAdapter.get<any>(
          `SELECT c.id as city_id, c.name as city_name, c.base_fare, c.is_active as city_active,
                  p.name as province_name, p.is_active as province_active,
                  r.id as route_id, r.outbound_distance_km, r.outbound_geometry,
                  r.return_distance_km, r.return_geometry, r.approval_status
           FROM travel_cities c
           INNER JOIN travel_provinces p ON c.province_id = p.id
           LEFT JOIN travel_city_routes r ON r.city_id = c.id
           WHERE c.id = ?`,
          [id]
        );

        if (!row) {
          return res.status(404).json({ success: false, message: 'Kota/Kabupaten tidak ditemukan.' });
        }

        const outGeom = parseJsonGeometry(row.outbound_geometry);
        const retGeom = parseJsonGeometry(row.return_geometry);
        if (
          !row.route_id ||
          Number(row.outbound_distance_km) <= 0 ||
          outGeom.length < 2 ||
          Number(row.return_distance_km) <= 0 ||
          retGeom.length < 2
        ) {
          return res.status(400).json({
            success: false,
            code: 'ROUTE_CALCULATION_REQUIRED',
            message:
              'Rute jalan belum terhitung lengkap. Tekan tombol "Hitung Rute Jalan" terlebih dahulu sebelum menyetujui.',
          });
        }

        if (row.approval_status === 'needs_recalculation') {
          return res.status(400).json({
            success: false,
            code: 'ROUTE_NEEDS_RECALCULATION',
            message: 'Koordinat telah diubah. Hitung ulang rute terlebih dahulu sebelum menyetujui.',
          });
        }

        // Verify real positive fare is configured (city base_fare, settings base_fare, or settings rate_per_km)
        const settingsRow = await getTravelSettingsRow();
        const settings = formatSettingsResponse(settingsRow);
        const testFare = calculateTravelFare({
          cityBaseFare: Number(row.base_fare || 0),
          defaultBaseFare: settings.baseFare,
          ratePerKm: settings.ratePerKm,
          outboundDistanceKm: Number(row.outbound_distance_km),
          returnDistanceKm: Number(row.return_distance_km),
          passengerCount: 1,
          tripType: 'one_way',
        });

        if (testFare.finalTotalAmount <= 0) {
          return res.status(400).json({
            success: false,
            code: 'FARE_REQUIRED_BEFORE_APPROVAL',
            message:
              'Tarif rute masih Rp0. Atur Tarif Dasar pada Kota/Kabupaten atau Tarif per KM terlebih dahulu sebelum mengaktifkan rute.',
          });
        }

        const nowIso = new Date().toISOString();
        await dbTransaction(async (tx) => {
          await tx.run(
            `UPDATE travel_city_routes
             SET approval_status = 'approved',
                 approved_at = ?,
                 approved_by = 'Admin',
                 is_active = 1,
                 updated_at = ?
             WHERE id = ?`,
            [nowIso, nowIso, row.route_id]
          );
          await tx.run(`UPDATE travel_cities SET is_active = 1, updated_at = ? WHERE id = ?`, [nowIso, id]);
          await tx.run(
            `INSERT INTO audit_logs (id, actor, action, details) VALUES (?, ?, ?, ?)`,
            [
              `LOG-${crypto.randomUUID()}`,
              'Admin Travel',
              'TRAVEL_ROUTE_APPROVED',
              `Rute Travel disetujui & diaktifkan: ${TRAVEL_FIXED_ORIGIN.shortName} -> ${row.city_name}, ${row.province_name} (${row.outbound_distance_km} km sekali jalan)`,
            ]
          );
        });

        const persistedCity = await loadPersistedAdminCity(id);
        if (!persistedCity || persistedCity.route?.approvalStatus !== 'approved' || !persistedCity.route?.isActive) {
          return res.status(500).json({
            success: false,
            message: 'Status persetujuan rute gagal diverifikasi di database server.',
          });
        }

        res.json({
          success: true,
          message: `Rute tujuan ${row.city_name}, ${row.province_name} berhasil disetujui permanen dan sekarang tampil untuk pelanggan.`,
          data: persistedCity,
        });
      } catch (error: any) {
        res.status(500).json({ success: false, message: error.message });
      }
    }
  );

  // Nonaktifkan Rute Kota/Kabupaten (tanpa menghapus data)
  router.post(
    '/admin/travel/cities/:id/deactivate-route',
    adminLimiter,
    checkAdminAuth,
    requirePersistentStorage,
    async (req: Request, res: Response) => {
      const { id } = req.params;
      try {
        const result = await dbAdapter.run(
          `UPDATE travel_city_routes SET is_active = 0, updated_at = ? WHERE city_id = ?`,
          [new Date().toISOString(), id]
        );
        if (result.changes === 0) {
          return res.status(404).json({ success: false, message: 'Rute Kota/Kabupaten tidak ditemukan.' });
        }
        const persistedCity = await loadPersistedAdminCity(id);
        res.json({
          success: true,
          message: 'Rute berhasil dinonaktifkan permanen dari pilihan pelanggan.',
          data: persistedCity,
        });
      } catch (error: any) {
        res.status(500).json({ success: false, message: error.message });
      }
    }
  );

  return router;
}
