import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Car,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Filter,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  buildMonthCalendarData,
  CalendarDateOccurrence,
  CalendarServiceFilter,
  CalendarStatusFilter,
  formatIndonesianFullDate,
  getJakartaTodayParts,
  INDONESIAN_MONTH_NAMES,
} from '../lib/calendarAdapter';

interface AdminUnifiedCalendarProps {
  year: number;
  month: number; // 0-11
  selectedDate: string; // YYYY-MM-DD (Asia/Jakarta)
  bookings: any[];
  isLoading: boolean;
  onChangeMonthYear: (year: number, month: number) => void;
  onSelectDate: (dateStr: string) => void;
  onJumpToday: () => void;
  onRefresh: () => void;
  onSelectBooking: (booking: any) => void;
}

const WEEKDAY_HEADERS = [
  { short: 'Sen', full: 'Senin', isWeekend: false },
  { short: 'Sel', full: 'Selasa', isWeekend: false },
  { short: 'Rab', full: 'Rabu', isWeekend: false },
  { short: 'Kam', full: 'Kamis', isWeekend: false },
  { short: 'Jum', full: 'Jumat', isWeekend: false },
  { short: 'Sab', full: 'Sabtu', isWeekend: true },
  { short: 'Min', full: 'Minggu', isWeekend: true },
];

export const AdminUnifiedCalendar: React.FC<AdminUnifiedCalendarProps> = ({
  year,
  month,
  selectedDate,
  bookings,
  isLoading,
  onChangeMonthYear,
  onSelectDate,
  onJumpToday,
  onRefresh,
  onSelectBooking,
}) => {
  const [serviceFilter, setServiceFilter] = useState<CalendarServiceFilter>('all');
  const [statusFilter, setStatusFilter] = useState<CalendarStatusFilter>('all');
  const [mobileDayModalOpen, setMobileDayModalOpen] = useState(false);

  const jakartaToday = useMemo(() => getJakartaTodayParts(), []);

  // Build normalized calendar grid & monthly stats from database records
  const calendarData = useMemo(
    () =>
      buildMonthCalendarData({
        year,
        month,
        rawBookings: bookings,
        serviceFilter,
        statusFilter,
      }),
    [year, month, bookings, serviceFilter, statusFilter]
  );

  // Selected date occurrences & breakdown
  const selectedOccurrences = useMemo(
    () => calendarData.occurrencesByDate[selectedDate] || [],
    [calendarData.occurrencesByDate, selectedDate]
  );

  const selectedBreakdown = useMemo(() => {
    let rental = 0;
    let travel = 0;
    let attention = 0;
    let cancelled = 0;
    for (const occ of selectedOccurrences) {
      if (occ.booking.serviceType === 'rental') rental += 1;
      if (occ.booking.serviceType === 'travel') travel += 1;
      if (occ.booking.needsAttention) attention += 1;
      if (occ.booking.isCancelled) cancelled += 1;
    }
    return {
      total: selectedOccurrences.length,
      rental,
      travel,
      attention,
      cancelled,
    };
  }, [selectedOccurrences]);

  // Year dropdown choices centered around current Jakarta year
  const yearOptions = useMemo(() => {
    const baseYear = jakartaToday.year;
    const minY = Math.min(baseYear - 2, year - 1);
    const maxY = Math.max(baseYear + 2, year + 1);
    const list: number[] = [];
    for (let y = minY; y <= maxY; y++) list.push(y);
    return list;
  }, [jakartaToday.year, year]);

  const handlePrevMonth = () => {
    if (month === 0) {
      onChangeMonthYear(year - 1, 11);
    } else {
      onChangeMonthYear(year, month - 1);
    }
  };

  const handleNextMonth = () => {
    if (month === 11) {
      onChangeMonthYear(year + 1, 0);
    } else {
      onChangeMonthYear(year, month + 1);
    }
  };

  const handleDateClick = (dateStr: string) => {
    onSelectDate(dateStr);
    // Open ergonomic modal automatically on tablet/mobile (< xl)
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      setMobileDayModalOpen(true);
    }
  };

  const hasActiveFilters = serviceFilter !== 'all' || statusFilter !== 'all';

  const renderBookingCard = (occ: CalendarDateOccurrence, idx: number) => {
    const { booking, occurrenceType, occurrenceLabel } = occ;
    const isTravel = booking.serviceType === 'travel';
    const isRental = booking.serviceType === 'rental';

    const cardBorderClass = booking.needsAttention
      ? 'border-rose-200 bg-rose-50/35 hover:border-rose-300'
      : booking.isCancelled
      ? 'border-slate-200 bg-slate-50/80 hover:border-slate-300 opacity-85'
      : isTravel
      ? 'border-blue-200/80 bg-white hover:border-blue-300 hover:bg-blue-50/20'
      : 'border-emerald-200/80 bg-white hover:border-emerald-300 hover:bg-emerald-50/20';

    const paymentBadgeClass =
      booking.paymentStatus === 'paid'
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : booking.paymentStatus === 'failed'
        ? 'bg-rose-50 text-rose-800 border-rose-200'
        : booking.isCancelled
        ? 'bg-slate-100 text-slate-600 border-slate-200'
        : 'bg-amber-50 text-amber-800 border-amber-200';

    const statusBadgeClass = booking.isCancelled
      ? 'bg-slate-100 text-slate-600 border-slate-200'
      : booking.needsAttention
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : booking.bookingStatus === 'confirmed' ||
        booking.bookingStatus === 'driver_ready' ||
        booking.bookingStatus === 'completed'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : 'bg-slate-100 text-slate-700 border-slate-200';

    return (
      <button
        key={`${booking.id}-${occurrenceType}-${idx}`}
        type="button"
        onClick={() => onSelectBooking(booking.raw)}
        className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer space-y-2.5 shadow-2xs ${cardBorderClass}`}
      >
        {/* Top Row: Service Label + Booking Number + Attention/Cancelled tag */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-display text-[11px] font-bold border ${
                booking.isCancelled
                  ? 'bg-slate-100 text-slate-600 border-slate-300'
                  : isTravel
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : isRental
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-teal-50 text-teal-700 border-teal-200'
              }`}
            >
              {isTravel ? <Compass className="w-3 h-3" /> : <Car className="w-3 h-3" />}
              <span>{booking.serviceLabel}</span>
            </span>

            <span className="font-mono text-[11px] font-bold text-slate-700 num-tabular">
              {booking.bookingNumber}
            </span>
          </div>

          {booking.needsAttention && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-bold">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>Perlu Tindakan</span>
            </span>
          )}
        </div>

        {/* Customer & Resource / Route */}
        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <strong className="font-display text-sm font-bold text-slate-900 truncate">
              {booking.customerName}
            </strong>
            <span className="font-display text-xs font-extrabold text-slate-900 num-tabular shrink-0">
              Rp{booking.totalAmount.toLocaleString('id-ID')}
            </span>
          </div>
          <p className="text-xs text-slate-700 font-medium leading-snug">
            {booking.resourceSummary}
          </p>
          {occurrenceLabel && (
            <span
              className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded border ${
                occurrenceType === 'travel_return'
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              }`}
            >
              {occurrenceLabel}
            </span>
          )}
          {booking.needsAttention && booking.attentionReason && (
            <p className="text-[11px] font-semibold text-rose-700">
              {booking.attentionReason}
            </p>
          )}
        </div>

        {/* Time + Payment Status + Booking Status */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 text-slate-600 font-semibold num-tabular">
            <Clock className="w-3 h-3 text-slate-400" />
            <span>{booking.timeDisplay}</span>
          </span>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`px-2 py-0.5 rounded font-semibold border ${paymentBadgeClass}`}>
              {booking.paymentStatusLabel}
            </span>
            {booking.bookingStatusLabel &&
              booking.bookingStatusLabel !== booking.paymentStatusLabel && (
                <span className={`px-2 py-0.5 rounded font-semibold border ${statusBadgeClass}`}>
                  {booking.bookingStatusLabel}
                </span>
              )}
          </div>
        </div>
      </button>
    );
  };

  const renderSelectedDateHeaderAndList = (isModalView = false) => (
    <div className="space-y-4">
      <div className="pb-3.5 border-b border-slate-100 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-slate-900 num-tabular">
                {formatIndonesianFullDate(selectedDate)}
              </h2>
              {selectedDate === jakartaToday.dateStr && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-brand-emerald border border-emerald-200 font-display text-[10px] font-bold">
                  Hari Ini (WIB)
                </span>
              )}
            </div>
            <p className="text-xs font-semibold text-slate-600 mt-0.5 num-tabular">
              Total: {selectedBreakdown.total} Booking
            </p>
          </div>

          {isModalView && (
            <button
              type="button"
              onClick={() => setMobileDayModalOpen(false)}
              className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Tutup daftar tanggal"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Breakdown Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs num-tabular">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>Rental Mobil: {selectedBreakdown.rental} Booking</span>
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold">
            <span className="w-2 h-2 rounded-full bg-blue-500" />
            <span>Travel: {selectedBreakdown.travel} Booking</span>
          </span>
          {selectedBreakdown.attention > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 font-semibold">
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              <span>Perlu Tindakan: {selectedBreakdown.attention}</span>
            </span>
          )}
          {selectedBreakdown.cancelled > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 border border-slate-200 font-semibold">
              <span className="w-2 h-2 rounded-full bg-slate-400" />
              <span>Dibatalkan: {selectedBreakdown.cancelled}</span>
            </span>
          )}
        </div>
      </div>

      {selectedOccurrences.length === 0 ? (
        <div className="p-6 text-center rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
          <CalendarIcon className="w-6 h-6 text-slate-400 mx-auto" />
          <p className="text-xs sm:text-sm font-semibold text-slate-700">
            Tidak ada booking pada tanggal ini
          </p>
          <p className="text-xs text-slate-500">
            {hasActiveFilters
              ? 'Coba ubah atau reset filter layanan dan status untuk melihat seluruh jadwal.'
              : 'Belum ada pesanan Rental Mobil maupun Travel yang terjadwal pada tanggal ini.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[560px] overflow-y-auto pr-0.5">
          {selectedOccurrences.map((occ, idx) => renderBookingCard(occ, idx))}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5 max-w-7xl">
      {/* Page Header & Month/Year Navigation */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              Unified Booking Calendar
            </h1>
            <span className="px-2.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-display text-[11px] font-bold text-slate-700">
              WIB · Asia/Jakarta
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Kalender terpusat untuk memantau seluruh booking Rental Mobil &amp; Travel dalam satu tampilan bulanan
          </p>
        </div>

        {/* Navigasi Bulan, Tahun, Hari Ini & Pilihan Tampilan */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-white border border-slate-300 rounded-xl p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors"
              title="Bulan Sebelumnya"
              aria-label="Bulan Sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <select
              aria-label="Pilih Bulan"
              value={month}
              onChange={(e) => onChangeMonthYear(year, Number(e.target.value))}
              className="h-9 px-2 bg-transparent font-display text-xs sm:text-sm font-bold text-slate-900 focus:outline-none cursor-pointer"
            >
              {INDONESIAN_MONTH_NAMES.map((mName, idx) => (
                <option key={mName} value={idx}>
                  {mName}
                </option>
              ))}
            </select>

            <select
              aria-label="Pilih Tahun"
              value={year}
              onChange={(e) => onChangeMonthYear(Number(e.target.value), month)}
              className="h-9 pr-2 bg-transparent font-display text-xs sm:text-sm font-bold text-slate-900 num-tabular focus:outline-none cursor-pointer"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleNextMonth}
              className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors"
              title="Bulan Berikutnya"
              aria-label="Bulan Berikutnya"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={onJumpToday}
            className="h-10 px-3.5 rounded-xl bg-emerald-50 text-brand-emerald border border-emerald-200 hover:bg-emerald-100 font-display text-xs font-bold cursor-pointer transition-colors"
          >
            Hari Ini
          </button>

          {/* Pilihan Tampilan Bulanan */}
          <div
            className="inline-flex items-center h-10 p-1 rounded-xl bg-slate-100 border border-slate-200"
            role="group"
            aria-label="Tampilan Kalender"
          >
            <span className="px-3 py-1 rounded-lg bg-white text-slate-900 font-display text-xs font-bold shadow-2xs">
              Bulanan
            </span>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="h-10 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
            title="Muat Ulang Data Booking"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-brand-emerald ${isLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Segarkan</span>
          </button>
        </div>
      </div>

      {/* 4 Kartu Ringkasan Bulanan (Strict Real Data from Selected Month + Active Filters) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption font-semibold text-slate-600">Total Booking</span>
            <CalendarIcon className="w-4 h-4 text-slate-400" />
          </div>
          <strong className="font-display text-2xl font-extrabold text-slate-900 mt-1 block num-tabular">
            {calendarData.summary.totalBookings}
          </strong>
          <span className="text-[11px] text-slate-500 block mt-0.5">
            {INDONESIAN_MONTH_NAMES[month]} {year}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-emerald-200/80 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption font-semibold text-emerald-800">Booking Rental</span>
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
          </div>
          <strong className="font-display text-2xl font-extrabold text-emerald-700 mt-1 block num-tabular">
            {calendarData.summary.rentalBookings}
          </strong>
          <span className="text-[11px] text-slate-500 block mt-0.5">
            Armada mobil listrik
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-blue-200/80 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption font-semibold text-blue-800">Booking Travel</span>
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
          </div>
          <strong className="font-display text-2xl font-extrabold text-blue-700 mt-1 block num-tabular">
            {calendarData.summary.travelBookings}
          </strong>
          <span className="text-[11px] text-slate-500 block mt-0.5">
            Rute Surabaya &amp; antarkota
          </span>
        </div>

        <div
          className={`p-4 rounded-2xl border shadow-2xs ${
            calendarData.summary.attentionBookings > 0
              ? 'bg-rose-50/50 border-rose-200'
              : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`type-caption font-semibold ${
                calendarData.summary.attentionBookings > 0 ? 'text-rose-800' : 'text-slate-600'
              }`}
            >
              Perlu Tindakan
            </span>
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                calendarData.summary.attentionBookings > 0 ? 'bg-rose-500' : 'bg-slate-300'
              }`}
            />
          </div>
          <strong
            className={`font-display text-2xl font-extrabold mt-1 block num-tabular ${
              calendarData.summary.attentionBookings > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {calendarData.summary.attentionBookings}
          </strong>
          <span className="text-[11px] text-slate-500 block mt-0.5">
            Gagal bayar / butuh konfirmasi
          </span>
        </div>
      </div>

      {/* Filter Bar + Legenda Warna Konsisten */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 mr-1">
            <Filter className="w-3.5 h-3.5 text-slate-500" />
            <span>Filter:</span>
          </span>

          {/* Segmented Service Filter */}
          <div className="inline-flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
            {[
              { id: 'all', label: 'Semua Layanan' },
              { id: 'rental', label: 'Rental Mobil' },
              { id: 'travel', label: 'Travel' },
            ].map((item) => {
              const active = serviceFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setServiceFilter(item.id as CalendarServiceFilter)}
                  className={`px-3 py-1.5 rounded-lg font-display text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Status Booking Filter */}
          <select
            aria-label="Filter Status Booking"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as CalendarStatusFilter)}
            className="h-9 px-3 rounded-xl border border-slate-300 bg-white text-slate-800 font-display text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald cursor-pointer"
          >
            <option value="all">Semua Status Booking</option>
            <option value="confirmed">Terkonfirmasi / Lunas</option>
            <option value="pending_payment">Menunggu Pembayaran</option>
            <option value="active_trip">Sedang Jalan / Selesai</option>
            <option value="attention">Perlu Tindakan / Bermasalah</option>
            <option value="cancelled">Dibatalkan</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setServiceFilter('all');
                setStatusFilter('all');
              }}
              className="h-9 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-display text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Legenda Warna Indikator */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] sm:text-xs text-slate-600">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            <span className="font-medium text-slate-700">Rental</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
            <span className="font-medium text-slate-700">Travel</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
            <span className="font-medium text-slate-700">Perlu Tindakan</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
            <span className="font-medium text-slate-700">Dibatalkan</span>
          </div>
        </div>
      </div>

      {/* Main Workspace: Kalender Fokus Utama (Kiri/Atas) + Detail Tanggal Terpilih (Kanan Desktop) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Monthly Calendar Grid */}
        <div className="xl:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-2xs p-2.5 sm:p-5">
          {/* Day Headers */}
          <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center font-display text-[11px] sm:text-xs font-bold text-slate-600 pb-2.5 border-b border-slate-200">
            {WEEKDAY_HEADERS.map((h, idx) => (
              <span
                key={h.full}
                className={
                  idx === 6 ? 'text-rose-700' : idx === 5 ? 'text-amber-700' : 'text-slate-600'
                }
              >
                <span className="sm:hidden">{h.short}</span>
                <span className="hidden sm:inline">{h.full}</span>
              </span>
            ))}
          </div>

          {/* Month Cells */}
          <div className="grid grid-cols-7 gap-1 sm:gap-2 pt-2.5">
            {calendarData.cells.map((cell, idx) => {
              if (!cell.isCurrentMonth) {
                return (
                  <div
                    key={`empty-${idx}`}
                    className="min-h-[72px] sm:min-h-[104px] rounded-xl bg-slate-50/70 border border-slate-100"
                  />
                );
              }

              const isSelected = cell.dateStr === selectedDate;
              const hasAttention = cell.attentionCount > 0;

              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  onClick={() => handleDateClick(cell.dateStr)}
                  aria-label={`${formatIndonesianFullDate(cell.dateStr)}: ${cell.totalCount} booking`}
                  className={`min-h-[72px] sm:min-h-[104px] p-1.5 sm:p-2 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between align-top ${
                    isSelected
                      ? 'border-brand-emerald bg-emerald-50/50 ring-2 ring-brand-emerald/20'
                      : hasAttention
                      ? 'border-rose-200 bg-rose-50/20 hover:bg-rose-50/40'
                      : cell.totalCount > 0
                      ? 'border-slate-300 bg-white hover:bg-slate-50'
                      : 'border-slate-200/80 bg-white hover:bg-slate-50'
                  }`}
                >
                  {/* Date Header Row */}
                  <div className="flex items-center justify-between gap-1 w-full">
                    <span
                      className={`font-display text-[11px] sm:text-xs font-bold num-tabular ${
                        cell.isToday
                          ? 'w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-brand-emerald text-white flex items-center justify-center font-extrabold'
                          : isSelected
                          ? 'text-brand-emerald font-extrabold'
                          : cell.isWeekend
                          ? 'text-slate-700'
                          : 'text-slate-800'
                      }`}
                    >
                      {cell.dateNumber}
                    </span>

                    {cell.totalCount > 0 && (
                      <span
                        className={`font-display text-[9px] sm:text-[10px] font-bold num-tabular px-1.5 py-0.5 rounded-md border ${
                          hasAttention
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {cell.totalCount}
                      </span>
                    )}
                  </div>

                  {/* Concise Color-Coded Indicators */}
                  <div className="space-y-1 mt-1.5 w-full">
                    {cell.totalCount === 0 ? (
                      <span className="hidden sm:block text-[10px] text-slate-400">
                        Kosong
                      </span>
                    ) : (
                      <>
                        {cell.activeRentalCount > 0 && (
                          <div className="flex items-center justify-between gap-1 px-1 sm:px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200/80 text-[9px] sm:text-[10px] font-semibold num-tabular">
                            <span className="flex items-center gap-1 truncate">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                              <span className="sm:hidden">R</span>
                              <span className="hidden sm:inline">Rental</span>
                            </span>
                            <span className="font-bold">{cell.activeRentalCount}</span>
                          </div>
                        )}

                        {cell.activeTravelCount > 0 && (
                          <div className="flex items-center justify-between gap-1 px-1 sm:px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200/80 text-[9px] sm:text-[10px] font-semibold num-tabular">
                            <span className="flex items-center gap-1 truncate">
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                              <span className="sm:hidden">T</span>
                              <span className="hidden sm:inline">Travel</span>
                            </span>
                            <span className="font-bold">{cell.activeTravelCount}</span>
                          </div>
                        )}

                        {cell.attentionCount > 0 && (
                          <div className="flex items-center justify-between gap-1 px-1 sm:px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9px] sm:text-[10px] font-bold num-tabular">
                            <span className="flex items-center gap-1 truncate">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                              <span className="sm:hidden">!</span>
                              <span className="hidden sm:inline">Aksi</span>
                            </span>
                            <span>{cell.attentionCount}</span>
                          </div>
                        )}

                        {cell.cancelledCount > 0 && (
                          <div className="flex items-center justify-between gap-1 px-1 sm:px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[9px] sm:text-[10px] font-semibold num-tabular">
                            <span className="flex items-center gap-1 truncate">
                              <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                              <span className="sm:hidden">B</span>
                              <span className="hidden sm:inline">Batal</span>
                            </span>
                            <span>{cell.cancelledCount}</span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop Sticky Selected-Date Detail Panel */}
        <div className="hidden xl:block xl:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 sticky top-20">
          {renderSelectedDateHeaderAndList(false)}
        </div>
      </div>

      {/* Inline Selected-Date Detail Fallback for < xl when modal is closed */}
      <div className="xl:hidden bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5">
        {renderSelectedDateHeaderAndList(false)}
      </div>

      {/* Mobile / Tablet Slide-Up Modal when clicking a date cell */}
      {mobileDayModalOpen && (
        <div
          className="xl:hidden fixed inset-0 z-[95] bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setMobileDayModalOpen(false)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[88vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl p-4 sm:p-5 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden flex justify-center pb-2">
              <div className="w-10 h-1 rounded-full bg-slate-300" />
            </div>
            {renderSelectedDateHeaderAndList(true)}
          </div>
        </div>
      )}
    </div>
  );
};
