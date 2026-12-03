import React, { useState, useEffect } from 'react';
import {
  X,
  Search,
  Car,
  Phone,
  AlertCircle,
  Loader2,
  Copy,
  Check,
  CreditCard,
  FileCheck2,
  Clock,
} from 'lucide-react';
import { api } from '../lib/api';

interface BookingTrackerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCode?: string;
  onOpenPayment?: (bookingNumber: string) => void;
}

function getPaymentStatusBadge(status: string) {
  switch (status) {
    case 'paid':
      return {
        label: 'Lunas (Terverifikasi)',
        className: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
      };
    case 'pending':
      return {
        label: 'Menunggu Pembayaran',
        className: 'bg-amber-100 text-amber-900 border border-amber-200',
      };
    case 'failed':
      return {
        label: 'Pembayaran Gagal',
        className: 'bg-rose-100 text-rose-800 border border-rose-200',
      };
    case 'expired':
      return {
        label: 'Kedaluwarsa',
        className: 'bg-slate-200 text-slate-700 border border-slate-300',
      };
    case 'cancelled':
      return {
        label: 'Dibatalkan',
        className: 'bg-slate-200 text-slate-700 border border-slate-300',
      };
    default:
      return {
        label: status || 'Pending',
        className: 'bg-slate-100 text-slate-700 border border-slate-200',
      };
  }
}

export const BookingTrackerModal: React.FC<BookingTrackerModalProps> = ({
  isOpen,
  onClose,
  initialCode = '',
  onOpenPayment,
}) => {
  const [code, setCode] = useState(initialCode);
  const [booking, setBooking] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const handleCopyCode = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  // Body scroll lock
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  useEffect(() => {
    if (initialCode) {
      setCode(initialCode);
    }
  }, [initialCode]);

  const fetchBooking = async (bookingCode: string) => {
    if (!bookingCode.trim()) return;
    setLoading(true);
    setError(null);
    setBooking(null);

    try {
      const data = await api.trackBooking(bookingCode.trim().toUpperCase());
      setBooking(data);
    } catch (err: any) {
      setError(err.message || 'Nomor booking tidak ditemukan. Mohon periksa kembali.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && initialCode.trim()) {
      fetchBooking(initialCode);
    }
  }, [isOpen, initialCode]);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetchBooking(code);
  };

  if (!isOpen) return null;

  const badge = booking ? getPaymentStatusBadge(booking.paymentStatus) : null;
  const isPaid = booking?.paymentStatus === 'paid';
  const canContinuePayment =
    booking &&
    (booking.paymentStatus === 'pending' ||
      booking.paymentStatus === 'failed' ||
      booking.paymentStatus === 'expired');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
          <div>
            <span className="type-caption uppercase tracking-wider text-brand-teal block">
              Pelacakan Status Pesanan
            </span>
            <h3 className="type-h4 font-bold text-slate-900 mt-0.5">
              Cek Status Booking &amp; Driver
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label="Tutup pelacak booking"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto flex-1">
          {/* Input Form */}
          <form onSubmit={handleTrack} className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <input
                type="text"
                placeholder="Contoh: SJT-20261201-1234"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full px-3.5 py-2.5 type-input uppercase num-tabular rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-brand-teal text-slate-900 min-h-[44px]"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !code.trim()}
              className="px-5 py-2.5 type-btn-sm text-white bg-brand-teal hover:bg-brand-teal-hover disabled:opacity-50 rounded-xl shadow-xs flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px]"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Search className="w-4 h-4 shrink-0" />
              )}
              <span>Lacak Pesanan</span>
            </button>
          </form>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 type-body-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Hasil Pencarian Booking */}
          {booking && badge && (
            <div className="space-y-3.5 sm:space-y-4">
              {/* Header Status & Salin Kode */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80">
                  <span className="type-caption text-slate-500 uppercase">Nomor Booking</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-display font-bold text-sm num-tabular bg-white text-brand-primary px-2.5 py-1 rounded-lg border border-slate-300 shadow-2xs">
                      {booking.bookingNumber || code}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(booking.bookingNumber || code)}
                      className="px-2.5 py-1 rounded-lg bg-brand-mint hover:bg-brand-teal hover:text-white font-display text-xs font-bold text-brand-teal transition-all cursor-pointer flex items-center gap-1 shadow-2xs"
                      title="Salin nomor booking"
                    >
                      {copiedCode ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedCode ? 'Tersalin' : 'Salin'}</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="type-caption text-slate-500 uppercase block">
                      Status Pembayaran
                    </span>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <span className={`font-sans text-xs px-2.5 py-0.5 rounded-full font-semibold ${badge.className}`}>
                        {badge.label}
                      </span>
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <span className="type-caption text-slate-500 block">Jadwal Perjalanan</span>
                    <span className="font-display text-sm font-bold text-slate-900 num-tabular">
                      {booking.bookingDate} · {booking.bookingTime} WIB
                    </span>
                  </div>
                </div>
              </div>

              {/* Rincian Perjalanan */}
              <div className="space-y-2 type-body-sm">
                <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Layanan</span>
                  <span className="font-semibold text-slate-900 text-right">
                    {booking.serviceType === 'travel'
                      ? `Travel (${booking.travelDetails?.tripType === 'round_trip' ? 'Pulang-Pergi / PP' : 'Sekali Jalan'})`
                      : `${booking.serviceType === 'taxi' ? 'Taksi' : 'Rental'} Mobil Listrik (${booking.city})`}
                  </span>
                </div>
                {booking.serviceType === 'travel' && booking.travelDetails ? (
                  <>
                    <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                      <span className="text-slate-500">Tujuan Travel</span>
                      <span className="font-display font-bold text-slate-900 text-right">
                        {booking.travelDetails.cityName}
                        {booking.travelDetails.provinceName ? `, ${booking.travelDetails.provinceName}` : ''}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                      <span className="text-slate-500">Penumpang &amp; Jarak</span>
                      <span className="font-semibold text-slate-900 num-tabular text-right">
                        {booking.travelDetails.passengerCount} Penumpang · {Number(booking.travelDetails.totalDistanceKm || 0).toFixed(1)} km
                      </span>
                    </div>
                    {booking.travelDetails.tripType === 'round_trip' && booking.travelDetails.returnDate && (
                      <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                        <span className="text-slate-500">Jadwal Pulang (PP)</span>
                        <span className="font-semibold text-brand-emerald num-tabular text-right">
                          {booking.travelDetails.returnDate}
                          {booking.travelDetails.returnTime
                            ? ` · ${booking.travelDetails.returnTime} WIB`
                            : ' · Fleksibel'}
                        </span>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {booking.vehicleModel && (
                      <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                        <span className="text-slate-500">Model Kendaraan</span>
                        <span className="font-display font-bold text-slate-900">{booking.vehicleModel}</span>
                      </div>
                    )}
                    {booking.durationHours && (
                      <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                        <span className="text-slate-500">Paket Durasi</span>
                        <span className="font-semibold text-slate-900 num-tabular">
                          {booking.durationHours} Jam (Batas {booking.kmLimit} km)
                        </span>
                      </div>
                    )}
                  </>
                )}
                <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">Total Tagihan</span>
                  <span className="font-display font-bold text-brand-teal num-tabular">
                    Rp{Number(booking.totalAmount || 0).toLocaleString('id-ID')}
                  </span>
                </div>
                {booking.providerTransactionId && (
                  <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                    <span className="text-slate-500">ID Transaksi ArtoPay</span>
                    <span className="font-mono text-xs font-semibold text-slate-700 truncate max-w-[200px]">
                      {booking.providerTransactionId}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100">
                  <span className="text-slate-500">
                    {booking.serviceType === 'travel' ? 'Keberangkatan' : 'Titik Jemput'}
                  </span>
                  <span className="font-medium text-slate-900 text-right max-w-[200px] sm:max-w-xs truncate">
                    {booking.pickupAddress}
                  </span>
                </div>
              </div>

              {/* Informasi Mobil & Driver (HANYA tampil jika sudah LUNAS) */}
              {isPaid ? (
                <div className="p-4 rounded-xl border border-brand-teal/20 bg-brand-mint/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-bold text-brand-primary flex items-center gap-1.5">
                      <Car className="w-4 h-4 text-brand-teal shrink-0" />
                      <span>Armada Mobil &amp; Driver Penjemput</span>
                    </span>
                    <span className="font-sans text-[11px] px-2 py-0.5 rounded-full font-semibold bg-emerald-100 text-emerald-800 shrink-0">
                      Terkonfirmasi
                    </span>
                  </div>

                  <div className="space-y-2 type-body-sm">
                    <div className="flex justify-between items-center py-1 border-b border-brand-teal/20">
                      <span className="text-slate-600">Nomor Plat Mobil</span>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded bg-slate-900 text-white font-display font-bold text-xs tracking-wider num-tabular">
                        {booking.plateNumber || '-'}
                      </span>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-brand-teal/20">
                      <span className="text-slate-600">Nama Driver</span>
                      <strong className="font-display text-slate-900 font-bold">
                        {booking.driverName || 'Driver Operasional'}
                      </strong>
                    </div>

                    {booking.driverPhone && (
                      <div className="flex justify-between items-center py-1">
                        <span className="text-slate-600">Kontak Driver (WA)</span>
                        <a
                          href={`https://wa.me/${booking.driverPhone.replace(/^0/, '62')}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-display font-bold text-brand-teal hover:underline flex items-center gap-1 min-h-[36px] num-tabular"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>{booking.driverPhone}</span>
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 space-y-1.5 type-body-sm text-amber-900">
                  <div className="font-display font-bold flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>Detail Armada &amp; Driver Belum Dibuka</span>
                  </div>
                  <p className="text-xs leading-relaxed">
                    Plat nomor dan kontak driver akan ditampilkan secara otomatis setelah pembayaran ArtoPay Anda terverifikasi <strong>LUNAS</strong>.
                  </p>
                </div>
              )}

              {/* Tombol Lanjutkan Pembayaran atau Lihat Kwitansi */}
              {onOpenPayment && (isPaid || canContinuePayment) && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPayment(booking.bookingNumber);
                  }}
                  className="w-full py-3 px-4 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white type-btn-sm flex items-center justify-center gap-2 transition-colors cursor-pointer min-h-[44px]"
                >
                  {isPaid ? (
                    <>
                      <FileCheck2 className="w-4 h-4 text-brand-lime" />
                      <span>Lihat Kwitansi / E-Receipt Resmi</span>
                    </>
                  ) : (
                    <>
                      <CreditCard className="w-4 h-4 text-brand-lime" />
                      <span>
                        {booking.paymentStatus === 'pending'
                          ? 'Lanjutkan Pembayaran ArtoPay'
                          : 'Buat Link Pembayaran Baru'}
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
