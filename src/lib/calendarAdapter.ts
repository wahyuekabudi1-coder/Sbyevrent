import { Booking } from '../types';

export const JAKARTA_TIMEZONE = 'Asia/Jakarta';

export const INDONESIAN_MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Ags',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export type CalendarServiceFilter = 'all' | 'rental' | 'travel';

export type CalendarStatusFilter =
  | 'all'
  | 'confirmed'
  | 'pending_payment'
  | 'active_trip'
  | 'attention'
  | 'cancelled';

export interface UnifiedCalendarBooking {
  id: string;
  bookingNumber: string;
  serviceType: 'rental' | 'travel' | 'taxi';
  serviceLabel: string;
  customerName: string;
  customerPhone: string;
  startDate: string; // YYYY-MM-DD (Asia/Jakarta operational date)
  endDate: string; // YYYY-MM-DD (inclusive end date for multi-day rental)
  returnDate: string | null; // YYYY-MM-DD for round-trip Travel return leg
  isMultiDay: boolean;
  durationDays: number;
  dateRangeLabel: string;
  bookingTime: string;
  timeDisplay: string;
  resourceSummary: string; // Vehicle + plate for Rental, Route + passengers for Travel
  cityLabel: string;
  paymentStatus: string;
  paymentStatusLabel: string;
  bookingStatus: string;
  bookingStatusLabel: string;
  driverStatus: string;
  isCancelled: boolean;
  needsAttention: boolean;
  attentionReason: string | null;
  totalAmount: number;
  raw: any;
}

export interface CalendarDateOccurrence {
  booking: UnifiedCalendarBooking;
  occurrenceType: 'primary' | 'rental_continuation' | 'travel_return';
  dayIndex: number; // 1-based day index within multi-day rental
  totalDays: number;
  occurrenceLabel: string | null;
}

export interface CalendarDayCell {
  dateNumber: number;
  dateStr: string;
  isCurrentMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
  occurrences: CalendarDateOccurrence[];
  totalCount: number;
  rentalCount: number;
  travelCount: number;
  activeRentalCount: number;
  activeTravelCount: number;
  attentionCount: number;
  cancelledCount: number;
}

export interface CalendarMonthSummary {
  totalBookings: number;
  rentalBookings: number;
  travelBookings: number;
  attentionBookings: number;
  cancelledBookings: number;
}

export interface BuiltMonthCalendar {
  year: number;
  month: number; // 0-11
  monthStart: string;
  monthEnd: string;
  cells: CalendarDayCell[];
  summary: CalendarMonthSummary;
  occurrencesByDate: Record<string, CalendarDateOccurrence[]>;
}

/**
 * Returns current calendar date parts strictly in Asia/Jakarta (WIB, UTC+7),
 * immune to browser local timezone or UTC midnight boundary shifts.
 */
export function getJakartaTodayParts(): {
  year: number;
  month: number; // 0-11
  day: number;
  dateStr: string;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: JAKARTA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const formatted = formatter.format(new Date()); // YYYY-MM-DD
  const parsed = parseYmd(formatted);
  if (!parsed) {
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth(),
      day: now.getDate(),
      dateStr: toYmd(now.getFullYear(), now.getMonth(), now.getDate()),
    };
  }
  return {
    year: parsed.year,
    month: parsed.month - 1,
    day: parsed.day,
    dateStr: formatted,
  };
}

export function parseYmd(raw?: string | null): { year: number; month: number; day: number } | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function toYmd(year: number, monthZeroBased: number, day: number): string {
  const m = String(monthZeroBased + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

/**
 * Pure calendar day arithmetic using UTC noon to avoid DST / local timezone shifts.
 */
export function addDaysYmd(ymd: string, deltaDays: number): string {
  const parsed = parseYmd(ymd);
  if (!parsed) return ymd;
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function diffDaysYmd(startYmd: string, endYmd: string): number {
  const a = parseYmd(startYmd);
  const b = parseYmd(endYmd);
  if (!a || !b) return 0;
  const msA = Date.UTC(a.year, a.month - 1, a.day, 12, 0, 0);
  const msB = Date.UTC(b.year, b.month - 1, b.day, 12, 0, 0);
  return Math.round((msB - msA) / (24 * 60 * 60 * 1000));
}

export function getMonthDateRange(year: number, monthZeroBased: number): {
  monthStart: string;
  monthEnd: string;
  daysInMonth: number;
} {
  const daysInMonth = new Date(Date.UTC(year, monthZeroBased + 1, 0, 12, 0, 0)).getUTCDate();
  return {
    monthStart: toYmd(year, monthZeroBased, 1),
    monthEnd: toYmd(year, monthZeroBased, daysInMonth),
    daysInMonth,
  };
}

export function formatIndonesianFullDate(ymd: string): string {
  const parsed = parseYmd(ymd);
  if (!parsed) return ymd;
  return `${parsed.day} ${INDONESIAN_MONTH_NAMES[parsed.month - 1]} ${parsed.year}`;
}

export function formatShortIndonesianDate(ymd: string, includeYear = false): string {
  const parsed = parseYmd(ymd);
  if (!parsed) return ymd;
  const base = `${parsed.day} ${SHORT_MONTH_NAMES[parsed.month - 1]}`;
  return includeYear ? `${base} ${parsed.year}` : base;
}

function parseTimeToMinutes(timeStr?: string | null): number {
  if (!timeStr) return 8 * 60;
  const match = /^(\d{1,2}):(\d{2})/.exec(String(timeStr).trim());
  if (!match) return 8 * 60;
  const h = Math.min(23, Math.max(0, Number(match[1])));
  const m = Math.min(59, Math.max(0, Number(match[2])));
  return h * 60 + m;
}

function formatMinutesToHHmm(totalMinutes: number): string {
  const minsInDay = ((totalMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = String(Math.floor(minsInDay / 60)).padStart(2, '0');
  const m = String(minsInDay % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function getPaymentStatusLabel(status: string): string {
  switch (status) {
    case 'paid':
      return 'Lunas (Paid)';
    case 'pending':
      return 'Menunggu Bayar';
    case 'waiting_verification':
      return 'Perlu Verifikasi';
    case 'failed':
      return 'Pembayaran Gagal';
    case 'expired':
      return 'Kedaluwarsa';
    case 'cancelled':
      return 'Dibatalkan';
    case 'refunded':
      return 'Dana Dikembalikan';
    default:
      return status || '-';
  }
}

function getBookingStatusLabel(status: string, paymentStatus: string): string {
  if (status === 'cancelled') return 'Dibatalkan';
  if (status === 'completed') return 'Selesai';
  if (status === 'in_progress') return 'Sedang Berjalan';
  if (status === 'driver_ready') return 'Driver Siap';
  if (status === 'driver_pending') return 'Menunggu Driver';
  if (status === 'confirmed') return 'Terkonfirmasi';
  if (status === 'pending_payment') {
    if (paymentStatus === 'failed') return 'Pembayaran Gagal';
    if (paymentStatus === 'paid') return 'Perlu Konfirmasi';
    return 'Menunggu Pembayaran';
  }
  return status || '-';
}

/**
 * Adapter layer normalizing Rental & Travel bookings from backend tables into a
 * unified calendar model without altering underlying DB schemas.
 */
export function normalizeBookingForCalendar(raw: Booking | any): UnifiedCalendarBooking | null {
  const startDateParsed = parseYmd(raw?.booking_date);
  if (!startDateParsed) return null;

  const startDate = toYmd(startDateParsed.year, startDateParsed.month - 1, startDateParsed.day);
  const rawService = String(raw?.service_type || 'rental').toLowerCase();
  const serviceType: 'rental' | 'travel' | 'taxi' =
    rawService === 'travel' ? 'travel' : rawService === 'taxi' ? 'taxi' : 'rental';

  const serviceLabel =
    serviceType === 'travel' ? 'Travel' : serviceType === 'taxi' ? 'Taksi EV' : 'Rental Mobil';

  const bookingTime = String(raw?.booking_time || '08:00').trim() || '08:00';
  const durationHours = Number(raw?.duration_hours || 0);

  // Determine multi-day operational range for Rental
  let endDate = startDate;
  let timeDisplay = `${bookingTime} WIB`;

  if (serviceType === 'rental') {
    const explicitEndParsed = parseYmd(raw?.end_date || raw?.rental_end_date);
    if (explicitEndParsed) {
      const explicitEnd = toYmd(
        explicitEndParsed.year,
        explicitEndParsed.month - 1,
        explicitEndParsed.day
      );
      if (explicitEnd >= startDate) {
        endDate = explicitEnd;
      }
    } else if (durationHours > 0) {
      const startMins = parseTimeToMinutes(bookingTime);
      const endTotalMins = startMins + durationHours * 60;
      if (endTotalMins <= 24 * 60) {
        endDate = startDate;
        const endClock = endTotalMins === 24 * 60 ? '24:00' : formatMinutesToHHmm(endTotalMins);
        timeDisplay = `${bookingTime} – ${endClock} WIB (${durationHours} Jam)`;
      } else {
        const extraDays = Math.floor((endTotalMins - 1) / (24 * 60));
        endDate = addDaysYmd(startDate, Math.min(3650, extraDays));
        const endClock = formatMinutesToHHmm(endTotalMins);
        timeDisplay = `${bookingTime} WIB · ${durationHours} Jam (s.d. ${endClock} WIB)`;
      }
    }
  }

  // Round-trip Travel return leg (shown on return date without double-counting)
  let returnDate: string | null = null;
  if (serviceType === 'travel' && raw?.travel_trip_type === 'round_trip') {
    const retParsed = parseYmd(raw?.travel_return_date);
    if (retParsed) {
      const retStr = toYmd(retParsed.year, retParsed.month - 1, retParsed.day);
      if (retStr !== startDate) {
        returnDate = retStr;
      }
    }
    timeDisplay = `${bookingTime} WIB (PP)`;
  }

  const durationDays = Math.max(1, diffDaysYmd(startDate, endDate) + 1);
  const isMultiDay = durationDays > 1;
  const dateRangeLabel = isMultiDay
    ? `${formatShortIndonesianDate(startDate)} – ${formatShortIndonesianDate(endDate, true)}`
    : formatIndonesianFullDate(startDate);

  // Resource label (Vehicle for Rental, Route for Travel)
  let resourceSummary = '';
  if (serviceType === 'travel') {
    const dest = raw?.travel_city_name || raw?.city || '-';
    const tripKind = raw?.travel_trip_type === 'round_trip' ? 'PP' : 'Sekali Jalan';
    const pax = Number(raw?.passenger_count || 1);
    resourceSummary = `Surabaya → ${dest} (${tripKind} · ${pax} org)`;
  } else if (serviceType === 'taxi') {
    resourceSummary = `${raw?.pickup_address || raw?.city || 'Surabaya'} → ${raw?.dropoff_address || '-'}`;
  } else {
    const model = raw?.vehicle_model_name || raw?.vehicle_model || 'VinFast VF e34';
    const plate = raw?.real_plate_number || raw?.plate_number;
    const dur = durationHours > 0 ? ` · ${durationHours} Jam` : '';
    resourceSummary = `${model}${plate ? ` (${plate})` : ''} · ${raw?.city || 'Surabaya'}${dur}`;
  }

  const paymentStatus = String(raw?.payment_status || 'pending').toLowerCase();
  const bookingStatus = String(raw?.booking_status || 'pending_payment').toLowerCase();
  const driverStatus = String(raw?.driver_status || 'waiting_confirmation').toLowerCase();

  const isCancelled =
    bookingStatus === 'cancelled' ||
    paymentStatus === 'cancelled' ||
    (paymentStatus === 'expired' && bookingStatus === 'cancelled');

  // Red ("Perlu Tindakan") ONLY for genuine actionable problems — NEVER just because a new booking arrived!
  let attentionReason: string | null = null;
  if (!isCancelled) {
    if (paymentStatus === 'failed') {
      attentionReason = 'Pembayaran gagal di ArtoPay';
    } else if (paymentStatus === 'waiting_verification') {
      attentionReason = 'Menunggu verifikasi pembayaran';
    } else if (paymentStatus === 'expired') {
      attentionReason = 'Pembayaran kedaluwarsa (perlu tindak lanjut)';
    } else if (driverStatus === 'unable') {
      attentionReason = 'Driver berhalangan — perlu penugasan ulang';
    } else if (paymentStatus === 'paid' && bookingStatus === 'pending_payment') {
      attentionReason = 'Sudah lunas — perlu konfirmasi operasional';
    } else if (
      serviceType === 'rental' &&
      paymentStatus === 'paid' &&
      !raw?.assigned_vehicle_id &&
      bookingStatus !== 'completed'
    ) {
      attentionReason = 'Rental lunas — unit kendaraan belum ditugaskan';
    }
  }

  return {
    id: String(raw.id || raw.booking_number),
    bookingNumber: String(raw.booking_number || '-'),
    serviceType,
    serviceLabel,
    customerName: String(raw.customer_name || '-'),
    customerPhone: String(raw.customer_phone || '-'),
    startDate,
    endDate,
    returnDate,
    isMultiDay,
    durationDays,
    dateRangeLabel,
    bookingTime,
    timeDisplay,
    resourceSummary,
    cityLabel:
      serviceType === 'travel'
        ? raw?.travel_city_name || raw?.city || '-'
        : raw?.city || '-',
    paymentStatus,
    paymentStatusLabel: getPaymentStatusLabel(paymentStatus),
    bookingStatus,
    bookingStatusLabel: getBookingStatusLabel(bookingStatus, paymentStatus),
    driverStatus,
    isCancelled,
    needsAttention: Boolean(attentionReason),
    attentionReason,
    totalAmount: Number(raw?.total_amount || 0),
    raw,
  };
}

export function matchesCalendarFilters(
  b: UnifiedCalendarBooking,
  serviceFilter: CalendarServiceFilter,
  statusFilter: CalendarStatusFilter
): boolean {
  if (serviceFilter === 'rental' && b.serviceType !== 'rental') return false;
  if (serviceFilter === 'travel' && b.serviceType !== 'travel') return false;

  switch (statusFilter) {
    case 'confirmed':
      return (
        !b.isCancelled &&
        (b.bookingStatus === 'confirmed' || b.bookingStatus === 'driver_ready' || b.paymentStatus === 'paid')
      );
    case 'pending_payment':
      return !b.isCancelled && b.paymentStatus === 'pending';
    case 'active_trip':
      return !b.isCancelled && (b.bookingStatus === 'in_progress' || b.bookingStatus === 'completed');
    case 'attention':
      return b.needsAttention;
    case 'cancelled':
      return b.isCancelled;
    case 'all':
    default:
      return true;
  }
}

export function buildMonthCalendarData(params: {
  year: number;
  month: number; // 0-11
  rawBookings: any[];
  serviceFilter: CalendarServiceFilter;
  statusFilter: CalendarStatusFilter;
}): BuiltMonthCalendar {
  const { year, month, rawBookings, serviceFilter, statusFilter } = params;
  const { monthStart, monthEnd, daysInMonth } = getMonthDateRange(year, month);
  const jakartaToday = getJakartaTodayParts().dateStr;

  const normalizedAll = rawBookings
    .map(normalizeBookingForCalendar)
    .filter((b): b is UnifiedCalendarBooking => Boolean(b));

  const filteredBookings = normalizedAll.filter((b) =>
    matchesCalendarFilters(b, serviceFilter, statusFilter)
  );

  const occurrencesByDate: Record<string, CalendarDateOccurrence[]> = {};
  const uniqueMonthBookingIds = new Set<string>();
  const summary: CalendarMonthSummary = {
    totalBookings: 0,
    rentalBookings: 0,
    travelBookings: 0,
    attentionBookings: 0,
    cancelledBookings: 0,
  };

  const pushOccurrence = (dateStr: string, occ: CalendarDateOccurrence) => {
    if (dateStr < monthStart || dateStr > monthEnd) return;
    if (!occurrencesByDate[dateStr]) occurrencesByDate[dateStr] = [];
    occurrencesByDate[dateStr].push(occ);

    if (!uniqueMonthBookingIds.has(occ.booking.id)) {
      uniqueMonthBookingIds.add(occ.booking.id);
      summary.totalBookings += 1;
      if (occ.booking.serviceType === 'rental') summary.rentalBookings += 1;
      if (occ.booking.serviceType === 'travel') summary.travelBookings += 1;
      if (occ.booking.needsAttention) summary.attentionBookings += 1;
      if (occ.booking.isCancelled) summary.cancelledBookings += 1;
    }
  };

  for (const b of filteredBookings) {
    if (b.serviceType === 'rental' && b.isMultiDay) {
      const clampedStart = b.startDate < monthStart ? monthStart : b.startDate;
      const clampedEnd = b.endDate > monthEnd ? monthEnd : b.endDate;
      if (clampedStart <= clampedEnd) {
        let cursor = clampedStart;
        while (cursor <= clampedEnd) {
          const dayIdx = diffDaysYmd(b.startDate, cursor) + 1;
          pushOccurrence(cursor, {
            booking: b,
            occurrenceType: cursor === b.startDate ? 'primary' : 'rental_continuation',
            dayIndex: dayIdx,
            totalDays: b.durationDays,
            occurrenceLabel: `Hari ${dayIdx}/${b.durationDays} · ${b.dateRangeLabel}`,
          });
          cursor = addDaysYmd(cursor, 1);
        }
      }
    } else {
      pushOccurrence(b.startDate, {
        booking: b,
        occurrenceType: 'primary',
        dayIndex: 1,
        totalDays: 1,
        occurrenceLabel: null,
      });

      if (b.returnDate && !b.isCancelled) {
        pushOccurrence(b.returnDate, {
          booking: b,
          occurrenceType: 'travel_return',
          dayIndex: 2,
          totalDays: 2,
          occurrenceLabel: `Kepulangan PP (Berangkat ${formatShortIndonesianDate(b.startDate)})`,
        });
      }
    }
  }

  // Sort daily occurrences: needsAttention first, active before cancelled, then by time
  for (const dateStr of Object.keys(occurrencesByDate)) {
    occurrencesByDate[dateStr].sort((a, b) => {
      if (a.booking.needsAttention !== b.booking.needsAttention) {
        return a.booking.needsAttention ? -1 : 1;
      }
      if (a.booking.isCancelled !== b.booking.isCancelled) {
        return a.booking.isCancelled ? 1 : -1;
      }
      return a.booking.bookingTime.localeCompare(b.booking.bookingTime);
    });
  }

  // Monday-first grid (0 = Senin .. 6 = Minggu)
  const firstDayUtc = new Date(Date.UTC(year, month, 1, 12, 0, 0)).getUTCDay(); // 0 = Sun
  const leadingEmpty = firstDayUtc === 0 ? 6 : firstDayUtc - 1;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < leadingEmpty; i++) {
    cells.push({
      dateNumber: 0,
      dateStr: '',
      isCurrentMonth: false,
      isToday: false,
      isWeekend: i >= 5,
      occurrences: [],
      totalCount: 0,
      rentalCount: 0,
      travelCount: 0,
      activeRentalCount: 0,
      activeTravelCount: 0,
      attentionCount: 0,
      cancelledCount: 0,
    });
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = toYmd(year, month, day);
    const dayOfWeekUtc = new Date(Date.UTC(year, month, day, 12, 0, 0)).getUTCDay();
    const isWeekend = dayOfWeekUtc === 0 || dayOfWeekUtc === 6;
    const occs = occurrencesByDate[dateStr] || [];

    let rentalCount = 0;
    let travelCount = 0;
    let activeRentalCount = 0;
    let activeTravelCount = 0;
    let attentionCount = 0;
    let cancelledCount = 0;

    for (const occ of occs) {
      if (occ.booking.serviceType === 'rental') {
        rentalCount += 1;
        if (!occ.booking.isCancelled) activeRentalCount += 1;
      }
      if (occ.booking.serviceType === 'travel') {
        travelCount += 1;
        if (!occ.booking.isCancelled) activeTravelCount += 1;
      }
      if (occ.booking.needsAttention) attentionCount += 1;
      if (occ.booking.isCancelled) cancelledCount += 1;
    }

    cells.push({
      dateNumber: day,
      dateStr,
      isCurrentMonth: true,
      isToday: dateStr === jakartaToday,
      isWeekend,
      occurrences: occs,
      totalCount: occs.length,
      rentalCount,
      travelCount,
      activeRentalCount,
      activeTravelCount,
      attentionCount,
      cancelledCount,
    });
  }

  // Pad trailing empty cells to complete the final week row cleanly
  const remainder = cells.length % 7;
  if (remainder !== 0) {
    for (let i = 0; i < 7 - remainder; i++) {
      cells.push({
        dateNumber: 0,
        dateStr: '',
        isCurrentMonth: false,
        isToday: false,
        isWeekend: (remainder + i) >= 5,
        occurrences: [],
        totalCount: 0,
        rentalCount: 0,
        travelCount: 0,
        activeRentalCount: 0,
        activeTravelCount: 0,
        attentionCount: 0,
        cancelledCount: 0,
      });
    }
  }

  return {
    year,
    month,
    monthStart,
    monthEnd,
    cells,
    summary,
    occurrencesByDate,
  };
}
