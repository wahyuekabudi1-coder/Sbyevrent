import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  Download,
  RefreshCw,
  ArrowLeft,
  ShieldCheck,
  Loader2,
  Copy,
  Check,
  ExternalLink,
  FileText,
  Car,
  Calendar,
  CreditCard,
  Search,
  Phone,
  Lock,
} from 'lucide-react';
import {
  api,
  ApiRequestError,
  getLastPaymentBooking,
  saveLastPaymentBooking,
} from '../lib/api';
import { PaymentDetails } from '../types';
import { validateArtoPayCheckoutUrl } from '../components/PaymentModal';

interface PaymentResultPageProps {
  routeMode: 'result' | 'success' | 'pending' | 'confirmation';
  initialBookingIdentifier?: string | null;
  onBackHome: () => void;
  onOpenTracker: (bookingNumber: string) => void;
  onOpenRental: () => void;
  onAutoReturnToConfirmation?: (bookingNumber: string) => void;
}

const POLL_INTERVAL_MS = 3000;
const MAX_POLL_DURATION_MS = 90000; // 90 seconds reasonable polling window
const AUTO_RETURN_SECONDS = 10;

function formatWibDateTime(isoString?: string | null): string {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
  return `${formatted} WIB`;
}

function formatRupiah(amount?: number | null): string {
  const num = Number(amount) || 0;
  return `Rp${Math.round(num).toLocaleString('id-ID')}`;
}

export const PaymentResultPage: React.FC<PaymentResultPageProps> = ({
  routeMode,
  initialBookingIdentifier,
  onBackHome,
  onOpenTracker,
  onOpenRental,
  onAutoReturnToConfirmation,
}) => {
  const resolveInitialIdentifier = (): string => {
    if (initialBookingIdentifier && initialBookingIdentifier.trim()) {
      return initialBookingIdentifier.trim().toUpperCase();
    }
    const params = new URLSearchParams(window.location.search);
    const fromQuery =
      params.get('booking') ||
      params.get('referenceCode') ||
      params.get('orderId') ||
      params.get('reference') ||
      params.get('id');
    if (fromQuery && fromQuery.trim()) {
      return fromQuery.trim().toUpperCase();
    }
    return getLastPaymentBooking();
  };

  const [activeIdentifier, setActiveIdentifier] = useState<string>(resolveInitialIdentifier);
  const [manualInput, setManualInput] = useState<string>(resolveInitialIdentifier);
  const [booking, setBooking] = useState<PaymentDetails | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(resolveInitialIdentifier()));
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Polling state for "Payment Verification in Progress"
  const [isPollingActive, setIsPollingActive] = useState<boolean>(false);
  const [pollTimedOut, setPollTimedOut] = useState<boolean>(false);
  const [pollElapsedSec, setPollElapsedSec] = useState<number>(0);
  const pollStartedAtRef = useRef<number | null>(null);

  // Invoice PDF download & ownership verification state
  const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfSuccessNotice, setPdfSuccessNotice] = useState<string | null>(null);
  const [showPhoneVerify, setShowPhoneVerify] = useState<boolean>(false);
  const [verifyPhoneInput, setVerifyPhoneInput] = useState<string>('');
  const [isVerifyingPhone, setIsVerifyingPhone] = useState<boolean>(false);

  // Retry checkout state for expired/failed payments
  const [isRetryingPayment, setIsRetryingPayment] = useState<boolean>(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [retryNeedsPhone, setRetryNeedsPhone] = useState<boolean>(false);
  const [retryPhoneInput, setRetryPhoneInput] = useState<string>('');
  const [fallbackCheckoutUrl, setFallbackCheckoutUrl] = useState<string | null>(null);

  // Copy feedback
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Verified 10-second auto-return countdown state (ONLY runs after backend confirms PAID)
  const [returnCountdownSec, setReturnCountdownSec] = useState<number>(AUTO_RETURN_SECONDS);
  const countdownEndsAtRef = useRef<number | null>(null);
  const hasAutoReturnedRef = useRef<string | null>(null);

  useEffect(() => {
    const normalized = (initialBookingIdentifier || '').trim().toUpperCase();
    if (normalized && normalized !== activeIdentifier) {
      setActiveIdentifier(normalized);
      setManualInput(normalized);
    }
  }, [initialBookingIdentifier, activeIdentifier]);

  const syncUrlBookingParam = useCallback((resolvedBookingNumber: string) => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('booking') !== resolvedBookingNumber) {
        url.searchParams.set('booking', resolvedBookingNumber);
        window.history.replaceState(null, '', `${url.pathname}?${url.searchParams.toString()}`);
      }
    } catch {
      // Ignore history restriction in strict iframe contexts
    }
  }, []);

  const fetchPaymentStatus = useCallback(
    async (identifier: string, options?: { silent?: boolean; runProviderSync?: boolean }) => {
      const cleanId = identifier.trim();
      if (!cleanId) return null;

      if (!options?.silent) {
        setLoading(true);
      } else {
        setIsRefreshing(true);
      }
      setError(null);

      try {
        // Reconcile transaction status directly with ArtoPay API & DB on backend
        if (options?.runProviderSync) {
          await api.getPaymentStatus(cleanId).catch(() => null);
        }

        const details = await api.getPaymentDetails(cleanId);
        setBooking(details);
        saveLastPaymentBooking(details.bookingNumber);
        syncUrlBookingParam(details.bookingNumber);

        // If backend confirms PAID, stop polling immediately
        if (details.paymentStatus === 'paid' && details.isVerifiedPaid) {
          setIsPollingActive(false);
          setPollTimedOut(false);
          if (details.hasInvoiceAccess) {
            setShowPhoneVerify(false);
          }
        } else if (details.paymentStatus !== 'pending' || details.isExpired) {
          setIsPollingActive(false);
        }

        return details;
      } catch (err: any) {
        if (!options?.silent) {
          setBooking(null);
          setError(err?.message || 'Data pesanan tidak ditemukan. Periksa kembali nomor booking Anda.');
        }
        return null;
      } finally {
        if (!options?.silent) {
          setLoading(false);
        } else {
          setIsRefreshing(false);
        }
      }
    },
    [syncUrlBookingParam]
  );

  // Initial load whenever activeIdentifier changes
  useEffect(() => {
    if (!activeIdentifier) {
      setLoading(false);
      return;
    }
    setPdfError(null);
    setPdfSuccessNotice(null);
    setRetryError(null);
    setFallbackCheckoutUrl(null);
    setPollTimedOut(false);
    setPollElapsedSec(0);
    pollStartedAtRef.current = Date.now();

    fetchPaymentStatus(activeIdentifier, { silent: false, runProviderSync: true }).then((details) => {
      if (details && details.paymentStatus === 'pending' && !details.isExpired) {
        setIsPollingActive(true);
      } else {
        setIsPollingActive(false);
      }
    });
  }, [activeIdentifier, fetchPaymentStatus]);

  // Bounded periodic polling while payment is still pending (waiting for ArtoPay webhook)
  useEffect(() => {
    if (!isPollingActive || !activeIdentifier) return;
    if (booking && (booking.paymentStatus !== 'pending' || booking.isExpired)) {
      setIsPollingActive(false);
      return;
    }

    if (!pollStartedAtRef.current) {
      pollStartedAtRef.current = Date.now();
    }

    const tickTimer = window.setInterval(() => {
      const started = pollStartedAtRef.current || Date.now();
      const elapsed = Date.now() - started;
      setPollElapsedSec(Math.min(Math.floor(elapsed / 1000), Math.floor(MAX_POLL_DURATION_MS / 1000)));
      if (elapsed >= MAX_POLL_DURATION_MS) {
        setIsPollingActive(false);
        setPollTimedOut(true);
      }
    }, 1000);

    const pollTimer = window.setInterval(() => {
      const started = pollStartedAtRef.current || Date.now();
      if (Date.now() - started >= MAX_POLL_DURATION_MS) {
        setIsPollingActive(false);
        setPollTimedOut(true);
        return;
      }
      void fetchPaymentStatus(activeIdentifier, { silent: true, runProviderSync: true });
    }, POLL_INTERVAL_MS);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void fetchPaymentStatus(activeIdentifier, { silent: true, runProviderSync: true });
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.clearInterval(tickTimer);
      window.clearInterval(pollTimer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [isPollingActive, activeIdentifier, booking, fetchPaymentStatus]);

  // Trigger clean navigation to /booking/confirmation (desktop + mobile + iframe safe)
  const triggerReturnToConfirmation = useCallback(
    (bookingNumber: string) => {
      const clean = bookingNumber.trim().toUpperCase();
      if (!clean || hasAutoReturnedRef.current === clean) return;
      hasAutoReturnedRef.current = clean;
      saveLastPaymentBooking(clean);

      if (onAutoReturnToConfirmation) {
        onAutoReturnToConfirmation(clean);
      } else {
        window.location.replace(`/booking/confirmation?booking=${encodeURIComponent(clean)}`);
      }
    },
    [onAutoReturnToConfirmation]
  );

  // 10-second countdown ONLY when backend has verified PAID AND we are on a post-payment return route
  const shouldRunAutoReturnCountdown = Boolean(
    routeMode !== 'confirmation' &&
      !loading &&
      booking &&
      booking.paymentStatus === 'paid' &&
      booking.isVerifiedPaid
  );

  useEffect(() => {
    if (!shouldRunAutoReturnCountdown || !booking) {
      countdownEndsAtRef.current = null;
      setReturnCountdownSec(AUTO_RETURN_SECONDS);
      return;
    }

    const verifiedBookingNumber = booking.bookingNumber;
    if (hasAutoReturnedRef.current === verifiedBookingNumber) {
      return;
    }

    // Drift-safe target end time so mobile browser backgrounding never freezes the redirect
    countdownEndsAtRef.current = Date.now() + AUTO_RETURN_SECONDS * 1000;
    setReturnCountdownSec(AUTO_RETURN_SECONDS);

    const checkRemaining = () => {
      if (!countdownEndsAtRef.current) return;
      const msLeft = countdownEndsAtRef.current - Date.now();
      const secsLeft = Math.max(0, Math.ceil(msLeft / 1000));
      setReturnCountdownSec(secsLeft);
      if (msLeft <= 0) {
        triggerReturnToConfirmation(verifiedBookingNumber);
      }
    };

    const timer = window.setInterval(checkRemaining, 250);
    const handleVisibilityResume = () => {
      if (document.visibilityState === 'visible') {
        checkRemaining();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityResume);
    window.addEventListener('focus', handleVisibilityResume);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityResume);
      window.removeEventListener('focus', handleVisibilityResume);
    };
  }, [shouldRunAutoReturnCountdown, booking?.bookingNumber, triggerReturnToConfirmation]);

  const handleManualLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualInput.trim().toUpperCase();
    if (!cleaned) return;
    setActiveIdentifier(cleaned);
  };

  const handleManualRefresh = async () => {
    if (!activeIdentifier) return;
    setPollTimedOut(false);
    pollStartedAtRef.current = Date.now();
    setPollElapsedSec(0);
    const details = await fetchPaymentStatus(activeIdentifier, { silent: true, runProviderSync: true });
    if (details && details.paymentStatus === 'pending' && !details.isExpired) {
      setIsPollingActive(true);
    }
  };

  const handleDownloadInvoice = async (overrideToken?: string) => {
    if (!booking || !booking.isVerifiedPaid) return;
    setPdfError(null);
    setPdfSuccessNotice(null);
    setIsDownloadingPdf(true);

    try {
      const res = await api.downloadCustomerInvoicePdf(booking.bookingNumber, {
        overrideToken,
        mode: 'download',
      });
      setPdfSuccessNotice(`Invoice resmi ${res.invoiceNumber || booking.invoiceNumber || ''} berhasil diunduh.`);
      setShowPhoneVerify(false);
    } catch (err: any) {
      if (
        err instanceof ApiRequestError &&
        (err.status === 401 || err.code === 'INVOICE_ACCESS_REQUIRED')
      ) {
        setShowPhoneVerify(true);
        setPdfError(
          'Untuk keamanan dokumen, masukkan nomor WhatsApp yang digunakan saat pemesanan untuk mengunduh Invoice PDF.'
        );
      } else {
        setPdfError(err?.message || 'Gagal mengunduh Invoice PDF resmi.');
      }
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleVerifyPhoneAndDownload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking || !verifyPhoneInput.trim()) return;

    setIsVerifyingPhone(true);
    setPdfError(null);
    setPdfSuccessNotice(null);

    try {
      const verified = await api.verifyInvoiceAccess(booking.bookingNumber, verifyPhoneInput.trim());
      setBooking((prev) =>
        prev
          ? {
              ...prev,
              hasInvoiceAccess: true,
              invoiceNumber: verified.invoiceNumber,
              invoiceIssuedAt: verified.invoiceIssuedAt,
              invoiceAccessToken: verified.invoiceAccessToken,
            }
          : prev
      );
      setShowPhoneVerify(false);
      await handleDownloadInvoice(verified.invoiceAccessToken);
    } catch (err: any) {
      setPdfError(err?.message || 'Nomor WhatsApp tidak sesuai dengan data pemesan.');
    } finally {
      setIsVerifyingPhone(false);
    }
  };

  const handleRegenerateCheckout = async () => {
    if (!booking) return;
    setIsRetryingPayment(true);
    setRetryError(null);
    setFallbackCheckoutUrl(null);

    try {
      const link = await api.createArtoPayLink(booking.bookingNumber, {
        regenerate: true,
        customerPhone: retryPhoneInput.trim() || undefined,
      });

      const check = validateArtoPayCheckoutUrl(
        link.paymentUrl || link.checkoutUrl,
        link.paymentEnv || booking.paymentEnv
      );
      if (!check.valid) {
        throw new Error(check.userMessage);
      }

      saveLastPaymentBooking(booking.bookingNumber);
      setRetryNeedsPhone(false);
      setFallbackCheckoutUrl(check.url);

      let isEmbedded = false;
      try {
        isEmbedded = window.self !== window.top;
      } catch {
        isEmbedded = true;
      }

      if (isEmbedded) {
        try {
          if (window.top && window.top.location) {
            window.top.location.assign(check.url);
            return;
          }
        } catch {
          // Leave fallbackCheckoutUrl button visible
        }
      } else {
        window.location.assign(check.url);
      }
    } catch (err: any) {
      if (
        err instanceof ApiRequestError &&
        (err.status === 401 || err.status === 403 || err.code === 'BOOKING_OWNERSHIP_REQUIRED')
      ) {
        setRetryNeedsPhone(true);
      }
      setRetryError(err?.message || 'Gagal membuat link pembayaran baru.');
    } finally {
      setIsRetryingPayment(false);
    }
  };

  const handleCopy = (key: string, text: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedField(key);
    window.setTimeout(() => setCopiedField(null), 2000);
  };

  const isVerifiedPaid = Boolean(booking && booking.paymentStatus === 'paid' && booking.isVerifiedPaid);
  const isExpired = Boolean(
    booking &&
      (booking.paymentStatus === 'expired' ||
        (booking.paymentStatus === 'pending' && booking.isExpired))
  );
  const isFailed = Boolean(booking && booking.paymentStatus === 'failed');
  const isCancelled = Boolean(booking && booking.paymentStatus === 'cancelled');
  const isPendingVerification = Boolean(
    booking && !isVerifiedPaid && !isFailed && !isExpired && !isCancelled
  );

  const safePendingPaymentUrl =
    booking?.paymentUrl &&
    validateArtoPayCheckoutUrl(booking.paymentUrl, booking.paymentEnv).valid
      ? booking.paymentUrl
      : null;

  const maxPollSec = Math.floor(MAX_POLL_DURATION_MS / 1000);
  const pollProgressPct = Math.min(100, Math.round((pollElapsedSec / maxPollSec) * 100));

  return (
    <section className="py-10 sm:py-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Top Back Navigation */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-brand-primary transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Beranda</span>
          </button>

          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-teal bg-brand-mint px-3 py-1 rounded-full border border-brand-teal/20">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Verifikasi Resmi ArtoPay</span>
          </span>
        </div>

        {/* State 0: No Booking Number Resolved Yet -> Safe Lookup Form */}
        {!activeIdentifier && !loading && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-10 space-y-6">
            <div className="text-center space-y-2 max-w-lg mx-auto">
              <div className="w-14 h-14 rounded-2xl bg-brand-mint text-brand-teal flex items-center justify-center mx-auto border border-brand-teal/20">
                <Search className="w-7 h-7" />
              </div>
              <h1 className="font-display text-2xl font-extrabold text-brand-primary tracking-tight">
                Cek Hasil Pembayaran Anda
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Masukkan nomor booking Surabaya EV Rent Anda untuk memverifikasi status pembayaran langsung dari server kami dan mengunduh Invoice PDF resmi.
              </p>
            </div>

            <form onSubmit={handleManualLookup} className="max-w-md mx-auto space-y-3">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                Nomor Booking / Referensi Pembayaran
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="Contoh: SJT-20261201-1234"
                  required
                  className="flex-1 h-12 px-4 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-sm font-display font-bold text-slate-900 uppercase num-tabular focus:outline-none focus:border-brand-teal"
                />
                <button
                  type="submit"
                  className="h-12 px-6 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-display font-bold text-sm transition-colors cursor-pointer shrink-0"
                >
                  Cek Status
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-10 sm:p-16 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-brand-mint text-brand-teal flex items-center justify-center mx-auto">
              <Loader2 className="w-7 h-7 animate-spin" />
            </div>
            <div className="space-y-1">
              <h1 className="font-display text-xl font-bold text-brand-primary">
                Memverifikasi Status Pembayaran...
              </h1>
              <p className="text-sm text-slate-500">
                Mengambil status transaksi aktual dari server Surabaya EV Rent ({activeIdentifier}).
              </p>
            </div>
          </div>
        )}

        {/* Error / Booking Not Found State */}
        {!loading && error && !booking && (
          <div className="bg-white rounded-3xl border border-rose-200 shadow-sm p-6 sm:p-10 space-y-6">
            <div className="text-center space-y-3 max-w-lg mx-auto">
              <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-200">
                <AlertCircle className="w-7 h-7" />
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900">
                Data Pembayaran Tidak Ditemukan
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">{error}</p>
            </div>

            <form onSubmit={handleManualLookup} className="max-w-md mx-auto flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="Masukkan Nomor Booking (SJT-...)"
                className="flex-1 h-11 px-4 rounded-xl border border-slate-300 text-sm font-display font-bold text-slate-900 uppercase num-tabular focus:outline-none focus:border-brand-teal"
              />
              <button
                type="submit"
                className="h-11 px-5 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-display font-bold text-sm cursor-pointer"
              >
                Cari Ulang
              </button>
            </form>
          </div>
        )}

        {/* ===================================================================== */}
        {/* STATE 1: PAYMENT SUCCESSFUL / BOOKING CONFIRMATION (BACKEND PAID ONLY) */}
        {/* ===================================================================== */}
        {!loading && booking && isVerifiedPaid && (
          <div className="bg-white rounded-3xl border border-emerald-200 shadow-sm overflow-hidden">
            {/* Verified Emerald Hero Banner */}
            <div className="bg-gradient-to-br from-brand-primary via-slate-900 to-emerald-950 text-white px-6 py-8 sm:px-10 sm:py-10 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-brand-lime flex items-center justify-center mx-auto shadow-sm">
                <CheckCircle2 className="w-9 h-9 text-brand-lime" />
              </div>

              <div className="space-y-2">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-brand-lime font-display text-xs font-extrabold tracking-wider uppercase">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>STATUS: PAID · TERVERIFIKASI</span>
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  {routeMode === 'confirmation'
                    ? 'Konfirmasi Booking Surabaya EV Rent'
                    : 'Pembayaran Berhasil!'}
                </h1>
                <p className="text-sm sm:text-base text-slate-100 max-w-xl mx-auto leading-relaxed font-medium">
                  {routeMode === 'confirmation' ? (
                    <>
                      Terima kasih, <strong className="text-white">{booking.customerName}</strong>. Pesanan Anda telah terverifikasi lunas dan tersimpan di sistem Surabaya EV Rent.
                    </>
                  ) : (
                    <>Pembayaran Berhasil! Terima kasih telah melakukan pembayaran.</>
                  )}
                </p>
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              {/* 10-Second Auto-Redirect Countdown Banner (ONLY on post-payment confirmation screen) */}
              {shouldRunAutoReturnCountdown && (
                <div
                  role="status"
                  aria-live="polite"
                  className="p-4 sm:p-5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <Clock className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-display text-sm sm:text-base font-extrabold text-emerald-950">
                          Kembali otomatis ke website dalam{' '}
                          <span className="inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-lg bg-emerald-700 text-white num-tabular">
                            {returnCountdownSec}
                          </span>{' '}
                          detik
                        </p>
                        <p className="text-xs text-emerald-800 leading-relaxed">
                          Anda akan otomatis diarahkan ke halaman konfirmasi booking Surabaya EV Rent untuk melihat status pesanan terbaru dan mengunduh invoice resmi.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => triggerReturnToConfirmation(booking.bookingNumber)}
                      className="h-10 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-display font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                    >
                      <span>Kembali Sekarang</span>
                    </button>
                  </div>

                  <div className="w-full h-2 rounded-full bg-emerald-200/80 overflow-hidden">
                    <div
                      className="h-full bg-brand-emerald transition-all duration-300"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(0, ((AUTO_RETURN_SECONDS - returnCountdownSec) / AUTO_RETURN_SECONDS) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}
              {/* Primary Highlight Strip: Total Paid + Invoice Number */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-1">
                  <span className="text-xs font-semibold text-emerald-800 uppercase tracking-wider block">
                    Total Pembayaran Terverifikasi
                  </span>
                  <div className="font-display text-2xl sm:text-3xl font-extrabold text-brand-primary num-tabular">
                    {formatRupiah(booking.totalAmount)}
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Lunas · PAID via {booking.paymentMethod || 'ArtoPay'}</span>
                  </span>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      Nomor Booking
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('booking', booking.bookingNumber)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-brand-teal hover:text-brand-primary cursor-pointer"
                    >
                      {copiedField === 'booking' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedField === 'booking' ? 'Tersalin' : 'Salin'}</span>
                    </button>
                  </div>
                  <div className="font-display text-lg font-extrabold text-brand-primary num-tabular">
                    {booking.bookingNumber}
                  </div>
                  {booking.invoiceNumber && (
                    <div className="text-xs text-slate-600 num-tabular">
                      No. Invoice:{' '}
                      <strong className="font-mono text-slate-900">{booking.invoiceNumber}</strong>
                    </div>
                  )}
                </div>
              </div>

              {/* Detail Grid: Payment Info + Vehicle & Rental Info */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Payment Verification Details */}
                <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-sm">
                  <h2 className="font-display text-xs font-extrabold uppercase tracking-wider text-brand-teal flex items-center gap-1.5 pb-2 border-b border-slate-200">
                    <CreditCard className="w-4 h-4" />
                    <span>Rincian Pembayaran</span>
                  </h2>

                  <div className="space-y-2.5 text-xs sm:text-sm">
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Status Pembayaran</span>
                      <span className="font-display font-extrabold text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-md border border-emerald-200 text-xs">
                        PAID
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Nama Customer</span>
                      <span className="font-semibold text-slate-900 text-right">
                        {booking.customerName}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Metode Pembayaran</span>
                      <span className="font-semibold text-slate-900 text-right">
                        {booking.paymentMethod || 'ArtoPay Digital Payment'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Tanggal &amp; Waktu Bayar</span>
                      <span className="font-medium text-slate-900 num-tabular text-right">
                        {formatWibDateTime(booking.paymentPaidAt || booking.paidAt)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Referensi Transaksi</span>
                      <span className="font-mono text-xs font-semibold text-slate-800 text-right break-all">
                        {booking.providerTransactionId || booking.paymentReference}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Vehicle & Rental / Travel Details */}
                <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-sm">
                  <h2 className="font-display text-xs font-extrabold uppercase tracking-wider text-brand-teal flex items-center gap-1.5 pb-2 border-b border-slate-200">
                    <Car className="w-4 h-4" />
                    <span>
                      {booking.serviceType === 'travel'
                        ? 'Rute & Detail Travel'
                        : 'Kendaraan & Masa Rental'}
                    </span>
                  </h2>

                  <div className="space-y-2.5 text-xs sm:text-sm">
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Layanan</span>
                      <span className="font-semibold text-slate-900 text-right">
                        {booking.serviceType === 'travel'
                          ? `Travel (${booking.travelDetails?.tripType === 'round_trip' ? 'Pulang-Pergi / PP' : 'Sekali Jalan'})`
                          : booking.serviceType === 'taxi'
                          ? 'Taksi Mobil Listrik'
                          : 'Rental Mobil Listrik + Driver'}
                      </span>
                    </div>
                    {booking.serviceType === 'travel' && booking.travelDetails ? (
                      <>
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-500">Tujuan</span>
                          <span className="font-semibold text-slate-900 text-right">
                            {booking.travelDetails.cityName}
                            {booking.travelDetails.provinceName ? `, ${booking.travelDetails.provinceName}` : ''}
                          </span>
                        </div>
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-500">Penumpang &amp; Jarak</span>
                          <span className="font-semibold text-slate-900 num-tabular text-right">
                            {booking.travelDetails.passengerCount} Penumpang · {booking.travelDetails.totalDistanceKm.toFixed(1)} km ({booking.travelDetails.totalDurationMin} mnt)
                          </span>
                        </div>
                        {booking.travelDetails.tripType === 'round_trip' && booking.travelDetails.returnDate && (
                          <div className="flex justify-between gap-3">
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
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-500">Kendaraan</span>
                          <span className="font-semibold text-slate-900 text-right">
                            {booking.vehicleModel}
                            {booking.plateNumber ? ` (${booking.plateNumber})` : ''}
                          </span>
                        </div>
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-500">Masa / Durasi</span>
                          <span className="font-semibold text-slate-900 num-tabular text-right">
                            {booking.serviceType === 'taxi'
                              ? `Estimasi ${booking.distanceKm || '-'} km`
                              : `Paket ${booking.durationHours || '-'} Jam${
                                  booking.kmLimit ? ` (Batas ${booking.kmLimit} km)` : ''
                                }`}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">
                        {booking.serviceType === 'travel' ? 'Jadwal Berangkat' : 'Jadwal Jemput'}
                      </span>
                      <span className="font-medium text-slate-900 num-tabular text-right inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-brand-teal shrink-0" />
                        <span>
                          {booking.bookingDate} · {booking.bookingTime} WIB
                        </span>
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 shrink-0">
                        {booking.serviceType === 'travel' ? 'Titik Keberangkatan' : 'Kota & Penjemputan'}
                      </span>
                      <span className="font-medium text-slate-800 text-right line-clamp-2">
                        {booking.serviceType === 'travel'
                          ? booking.pickupAddress
                          : `${booking.city} — ${booking.pickupAddress}`}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Invoice PDF Security Verification Prompt (if opened on another device without session token) */}
              {showPhoneVerify && (
                <form
                  onSubmit={handleVerifyPhoneAndDownload}
                  className="p-4 sm:p-5 rounded-2xl bg-brand-mint/50 border border-brand-teal/30 space-y-3"
                >
                  <div className="flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-brand-teal shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-display text-sm font-bold text-brand-primary">
                        Verifikasi Pemilik Pesanan untuk Mengunduh Invoice PDF
                      </p>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Invoice hanya dapat diunduh oleh pemilik pesanan ini. Masukkan nomor WhatsApp yang Anda daftarkan saat pemesanan.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="relative flex-1">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        value={verifyPhoneInput}
                        onChange={(e) => setVerifyPhoneInput(e.target.value)}
                        placeholder="Contoh: 081234567890"
                        className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 num-tabular focus:outline-none focus:border-brand-teal"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isVerifyingPhone}
                      className="h-11 px-5 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-display font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {isVerifyingPhone ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4 text-brand-lime" />
                      )}
                      <span>Verifikasi &amp; Unduh PDF</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Feedback Alerts for PDF Download */}
              {pdfError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{pdfError}</span>
                </div>
              )}

              {pdfSuccessNotice && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm flex items-start gap-2">
                  <FileText className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{pdfSuccessNotice}</span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleDownloadInvoice()}
                  disabled={isDownloadingPdf}
                  className="flex-1 py-3.5 px-5 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-display font-bold text-sm shadow-xs transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 min-h-[48px]"
                >
                  {isDownloadingPdf ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-brand-lime" />
                      <span>Menyiapkan Invoice PDF...</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4 text-brand-lime" />
                      <span>DOWNLOAD INVOICE PDF</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onOpenTracker(booking.bookingNumber)}
                  className="py-3.5 px-5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-brand-primary font-display font-bold text-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer min-h-[48px]"
                >
                  <Car className="w-4 h-4 text-brand-teal" />
                  <span>Detail Driver &amp; Pelacakan</span>
                </button>
              </div>

              <div className="pt-2 border-t border-slate-100 text-center">
                <p className="text-xs text-slate-500">
                  Invoice resmi diterbitkan langsung oleh server <strong>Surabaya EV Rent (PT Sawah Jaya Trans)</strong> berdasarkan transaksi ArtoPay yang terverifikasi.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* STATE 2: PAYMENT VERIFICATION IN PROGRESS / PENDING                   */}
        {/* (Shown even on /payment/success if webhook has NOT arrived yet!)      */}
        {/* ===================================================================== */}
        {!loading && booking && isPendingVerification && (
          <div className="bg-white rounded-3xl border border-sky-200 shadow-sm overflow-hidden">
            <div className="bg-gradient-to-br from-slate-900 via-brand-primary to-slate-900 text-white px-6 py-8 sm:px-10 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-sky-500/20 border border-sky-400/40 text-sky-300 flex items-center justify-center mx-auto">
                {isPollingActive || isRefreshing ? (
                  <Loader2 className="w-8 h-8 animate-spin text-brand-lime" />
                ) : (
                  <Clock className="w-8 h-8 text-amber-300" />
                )}
              </div>

              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-300/40 text-amber-200 font-display text-xs font-bold uppercase tracking-wider">
                  <Clock className="w-3.5 h-3.5" />
                  <span>STATUS: PENDING</span>
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  {isPollingActive ? 'Payment Verification in Progress' : 'Payment Pending'}
                </h1>
                <p className="text-sm text-slate-200 max-w-xl mx-auto leading-relaxed">
                  {isPollingActive
                    ? 'Kami sedang memverifikasi status pembayaran Anda secara otomatis ke server ArtoPay. Halaman akan berpindah ke Payment Successful segera setelah status PAID dikonfirmasi.'
                    : 'Pembayaran Anda masih berstatus PENDING dan menunggu konfirmasi dari ArtoPay. Jika Anda sudah membayar, tekan tombol periksa status kembali di bawah.'}
                </p>
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              {/* Auto-Polling Progress Bar */}
              {isPollingActive ? (
                <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-sky-950">
                    <span className="inline-flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 text-sky-600 animate-spin" />
                      <span>Memeriksa status pembayaran otomatis setiap 3 detik...</span>
                    </span>
                    <span className="font-mono text-xs text-sky-700 num-tabular">
                      {pollElapsedSec}s / {maxPollSec}s
                    </span>
                  </div>
                  <div className="w-full h-2 bg-sky-200/80 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand-teal transition-all duration-700"
                      style={{ width: `${Math.max(8, pollProgressPct)}%` }}
                    />
                  </div>
                  <p className="text-xs text-sky-800 leading-relaxed">
                    Jangan khawatir, Anda tetap dapat memuat ulang halaman ini kapan saja. Invoice PDF otomatis tersedia segera setelah status berubah menjadi <strong>PAID</strong>.
                  </p>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
                  <div className="flex items-start gap-2.5 text-amber-950">
                    <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1 text-xs sm:text-sm">
                      <p className="font-display font-bold">
                        {pollTimedOut
                          ? 'Konfirmasi ArtoPay Belum Diterima dalam 90 Detik'
                          : 'Menunggu Penyelesaian Pembayaran di ArtoPay'}
                      </p>
                      <p className="text-amber-900/90 leading-relaxed">
                        Jika Anda sudah menyelesaikan pembayaran melalui bank/QRIS, tekan <strong>Periksa Status Kembali</strong> beberapa saat lagi. Jika pembayaran belum dilakukan, silakan lanjutkan ke halaman pembayaran ArtoPay di bawah.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Booking Summary Card */}
              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-sm">
                <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Ringkasan Pesanan
                  </span>
                  <span className="font-display font-extrabold text-brand-primary num-tabular">
                    {booking.bookingNumber}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Pemesan</span>
                  <span className="font-semibold text-slate-900 text-right">{booking.customerName}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Kendaraan &amp; Layanan</span>
                  <span className="font-semibold text-slate-900 text-right">
                    {booking.serviceType === 'travel' && booking.travelDetails
                      ? `Travel ${booking.travelDetails.tripType === 'round_trip' ? 'PP' : 'Sekali Jalan'} · ${booking.travelDetails.cityName}${booking.travelDetails.provinceName ? `, ${booking.travelDetails.provinceName}` : ''}`
                      : booking.serviceType === 'taxi'
                      ? `Taksi Listrik (${booking.distanceKm || '-'} km)`
                      : `${booking.vehicleModel} · Paket ${booking.durationHours} Jam`}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Jadwal</span>
                  <span className="font-medium text-slate-900 num-tabular text-right">
                    {booking.bookingDate} · {booking.bookingTime} WIB ({booking.city})
                  </span>
                </div>
                <div className="flex justify-between items-baseline pt-2 border-t border-slate-200">
                  <span className="font-semibold text-slate-700">Total Tagihan</span>
                  <span className="font-display text-xl font-extrabold text-brand-primary num-tabular">
                    {formatRupiah(booking.totalAmount)}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  disabled={isRefreshing}
                  className="flex-1 py-3.5 px-5 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-display font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 min-h-[48px]"
                >
                  <RefreshCw className={`w-4 h-4 text-brand-lime ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>{isRefreshing ? 'Memeriksa...' : 'Periksa Status Kembali'}</span>
                </button>

                {safePendingPaymentUrl && (
                  <a
                    href={safePendingPaymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => saveLastPaymentBooking(booking.bookingNumber)}
                    className="py-3.5 px-5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-brand-primary font-display font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors min-h-[48px]"
                  >
                    <span>Lanjutkan Bayar di ArtoPay</span>
                    <ExternalLink className="w-4 h-4 text-brand-teal" />
                  </a>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================== */}
        {/* STATE 3: FAILED / EXPIRED / CANCELLED                                 */}
        {/* ===================================================================== */}
        {!loading && booking && (isFailed || isExpired || isCancelled) && (
          <div className="bg-white rounded-3xl border border-rose-200 shadow-sm overflow-hidden">
            <div className="bg-gradient-to-br from-slate-900 via-rose-950 to-slate-900 text-white px-6 py-8 sm:px-10 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-rose-300 flex items-center justify-center mx-auto">
                {isExpired ? <Clock className="w-8 h-8 text-amber-300" /> : <XCircle className="w-8 h-8 text-rose-300" />}
              </div>

              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-200 font-display text-xs font-bold uppercase tracking-wider">
                  <span>
                    STATUS: {isFailed ? 'FAILED' : isExpired ? 'EXPIRED' : 'CANCELLED'}
                  </span>
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  {isFailed
                    ? 'Payment Failed'
                    : isExpired
                    ? 'Payment Expired'
                    : 'Payment Cancelled'}
                </h1>
                <p className="text-sm text-slate-200 max-w-xl mx-auto leading-relaxed">
                  {isFailed
                    ? 'Transaksi pembayaran Anda ditolak atau gagal diproses oleh ArtoPay. Tidak ada dana yang ditagihkan untuk pesanan ini.'
                    : isExpired
                    ? 'Sesi pembayaran untuk pesanan ini telah kedaluwarsa sehingga kunci armada dilepas sementara.'
                    : 'Pesanan ini telah dibatalkan. Silakan buat pemesanan baru apabila Anda masih membutuhkan armada mobil listrik.'}
                </p>
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-5">
              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-sm">
                <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Nomor Booking
                  </span>
                  <span className="font-display font-extrabold text-brand-primary num-tabular">
                    {booking.bookingNumber}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Pemesan</span>
                  <span className="font-semibold text-slate-900">{booking.customerName}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Kendaraan &amp; Jadwal</span>
                  <span className="font-medium text-slate-900 text-right num-tabular">
                    {booking.vehicleModel} · {booking.bookingDate} ({booking.bookingTime} WIB)
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Nominal Tagihan</span>
                  <span className="font-display font-bold text-slate-900 num-tabular">
                    {formatRupiah(booking.totalAmount)}
                  </span>
                </div>
              </div>

              {retryNeedsPhone && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <label className="text-xs font-bold text-brand-primary flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-brand-teal" />
                    <span>Konfirmasi Nomor WhatsApp Pemesan</span>
                  </label>
                  <input
                    type="tel"
                    value={retryPhoneInput}
                    onChange={(e) => setRetryPhoneInput(e.target.value)}
                    placeholder="Masukkan nomor WA saat booking (contoh: 081234567890)"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 num-tabular focus:outline-none focus:border-brand-teal"
                  />
                </div>
              )}

              {retryError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{retryError}</span>
                </div>
              )}

              {fallbackCheckoutUrl && (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-xs">
                  <p className="text-emerald-900 font-medium">
                    Link pembayaran ArtoPay baru sudah siap. Klik tombol di bawah untuk melanjutkan pembayaran:
                  </p>
                  <a
                    href={fallbackCheckoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-display font-bold text-sm inline-flex items-center justify-center gap-2"
                  >
                    <span>Lanjutkan ke Halaman ArtoPay</span>
                    <ExternalLink className="w-4 h-4 text-brand-lime" />
                  </a>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                {booking.canRegenerateLink && (
                  <button
                    type="button"
                    onClick={handleRegenerateCheckout}
                    disabled={isRetryingPayment}
                    className="flex-1 py-3.5 px-5 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-display font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 min-h-[48px]"
                  >
                    {isRetryingPayment ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-brand-lime" />
                        <span>Membuat Link Pembayaran Baru...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-4 h-4 text-brand-lime" />
                        <span>Buat Link Pembayaran Baru</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenRental}
                  className="py-3.5 px-5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-brand-primary font-display font-bold text-sm transition-colors cursor-pointer min-h-[48px]"
                >
                  Buat Pemesanan Baru
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
