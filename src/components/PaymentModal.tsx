import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Loader2,
  AlertCircle,
  Printer,
  Copy,
  Check,
  Sparkles,
  RefreshCw,
  ExternalLink,
  CreditCard,
  XCircle,
  Phone,
} from 'lucide-react';
import { api, ApiRequestError } from '../lib/api';
import { PaymentDetails } from '../types';
import { Logo } from './Logo';

interface PaymentModalProps {
  isOpen: boolean;
  bookingNumber: string | null;
  returnedFromGateway?: boolean;
  onClose: () => void;
  onPaymentSuccess: (bookingNumber: string) => void;
}

export function isSafeArtoPayCheckoutUrl(urlStr: string): boolean {
  if (!urlStr || typeof urlStr !== 'string') return false;
  try {
    const parsed = new URL(urlStr.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'arto-pay.com' || host.endsWith('.arto-pay.com');
  } catch {
    return false;
  }
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  isOpen,
  bookingNumber,
  returnedFromGateway = false,
  onClose,
  onPaymentSuccess,
}) => {
  const [booking, setBooking] = useState<PaymentDetails | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isCheckingStatus, setIsCheckingStatus] = useState<boolean>(false);
  const [isCreatingLink, setIsCreatingLink] = useState<boolean>(false);
  const [isRedirecting, setIsRedirecting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [iframeNotice, setIframeNotice] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [readyPaymentUrl, setReadyPaymentUrl] = useState<string | null>(null);
  const [needsPhoneVerify, setNeedsPhoneVerify] = useState<boolean>(false);
  const [verifyPhoneInput, setVerifyPhoneInput] = useState<string>('');

  // Synchronous ref lock prevents duplicate create-link API calls on rapid double clicks
  const payRequestInFlightRef = useRef<boolean>(false);
  const redirectFallbackTimerRef = useRef<number | null>(null);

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

  const loadBookingDetails = useCallback(
    async (silent = false) => {
      if (!bookingNumber) return;
      if (!silent) {
        setLoading(true);
      } else {
        setIsCheckingStatus(true);
      }
      setError(null);

      try {
        const data = await api.getPaymentDetails(bookingNumber);
        setBooking(data);
        setTimeLeft(data.secondsLeft ?? 0);
        if (data.paymentUrl && isSafeArtoPayCheckoutUrl(data.paymentUrl)) {
          setReadyPaymentUrl(data.paymentUrl);
        } else {
          setReadyPaymentUrl(null);
        }
      } catch (err: any) {
        if (!silent) {
          setError(err.message || 'Gagal memuat informasi tagihan pesanan.');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        } else {
          setIsCheckingStatus(false);
        }
      }
    },
    [bookingNumber]
  );

  // Initial load on open & timer cleanup
  useEffect(() => {
    if (isOpen && bookingNumber) {
      setActionError(null);
      setIframeNotice(null);
      setNeedsPhoneVerify(false);
      setVerifyPhoneInput('');
      setReadyPaymentUrl(null);
      setIsRedirecting(false);
      payRequestInFlightRef.current = false;
      loadBookingDetails(false);
    }
    return () => {
      if (redirectFallbackTimerRef.current !== null) {
        window.clearTimeout(redirectFallbackTimerRef.current);
        redirectFallbackTimerRef.current = null;
      }
    };
  }, [isOpen, bookingNumber, loadBookingDetails]);

  // Real-time backend polling every 6 seconds while waiting for verified ArtoPay webhook
  useEffect(() => {
    if (!isOpen || !bookingNumber || !booking) return;
    if (booking.paymentStatus !== 'pending') return;

    const pollInterval = setInterval(() => {
      loadBookingDetails(true);
    }, 6000);

    return () => clearInterval(pollInterval);
  }, [isOpen, bookingNumber, booking?.paymentStatus, loadBookingDetails]);

  // Countdown timer synced to server paymentExpiresAt
  useEffect(() => {
    if (!isOpen || !booking || booking.paymentStatus !== 'pending' || timeLeft <= 0) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          loadBookingDetails(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen, booking?.paymentStatus, timeLeft, loadBookingDetails]);

  const handlePayNow = async (regenerate = false) => {
    if (!bookingNumber || payRequestInFlightRef.current) return;

    payRequestInFlightRef.current = true;
    setIsCreatingLink(true);
    setIsRedirecting(false);
    setActionError(null);
    setIframeNotice(null);

    try {
      const link = await api.createArtoPayLink(bookingNumber, {
        regenerate,
        customerPhone: verifyPhoneInput.trim() || undefined,
      });

      const targetUrl = typeof link?.paymentUrl === 'string' ? link.paymentUrl.trim() : '';
      if (!targetUrl || !isSafeArtoPayCheckoutUrl(targetUrl)) {
        throw new Error(
          'URL pembayaran ArtoPay dari server kosong atau tidak valid. Pembayaran tidak dapat dilanjutkan.'
        );
      }

      setReadyPaymentUrl(targetUrl);
      setNeedsPhoneVerify(false);

      // Detect embedded iframe context (ArtoPay disallows framing via X-Frame-Options/CSP)
      let isEmbeddedIframe = false;
      try {
        isEmbeddedIframe = window.self !== window.top;
      } catch {
        isEmbeddedIframe = true;
      }

      if (isEmbeddedIframe) {
        let topRedirectSucceeded = false;
        try {
          if (window.top && window.top.location) {
            window.top.location.assign(targetUrl);
            topRedirectSucceeded = true;
          }
        } catch {
          topRedirectSucceeded = false;
        }

        if (topRedirectSucceeded) {
          setIsRedirecting(true);
        } else {
          setIframeNotice(
            'Halaman pembayaran ArtoPay sudah siap. Karena tampilan berjalan di dalam frame tersemat, klik tombol "Lanjutkan ke Halaman ArtoPay" di bawah untuk membuka halaman pembayaran resmi.'
          );
        }
      } else {
        setIsRedirecting(true);
        if (redirectFallbackTimerRef.current !== null) {
          window.clearTimeout(redirectFallbackTimerRef.current);
        }
        // Reset redirecting indicator if browser keeps user on page (e.g., navigation cancelled)
        redirectFallbackTimerRef.current = window.setTimeout(() => {
          setIsRedirecting(false);
        }, 5000);

        // Redirect customer directly to official ArtoPay Payment Link checkout without extra blocking fetches
        window.location.assign(targetUrl);
      }
    } catch (err: any) {
      setIsRedirecting(false);
      if (err instanceof ApiRequestError) {
        if (err.status === 403 || err.code === 'BOOKING_OWNERSHIP_REQUIRED') {
          setNeedsPhoneVerify(true);
        }
        if (err.code === 'BOOKING_ALREADY_PAID') {
          void loadBookingDetails(true);
        }
        setActionError(err.message);
      } else {
        setActionError(err?.message || 'Gagal menyiapkan link pembayaran ArtoPay. Silakan coba lagi.');
      }
    } finally {
      setIsCreatingLink(false);
      payRequestInFlightRef.current = false;
    }
  };

  const handleCopy = (key: string, text: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handlePrintReceipt = () => {
    window.print();
  };

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  if (!isOpen || !bookingNumber) return null;

  const isVerifiedPaid = Boolean(booking && booking.paymentStatus === 'paid' && booking.receiptEligible);
  const isExpired = Boolean(
    booking &&
      (booking.paymentStatus === 'expired' ||
        (booking.paymentStatus === 'pending' && (booking.isExpired || timeLeft <= 0)))
  );
  const isFailed = Boolean(booking && booking.paymentStatus === 'failed');
  const isCancelled = Boolean(booking && booking.paymentStatus === 'cancelled');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/75 backdrop-blur-xs overflow-y-auto print:p-0 print:bg-white">
      <div className="relative w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[94vh] flex flex-col print:max-h-none print:shadow-none print:border-none print:m-0 print:w-full print:rounded-none">
        {/* Header Modal Pembayaran ArtoPay */}
        <div className="px-4 sm:px-6 py-3.5 bg-gradient-to-r from-brand-primary via-slate-900 to-brand-primary text-white flex items-center justify-between shrink-0 print:hidden">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-brand-teal text-white flex items-center justify-center shadow-xs">
              <ShieldCheck className="w-5 h-5 text-brand-lime" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-display font-bold text-sm sm:text-[15px] tracking-tight">
                  {isVerifiedPaid ? 'Kwitansi Resmi (E-Receipt)' : 'Pembayaran Resmi ArtoPay'}
                </span>
                <span className="font-sans text-[11px] bg-brand-lime/15 text-brand-lime border border-brand-lime/30 px-2 py-0.5 rounded font-semibold">
                  {isVerifiedPaid ? 'LUNAS' : 'Payment Link'}
                </span>
              </div>
              <span className="font-sans text-xs text-slate-300 block">
                Surabaya EV Rent · PT Sawah Jaya Trans
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-300 hover:text-white rounded-lg hover:bg-white/10 transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
            aria-label="Tutup pembayaran"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="p-8 sm:p-14 flex flex-col items-center justify-center text-slate-500 space-y-3 flex-1">
            <Loader2 className="w-9 h-9 animate-spin text-brand-teal" />
            <p className="type-body-sm font-medium">Memuat rincian pesanan &amp; status pembayaran...</p>
          </div>
        ) : error || !booking ? (
          <div className="p-6 sm:p-8 text-center space-y-4 flex-1">
            <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
            <p className="type-body-sm text-slate-700 font-medium">
              {error || 'Data pesanan tidak ditemukan.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 type-btn-sm bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-800 min-h-[44px] cursor-pointer"
            >
              Tutup
            </button>
          </div>
        ) : isVerifiedPaid ? (
          /* ================================================================== */
          /* STATE 2: KWITANSI / E-RECEIPT RESMI LUNAS (HANYA SETELAH WEBHOOK)  */
          /* ================================================================== */
          <div className="p-4 sm:p-7 overflow-y-auto flex-1 space-y-4 bg-slate-50/50 print:p-6 print:bg-white">
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-4 print:border-none print:shadow-none print:p-0">
              {/* Kop Kwitansi */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-200 gap-3">
                <div>
                  <Logo className="h-10 sm:h-12" showSubtitle={true} />
                  <span className="type-helper text-slate-500 block mt-1">
                    PT Sawah Jaya Trans · Layanan Mobil Listrik Jawa Timur
                  </span>
                </div>

                <div className="text-left sm:text-right">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 font-display text-xs font-bold border border-emerald-300 shadow-2xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    <span>LUNAS · Terverifikasi</span>
                  </div>
                  <span className="type-helper text-emerald-700 font-medium block mt-1 num-tabular">
                    Pembayaran Dikonfirmasi Otomatis via ArtoPay
                  </span>
                </div>
              </div>

              {/* Judul Dokumen */}
              <div className="text-center py-1">
                <h2 className="type-h4 font-bold text-brand-primary">
                  Kwitansi / E-Receipt Pembayaran Resmi
                </h2>
                <p className="type-caption text-slate-500 num-tabular mt-0.5">
                  Dokumen Sah · Diverifikasi Sistem Payment Gateway ArtoPay
                </p>
              </div>

              {/* Rincian Transaksi */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 type-body-sm">
                <div className="flex justify-between items-center gap-2 py-1 border-b border-slate-200/60">
                  <span className="text-slate-500">Nomor Booking</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-display font-bold text-slate-900 num-tabular bg-white px-2.5 py-0.5 rounded border border-slate-200">
                      {booking.bookingNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('booking', booking.bookingNumber)}
                      className="px-2 py-1 rounded bg-brand-mint hover:bg-brand-teal hover:text-white font-display text-xs font-bold text-brand-teal transition-colors cursor-pointer flex items-center gap-1 print:hidden"
                    >
                      {copiedKey === 'booking' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'booking' ? 'Tersalin' : 'Salin'}</span>
                    </button>
                  </div>
                </div>

                {booking.providerTransactionId && (
                  <div className="flex justify-between items-center gap-2 py-1 border-b border-slate-200/60">
                    <span className="text-slate-500">ID Transaksi ArtoPay</span>
                    <span className="font-mono text-xs font-semibold text-slate-800 text-right break-all">
                      {booking.providerTransactionId}
                    </span>
                  </div>
                )}

                <div className="flex justify-between gap-2 py-1 border-b border-slate-200/60">
                  <span className="text-slate-500">Waktu Pembayaran</span>
                  <span className="font-medium text-slate-900 num-tabular text-right">
                    {booking.paymentPaidAt
                      ? `${new Date(booking.paymentPaidAt).toLocaleString('id-ID')} WIB`
                      : '-'}
                  </span>
                </div>

                <div className="flex justify-between gap-2 py-1 border-b border-slate-200/60">
                  <span className="text-slate-500">Metode Pembayaran</span>
                  <span className="font-semibold text-brand-primary text-right">
                    {booking.paymentMethod || 'ArtoPay Digital Payment'}
                  </span>
                </div>

                <div className="flex justify-between gap-2 py-1 border-b border-slate-200/60">
                  <span className="text-slate-500">Status Pembayaran</span>
                  <span className="font-display font-bold text-emerald-700">LUNAS (PAID)</span>
                </div>

                <div className="flex justify-between gap-2 py-1 border-b border-slate-200/60">
                  <span className="text-slate-500">Tarif Layanan Resmi</span>
                  <span className="font-display font-bold text-slate-800 num-tabular">
                    Rp{booking.basePrice.toLocaleString('id-ID')}
                  </span>
                </div>

                <div className="flex justify-between items-baseline pt-2 font-display text-[15px] font-bold text-slate-900">
                  <span>Total Dibayar</span>
                  <span className="font-display text-lg sm:text-xl font-extrabold text-brand-teal num-tabular">
                    Rp{booking.totalAmount.toLocaleString('id-ID')}
                  </span>
                </div>
              </div>

              {/* Rincian Layanan & Pelanggan */}
              <div className="p-4 rounded-xl bg-brand-mint/40 border border-brand-teal/20 space-y-2.5 type-body-sm">
                <div className="font-display font-bold text-brand-primary flex items-center gap-1.5 mb-1">
                  <Sparkles className="w-3.5 h-3.5 text-brand-teal" />
                  <span>Rincian Layanan &amp; Penjemputan</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-700">
                  <div>
                    <span className="type-caption text-slate-500 block">Jenis Layanan</span>
                    <strong className="font-semibold text-brand-primary">
                      {booking.serviceType === 'taxi'
                        ? 'Taksi Mobil Listrik'
                        : `Rental Mobil Listrik (${booking.vehicleModel})`}
                    </strong>
                  </div>
                  <div>
                    <span className="type-caption text-slate-500 block">Kota Layanan</span>
                    <strong className="font-semibold text-brand-primary">{booking.city}</strong>
                  </div>
                  <div>
                    <span className="type-caption text-slate-500 block">Jadwal Penjemputan</span>
                    <strong className="font-semibold text-brand-primary num-tabular">
                      {booking.bookingDate} · Pukul {booking.bookingTime} WIB
                    </strong>
                  </div>
                  <div>
                    <span className="type-caption text-slate-500 block">
                      {booking.serviceType === 'taxi' ? 'Estimasi Jarak' : 'Paket Durasi'}
                    </span>
                    <strong className="font-semibold text-brand-primary num-tabular">
                      {booking.serviceType === 'taxi'
                        ? `${booking.distanceKm || '-'} km`
                        : `Paket ${booking.durationHours} Jam (Batas ${booking.kmLimit} km)`}
                    </strong>
                  </div>
                </div>

                <div className="pt-2 border-t border-brand-teal/15">
                  <span className="type-caption text-slate-500 block">Nama &amp; Kontak Pelanggan</span>
                  <strong className="font-semibold text-brand-primary num-tabular">
                    {booking.customerName} ({booking.customerPhone})
                  </strong>
                </div>

                <div className="pt-1 space-y-1">
                  <span className="type-caption text-slate-500 block">Titik Alamat Penjemputan</span>
                  <p className="font-medium text-slate-800 leading-relaxed">{booking.pickupAddress}</p>
                  {booking.dropoffAddress && booking.dropoffAddress !== '-' && (
                    <>
                      <span className="type-caption text-slate-500 block pt-1">Tujuan</span>
                      <p className="font-medium text-slate-800 leading-relaxed">
                        {booking.dropoffAddress}
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Tombol Aksi Kwitansi */}
            <div className="pt-1 flex flex-col sm:flex-row items-center gap-2.5 print:hidden">
              <button
                type="button"
                onClick={handlePrintReceipt}
                className="w-full sm:w-auto px-5 py-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 type-btn-sm flex items-center justify-center gap-2 transition-colors cursor-pointer min-h-[46px]"
              >
                <Printer className="w-4 h-4 text-brand-teal" />
                <span>Cetak / Simpan PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onPaymentSuccess(booking.bookingNumber);
                  onClose();
                }}
                className="w-full sm:flex-1 py-3.5 px-5 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white type-btn flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xs min-h-[46px]"
              >
                <CheckCircle2 className="w-4 h-4 text-brand-lime" />
                <span>Lihat Detail Driver &amp; Selesai</span>
              </button>
            </div>
          </div>
        ) : (
          /* ================================================================== */
          /* STATE 1 & 3: KONFIRMASI BOOKING (PENDING / FAILED / EXPIRED)       */
          /* ================================================================== */
          <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto flex-1">
            {/* Banner jika kembali dari ArtoPay namun webhook belum tiba */}
            {returnedFromGateway && booking.paymentStatus === 'pending' && (
              <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 type-body-sm flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-display font-bold">Menunggu Konfirmasi Otomatis ArtoPay</p>
                  <p className="text-xs leading-relaxed">
                    Jika Anda baru saja menyelesaikan pembayaran, sistem sedang menunggu notifikasi webhook resmi dari ArtoPay. Halaman ini akan otomatis memperbarui status menjadi <strong>LUNAS</strong> begitu terverifikasi.
                  </p>
                </div>
              </div>
            )}

            {/* Status Banner */}
            {isFailed ? (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1.5">
                <div className="flex items-center gap-2 font-display font-bold text-sm">
                  <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>Pembayaran Gagal</span>
                </div>
                <p className="type-body-sm text-rose-800">
                  Transaksi sebelumnya tidak berhasil diproses oleh ArtoPay. Anda dapat membuat link pembayaran baru untuk nomor booking ini tanpa perlu mengisi formulir ulang.
                </p>
              </div>
            ) : isExpired ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1.5">
                <div className="flex items-center gap-2 font-display font-bold text-sm">
                  <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Batas Waktu Pembayaran Kedaluwarsa</span>
                </div>
                <p className="type-body-sm text-amber-900/90">
                  Sesi pembayaran untuk pesanan ini telah habis dan kunci armada sementara dilepas. Selama unit masih tersedia, Anda dapat membuat link pembayaran baru.
                </p>
              </div>
            ) : isCancelled ? (
              <div className="p-4 rounded-xl bg-slate-100 border border-slate-300 text-slate-800 space-y-1">
                <div className="flex items-center gap-2 font-display font-bold text-sm">
                  <XCircle className="w-4 h-4 text-slate-600 shrink-0" />
                  <span>Pesanan Dibatalkan</span>
                </div>
                <p className="type-body-sm text-slate-600">
                  Pesanan ini telah dibatalkan. Silakan buat pemesanan baru apabila masih memerlukan layanan.
                </p>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 type-body-sm">
                <div className="flex items-center gap-2 text-amber-900 font-medium">
                  <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Status: <strong>Menunggu Pembayaran</strong></span>
                </div>
                <div className="font-display font-bold text-sm sm:text-base text-amber-800 bg-amber-100/90 px-2.5 py-0.5 rounded num-tabular">
                  {formatTimer(timeLeft)}
                </div>
              </div>
            )}

            {/* Ringkasan Konfirmasi Booking (BUKAN Kwitansi Lunas) */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                <span className="type-caption uppercase tracking-wider text-slate-500">
                  Konfirmasi Booking
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-xs sm:text-sm font-bold text-brand-primary num-tabular bg-white px-2.5 py-0.5 rounded border border-slate-200">
                    {booking.bookingNumber}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy('ref', booking.bookingNumber)}
                    className="px-2 py-1 rounded bg-brand-mint hover:bg-brand-teal hover:text-white font-display text-xs font-bold text-brand-teal transition-colors cursor-pointer flex items-center gap-1"
                  >
                    {copiedKey === 'ref' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'ref' ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 type-body-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Layanan</span>
                  <span className="font-semibold text-slate-900 text-right">
                    {booking.serviceType === 'taxi'
                      ? `Taksi Listrik (${booking.distanceKm || '-'} km)`
                      : `Rental ${booking.vehicleModel} · ${booking.durationHours} Jam`}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Wilayah &amp; Jadwal</span>
                  <span className="font-medium text-slate-900 num-tabular text-right">
                    {booking.city} · {booking.bookingDate} ({booking.bookingTime} WIB)
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Pemesan</span>
                  <span className="font-medium text-slate-900 num-tabular text-right">
                    {booking.customerName} ({booking.customerPhone})
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Penjemputan</span>
                  <span className="font-medium text-slate-800 text-right line-clamp-2">
                    {booking.pickupAddress}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <span className="type-caption text-slate-500 block">Total Tagihan Resmi</span>
                  <span className="font-display text-2xl sm:text-[28px] font-extrabold text-brand-primary num-tabular tracking-tight leading-none">
                    Rp{booking.totalAmount.toLocaleString('id-ID')}
                  </span>
                </div>
                <span className="type-caption text-brand-teal font-semibold bg-brand-mint px-2.5 py-1 rounded">
                  Tanpa Kode Unik · Verifikasi Otomatis
                </span>
              </div>
            </div>

            {/* Info Metode Pembayaran ArtoPay */}
            <div className="p-4 rounded-xl bg-brand-mint/40 border border-brand-teal/20 space-y-2">
              <div className="flex items-center gap-2 font-display text-sm font-bold text-brand-primary">
                <CreditCard className="w-4 h-4 text-brand-teal shrink-0" />
                <span>Checkout Aman melalui ArtoPay Payment Link</span>
              </div>
              <p className="type-body-sm text-slate-600 leading-relaxed">
                Anda akan diarahkan ke halaman pembayaran resmi ArtoPay yang mendukung QRIS, Virtual Account, E-Wallet, dan Kartu. Kwitansi resmi (E-Receipt) otomatis diterbitkan segera setelah pembayaran terkonfirmasi.
              </p>
            </div>

            {/* Verifikasi kepemilikan (jika dibuka dari perangkat/sesi baru) */}
            {needsPhoneVerify && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <label className="type-label text-brand-primary flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-brand-teal" />
                  <span>Konfirmasi Nomor WhatsApp Pemesan</span>
                </label>
                <input
                  type="tel"
                  value={verifyPhoneInput}
                  onChange={(e) => setVerifyPhoneInput(e.target.value)}
                  placeholder="Masukkan nomor WA saat booking (contoh: 081234567890)"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white type-input text-slate-900 num-tabular focus:outline-none focus:border-brand-teal"
                />
              </div>
            )}

            {/* Pesan Error Aksi */}
            {actionError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 type-body-sm flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{actionError}</span>
              </div>
            )}

            {/* Pemberitahuan khusus iframe & tautan langsung jika Payment Link sudah siap */}
            {readyPaymentUrl && booking.paymentStatus === 'pending' && !isExpired && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-xs">
                <p className="text-emerald-900 font-medium leading-relaxed">
                  {iframeNotice ||
                    'Link pembayaran ArtoPay siap dibuka. Jika pengalihan otomatis tidak berjalan, klik tautan langsung di bawah:'}
                </p>
                <a
                  href={readyPaymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-display font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-2xs"
                >
                  <span>Lanjutkan ke Halaman ArtoPay</span>
                  <ExternalLink className="w-3.5 h-3.5 text-brand-lime" />
                </a>
              </div>
            )}

            {/* Tombol Aksi Utama */}
            <div className="pt-1 space-y-2.5">
              {!isCancelled && (!isExpired && !isFailed) && (
                <button
                  type="button"
                  onClick={() => handlePayNow(false)}
                  disabled={isCreatingLink || isRedirecting}
                  className="w-full py-4 px-4 type-btn text-white bg-brand-teal hover:bg-brand-teal-hover rounded-xl shadow-xs hover:shadow-sm cursor-pointer transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed min-h-[48px]"
                >
                  {isCreatingLink || isRedirecting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-brand-lime" />
                      <span>
                        {isRedirecting
                          ? 'Mengalihkan ke Halaman ArtoPay...'
                          : 'Menyiapkan Halaman ArtoPay...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4 text-brand-lime" />
                      <span>Bayar Sekarang</span>
                      <ExternalLink className="w-4 h-4 text-brand-lime" />
                    </>
                  )}
                </button>
              )}

              {(isExpired || isFailed) && booking.canRegenerateLink && (
                <button
                  type="button"
                  onClick={() => handlePayNow(true)}
                  disabled={isCreatingLink || isRedirecting}
                  className="w-full py-4 px-4 type-btn text-white bg-brand-teal hover:bg-brand-teal-hover rounded-xl shadow-xs hover:shadow-sm cursor-pointer transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed min-h-[48px]"
                >
                  {isCreatingLink || isRedirecting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-brand-lime" />
                      <span>
                        {isRedirecting
                          ? 'Mengalihkan ke Halaman ArtoPay...'
                          : 'Membuat Link Pembayaran Baru...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4 text-brand-lime" />
                      <span>Buat Link Pembayaran Baru</span>
                    </>
                  )}
                </button>
              )}

              {!isCancelled && (
                <button
                  type="button"
                  onClick={() => loadBookingDetails(true)}
                  disabled={isCheckingStatus}
                  className="w-full py-3 px-4 type-btn-sm text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer min-h-[44px]"
                >
                  <RefreshCw className={`w-4 h-4 text-brand-teal ${isCheckingStatus ? 'animate-spin' : ''}`} />
                  <span>{isCheckingStatus ? 'Memeriksa Status...' : 'Cek Status Pembayaran Terkini'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
