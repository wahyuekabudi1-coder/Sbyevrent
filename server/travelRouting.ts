/**
 * Road-Based Routing & Server-Authoritative Fare Calculation Engine
 * for Surabaya EV Rent — Travel Service (2-Level: Province -> City/Kabupaten)
 *
 * - Immutable Origin: Surabaya – Terminal Bungurasih (Bungur Ase), WARKOP BJS
 * - Real Drivable Road Routing via OSRM Driving API (NEVER Haversine / straight-line fallback)
 * - Direct Origin -> City Destination and City Destination -> Origin (separate PP calculations)
 */

export const TRAVEL_FIXED_ORIGIN = Object.freeze({
  name: 'Surabaya – Terminal Bungurasih (Bungur Ase), WARKOP BJS',
  shortName: 'Terminal Bungurasih (WARKOP BJS)',
  address: 'Terminal Purabaya (Bungurasih), Kedungrejo, Waru, Sidoarjo / Surabaya, Jawa Timur 60234',
  // Verified OpenStreetMap Nominatim coordinates for Terminal Purabaya (Bungurasih)
  lat: -7.3508505,
  lng: 112.7247293,
  locked: true as const,
});

export class TravelRoutingUnavailableError extends Error {
  public readonly code = 'ROUTING_UNAVAILABLE';
  public readonly providerDetail?: string;

  constructor(message = 'Perhitungan rute belum tersedia', providerDetail?: string) {
    super(message);
    this.name = 'TravelRoutingUnavailableError';
    this.providerDetail = providerDetail;
  }
}

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface CalculatedTravelRoadRoute {
  outboundDistanceKm: number;
  outboundDurationMin: number;
  outboundGeometry: Array<[number, number]>; // [lat, lng] pairs for Leaflet
  returnDistanceKm: number;
  returnDurationMin: number;
  returnGeometry: Array<[number, number]>; // [lat, lng] pairs for Leaflet
  roundTripDistanceKm: number;
  roundTripDurationMin: number;
  routingProvider: string;
  calculatedAt: string;
}

export function isValidCoordinate(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
  if (nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180) return false;
  // Basic Indonesia bounding sanity check so accidental 0,0 is rejected
  if (Math.abs(nLat) < 0.0001 && Math.abs(nLng) < 0.0001) return false;
  return true;
}

function roundKm(meters: number): number {
  return Math.round((meters / 1000) * 100) / 100;
}

function roundMin(seconds: number): number {
  return Math.max(1, Math.round(seconds / 60));
}

function resolveOsrmBaseUrl(): string {
  const configured = (process.env.OSRM_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return configured;
      }
    } catch {
      // Fall back to default official OSRM endpoint
    }
  }
  return 'https://router.project-osrm.org';
}

interface OsrmDirectionResult {
  distanceKm: number;
  durationMin: number;
  geometry: Array<[number, number]>;
}

async function fetchOsrmTwoPointRoute(
  start: LatLngPoint,
  end: LatLngPoint
): Promise<OsrmDirectionResult> {
  const baseUrl = resolveOsrmBaseUrl();
  const coordStr = `${start.lng},${start.lat};${end.lng},${end.lat}`;
  const url = `${baseUrl}/route/v1/driving/${coordStr}?overview=full&geometries=geojson&steps=false`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'SurabayaEVRent-TravelRouting/2.0',
      },
      signal: controller.signal,
    });
  } catch (err: any) {
    throw new TravelRoutingUnavailableError(
      'Perhitungan rute belum tersedia karena layanan pemetaan jalan tidak dapat dihubungi saat ini.',
      err?.message || 'network_error'
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!res.ok) {
    throw new TravelRoutingUnavailableError(
      `Perhitungan rute belum tersedia (layanan rute jalan merespons HTTP ${res.status}).`,
      `http_${res.status}`
    );
  }

  let payload: any;
  try {
    payload = await res.json();
  } catch {
    throw new TravelRoutingUnavailableError(
      'Perhitungan rute belum tersedia karena respons layanan rute tidak valid.',
      'invalid_json'
    );
  }

  if (
    !payload ||
    payload.code !== 'Ok' ||
    !Array.isArray(payload.routes) ||
    payload.routes.length === 0
  ) {
    throw new TravelRoutingUnavailableError(
      'Perhitungan rute belum tersedia untuk koordinat yang dipilih. Pastikan koordinat berada dekat jaringan jalan raya.',
      String(payload?.code || 'no_route')
    );
  }

  const route = payload.routes[0];
  const rawCoords = route?.geometry?.coordinates;
  const distMeters = Number(route?.distance);
  const durSec = Number(route?.duration);

  if (
    !Number.isFinite(distMeters) ||
    !Number.isFinite(durSec) ||
    distMeters <= 0 ||
    !Array.isArray(rawCoords) ||
    rawCoords.length < 2
  ) {
    throw new TravelRoutingUnavailableError(
      'Perhitungan rute belum tersedia karena data jarak/durasi atau geometri jalan tidak lengkap.',
      'invalid_route_metrics'
    );
  }

  // Convert GeoJSON [lng, lat] -> Leaflet [lat, lng]
  const geometry: Array<[number, number]> = [];
  for (const pt of rawCoords) {
    if (Array.isArray(pt) && pt.length >= 2) {
      const lng = Number(pt[0]);
      const lat = Number(pt[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        geometry.push([lat, lng]);
      }
    }
  }

  if (geometry.length < 2) {
    throw new TravelRoutingUnavailableError(
      'Perhitungan rute belum tersedia karena geometri jalur jalan kosong.',
      'empty_geometry'
    );
  }

  return {
    distanceKm: roundKm(distMeters),
    durationMin: roundMin(durSec),
    geometry,
  };
}

/**
 * Calculates REAL drivable road routes for BOTH directions separately:
 * - Outbound: Surabaya (Bungurasih WARKOP BJS) -> Lokasi Tujuan Kota/Kabupaten
 * - Return:   Lokasi Tujuan Kota/Kabupaten -> Surabaya (Bungurasih WARKOP BJS)
 *
 * NEVER falls back to straight-line / Haversine estimates.
 */
export async function calculateTravelRoadRoute(params: {
  cityLat: number;
  cityLng: number;
}): Promise<CalculatedTravelRoadRoute> {
  if (!isValidCoordinate(params.cityLat, params.cityLng)) {
    throw new TravelRoutingUnavailableError(
      'Koordinat tujuan Kota/Kabupaten tidak valid untuk perhitungan rute jalan.',
      'invalid_city_coords'
    );
  }

  const origin: LatLngPoint = {
    lat: TRAVEL_FIXED_ORIGIN.lat,
    lng: TRAVEL_FIXED_ORIGIN.lng,
  };
  const destination: LatLngPoint = {
    lat: Number(params.cityLat),
    lng: Number(params.cityLng),
  };

  // Compute outbound and return routes SEPARATELY over the actual road network
  const [outbound, returnRoute] = await Promise.all([
    fetchOsrmTwoPointRoute(origin, destination),
    fetchOsrmTwoPointRoute(destination, origin),
  ]);

  const roundTripDistanceKm =
    Math.round((outbound.distanceKm + returnRoute.distanceKm) * 100) / 100;
  const roundTripDurationMin = outbound.durationMin + returnRoute.durationMin;

  return {
    outboundDistanceKm: outbound.distanceKm,
    outboundDurationMin: outbound.durationMin,
    outboundGeometry: outbound.geometry,
    returnDistanceKm: returnRoute.distanceKm,
    returnDurationMin: returnRoute.durationMin,
    returnGeometry: returnRoute.geometry,
    roundTripDistanceKm,
    roundTripDurationMin,
    routingProvider: 'osrm-driving',
    calculatedAt: new Date().toISOString(),
  };
}

export interface TravelFareBreakdown {
  baseFarePerPassenger: number;
  ratePerKm: number;
  outboundDistanceFarePerPassenger: number;
  returnDistanceFarePerPassenger: number;
  perPassengerOneWay: number;
  perPassengerReturn: number;
  passengerCount: number;
  oneWayTotal: number;
  returnTotal: number;
  roundTripTotal: number;
  baseFareTotal: number;
  distanceFareTotal: number;
  finalTotalAmount: number;
}

/**
 * Deterministic server-authoritative Travel fare calculator (2-level: Province -> City/Kabupaten).
 * Uses ONLY database-stored admin pricing rules (city.base_fare & travel_settings).
 */
export function calculateTravelFare(params: {
  cityBaseFare: number;
  defaultBaseFare: number;
  ratePerKm: number;
  outboundDistanceKm: number;
  returnDistanceKm: number;
  passengerCount: number;
  tripType: 'one_way' | 'round_trip';
}): TravelFareBreakdown {
  const baseFarePerPassenger = Math.max(
    0,
    Math.round(Number(params.cityBaseFare) > 0 ? Number(params.cityBaseFare) : Number(params.defaultBaseFare) || 0)
  );
  const ratePerKm = Math.max(0, Math.round(Number(params.ratePerKm) || 0));
  const passengers = Math.max(1, Math.round(Number(params.passengerCount) || 1));

  const outboundDistanceFarePerPassenger =
    ratePerKm > 0 ? Math.round(Math.max(0, Number(params.outboundDistanceKm) || 0) * ratePerKm) : 0;
  const returnDistanceFarePerPassenger =
    ratePerKm > 0 ? Math.round(Math.max(0, Number(params.returnDistanceKm) || 0) * ratePerKm) : 0;

  const perPassengerOneWay = baseFarePerPassenger + outboundDistanceFarePerPassenger;
  const perPassengerReturn = baseFarePerPassenger + returnDistanceFarePerPassenger;

  const oneWayTotal = perPassengerOneWay * passengers;
  const returnTotal = perPassengerReturn * passengers;
  const roundTripTotal = oneWayTotal + returnTotal;

  const directionMultiplier = params.tripType === 'round_trip' ? 2 : 1;
  const baseFareTotal = baseFarePerPassenger * passengers * directionMultiplier;
  const distanceFareTotal =
    params.tripType === 'round_trip'
      ? (outboundDistanceFarePerPassenger + returnDistanceFarePerPassenger) * passengers
      : outboundDistanceFarePerPassenger * passengers;

  const finalTotalAmount = params.tripType === 'round_trip' ? roundTripTotal : oneWayTotal;

  return {
    baseFarePerPassenger,
    ratePerKm,
    outboundDistanceFarePerPassenger,
    returnDistanceFarePerPassenger,
    perPassengerOneWay,
    perPassengerReturn,
    passengerCount: passengers,
    oneWayTotal,
    returnTotal,
    roundTripTotal,
    baseFareTotal,
    distanceFareTotal,
    finalTotalAmount,
  };
}

export function formatDurationId(minutes: number): string {
  const safeMin = Math.max(0, Math.round(Number(minutes) || 0));
  const hrs = Math.floor(safeMin / 60);
  const mins = safeMin % 60;
  if (hrs <= 0) return `${mins} menit`;
  if (mins === 0) return `${hrs} jam`;
  return `${hrs} jam ${mins} menit`;
}
