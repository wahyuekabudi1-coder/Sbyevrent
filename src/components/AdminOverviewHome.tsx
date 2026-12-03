import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  Compass,
  CreditCard,
  Database,
  RefreshCw,
  Wrench,
  X,
} from 'lucide-react';
import {
  formatIndonesianFullDate,
  formatShortIndonesianDate,
  getJakartaTodayParts,
  normalizeBookingForCalendar,
} from '../lib/calendarAdapter';

interface AdminOverviewHomeProps {
  stats: any;
  isLoading: boolean;
  onRefresh: () => void;
  onOpenCalendar: () => void;
  onOpenVehicles: () => void;
  onOpenBookingsByPayment: (paymentStatus: string) => void;
  onSelectBooking: (booking: any) => void;
}

function getAuditActionLabel(action: string): string {
  switch (action) {
    case 'ADMIN_BOOKING_UPDATE':
      return 'Pembaruan Status Booking';
    case 'ADMIN_BOOKING_CANCELLED':
      return 'Pembatalan Booking Admin';
    case 'PAYMENT_LINK_CREATED':
      return 'Link Pembayaran ArtoPay Dibuat';
    case 'PAYMENT_URL_VALIDATION_FAILED':
      return 'Validasi URL ArtoPay Gagal';
    case 'ARTOPAY_WEBHOOK_PAID':
      return 'Pembayaran Terverifikasi ArtoPay';
    case 'TRAVEL_ROUTE_CREATED':
      return 'Rute Travel Baru Ditambahkan';
    case 'TRAVEL_PROPOSAL_APPROVED':
      return 'Usulan Rute Travel Disetujui';
    default:
      return String(action || 'Aktivitas Sistem').replace(/_/g, ' ');
  }
}

function formatWibTimestamp(raw?: string | null): string {
  if (!raw) return '-';
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
    ? `${raw.replace(' ', 'T')}Z`
    : raw;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return String(raw);
  return `${parsed.toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })} WIB`;
}

function getPaymentStatusBadgeStyle(status: string): { label: string; className: string } {
  switch (String(status || '').toLowerCase()) {
    case 'paid':
      return {
        label: 'Lunas',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 'waiting_verification':
      return {
        label: 'Menunggu Verifikasi',
        className: 'bg-blue-50 text-blue-800 border-blue-200',
      };
    case 'pending':
      return {
        label: 'Menunggu Bayar',
        className: 'bg-amber-50 text-amber-900 border-amber-200',
      };
    case 'failed':
      return {
        label: 'Gagal',
        className: 'bg-rose-50 text-rose-800 border-rose-200',
      };
    case 'expired':
      return {
        label: 'Kedaluwarsa',
        className: 'bg-slate-100 text-slate-700 border-slate-200',
      };
    case 'cancelled':
      return {
        label: 'Dibatalkan',
        className: 'bg-slate-100 text-slate-600 border-slate-200',
      };
    default:
      return {
        label: status || '-',
        className: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

function getBookingStatusBadgeStyle(status: string, paymentStatus: string): {
  label: string;
  className: string;
} {
  const b = String(status || '').toLowerCase();
  const p = String(paymentStatus || '').toLowerCase();
  if (b === 'cancelled') {
    return { label: 'Dibatalkan', className: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
  if (b === 'completed') {
    return { label: 'Selesai', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
  }
  if (b === 'in_progress') {
    return { label: 'Sedang Berjalan', className: 'bg-blue-50 text-blue-800 border-blue-200' };
  }
  if (b === 'driver_ready') {
    return { label: 'Driver Siap', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
  }
  if (b === 'driver_pending') {
    return { label: 'Menunggu Driver', className: 'bg-amber-50 text-amber-900 border-amber-200' };
  }
  if (b === 'confirmed') {
    return { label: 'Terkonfirmasi', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
  }
  if (b === 'pending_payment') {
    if (p === 'paid') {
      return {
        label: 'Perlu Konfirmasi',
        className: 'bg-rose-50 text-rose-800 border-rose-200',
      };
    }
    return {
      label: 'Menunggu Pembayaran',
      className: 'bg-amber-50 text-amber-900 border-amber-200',
    };
  }
  return { label: status || '-', className: 'bg-slate-100 text-slate-700 border-slate-200' };
}

export const AdminOverviewHome: React.FC<AdminOverviewHomeProps> = ({
  stats,
  isLoading,
  onRefresh,
  onOpenCalendar,
  onOpenVehicles,
  onOpenBookingsByPayment,
  onSelectBooking,
}) => {
  const [showAttentionModal, setShowAttentionModal] = useState(false);

  const jakartaToday = useMemo(() => getJakartaTodayParts().dateStr, []);
  const operationalTodayStr = stats?.operationalMetrics?.todayStr || stats?.todayStr || jakartaToday;

  const operational = stats?.operationalMetrics || {
    todayBookings: stats?.todayBookings ?? 0,
    todayRentalBookings: 0,
    todayTravelBookings: 0,
    activeRentalBookings: 0,
    activeTravelBookings: 0,
    totalRentalBookings: 0,
    totalTravelBookings: stats?.travelBookingsCount ?? 0,
    attentionCount: 0,
  };

  const payment = stats?.paymentMetrics || {
    totalTransactions: stats?.totalBookings ?? 0,
    waitingPayment: 0,
    waitingVerification: 0,
    paid: 0,
    failed: 0,
    expired: 0,
    cancelled: 0,
    verifiedRevenue: stats?.totalRevenue ?? 0,
  };

  const fleet = stats?.fleetMetrics || {
    totalActive: stats?.totalFleet ?? 0,
    available: stats?.availableFleetNow ?? 0,
    rented: stats?.rentedFleet ?? 0,
    maintenance: stats?.maintenanceFleet ?? 0,
    units: [],
  };

  const recentBookings: any[] = Array.isArray(stats?.recentBookings) ? stats.recentBookings : [];
  const upcomingBookingsRaw: any[] = Array.isArray(stats?.upcomingBookings)
    ? stats.upcomingBookings
    : [];
  const attentionBookings: any[] = Array.isArray(stats?.attentionBookings)
    ? stats.attentionBookings
    : [];
  const recentActivities: any[] = Array.isArray(stats?.recentActivities)
    ? stats.recentActivities
    : [];

  const upcomingNormalized = useMemo(
    () =>
      upcomingBookingsRaw
        .map((row) => ({ raw: row, norm: normalizeBookingForCalendar(row) }))
        .filter((item): item is { raw: any; norm: NonNullable<ReturnType<typeof normalizeBookingForCalendar>> } =>
          Boolean(item.norm)
        ),
    [upcomingBookingsRaw]
  );

  if (!stats) {
    return (
      <div className="max-w-6xl space-y-5">
        <div className="p-8 rounded-2xl bg-white border border-slate-200 text-center text-sm text-slate-600 flex flex-col items-center gap-3">
          <RefreshCw className="w-5 h-5 text-brand-emerald animate-spin" />
          <span>Memuat ringkasan operasional Surabaya EV Rent...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header Operasional & Akses Cepat Kalender Booking */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Dashboard Operasional Admin
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5 num-tabular">
            Pusat pemantauan Rental Mobil &amp; Travel · Tanggal WIB:{' '}
            <span className="font-semibold text-slate-800">
              {formatIndonesianFullDate(operationalTodayStr)}
            </span>{' '}
            (Asia/Jakarta)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenCalendar}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[40px] rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover text-white font-display text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
          >
            <Calendar className="w-4 h-4 shrink-0" />
            <span>Buka Kalender Booking</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-slate-700 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-brand-emerald ${isLoading ? 'animate-spin' : ''}`}
            />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {/* 1. RINGKASAN OPERASIONAL (4 KARTU UTAMA WIB) */}
      <section aria-label="Ringkasan Operasional">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600">Total Booking Hari Ini</span>
              <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
            </div>
            <strong className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1.5 block num-tabular">
              {operational.todayBookings}
            </strong>
            <div className="text-[11px] text-slate-600 mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-2 gap-y-0.5 num-tabular">
              <span>Rental: {operational.todayRentalBookings}</span>
              <span aria-hidden="true">·</span>
              <span>Travel: {operational.todayTravelBookings}</span>
            </div>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-emerald-200/80 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-emerald-800">Booking Rental</span>
              <Car className="w-4 h-4 text-emerald-600 shrink-0" />
            </div>
            <strong className="font-display text-2xl sm:text-3xl font-extrabold text-emerald-700 mt-1.5 block num-tabular">
              {operational.activeRentalBookings}
            </strong>
            <div className="text-[11px] text-slate-600 mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-2 gap-y-0.5 num-tabular">
              <span>Hari ini: {operational.todayRentalBookings}</span>
              <span aria-hidden="true">·</span>
              <span>Total: {operational.totalRentalBookings}</span>
            </div>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-blue-200/80 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-blue-800">Booking Travel</span>
              <Compass className="w-4 h-4 text-blue-600 shrink-0" />
            </div>
            <strong className="font-display text-2xl sm:text-3xl font-extrabold text-blue-700 mt-1.5 block num-tabular">
              {operational.activeTravelBookings}
            </strong>
            <div className="text-[11px] text-slate-600 mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-2 gap-y-0.5 num-tabular">
              <span>Hari ini: {operational.todayTravelBookings}</span>
              <span aria-hidden="true">·</span>
              <span>Total: {operational.totalTravelBookings}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAttentionModal(true)}
            className={`text-left p-4 sm:p-5 rounded-2xl border shadow-2xs flex flex-col justify-between transition-colors cursor-pointer ${
              operational.attentionCount > 0
                ? 'bg-rose-50/45 border-rose-200 hover:bg-rose-50/80'
                : 'bg-white border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span
                className={`text-xs font-semibold ${
                  operational.attentionCount > 0 ? 'text-rose-800' : 'text-slate-600'
                }`}
              >
                Perlu Tindakan
              </span>
              <AlertTriangle
                className={`w-4 h-4 shrink-0 ${
                  operational.attentionCount > 0 ? 'text-rose-600' : 'text-slate-400'
                }`}
              />
            </div>
            <strong
              className={`font-display text-2xl sm:text-3xl font-extrabold mt-1.5 block num-tabular ${
                operational.attentionCount > 0 ? 'text-rose-700' : 'text-slate-900'
              }`}
            >
              {operational.attentionCount}
            </strong>
            <div className="text-[11px] text-slate-600 mt-2 pt-2 border-t border-slate-200/70 w-full flex items-center justify-between gap-1">
              <span className="truncate">
                {operational.attentionCount > 0
                  ? 'Perlu dicek'
                  : 'Normal'}
              </span>
              {operational.attentionCount > 0 && (
                <span className="font-semibold text-rose-700 shrink-0">Lihat →</span>
              )}
            </div>
          </button>
        </div>
      </section>

      {/* 2 & 3. PEMANTAUAN PEMBAYARAN & STATUS KENDARAAN */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* Ringkasan Pembayaran (4 Kategori Klik untuk Buka Daftar Booking) */}
        <section
          aria-label="Ringkasan Pembayaran"
          className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 flex flex-col justify-between gap-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-brand-emerald shrink-0" />
                <span>Ringkasan Pembayaran</span>
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Klik status untuk membuka daftar booking terkait di Data Pemesanan
              </p>
            </div>
            <div className="text-left sm:text-right shrink-0">
              <span className="text-[11px] text-slate-500 block">Pendapatan Terverifikasi</span>
              <strong className="font-display text-base font-extrabold text-brand-emerald num-tabular">
                Rp{Number(payment.verifiedRevenue || 0).toLocaleString('id-ID')}
              </strong>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => onOpenBookingsByPayment('pending')}
              className="text-left p-3.5 rounded-xl bg-amber-50/70 hover:bg-amber-50 border border-amber-200 transition-colors cursor-pointer flex flex-col justify-between gap-2"
            >
              <span className="text-[11px] font-bold text-amber-900 leading-snug">
                Menunggu Pembayaran
              </span>
              <div className="flex items-baseline justify-between gap-1">
                <strong className="font-display text-2xl font-extrabold text-amber-900 num-tabular">
                  {payment.waitingPayment ?? 0}
                </strong>
                <span className="text-[11px] font-semibold text-amber-800">Lihat →</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenBookingsByPayment('waiting_verification')}
              className="text-left p-3.5 rounded-xl bg-blue-50/70 hover:bg-blue-50 border border-blue-200 transition-colors cursor-pointer flex flex-col justify-between gap-2"
            >
              <span className="text-[11px] font-bold text-blue-900 leading-snug">
                Menunggu Verifikasi
              </span>
              <div className="flex items-baseline justify-between gap-1">
                <strong className="font-display text-2xl font-extrabold text-blue-900 num-tabular">
                  {payment.waitingVerification ?? 0}
                </strong>
                <span className="text-[11px] font-semibold text-blue-800">Lihat →</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenBookingsByPayment('paid')}
              className="text-left p-3.5 rounded-xl bg-emerald-50/70 hover:bg-emerald-50 border border-emerald-200 transition-colors cursor-pointer flex flex-col justify-between gap-2"
            >
              <span className="text-[11px] font-bold text-emerald-900 leading-snug">
                Pembayaran Lunas
              </span>
              <div className="flex items-baseline justify-between gap-1">
                <strong className="font-display text-2xl font-extrabold text-emerald-800 num-tabular">
                  {payment.paid ?? 0}
                </strong>
                <span className="text-[11px] font-semibold text-emerald-800">Lihat →</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenBookingsByPayment('failed')}
              className="text-left p-3.5 rounded-xl bg-rose-50/70 hover:bg-rose-50 border border-rose-200 transition-colors cursor-pointer flex flex-col justify-between gap-2"
            >
              <span className="text-[11px] font-bold text-rose-900 leading-snug">
                Pembayaran Gagal
              </span>
              <div className="flex items-baseline justify-between gap-1">
                <strong className="font-display text-2xl font-extrabold text-rose-800 num-tabular">
                  {payment.failed ?? 0}
                </strong>
                <span className="text-[11px] font-semibold text-rose-800">Lihat →</span>
              </div>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600 num-tabular">
            <span>
              Rental: Rp{Number(stats.rentalRevenue || 0).toLocaleString('id-ID')} · Travel: Rp
              {Number(stats.travelRevenue || 0).toLocaleString('id-ID')}
            </span>
            <span>
              Kedaluwarsa: {payment.expired ?? 0} · Dibatalkan: {payment.cancelled ?? 0}
            </span>
          </div>
        </section>

        {/* Status Kendaraan (Read-Only dari Data Armada & Jadwal Aktif WIB) */}
        <section
          aria-label="Status Kendaraan"
          className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 flex flex-col justify-between gap-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <Car className="w-4 h-4 text-brand-emerald shrink-0" />
                <span>Status Armada ({fleet.totalActive} Unit)</span>
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Status operasional aktual hari ini (WIB)
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenVehicles}
              className="text-xs font-display font-bold text-brand-emerald hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Kelola Mobil →
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
              <span className="text-[11px] font-semibold text-emerald-900 block">Tersedia</span>
              <strong className="font-display text-2xl font-extrabold text-emerald-800 num-tabular mt-0.5 block">
                {fleet.available}
              </strong>
            </div>
            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200">
              <span className="text-[11px] font-semibold text-blue-900 block">Sedang Disewa</span>
              <strong className="font-display text-2xl font-extrabold text-blue-800 num-tabular mt-0.5 block">
                {fleet.rented}
              </strong>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
              <span className="text-[11px] font-semibold text-amber-900 block">Perawatan</span>
              <strong className="font-display text-2xl font-extrabold text-amber-900 num-tabular mt-0.5 block">
                {fleet.maintenance}
              </strong>
            </div>
          </div>

          <div className="divide-y divide-slate-100 border-t border-slate-100 max-h-40 overflow-y-auto">
            {Array.isArray(fleet.units) && fleet.units.length > 0 ? (
              fleet.units.map((u: any) => (
                <div
                  key={u.id}
                  className="py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-display font-bold text-slate-900 num-tabular">
                      {u.plate_number}
                    </span>
                    <span className="text-slate-500 ml-1.5">
                      {u.model} · {u.city}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-bold border shrink-0 whitespace-nowrap ${
                      u.operationalStatus === 'maintenance'
                        ? 'bg-amber-50 text-amber-900 border-amber-200'
                        : u.operationalStatus === 'rented'
                        ? 'bg-blue-50 text-blue-800 border-blue-200'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    }`}
                  >
                    {u.operationalStatus === 'maintenance'
                      ? 'Perawatan'
                      : u.operationalStatus === 'rented'
                      ? `Disewa${u.currentBookingNumber ? ` · ${u.currentBookingNumber}` : ''}`
                      : 'Tersedia'}
                  </span>
                </div>
              ))
            ) : (
              <div className="py-3 text-xs text-slate-500 text-center">
                Belum ada unit kendaraan aktif terdaftar.
              </div>
            )}
          </div>
        </section>
      </div>

      {/* 4 & 5. BOOKING TERBARU & JADWAL MENDATANG */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* 4. Booking Terbaru */}
        <section
          aria-label="Booking Terbaru"
          className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">Booking Terbaru</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {recentBookings.length > 0
                  ? `${recentBookings.length} pemesanan terakhir dari pelanggan`
                  : 'Belum ada pemesanan pelanggan tercatat'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenBookingsByPayment('')}
              className="text-xs font-display font-bold text-brand-emerald hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Semua Pemesanan →
            </button>
          </div>

          {recentBookings.length === 0 ? (
            <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
              Belum ada data booking masuk dari pelanggan.
            </div>
          ) : (
            <>
              {/* Mobile & Small Tablet Stacked List */}
              <div className="md:hidden divide-y divide-slate-100">
                {recentBookings.map((b) => {
                  const payBadge = getPaymentStatusBadgeStyle(b.payment_status);
                  const bkgBadge = getBookingStatusBadgeStyle(b.booking_status, b.payment_status);
                  const isTravel = b.service_type === 'travel';
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onSelectBooking(b)}
                      className="w-full text-left py-3 space-y-1.5 hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-bold text-slate-900 num-tabular">
                            {b.booking_number}
                          </div>
                          <div className="font-display text-sm font-bold text-slate-900 truncate">
                            {b.customer_name}
                          </div>
                        </div>
                        <span className="font-display text-sm font-extrabold text-brand-emerald num-tabular shrink-0">
                          Rp{Number(b.total_amount || 0).toLocaleString('id-ID')}
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 num-tabular">
                        <span>{isTravel ? 'Travel' : 'Rental Mobil'}</span>
                        <span aria-hidden="true"> · </span>
                        <span>
                          {b.booking_date} · {b.booking_time} WIB
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${payBadge.className}`}
                          >
                            Bayar: {payBadge.label}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${bkgBadge.className}`}
                          >
                            Booking: {bkgBadge.label}
                          </span>
                        </div>
                        <span className="text-xs font-display font-bold text-brand-teal">
                          Detail →
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Desktop / Tablet Data Table */}
              <div className="hidden md:block">
                <table className="w-full text-left text-xs text-slate-700">
                  <thead className="border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                    <tr>
                      <th className="py-2 pr-2.5">Booking &amp; Pelanggan</th>
                      <th className="py-2 pr-2.5">Layanan &amp; Jadwal</th>
                      <th className="py-2 pr-2.5 text-right">Total</th>
                      <th className="py-2 pr-2.5">Bayar &amp; Booking</th>
                      <th className="py-2 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 num-tabular">
                    {recentBookings.map((b) => {
                      const payBadge = getPaymentStatusBadgeStyle(b.payment_status);
                      const bkgBadge = getBookingStatusBadgeStyle(b.booking_status, b.payment_status);
                      const isTravel = b.service_type === 'travel';
                      return (
                        <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2.5 pr-2.5 align-top">
                            <div className="font-mono font-bold text-slate-900 whitespace-nowrap">
                              {b.booking_number}
                            </div>
                            <div className="text-slate-700 font-medium truncate max-w-[130px]">
                              {b.customer_name}
                            </div>
                          </td>
                          <td className="py-2.5 pr-2.5 align-top">
                            <div className="font-semibold text-slate-800 whitespace-nowrap">
                              {isTravel ? 'Travel' : 'Rental Mobil'}
                            </div>
                            <div className="text-[11px] text-slate-500 whitespace-nowrap">
                              {formatShortIndonesianDate(b.booking_date)} · {b.booking_time} WIB
                            </div>
                          </td>
                          <td className="py-2.5 pr-2.5 align-top text-right font-display font-bold text-slate-900 whitespace-nowrap">
                            Rp{Number(b.total_amount || 0).toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 pr-2.5 align-top">
                            <div className="flex flex-col items-start gap-1">
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap ${payBadge.className}`}
                              >
                                Bayar: {payBadge.label}
                              </span>
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap ${bkgBadge.className}`}
                              >
                                Booking: {bkgBadge.label}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 align-top text-right">
                            <button
                              type="button"
                              onClick={() => onSelectBooking(b)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-emerald-50 text-slate-800 hover:text-brand-emerald font-display font-bold text-[11px] transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <span>Detail</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {/* 5. Jadwal Mendatang (WIB — Rental Multi-Hari & Travel PP) */}
        <section
          aria-label="Jadwal Mendatang"
          className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-brand-emerald shrink-0" />
                <span>Jadwal Mendatang (WIB)</span>
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Perjalanan &amp; penggunaan armada dalam waktu dekat
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenCalendar}
              className="text-xs font-display font-bold text-brand-emerald hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Kalender →
            </button>
          </div>

          {upcomingNormalized.length === 0 ? (
            <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
              Belum ada jadwal Rental maupun Travel mendatang.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {upcomingNormalized.map(({ raw, norm }) => {
                const bkgBadge = getBookingStatusBadgeStyle(norm.bookingStatus, norm.paymentStatus);
                const isTravelPp =
                  norm.serviceType === 'travel' && raw?.travel_trip_type === 'round_trip';

                return (
                  <button
                    key={norm.id}
                    type="button"
                    onClick={() => onSelectBooking(raw)}
                    className="w-full text-left py-3 hover:bg-slate-50/80 transition-colors cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 num-tabular">
                          {norm.isMultiDay ? (
                            <span>
                              {norm.dateRangeLabel} ({norm.durationDays} hari) · {norm.bookingTime} WIB
                            </span>
                          ) : (
                            <span>
                              {formatShortIndonesianDate(norm.startDate, true)} · {norm.bookingTime} WIB
                            </span>
                          )}
                        </div>
                        <div className="font-display text-sm font-bold text-slate-900 truncate mt-0.5">
                          {norm.customerName}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border shrink-0 whitespace-nowrap ${bkgBadge.className}`}
                      >
                        {bkgBadge.label}
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span
                        className={`font-bold ${
                          norm.serviceType === 'travel' ? 'text-blue-700' : 'text-emerald-700'
                        }`}
                      >
                        {norm.serviceLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{norm.resourceSummary}</span>
                    </div>

                    {isTravelPp && raw?.travel_return_date && (
                      <div className="text-[11px] font-semibold text-blue-700 num-tabular">
                        Jadwal Pulang PP: {formatShortIndonesianDate(raw.travel_return_date, true)} ·{' '}
                        {raw.travel_return_time ? `${raw.travel_return_time} WIB` : 'Fleksibel'}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 6. AKTIVITAS TERBARU & STATUS GATEWAY SISTEM */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* Aktivitas Terbaru dari audit_logs */}
        <section
          aria-label="Aktivitas Terbaru"
          className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <Activity className="w-4 h-4 text-brand-emerald shrink-0" />
                <span>Aktivitas Terbaru</span>
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Riwayat aktual tindakan Admin &amp; peristiwa transaksi tercatat
              </p>
            </div>
          </div>

          {recentActivities.length === 0 ? (
            <div className="p-6 text-center text-xs sm:text-sm text-slate-500">
              Belum ada aktivitas Admin atau transaksi tercatat pada log audit.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentActivities.map((act) => (
                <div key={act.id} className="py-2.5 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display font-bold text-slate-900">
                      {getAuditActionLabel(act.action)}
                    </span>
                    <span className="text-[11px] text-slate-500 num-tabular">
                      {formatWibTimestamp(act.created_at)}
                    </span>
                  </div>
                  {act.details && (
                    <p className="text-slate-600 leading-relaxed">{act.details}</p>
                  )}
                  <div className="text-[11px] text-slate-500">Aktor: {act.actor || 'Sistem'}</div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Status Integrasi ArtoPay & Penyimpanan Database (Ringkas) */}
        <section
          aria-label="Status Gateway dan Database"
          className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <Database className="w-4 h-4 text-brand-teal shrink-0" />
                <span>Gateway ArtoPay &amp; Database</span>
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Verifikasi otomatis HMAC-SHA256 &amp; penyimpanan persisten
              </p>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded text-[11px] font-bold border shrink-0 ${
                stats.gatewayStatus?.ready
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border-amber-200'
              }`}
            >
              {stats.gatewayStatus?.ready
                ? `Aktif (${stats.gatewayStatus.env?.toUpperCase()})`
                : 'Perlu Kredensial'}
            </span>
          </div>

          {stats.gatewayStatus?.configError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{stats.gatewayStatus.configError}</span>
            </div>
          )}

          <div className="space-y-2 text-xs">
            <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Mode ArtoPay</span>
              <span className="font-semibold text-slate-900 uppercase">
                {stats.gatewayStatus?.env || 'sandbox'}
              </span>
            </div>
            <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Webhook Endpoint</span>
              <span className="font-mono text-[11px] font-semibold text-brand-emerald">
                POST /api/webhooks/artopay
              </span>
            </div>
            <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
              <span className="text-slate-500">Database</span>
              <span className="font-semibold text-slate-900 text-right">
                {stats.databaseMode === 'turso-libsql'
                  ? 'Turso / LibSQL'
                  : stats.databaseMode === 'local-sqlite'
                  ? 'SQLite Lokal'
                  : 'SQLite Sementara'}
              </span>
            </div>
            <div className="flex justify-between gap-3 py-1.5">
              <span className="text-slate-500">Callback Webhook Tercatat</span>
              <span className="font-display font-bold text-slate-900 num-tabular">
                {Array.isArray(stats.recentCallbacks) ? stats.recentCallbacks.length : 0}
              </span>
            </div>
          </div>

          {Array.isArray(stats.paymentUrlDiagnostics) &&
            stats.paymentUrlDiagnostics.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <span className="text-[11px] font-bold text-amber-800 flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-amber-600" />
                  <span>Diagnostik URL ArtoPay Terbaru ({stats.paymentUrlDiagnostics.length})</span>
                </span>
                {stats.paymentUrlDiagnostics.slice(0, 3).map((diag: any) => (
                  <div
                    key={diag.id}
                    className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200 text-[11px] text-slate-700"
                  >
                    <div className="font-bold text-slate-900">
                      {diag.bookingNumber || '-'} · {diag.code}
                    </div>
                    <div className="text-slate-600 mt-0.5">{diag.reason}</div>
                  </div>
                ))}
              </div>
            )}
        </section>
      </div>

      {/* Modal Daftar Booking Perlu Tindakan */}
      {showAttentionModal && (
        <div
          className="fixed inset-0 z-[95] bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-attention-list-title"
          onClick={() => setShowAttentionModal(false)}
        >
          <div
            className="w-full sm:max-w-xl max-h-[85vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3
                  id="admin-attention-list-title"
                  className="font-display text-base font-extrabold text-slate-900"
                >
                  Booking Perlu Tindakan ({operational.attentionCount})
                </h3>
                <p className="text-xs text-slate-600">
                  Klik item untuk membuka detail &amp; melakukan tindakan Admin
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAttentionModal(false)}
                className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Tutup daftar perlu tindakan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5">
              {attentionBookings.length === 0 ? (
                <div className="p-6 text-center text-xs sm:text-sm text-slate-600 flex flex-col items-center gap-2">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                  <span>Tidak ada booking yang memerlukan tindakan darurat saat ini.</span>
                </div>
              ) : (
                attentionBookings.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setShowAttentionModal(false);
                      onSelectBooking(b);
                    }}
                    className="w-full text-left p-3.5 rounded-xl bg-rose-50/40 hover:bg-rose-50 border border-rose-200 transition-colors cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900 num-tabular">
                        {b.booking_number}
                      </span>
                      <span className="text-xs font-display font-bold text-rose-700">
                        Detail →
                      </span>
                    </div>
                    <div className="font-display text-sm font-bold text-slate-900">
                      {b.customer_name}
                    </div>
                    <div className="text-xs font-semibold text-rose-700">
                      {b.attention_reason || 'Memerlukan tindak lanjut Admin'}
                    </div>
                    <div className="text-[11px] text-slate-600 num-tabular">
                      {b.service_type === 'travel' ? 'Travel' : 'Rental Mobil'} · {b.booking_date} ·{' '}
                      {b.booking_time} WIB
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
