export interface SystemSettings {
  company_name: string;
  brand_power: string;
  whatsapp_cs: string;
  lock_timeout_minutes: string;
  payment_gateway?: string;
  [key: string]: string | undefined;
}

export interface RentalPricingItem {
  id: string;
  vehicle_model: 'VinFast VF e34';
  city: 'Surabaya' | 'Sidoarjo' | string;
  duration_hours: number;
  km_limit: number;
  price: number;
  overtime_rate_per_hour: number;
  extra_km_rate: number;
}

export interface Vehicle {
  id: string;
  code: string;
  model: 'VinFast VF e34';
  plate_number: string;
  city: 'Surabaya' | 'Sidoarjo' | string;
  driver_name?: string;
  driver_phone?: string;
  dedicated_driver_id?: string;
  dedicated_driver_name?: string;
  is_active: number;
  in_maintenance: number;
  notes?: string;
  created_at: string;
}

export interface Driver {
  id: string;
  name: string;
  phone: string;
  id_card_number?: string;
  assigned_vehicle_id?: string;
  assigned_vehicle_model?: string;
  assigned_vehicle_plate?: string;
  is_active: number;
  auth_pin?: string;
  notes?: string;
}

export type PaymentStatus =
  | 'pending'
  | 'waiting_verification'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'cancelled'
  | 'refunded';

export interface TravelBookingPaymentSummary {
  originName: string;
  provinceName: string;
  cityName: string;
  cityOfficeName?: string;
  tripType: 'one_way' | 'round_trip';
  returnDate?: string | null;
  returnTime?: string | null;
  passengerCount?: number;
  outboundDistanceKm?: number;
  outboundDurationMin?: number;
  returnDistanceKm?: number;
  returnDurationMin?: number;
  totalDistanceKm: number;
  totalDurationMin: number;
  baseFare?: number;
  distanceFare?: number;
  oneWayTotal?: number;
  roundTripTotal?: number;
}

export interface Booking {
  id: string;
  booking_number: string;
  service_type: 'rental' | 'taxi' | 'travel';
  city: string;
  booking_date: string;
  booking_time: string;
  vehicle_model?: string;
  vehicle_model_name?: string;
  duration_hours?: number;
  km_limit?: number;
  assigned_vehicle_id?: string;
  real_plate_number?: string;
  pickup_address: string;
  dropoff_address?: string;
  distance_km?: number;
  customer_name: string;
  customer_phone: string;
  customer_email?: string;
  passenger_count: number;
  notes?: string;
  total_amount: number;
  payment_provider?: 'artopay' | 'manual_qris' | string;
  payment_link_id?: string | null;
  payment_url?: string | null;
  payment_reference?: string | null;
  payment_method?: string | null;
  provider_transaction_id?: string | null;
  payment_status: PaymentStatus;
  booking_status:
    | 'pending_payment'
    | 'confirmed'
    | 'driver_pending'
    | 'driver_ready'
    | 'in_progress'
    | 'completed'
    | 'cancelled';
  webhook_status?: string | null;
  webhook_received_at?: string | null;
  driver_status: 'waiting_confirmation' | 'ready' | 'unable';
  driver_confirmed_at?: string;
  driver_name?: string;
  driver_phone?: string;
  plateNumber?: string;
  created_at: string;
  paid_at?: string | null;
  payment_paid_at?: string | null;
  invoice_number?: string | null;
  invoice_issued_at?: string | null;
  expires_at?: string | null;
  payment_expires_at?: string | null;
  // Travel joined fields from admin/bookings
  travel_origin_name?: string | null;
  travel_province_name?: string | null;
  travel_city_name?: string | null;
  travel_city_office_name?: string | null;
  travel_trip_type?: 'one_way' | 'round_trip' | null;
  travel_return_date?: string | null;
  travel_return_time?: string | null;
  travel_outbound_distance_km?: number | null;
  travel_outbound_duration_min?: number | null;
  travel_return_distance_km?: number | null;
  travel_return_duration_min?: number | null;
  travel_total_distance_km?: number | null;
  travel_total_duration_min?: number | null;
  travel_base_fare?: number | null;
  travel_distance_fare?: number | null;
  travel_one_way_total?: number | null;
  travel_round_trip_total?: number | null;
}

export interface PaymentDetails {
  bookingNumber: string;
  serviceType: 'rental' | 'taxi' | 'travel';
  city: string;
  bookingDate: string;
  bookingTime: string;
  vehicleModel: string;
  plateNumber?: string | null;
  driverName?: string | null;
  durationHours?: number;
  kmLimit?: number;
  pickupAddress: string;
  dropoffAddress?: string;
  distanceKm?: number;
  passengerCount?: number;
  customerName: string;
  customerPhone: string;
  totalAmount: number;
  basePrice: number;
  uniqueCode: number;
  paymentProvider: string;
  paymentLinkId: string | null;
  paymentUrl: string | null;
  paymentReference: string;
  paymentMethod: string | null;
  providerTransactionId: string | null;
  paidAt: string | null;
  paymentPaidAt: string | null;
  invoiceNumber?: string | null;
  invoiceIssuedAt?: string | null;
  hasInvoiceAccess?: boolean;
  invoiceAccessToken?: string | null;
  paymentStatus: PaymentStatus;
  bookingStatus: string;
  webhookStatus: string;
  expiresAt: string | null;
  paymentExpiresAt: string | null;
  secondsLeft: number;
  isExpired: boolean;
  isFailed: boolean;
  isVerifiedPaid: boolean;
  receiptEligible: boolean;
  canRegenerateLink: boolean;
  gatewayConfigured: boolean;
  paymentEnv?: 'sandbox' | 'production';
  travelDetails?: TravelBookingPaymentSummary | null;
}

export interface ArtoPayLinkResponse {
  bookingNumber: string;
  paymentLinkId: string;
  paymentUrl: string;
  checkoutUrl?: string;
  returnUrl?: string;
  referenceCode: string;
  expiresAt: string;
  totalAmount: number;
  paymentEnv?: 'sandbox' | 'production';
}

export interface AvailabilitySummary {
  city: string;
  date: string;
  inventory: Record<string, { total: number; booked: number; available: number }>;
}

export interface CustomerReview {
  id: string;
  customer_name: string;
  location: string;
  rating: number;
  comment: string;
  status: 'pending' | 'published';
  created_at: string;
}

// =========================================================
// TRAVEL SERVICE DOMAIN TYPES
// =========================================================

export interface TravelOriginInfo {
  name: string;
  shortName?: string;
  address: string;
  lat: number;
  lng: number;
  locked?: boolean;
}

export interface TravelSettings {
  id: string;
  isActive: boolean;
  serviceName: string;
  minPassengers: number;
  maxPassengers: number;
  baseFare: number;
  ratePerKm: number;
  allowOneWay: boolean;
  allowRoundTrip: boolean;
  bookingTerms: string;
  updatedAt?: string | null;
}

export interface TravelScheduleItem {
  id: string;
  departureTime: string;
  label: string;
  isActive: boolean;
  sortOrder: number;
}

export interface TravelProvinceItem {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  approvedRouteCount?: number;
  cityCount?: number;
}

export interface TravelRouteData {
  id: string;
  cityId: string;
  originName: string;
  originAddress: string;
  originLat: number;
  originLng: number;
  outboundDistanceKm: number;
  outboundDurationMin: number;
  outboundGeometry: Array<[number, number]>;
  returnDistanceKm: number;
  returnDurationMin: number;
  returnGeometry: Array<[number, number]>;
  roundTripDistanceKm: number;
  roundTripDurationMin: number;
  routingProvider: string;
  calculatedAt: string | null;
  approvalStatus: 'pending' | 'approved' | 'needs_recalculation';
  approvedAt: string | null;
  approvedBy: string | null;
  isActive: boolean;
  updatedAt: string | null;
}

export interface TravelCityItem {
  id: string;
  provinceId: string;
  provinceName?: string;
  provinceIsActive?: boolean;
  name: string;
  officeType: string;
  officeName: string;
  officeAddress: string;
  officeLat: number;
  officeLng: number;
  baseFare: number;
  ratePerKm?: number;
  tripType?: 'one_way' | 'round_trip' | 'both';
  isActive?: boolean;
  routeId?: string;
  outboundDistanceKm?: number;
  outboundDurationMin?: number;
  roundTripDistanceKm?: number;
  roundTripDurationMin?: number;
  route?: TravelRouteData | null;
}

export interface TravelConfigResponse {
  origin: TravelOriginInfo;
  settings: TravelSettings;
  schedules: TravelScheduleItem[];
  provinces: TravelProvinceItem[];
}

export interface TravelQuoteResult {
  origin: TravelOriginInfo;
  destination: {
    provinceId: string;
    provinceName: string;
    cityId: string;
    cityName: string;
    cityOfficeType: string;
    cityOfficeName: string;
    cityOfficeAddress: string;
    cityOfficeLat: number;
    cityOfficeLng: number;
  };
  route: {
    routeId: string;
    routingProvider: string;
    outboundDistanceKm: number;
    outboundDurationMin: number;
    outboundGeometry: Array<[number, number]>;
    returnDistanceKm: number;
    returnDurationMin: number;
    returnGeometry: Array<[number, number]>;
    roundTripDistanceKm: number;
    roundTripDurationMin: number;
    totalDistanceKm: number;
    totalDurationMin: number;
  };
  schedule: {
    tripType: 'one_way' | 'round_trip';
    departureDate: string;
    departureTime: string;
    returnDate?: string | null;
    returnTime?: string | null;
    passengerCount: number;
  };
  fare: {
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
  };
}

export interface TravelAdminOverview {
  database?: {
    mode: string;
    persistent: boolean;
  };
  origin: TravelOriginInfo;
  settings: TravelSettings;
  schedules: TravelScheduleItem[];
  provinces: TravelProvinceItem[];
  cities: TravelCityItem[];
  summary: {
    totalProvinces: number;
    totalCities: number;
    approvedRoutes: number;
    pendingRoutes: number;
    totalTravelBookings: number;
    paidTravelBookings: number;
    travelRevenue: number;
  };
}

export interface TravelInternalTaxiRouteItem {
  cityId: string;
  provinceId: string;
  provinceName: string;
  cityName: string;
  officeName: string;
  officeAddress: string;
  cityIsActive: boolean;
  hasOsrmRoute: boolean;
  outboundDistanceKm: number;
  outboundDurationMin: number;
  returnDistanceKm: number;
  returnDurationMin: number;
  roundTripDistanceKm: number;
  roundTripDurationMin: number;
  routingProvider: string | null;
  approvalStatus: 'pending' | 'approved' | 'needs_recalculation' | null;
  routeIsActive: boolean;
  calculatedAt: string | null;
}

export interface TravelInternalTaxiCalculatorData {
  settings: {
    taxiRatePerKm: number;
    defaultPassengers: number;
    updatedAt: string | null;
  };
  routes: TravelInternalTaxiRouteItem[];
}

export interface TravelInternalTaxiEstimate {
  tripType: 'one_way' | 'round_trip';
  outboundDistanceKm: number;
  returnDistanceKm: number;
  totalDistanceKm: number;
  taxiRatePerKm: number;
  outboundTaxiFare: number;
  returnTaxiFare: number;
  totalTaxiFare: number;
  passengerCount: number;
  farePerPassenger: number;
}

export interface TravelRoutePreviewResult {
  resolvedLat: number;
  resolvedLng: number;
  resolvedAddress: string;
  route: {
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
  };
  taxiEstimate: TravelInternalTaxiEstimate;
}

export interface TravelBookingPrefill {
  provinceId?: string;
  cityId?: string;
  tripType?: 'one_way' | 'round_trip';
  passengerCount?: number;
}

export interface AssistantChatContext {
  flow?: 'travel' | 'rental' | null;
  step?: 'destination' | 'trip_type' | 'passengers' | 'ready' | null;
  provinceId?: string;
  provinceName?: string;
  cityId?: string;
  cityName?: string;
  tripType?: 'one_way' | 'round_trip';
  passengerCount?: number;
  rentalDate?: string;
  rentalCity?: string;
}

export interface AssistantBookingAction {
  type: 'book_travel' | 'book_rental' | 'open_tracker' | 'contact_cs';
  label: string;
  prefill?: {
    provinceId?: string;
    cityId?: string;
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
  badge: string;
  title: string;
  subtitle?: string;
  rows: AssistantCardRow[];
  note?: string;
}

export interface AssistantChatReply {
  reply: string;
  intent: string;
  quickReplies?: string[];
  card?: AssistantResponseCard;
  action?: AssistantBookingAction;
  context: AssistantChatContext;
  isFallback?: boolean;
}

export interface AssistantFaqItem {
  id: string;
  question: string;
  keywords: string;
  answer: string;
  category: string;
  is_active: number;
  created_at?: string;
  updated_at?: string;
}

