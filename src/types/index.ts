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

export interface Booking {
  id: string;
  booking_number: string;
  service_type: 'rental' | 'taxi';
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
  expires_at?: string | null;
  payment_expires_at?: string | null;
}

export interface PaymentDetails {
  bookingNumber: string;
  serviceType: 'rental' | 'taxi';
  city: string;
  bookingDate: string;
  bookingTime: string;
  vehicleModel: string;
  durationHours?: number;
  kmLimit?: number;
  pickupAddress: string;
  dropoffAddress?: string;
  distanceKm?: number;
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
}

export interface ArtoPayLinkResponse {
  bookingNumber: string;
  paymentLinkId: string;
  paymentUrl: string;
  referenceCode: string;
  expiresAt: string;
  totalAmount: number;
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
