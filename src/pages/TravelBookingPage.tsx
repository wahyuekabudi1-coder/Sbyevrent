import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  CreditCard,
  Info,
  Loader2,
  Lock,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Route,
  Search,
  ShieldCheck,
  User,
  Users,
  AlertCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  TravelBookingPrefill,
  TravelCityItem,
  TravelConfigResponse,
  TravelQuoteResult,
} from '../types';
import { TravelRouteMap } from '../components/TravelRouteMap';
import { Logo } from '../components/Logo';

interface TravelBookingPageProps {
  prefill?: TravelBookingPrefill;
  onBackHome: () => void;
  onOpenPaymentModal: (bookingNumber: string) => void;
  onOpenTracker: (bookingNumber: string) => void;
  onOpenRental: () => void;
}

function getTodayWibString(): string {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return now.toISOString().split('T')[0];
}

function formatRupiah(amount?: number | null): string {
  return `Rp${Math.round(Number(amount) || 0).toLocaleString('id-ID')}`;
}

function formatDuration(minutes?: number | null): string {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hrs = Math.floor(total / 60);
  const mins = total % 60;
  if (hrs <= 0) return `${mins} menit`;
  if (mins === 0) return `${hrs} jam`;
  return `${hrs} jam ${mins} menit`;
}

export const TravelBookingPage: React.FC<TravelBookingPageProps> = ({
  prefill,
  onBackHome,
  onOpenPaymentModal,
  onOpenTracker,
  onOpenRental,
}) => {
  const pendingPrefillCityIdRef = useRef<string | null>(prefill?.cityId || null);
  const [config, setConfig] = useState<TravelConfigResponse | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);

  // Cascading DB-driven 2-level location states (Province -> City/Kabupaten)
  const [provinceId, setProvinceId] = useState('');
  const [cities, setCities] = useState<TravelCityItem[]>([]);
  const [loadingCities, setLoadingCities] = useState(false);

  const [cityId, setCityId] = useState('');

  // Trip & Schedule states
  const [tripType, setTripType] = useState<'one_way' | 'round_trip'>('one_way');
  const [departureDate, setDepartureDate] = useState(getTodayWibString());
  const [departureTime, setDepartureTime] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [returnTime, setReturnTime] = useState('');
  const [passengerCount, setPassengerCount] = useState(1);
  const [passengerInput, setPassengerInput] = useState('1');
  const [passengerWarning, setPassengerWarning] = useState<string | null>(null);

  // Quote Result state (after clicking "Cek Rute & Tarif")
  const [quote, setQuote] = useState<TravelQuoteResult | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const quoteReqSeqRef = useRef(0);

  // Checkout / Customer Identity step (after clicking "Lanjutkan Pemesanan")
  const [showBookingForm, setShowBookingForm] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);

  // Load initial config from backend DB
  useEffect(() => {
    let active = true;
    setLoadingConfig(true);
    setConfigError(null);

    api
      .getTravelConfig()
      .then((data) => {
        if (!active) return;
        const initialMin = data.settings.minPassengers || 1;
        const initialMax = data.settings.maxPassengers || 4;
        setConfig(data);

        const prefillPax =
          prefill?.passengerCount &&
          prefill.passengerCount >= initialMin &&
          prefill.passengerCount <= initialMax
            ? prefill.passengerCount
            : initialMin;
        setPassengerCount(prefillPax);
        setPassengerInput(String(prefillPax));
        setPassengerWarning(null);

        if (prefill?.tripType === 'round_trip' && data.settings.allowRoundTrip) {
          setTripType('round_trip');
        } else if (prefill?.tripType === 'one_way' && data.settings.allowOneWay) {
          setTripType('one_way');
        } else if (!data.settings.allowOneWay && data.settings.allowRoundTrip) {
          setTripType('round_trip');
        } else {
          setTripType('one_way');
        }

        if (prefill?.provinceId && data.provinces.some((p) => p.id === prefill.provinceId)) {
          pendingPrefillCityIdRef.current = prefill.cityId || null;
          setProvinceId(prefill.provinceId);
        }

        if (data.schedules.length > 0) {
          setDepartureTime(data.schedules[0].departureTime);
        }
      })
      .catch((err: any) => {
        if (!active) return;
        setConfigError(err?.message || 'Gagal memuat layanan Travel dari server.');
      })
      .finally(() => {
        if (active) setLoadingConfig(false);
      });

    return () => {
      active = false;
    };
  }, [prefill?.provinceId, prefill?.cityId, prefill?.tripType, prefill?.passengerCount]);

  // Load approved active cities whenever province changes
  useEffect(() => {
    setCityId('');
    setCities([]);
    setQuote(null);
    setShowBookingForm(false);

    if (!provinceId) return;

    let active = true;
    setLoadingCities(true);
    api
      .getTravelCities(provinceId)
      .then((data) => {
        if (!active) return;
        setCities(data);
        if (pendingPrefillCityIdRef.current) {
          const targetCityId = pendingPrefillCityIdRef.current;
          pendingPrefillCityIdRef.current = null;
          if (data.some((c) => c.id === targetCityId)) {
            setCityId(targetCityId);
          }
        }
      })
      .catch(() => {
        if (!active) return;
        setCities([]);
      })
      .finally(() => {
        if (active) setLoadingCities(false);
      });

    return () => {
      active = false;
    };
  }, [provinceId]);

  // Clear stale quote when destination changes
  const invalidateQuote = () => {
    quoteReqSeqRef.current += 1;
    if (quote) {
      setQuote(null);
      setShowBookingForm(false);
    }
    setQuoteError(null);
    setBookingError(null);
  };

  const minPassengers = config?.settings.minPassengers ?? 1;
  const maxPassengers = config?.settings.maxPassengers ?? 4;

  // Refresh latest passenger limits from backend if admin updated settings while page was open
  const refreshTravelConfigLimits = async () => {
    try {
      const latest = await api.getTravelConfig();
      setConfig(latest);
    } catch {
      // Keep existing config if refresh fails silently
    }
  };

  // Reusable backend quote fetcher with sequence guard against stale responses
  const requestTravelQuote = async (params: {
    provinceId: string;
    cityId: string;
    tripType: 'one_way' | 'round_trip';
    departureDate: string;
    departureTime: string;
    returnDate?: string;
    returnTime?: string;
    passengerCount: number;
    preserveBookingForm?: boolean;
  }) => {
    const seq = ++quoteReqSeqRef.current;
    setQuoteError(null);
    setBookingError(null);
    setLoadingQuote(true);

    const isRoundTrip = params.tripType === 'round_trip';
    try {
      const result = await api.getTravelQuote({
        provinceId: params.provinceId,
        cityId: params.cityId,
        tripType: params.tripType,
        departureDate: params.departureDate,
        departureTime: params.departureTime,
        // Strictly omit return fields when one_way so zero PP data can ever leak
        ...(isRoundTrip && params.returnDate ? { returnDate: params.returnDate } : {}),
        ...(isRoundTrip && params.returnTime ? { returnTime: params.returnTime } : {}),
        passengerCount: params.passengerCount,
      });
      if (seq !== quoteReqSeqRef.current) return;
      setQuote(result);
      if (!params.preserveBookingForm) {
        setShowBookingForm(false);
      }
    } catch (err: any) {
      if (seq !== quoteReqSeqRef.current) return;
      setQuote(null);
      setShowBookingForm(false);
      const errMsg = err?.message || 'Gagal menghitung rute dan tarif perjalanan.';
      setQuoteError(errMsg);
      if (
        err?.code === 'PASSENGER_BELOW_MINIMUM' ||
        err?.code === 'PASSENGER_ABOVE_MAXIMUM' ||
        err?.code === 'INVALID_PASSENGER_COUNT'
      ) {
        setPassengerWarning(errMsg);
        void refreshTravelConfigLimits();
      }
    } finally {
      if (seq === quoteReqSeqRef.current) {
        setLoadingQuote(false);
      }
    }
  };

  // Dedicated interactive trip-type selector: updates UI, clears PP data on one_way, and refreshes quote immediately
  const handleSelectTripType = (nextType: 'one_way' | 'round_trip') => {
    if (nextType === 'one_way' && config && !config.settings.allowOneWay) return;
    if (nextType === 'round_trip' && config && !config.settings.allowRoundTrip) return;
    if (nextType === tripType) return;

    setTripType(nextType);
    setQuoteError(null);
    setBookingError(null);

    let nextReturnDate = '';
    let nextReturnTime = '';

    if (nextType === 'one_way') {
      // Explicitly wipe all PP return data so it NEVER carries over to Sekali Jalan
      setReturnDate('');
      setReturnTime('');
    } else {
      // Pre-fill return date sensibly if empty or earlier than departureDate
      nextReturnDate = returnDate && returnDate >= departureDate ? returnDate : departureDate;
      nextReturnTime = returnTime || '';
      setReturnDate(nextReturnDate);
      setReturnTime(nextReturnTime);
    }

    // Immediately recalculate route & fare if a quote is currently displayed
    if (provinceId && cityId && departureDate && departureTime && quote) {
      void requestTravelQuote({
        provinceId,
        cityId,
        tripType: nextType,
        departureDate,
        departureTime,
        returnDate: nextType === 'round_trip' ? nextReturnDate : undefined,
        returnTime: nextType === 'round_trip' ? nextReturnTime : undefined,
        passengerCount,
        preserveBookingForm: showBookingForm,
      });
    }
  };

  const applyValidPassengerCount = (next: number) => {
    setPassengerCount(next);
    setPassengerInput(String(next));
    setPassengerWarning(null);
    setQuoteError(null);
    setBookingError(null);

    if (provinceId && cityId && departureDate && departureTime && quote) {
      void requestTravelQuote({
        provinceId,
        cityId,
        tripType,
        departureDate,
        departureTime,
        returnDate: tripType === 'round_trip' ? returnDate : undefined,
        returnTime: tripType === 'round_trip' ? returnTime : undefined,
        passengerCount: next,
        preserveBookingForm: showBookingForm,
      });
    } else {
      invalidateQuote();
    }
  };

  const handlePassengerDelta = (delta: number) => {
    const baseCount = Number.isInteger(passengerCount) ? passengerCount : minPassengers;
    const attempted = baseCount + delta;

    if (attempted < minPassengers) {
      setPassengerWarning(
        `Jumlah minimal pemesanan Travel adalah ${minPassengers} penumpang.`
      );
      if (baseCount < minPassengers) {
        setPassengerCount(minPassengers);
        setPassengerInput(String(minPassengers));
      }
      return;
    }

    if (attempted > maxPassengers) {
      setPassengerWarning(
        `Jumlah maksimal pemesanan Travel adalah ${maxPassengers} penumpang.`
      );
      if (baseCount > maxPassengers) {
        setPassengerCount(maxPassengers);
        setPassengerInput(String(maxPassengers));
      }
      return;
    }

    applyValidPassengerCount(attempted);
  };

  const handlePassengerInputChange = (rawValue: string) => {
    if (rawValue !== '' && !/^\d{0,2}$/.test(rawValue)) return;

    setPassengerInput(rawValue);
    setQuoteError(null);
    setBookingError(null);

    if (rawValue.trim() === '') {
      setPassengerCount(0);
      invalidateQuote();
      setPassengerWarning(
        `Jumlah minimal pemesanan Travel adalah ${minPassengers} penumpang.`
      );
      return;
    }

    const parsed = parseInt(rawValue, 10);
    if (!Number.isInteger(parsed) || parsed < minPassengers) {
      setPassengerCount(Number.isInteger(parsed) ? parsed : 0);
      invalidateQuote();
      setPassengerWarning(
        `Jumlah minimal pemesanan Travel adalah ${minPassengers} penumpang.`
      );
      return;
    }

    if (parsed > maxPassengers) {
      setPassengerCount(parsed);
      invalidateQuote();
      setPassengerWarning(
        `Jumlah maksimal pemesanan Travel adalah ${maxPassengers} penumpang.`
      );
      return;
    }

    applyValidPassengerCount(parsed);
  };

  const handleCheckRouteAndFare = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuoteError(null);
    setBookingError(null);

    if (!provinceId || !cityId) {
      setQuoteError('Pilih Provinsi dan Kota/Kabupaten tujuan terlebih dahulu.');
      return;
    }
    if (!departureDate || !departureTime) {
      setQuoteError('Tanggal dan jam keberangkatan wajib dipilih.');
      return;
    }
    if (tripType === 'round_trip' && returnDate && returnDate < departureDate) {
      setQuoteError('Tanggal kepulangan tidak boleh lebih awal dari tanggal keberangkatan.');
      return;
    }
    if (!Number.isInteger(passengerCount) || passengerCount < minPassengers) {
      const msg = `Jumlah minimal pemesanan Travel adalah ${minPassengers} penumpang. Silakan tambah jumlah penumpang menjadi minimal ${minPassengers} orang.`;
      setPassengerWarning(msg);
      setQuoteError(msg);
      return;
    }
    if (passengerCount > maxPassengers) {
      const msg = `Jumlah maksimal pemesanan Travel adalah ${maxPassengers} penumpang.`;
      setPassengerWarning(msg);
      setQuoteError(msg);
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setQuoteError(
        'Koneksi internet sedang terputus. Perhitungan rute dan ketersediaan Travel memerlukan koneksi internet aktif.'
      );
      return;
    }

    setPassengerWarning(null);
    await requestTravelQuote({
      provinceId,
      cityId,
      tripType,
      departureDate,
      departureTime,
      returnDate: tripType === 'round_trip' ? returnDate : undefined,
      returnTime: tripType === 'round_trip' ? returnTime : undefined,
      passengerCount,
    });
  };

  const handleCreateTravelBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quote) return;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setBookingError(
        'Koneksi internet sedang terputus. Pemesanan Travel dan pembayaran ArtoPay hanya dapat diproses saat perangkat online.'
      );
      return;
    }

    if (!Number.isInteger(quote.schedule.passengerCount) || quote.schedule.passengerCount < minPassengers) {
      const msg = `Jumlah minimal pemesanan Travel adalah ${minPassengers} penumpang. Silakan perbarui jumlah penumpang terlebih dahulu.`;
      setPassengerWarning(msg);
      setBookingError(msg);
      return;
    }

    const isRoundTrip = quote.schedule.tripType === 'round_trip';
    setBookingError(null);
    setSubmittingBooking(true);
    try {
      const created = await api.createTravelBooking({
        provinceId: quote.destination.provinceId,
        cityId: quote.destination.cityId,
        tripType: quote.schedule.tripType,
        departureDate: quote.schedule.departureDate,
        departureTime: quote.schedule.departureTime,
        // Strictly send return schedule ONLY for round_trip bookings
        ...(isRoundTrip && quote.schedule.returnDate ? { returnDate: quote.schedule.returnDate } : {}),
        ...(isRoundTrip && quote.schedule.returnTime ? { returnTime: quote.schedule.returnTime } : {}),
        passengerCount: quote.schedule.passengerCount,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim() || undefined,
        notes: notes.trim() || undefined,
      });

      // Open existing ArtoPay PaymentModal directly
      onOpenPaymentModal(created.bookingNumber);
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal membuat pemesanan Travel. Silakan periksa data Anda.';
      setBookingError(errMsg);
      if (
        err?.code === 'PASSENGER_BELOW_MINIMUM' ||
        err?.code === 'PASSENGER_ABOVE_MAXIMUM' ||
        err?.code === 'INVALID_PASSENGER_COUNT'
      ) {
        setPassengerWarning(errMsg);
        void refreshTravelConfigLimits();
      }
    } finally {
      setSubmittingBooking(false);
    }
  };

  const totalApprovedRoutes = (config?.provinces || []).reduce(
    (sum, p) => sum + (p.approvedRouteCount || 0),
    0
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 font-sans text-slate-900">
      {/* Top Header Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-18 sm:h-20 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-display font-bold text-slate-700 hover:text-brand-teal hover:bg-brand-mint transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Beranda</span>
            </button>
            <div className="h-6 w-px bg-slate-200 hidden sm:block" />
            <Logo className="h-9 sm:h-11" showSubtitle={false} />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenRental}
              className="px-3.5 py-2 rounded-xl border border-slate-200 hover:border-brand-teal/40 hover:bg-brand-mint text-xs sm:text-sm font-display font-bold text-slate-700 hover:text-brand-teal transition-colors cursor-pointer whitespace-nowrap"
            >
              Rental Mobil
            </button>
            <button
              type="button"
              onClick={() => onOpenTracker('')}
              className="px-3.5 py-2 rounded-xl bg-brand-primary hover:bg-brand-teal text-white text-xs sm:text-sm font-display font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 text-brand-lime" />
              <span>Cek Booking</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 py-8 sm:py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto space-y-8">
          {/* Page Hero Strip */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200">
            <div className="space-y-2 max-w-2xl">
              <div className="flex items-center gap-2 text-xs font-display font-bold uppercase tracking-wider text-brand-teal">
                <Compass className="w-4 h-4 text-brand-lime" />
                <span>Layanan Travel Antar Kota &amp; Kabupaten · Jawa Timur &amp; Jawa Tengah</span>
              </div>
              <h1 className="type-h2 text-brand-primary">
                {config?.settings.serviceName || 'Travel Surabaya EV'}
              </h1>
              <p className="type-body text-slate-600">
                Perjalanan penumpang terukur langsung dari Terminal Bungurasih (WARKOP BJS) menuju kota/kabupaten tujuan dengan perhitungan rute jalan raya aktual serta pembayaran otomatis ArtoPay.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Route className="w-4 h-4 text-brand-teal" />
                <span>Rute Jalan Aktual</span>
              </span>
              <span className="text-slate-300">·</span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <ShieldCheck className="w-4 h-4 text-brand-teal" />
                <span>Pembayaran ArtoPay</span>
              </span>
            </div>
          </div>

          {/* Loading State */}
          {loadingConfig && (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
              <Loader2 className="w-8 h-8 text-brand-teal animate-spin mx-auto" />
              <p className="text-sm font-medium text-slate-600">Memuat jadwal dan rute Travel dari server...</p>
            </div>
          )}

          {/* Error State */}
          {!loadingConfig && configError && (
            <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
              <h2 className="type-h4 text-slate-900">Layanan Travel Belum Dapat Dimuat</h2>
              <p className="text-sm text-slate-600">{configError}</p>
            </div>
          )}

          {/* Inactive Service Notice */}
          {!loadingConfig && config && !config.settings.isActive && (
            <div className="bg-white rounded-2xl border border-amber-200 p-8 text-center space-y-3">
              <Info className="w-8 h-8 text-amber-600 mx-auto" />
              <h2 className="type-h4 text-slate-900">Layanan Travel Sedang Tidak Aktif</h2>
              <p className="text-sm text-slate-600 max-w-lg mx-auto">
                Pemesanan Travel sedang ditutup sementara oleh admin operasional. Anda tetap dapat memesan layanan Rental Mobil Listrik kami.
              </p>
              <button
                type="button"
                onClick={onOpenRental}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-display font-bold text-sm cursor-pointer"
              >
                <span>Buka Layanan Rental Mobil</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Main Booking Form + Route Result Split */}
          {!loadingConfig && config && config.settings.isActive && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
              {/* LEFT COLUMN: 9-Step Sequential Travel Form */}
              <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="px-5 py-4 bg-brand-primary text-white flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-lime block">
                      Formulir Perjalanan
                    </span>
                    <h2 className="font-display text-lg font-bold">Pilih Tujuan &amp; Jadwal</h2>
                  </div>
                  <Navigation className="w-5 h-5 text-brand-lime shrink-0" />
                </div>

                <form onSubmit={handleCheckRouteAndFare} noValidate className="p-5 sm:p-6 space-y-4">
                  {/* 1. Titik Keberangkatan Permanen (Locked) */}
                  <div className="space-y-1.5">
                    <label className="type-label text-slate-800 flex items-center justify-between gap-2">
                      <span>1. Titik Keberangkatan</span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-teal">
                        <Lock className="w-3 h-3" />
                        <span>Tetap</span>
                      </span>
                    </label>
                    <div className="p-3.5 rounded-xl bg-brand-mint/70 border border-brand-teal/25 flex items-start gap-2.5">
                      <MapPin className="w-4 h-4 text-brand-teal shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="font-display text-sm font-bold text-brand-primary leading-snug">
                          {config.origin.name}
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                          {config.origin.address}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Empty approved routes notice */}
                  {totalApprovedRoutes === 0 && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed flex items-start gap-2">
                      <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        Belum ada rute kota/kabupaten tujuan yang disetujui dan diaktifkan oleh Admin. Silakan hubungi CS atau coba kembali nanti.
                      </span>
                    </div>
                  )}

                  {/* 2. Provinsi Tujuan */}
                  <div className="space-y-1.5">
                    <label htmlFor="travel-province" className="type-label text-slate-800 block">
                      2. Provinsi Tujuan
                    </label>
                    <select
                      id="travel-province"
                      value={provinceId}
                      onChange={(e) => {
                        setProvinceId(e.target.value);
                        invalidateQuote();
                      }}
                      required
                      className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-teal"
                    >
                      <option value="">-- Pilih Provinsi Tujuan --</option>
                      {config.provinces.map((prov) => (
                        <option key={prov.id} value={prov.id}>
                          {prov.name}
                          {typeof prov.approvedRouteCount === 'number'
                            ? ` (${prov.approvedRouteCount} rute aktif)`
                            : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 3. Kota / Kabupaten Tujuan */}
                  <div className="space-y-1.5">
                    <label htmlFor="travel-city" className="type-label text-slate-800 block">
                      3. Kota / Kabupaten Tujuan
                    </label>
                    <select
                      id="travel-city"
                      value={cityId}
                      disabled={!provinceId || loadingCities}
                      onChange={(e) => {
                        setCityId(e.target.value);
                        invalidateQuote();
                      }}
                      required
                      className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-400 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-teal"
                    >
                      <option value="">
                        {!provinceId
                          ? 'Pilih provinsi terlebih dahulu'
                          : loadingCities
                          ? 'Memuat kota/kabupaten...'
                          : cities.length === 0
                          ? 'Belum ada kota/kabupaten dengan rute aktif'
                          : '-- Pilih Kota / Kabupaten --'}
                      </option>
                      {cities.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.officeName})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 4. Jenis Perjalanan (Radio Selection: Exactly One Active, Other Dimmed) */}
                  <div className="space-y-2 relative z-10 pointer-events-auto">
                    <div className="flex items-center justify-between gap-2">
                      <span id="travel-trip-type-label" className="type-label text-slate-900 block">
                        4. Jenis Perjalanan
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-emerald">
                        <span className="w-2 h-2 rounded-full bg-brand-emerald" aria-hidden="true" />
                        <span>
                          {tripType === 'round_trip' ? 'Pulang-Pergi (PP) dipilih' : 'Sekali Jalan dipilih'}
                        </span>
                      </span>
                    </div>

                    <div
                      role="radiogroup"
                      aria-labelledby="travel-trip-type-label"
                      className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                    >
                      {config.settings.allowOneWay && (() => {
                        const isSelected = tripType === 'one_way';
                        return (
                          <button
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            data-state={isSelected ? 'active' : 'inactive'}
                            data-testid="trip-type-one-way"
                            onClick={() => handleSelectTripType('one_way')}
                            className={`group relative w-full p-3.5 rounded-xl border-2 text-left transition-all duration-150 cursor-pointer select-none pointer-events-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-emerald focus-visible:ring-offset-2 active:scale-[0.99] ${
                              isSelected
                                ? 'border-brand-emerald bg-brand-emerald text-white shadow-md ring-2 ring-brand-emerald/30 opacity-100'
                                : 'border-slate-200 bg-slate-100/90 text-slate-500 opacity-75 shadow-none hover:opacity-100 hover:border-brand-emerald/60 hover:bg-white hover:text-slate-800 hover:shadow-xs'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2 mb-2.5">
                              <span
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                                  isSelected
                                    ? 'bg-white text-brand-emerald shadow-xs'
                                    : 'bg-slate-200/90 text-slate-400 group-hover:bg-emerald-50 group-hover:text-brand-emerald'
                                }`}
                              >
                                <ArrowRight className="w-4.5 h-4.5" strokeWidth={2.4} />
                              </span>

                              {isSelected ? (
                                <span
                                  aria-hidden="true"
                                  className="w-6 h-6 rounded-full bg-brand-lime text-brand-primary border-2 border-white flex items-center justify-center shrink-0 shadow-xs"
                                >
                                  <Check className="w-3.5 h-3.5" strokeWidth={3} />
                                </span>
                              ) : (
                                <span
                                  aria-hidden="true"
                                  className="w-6 h-6 rounded-full border-2 border-slate-300 bg-slate-200/60 group-hover:border-brand-emerald group-hover:bg-white shrink-0 transition-colors"
                                />
                              )}
                            </div>

                            <span
                              className={`font-display text-sm font-extrabold block leading-snug transition-colors ${
                                isSelected ? 'text-white' : 'text-slate-500 group-hover:text-slate-800'
                              }`}
                            >
                              Sekali Jalan
                            </span>
                            <span
                              className={`text-xs block mt-1 leading-relaxed transition-colors ${
                                isSelected ? 'text-emerald-50' : 'text-slate-400 group-hover:text-slate-600'
                              }`}
                            >
                              Perjalanan dari Surabaya menuju satu tujuan.
                            </span>
                          </button>
                        );
                      })()}

                      {config.settings.allowRoundTrip && (() => {
                        const isSelected = tripType === 'round_trip';
                        return (
                          <button
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            data-state={isSelected ? 'active' : 'inactive'}
                            data-testid="trip-type-round-trip"
                            onClick={() => handleSelectTripType('round_trip')}
                            className={`group relative w-full p-3.5 rounded-xl border-2 text-left transition-all duration-150 cursor-pointer select-none pointer-events-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-emerald focus-visible:ring-offset-2 active:scale-[0.99] ${
                              isSelected
                                ? 'border-brand-emerald bg-brand-emerald text-white shadow-md ring-2 ring-brand-emerald/30 opacity-100'
                                : 'border-slate-200 bg-slate-100/90 text-slate-500 opacity-75 shadow-none hover:opacity-100 hover:border-brand-emerald/60 hover:bg-white hover:text-slate-800 hover:shadow-xs'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2 mb-2.5">
                              <span
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                                  isSelected
                                    ? 'bg-white text-brand-emerald shadow-xs'
                                    : 'bg-slate-200/90 text-slate-400 group-hover:bg-emerald-50 group-hover:text-brand-emerald'
                                }`}
                              >
                                <ArrowLeftRight className="w-4.5 h-4.5" strokeWidth={2.4} />
                              </span>

                              {isSelected ? (
                                <span
                                  aria-hidden="true"
                                  className="w-6 h-6 rounded-full bg-brand-lime text-brand-primary border-2 border-white flex items-center justify-center shrink-0 shadow-xs"
                                >
                                  <Check className="w-3.5 h-3.5" strokeWidth={3} />
                                </span>
                              ) : (
                                <span
                                  aria-hidden="true"
                                  className="w-6 h-6 rounded-full border-2 border-slate-300 bg-slate-200/60 group-hover:border-brand-emerald group-hover:bg-white shrink-0 transition-colors"
                                />
                              )}
                            </div>

                            <span
                              className={`font-display text-sm font-extrabold block leading-snug transition-colors ${
                                isSelected ? 'text-white' : 'text-slate-500 group-hover:text-slate-800'
                              }`}
                            >
                              Pulang-Pergi (PP)
                            </span>
                            <span
                              className={`text-xs block mt-1 leading-relaxed transition-colors ${
                                isSelected ? 'text-emerald-50' : 'text-slate-400 group-hover:text-slate-600'
                              }`}
                            >
                              Perjalanan dari Surabaya menuju tujuan dan kembali ke Surabaya.
                            </span>
                          </button>
                        );
                      })()}
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">
                      {tripType === 'round_trip'
                        ? 'Sistem menghitung rute & tarif pergi dan pulang secara terpisah, lalu menjumlahkan keduanya.'
                        : 'Sistem hanya menghitung rute dan tarif keberangkatan satu arah tanpa jadwal kepulangan.'}
                    </p>
                  </div>

                  {/* 5 & 6. Tanggal & Jam Keberangkatan */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label htmlFor="travel-date" className="type-label text-slate-800 block">
                        5. Tanggal Berangkat
                      </label>
                      <div className="relative">
                        <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="travel-date"
                          type="date"
                          min={getTodayWibString()}
                          value={departureDate}
                          onChange={(e) => {
                            const nextDate = e.target.value;
                            setDepartureDate(nextDate);
                            let adjustedReturnDate = returnDate;
                            if (tripType === 'round_trip' && returnDate && nextDate && returnDate < nextDate) {
                              adjustedReturnDate = nextDate;
                              setReturnDate(nextDate);
                            }
                            if (provinceId && cityId && nextDate && departureTime && quote) {
                              void requestTravelQuote({
                                provinceId,
                                cityId,
                                tripType,
                                departureDate: nextDate,
                                departureTime,
                                returnDate: tripType === 'round_trip' ? adjustedReturnDate : undefined,
                                returnTime: tripType === 'round_trip' ? returnTime : undefined,
                                passengerCount,
                                preserveBookingForm: showBookingForm,
                              });
                            } else {
                              invalidateQuote();
                            }
                          }}
                          required
                          className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 num-tabular focus:outline-none focus:ring-2 focus:ring-brand-teal"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="travel-time" className="type-label text-slate-800 block">
                        6. Jam Keberangkatan
                      </label>
                      <div className="relative">
                        <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <select
                          id="travel-time"
                          value={departureTime}
                          onChange={(e) => {
                            const nextTime = e.target.value;
                            setDepartureTime(nextTime);
                            if (provinceId && cityId && departureDate && nextTime && quote) {
                              void requestTravelQuote({
                                provinceId,
                                cityId,
                                tripType,
                                departureDate,
                                departureTime: nextTime,
                                returnDate: tripType === 'round_trip' ? returnDate : undefined,
                                returnTime: tripType === 'round_trip' ? returnTime : undefined,
                                passengerCount,
                                preserveBookingForm: showBookingForm,
                              });
                            } else {
                              invalidateQuote();
                            }
                          }}
                          required
                          className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 num-tabular focus:outline-none focus:ring-2 focus:ring-brand-teal"
                        >
                          {config.schedules.length === 0 ? (
                            <option value="">Belum ada jadwal aktif</option>
                          ) : (
                            config.schedules.map((sch) => (
                              <option key={sch.id} value={sch.departureTime}>
                                {sch.label}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Jadwal Kepulangan — HANYA tampil saat Pulang-Pergi (PP) dipilih */}
                  {tripType === 'round_trip' && (
                    <div
                      data-testid="round-trip-return-section"
                      className="p-3.5 rounded-xl bg-emerald-50/70 border border-brand-emerald/30 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-xs font-bold uppercase tracking-wider text-brand-emerald flex items-center gap-1.5">
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                          <span>Jadwal Kepulangan (Pulang-Pergi / PP)</span>
                        </span>
                        <span className="text-[11px] font-medium text-emerald-900/75">Opsional / Dapat Disesuaikan</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label htmlFor="travel-return-date" className="text-xs font-semibold text-slate-800 block">
                            Tanggal Kepulangan
                          </label>
                          <div className="relative">
                            <Calendar className="w-4 h-4 text-brand-emerald absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              id="travel-return-date"
                              type="date"
                              min={departureDate || getTodayWibString()}
                              value={returnDate}
                              onChange={(e) => {
                                const nextReturnDate = e.target.value;
                                setReturnDate(nextReturnDate);
                                if (provinceId && cityId && departureDate && departureTime && quote) {
                                  void requestTravelQuote({
                                    provinceId,
                                    cityId,
                                    tripType: 'round_trip',
                                    departureDate,
                                    departureTime,
                                    returnDate: nextReturnDate || undefined,
                                    returnTime: returnTime || undefined,
                                    passengerCount,
                                    preserveBookingForm: showBookingForm,
                                  });
                                }
                              }}
                              className="w-full h-10 pl-9 pr-3 rounded-lg border border-brand-emerald/35 bg-white text-sm text-slate-900 num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="travel-return-time" className="text-xs font-semibold text-slate-800 block">
                            Jadwal Jam Kepulangan
                          </label>
                          <div className="relative">
                            <Clock className="w-4 h-4 text-brand-emerald absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <select
                              id="travel-return-time"
                              value={returnTime}
                              onChange={(e) => {
                                const nextReturnTime = e.target.value;
                                setReturnTime(nextReturnTime);
                                if (provinceId && cityId && departureDate && departureTime && quote) {
                                  void requestTravelQuote({
                                    provinceId,
                                    cityId,
                                    tripType: 'round_trip',
                                    departureDate,
                                    departureTime,
                                    returnDate: returnDate || undefined,
                                    returnTime: nextReturnTime || undefined,
                                    passengerCount,
                                    preserveBookingForm: showBookingForm,
                                  });
                                }
                              }}
                              className="w-full h-10 pl-9 pr-3 rounded-lg border border-brand-emerald/35 bg-white text-sm text-slate-900 num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald"
                            >
                              <option value="">Fleksibel / Konfirmasi CS</option>
                              {config.schedules.map((sch) => (
                                <option key={sch.id} value={sch.departureTime}>
                                  {sch.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 7. Jumlah Penumpang (Dynamic Min/Max from Admin Settings) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="travel-passengers" className="type-label text-slate-800">
                        7. Jumlah Penumpang
                      </label>
                      <span className="text-xs font-medium text-slate-600 num-tabular">
                        Minimal {minPassengers} – Maks. {maxPassengers} orang
                      </span>
                    </div>
                    <div
                      className={`flex items-center justify-between p-2.5 rounded-xl border transition-colors ${
                        passengerWarning
                          ? 'border-amber-400 bg-amber-50/40'
                          : 'border-slate-300 bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handlePassengerDelta(-1)}
                        aria-label="Kurangi penumpang"
                        className={`w-9 h-9 rounded-lg bg-white border flex items-center justify-center cursor-pointer transition-colors ${
                          passengerCount <= minPassengers
                            ? 'border-slate-200 text-slate-400 hover:border-amber-300 hover:text-amber-700'
                            : 'border-slate-200 hover:border-brand-teal text-slate-800'
                        }`}
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <div className="flex items-center gap-2 font-display font-bold text-brand-primary num-tabular">
                        <Users className="w-4 h-4 text-brand-teal shrink-0" />
                        <input
                          id="travel-passengers"
                          type="number"
                          inputMode="numeric"
                          min={minPassengers}
                          max={maxPassengers}
                          step={1}
                          value={passengerInput}
                          onChange={(e) => handlePassengerInputChange(e.target.value)}
                          aria-label="Jumlah penumpang"
                          className="w-16 h-9 px-2 rounded-lg border border-slate-300 bg-white text-center text-sm font-display font-bold text-slate-900 num-tabular focus:outline-none focus:ring-2 focus:ring-brand-teal"
                        />
                        <span className="text-sm text-slate-800">Penumpang</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePassengerDelta(1)}
                        aria-label="Tambah penumpang"
                        className={`w-9 h-9 rounded-lg bg-white border flex items-center justify-center cursor-pointer transition-colors ${
                          passengerCount >= maxPassengers
                            ? 'border-slate-200 text-slate-400 hover:border-amber-300 hover:text-amber-700'
                            : 'border-slate-200 hover:border-brand-teal text-slate-800'
                        }`}
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                    {passengerWarning && (
                      <div
                        role="alert"
                        className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-medium flex items-start gap-2"
                      >
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>{passengerWarning}</span>
                      </div>
                    )}
                  </div>

                  {quoteError && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{quoteError}</span>
                    </div>
                  )}

                  {/* Submit: Cek Rute & Tarif */}
                  <button
                    type="submit"
                    disabled={loadingQuote || !cityId || config.schedules.length === 0}
                    className="w-full py-3.5 px-5 rounded-xl bg-brand-teal hover:bg-brand-teal-hover disabled:opacity-50 text-white font-display font-bold text-sm shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer min-h-[48px]"
                  >
                    {loadingQuote ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-brand-lime" />
                        <span>Menghitung Rute &amp; Tarif...</span>
                      </>
                    ) : (
                      <>
                        <Route className="w-4 h-4 text-brand-lime" />
                        <span>Cek Rute &amp; Tarif</span>
                      </>
                    )}
                  </button>

                  {config.settings.bookingTerms && (
                    <p className="text-xs text-slate-500 leading-relaxed pt-1 border-t border-slate-100">
                      {config.settings.bookingTerms}
                    </p>
                  )}
                </form>
              </div>

              {/* RIGHT COLUMN: Route Map, Distance/Duration Breakdown, Fare Breakdown & Booking Confirmation */}
              <div className="lg:col-span-7 space-y-6">
                {!quote ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-10 text-center space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-brand-mint border border-brand-teal/20 text-brand-teal flex items-center justify-center mx-auto">
                      <MapPin className="w-7 h-7" />
                    </div>
                    <div className="space-y-1.5 max-w-md mx-auto">
                      <h3 className="type-h4 text-brand-primary">Pratinjau Peta Rute &amp; Rincian Tarif</h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Pilih Provinsi, Kota/Kabupaten tujuan, dan jadwal keberangkatan di samping lalu klik{' '}
                        <strong className="text-brand-primary">Cek Rute &amp; Tarif</strong> untuk melihat jalur jalan raya lengkap, estimasi waktu tempuh, dan rincian biaya resmi.
                      </p>
                    </div>
                    <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 text-left text-xs text-slate-600">
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70">
                        <strong className="font-display text-brand-primary block mb-0.5">Titik 1 · Keberangkatan</strong>
                        <span>Surabaya – Terminal Bungurasih (WARKOP BJS)</span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70">
                        <strong className="font-display text-brand-primary block mb-0.5">Titik 2 · Kota / Kabupaten Tujuan</strong>
                        <span>Lokasi Tujuan Kota/Kabupaten Terverifikasi</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {/* Route Map Card */}
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                        <div>
                          <span className="text-xs font-semibold text-brand-teal uppercase tracking-wider">
                            Hasil Perhitungan Rute Jalan Raya
                          </span>
                          <h3 className="type-h4 text-brand-primary mt-0.5">
                            Surabaya → {quote.destination.cityName}, {quote.destination.provinceName}
                          </h3>
                          {quote.destination.cityOfficeName && (
                            <p className="text-xs text-slate-600 mt-0.5">
                              Titik Tujuan: <strong className="text-slate-800">{quote.destination.cityOfficeName}</strong>
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {loadingQuote && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-emerald">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Memperbarui...</span>
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1.5 text-xs font-display font-bold text-brand-primary bg-emerald-50 px-3 py-1 rounded-lg border border-brand-emerald/35 w-fit">
                            {quote.schedule.tripType === 'round_trip' ? (
                              <>
                                <ArrowLeftRight className="w-3.5 h-3.5 text-brand-emerald" />
                                <span>Pulang-Pergi (PP)</span>
                              </>
                            ) : (
                              <>
                                <ArrowRight className="w-3.5 h-3.5 text-brand-emerald" />
                                <span>Sekali Jalan</span>
                              </>
                            )}
                          </span>
                        </div>
                      </div>

                      <TravelRouteMap
                        origin={{
                          lat: quote.origin.lat,
                          lng: quote.origin.lng,
                          title: quote.origin.name,
                          subtitle: quote.origin.address,
                        }}
                        destination={{
                          lat: quote.destination.cityOfficeLat,
                          lng: quote.destination.cityOfficeLng,
                          title: `${quote.destination.cityOfficeName} (${quote.destination.cityName})`,
                          subtitle: quote.destination.cityOfficeAddress,
                        }}
                        outboundGeometry={quote.route.outboundGeometry}
                        returnGeometry={quote.route.returnGeometry}
                        showReturnRoute={quote.schedule.tripType === 'round_trip'}
                      />

                      {/* Distance & Duration Metrics */}
                      <div className={`grid grid-cols-1 ${quote.schedule.tripType === 'round_trip' ? 'sm:grid-cols-2' : ''} gap-3 pt-2`}>
                        <div className="p-3.5 rounded-xl bg-brand-mint/50 border border-brand-teal/20 space-y-1">
                          <span className="text-xs text-slate-600">
                            Arah Pergi · Surabaya → {quote.destination.cityName}
                          </span>
                          <p className="font-display font-bold text-brand-primary text-sm num-tabular">
                            {quote.route.outboundDistanceKm.toFixed(1)} km · {formatDuration(quote.route.outboundDurationMin)}
                          </p>
                        </div>
                        {quote.schedule.tripType === 'round_trip' && (
                          <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1">
                            <span className="text-xs text-amber-900">
                              Arah Pulang · {quote.destination.cityName} → Surabaya
                            </span>
                            <p className="font-display font-bold text-amber-950 text-sm num-tabular">
                              {quote.route.returnDistanceKm.toFixed(1)} km · {formatDuration(quote.route.returnDurationMin)}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-sm">
                        <span className="text-slate-600">
                          Total Jarak ({quote.schedule.tripType === 'round_trip' ? 'Pulang-Pergi' : 'Sekali Jalan'}):{' '}
                          <strong className="font-display text-brand-primary num-tabular">
                            {quote.route.totalDistanceKm.toFixed(1)} km
                          </strong>
                        </span>
                        <span className="text-slate-600">
                          Estimasi Waktu Tempuh:{' '}
                          <strong className="font-display text-brand-primary num-tabular">
                            {formatDuration(quote.route.totalDurationMin)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {/* Fare Breakdown Card */}
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                        <h3 className="type-h4 text-brand-primary">Rincian Tarif Perjalanan</h3>
                        <div className="text-xs text-slate-600 num-tabular sm:text-right space-y-0.5">
                          <div>
                            Berangkat: <strong className="text-slate-800">{quote.schedule.departureDate}</strong> · {quote.schedule.departureTime} WIB · {quote.schedule.passengerCount} Penumpang
                          </div>
                          {quote.schedule.tripType === 'round_trip' && quote.schedule.returnDate && (
                            <div className="text-brand-emerald font-semibold">
                              Pulang (PP): {quote.schedule.returnDate}
                              {quote.schedule.returnTime ? ` · ${quote.schedule.returnTime} WIB` : ' · Jam Fleksibel'}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="space-y-2.5 text-sm">
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-600">
                            Tarif Dasar (Surabaya → {quote.destination.cityName})
                          </span>
                          <span className="font-semibold text-slate-900 num-tabular">
                            {formatRupiah(quote.fare.baseFarePerPassenger)} / org / arah
                          </span>
                        </div>
                        {quote.fare.ratePerKm > 0 && (
                          <div className="flex justify-between gap-3">
                            <span className="text-slate-600">
                              Komponen Tarif Jarak ({formatRupiah(quote.fare.ratePerKm)}/km)
                            </span>
                            <span className="font-semibold text-slate-900 num-tabular">
                              {formatRupiah(quote.fare.distanceFareTotal)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between gap-3 pt-2 border-t border-slate-100">
                          <span className="text-slate-600">
                            {quote.schedule.tripType === 'round_trip'
                              ? `Tarif Arah Pergi (${quote.route.outboundDistanceKm.toFixed(1)} km · ${quote.schedule.passengerCount} org)`
                              : `Total Sekali Jalan (${quote.schedule.passengerCount} Penumpang)`}
                          </span>
                          <span className="font-display font-bold text-slate-900 num-tabular">
                            {formatRupiah(quote.fare.oneWayTotal)}
                          </span>
                        </div>
                        {quote.schedule.tripType === 'round_trip' && (
                          <>
                            <div className="flex justify-between gap-3">
                              <span className="text-slate-600">
                                Tarif Arah Pulang ({quote.route.returnDistanceKm.toFixed(1)} km · {quote.schedule.passengerCount} org)
                              </span>
                              <span className="font-display font-bold text-slate-900 num-tabular">
                                {formatRupiah(quote.fare.returnTotal)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-3 pt-1.5 border-t border-dashed border-slate-200">
                              <span className="text-slate-700 font-semibold">
                                Total Pulang-Pergi / PP (Pergi + Pulang)
                              </span>
                              <span className="font-display font-bold text-brand-emerald num-tabular">
                                {formatRupiah(quote.fare.roundTripTotal)}
                              </span>
                            </div>
                          </>
                        )}
                      </div>

                      <div className="p-4 rounded-xl bg-brand-mint/70 border border-brand-teal/25 flex items-center justify-between gap-4">
                        <div>
                          <span className="text-xs font-semibold uppercase tracking-wider text-brand-teal block">
                            Total Pembayaran ({quote.schedule.tripType === 'round_trip' ? 'Pulang-Pergi' : 'Sekali Jalan'})
                          </span>
                          <span className="text-xs text-slate-600">
                            Termasuk driver EV &amp; verifikasi otomatis ArtoPay
                          </span>
                        </div>
                        <div className="font-display text-2xl font-extrabold text-brand-primary num-tabular">
                          {formatRupiah(quote.fare.finalTotalAmount)}
                        </div>
                      </div>

                      {!showBookingForm ? (
                        <button
                          type="button"
                          onClick={() => setShowBookingForm(true)}
                          className="w-full py-3.5 px-5 rounded-xl bg-brand-primary hover:bg-brand-teal text-white font-display font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer min-h-[48px]"
                        >
                          <span>Lanjutkan Pemesanan</span>
                          <ArrowRight className="w-4 h-4 text-brand-lime" />
                        </button>
                      ) : (
                        /* Step 8: Customer Identity & Submit to ArtoPay */
                        <form
                          onSubmit={handleCreateTravelBooking}
                          className="pt-4 border-t border-slate-200 space-y-4"
                        >
                          <div className="flex items-center gap-2">
                            <User className="w-4 h-4 text-brand-teal" />
                            <h4 className="font-display text-base font-bold text-brand-primary">
                              8. Data Pemesan &amp; Konfirmasi Pembayaran
                            </h4>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <div className="space-y-1">
                              <label className="type-label text-slate-700 block">Nama Lengkap *</label>
                              <input
                                type="text"
                                required
                                value={customerName}
                                onChange={(e) => setCustomerName(e.target.value)}
                                placeholder="Nama sesuai identitas"
                                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-teal"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="type-label text-slate-700 block">Nomor WhatsApp *</label>
                              <input
                                type="tel"
                                required
                                value={customerPhone}
                                onChange={(e) => setCustomerPhone(e.target.value)}
                                placeholder="0812xxxxxxxx"
                                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 num-tabular focus:outline-none focus:ring-2 focus:ring-brand-teal"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <div className="space-y-1">
                              <label className="type-label text-slate-700 block">Email (Opsional)</label>
                              <input
                                type="email"
                                value={customerEmail}
                                onChange={(e) => setCustomerEmail(e.target.value)}
                                placeholder="nama@email.com"
                                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-teal"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="type-label text-slate-700 block">Catatan Tambahan (Opsional)</label>
                              <input
                                type="text"
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="Misal: bawa 1 koper kabin"
                                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-teal"
                              />
                            </div>
                          </div>

                          {bookingError && (
                            <div
                              role="alert"
                              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start gap-2"
                            >
                              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                              <span>{bookingError}</span>
                            </div>
                          )}

                          <button
                            type="submit"
                            disabled={submittingBooking}
                            className="w-full py-3.5 px-5 rounded-xl bg-brand-teal hover:bg-brand-teal-hover disabled:opacity-60 text-white font-display font-bold text-sm shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer min-h-[48px]"
                          >
                            {submittingBooking ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin text-brand-lime" />
                                <span>Membuat Pesanan Travel...</span>
                              </>
                            ) : (
                              <>
                                <CreditCard className="w-4 h-4 text-brand-lime" />
                                <span>Buat Pesanan &amp; Lanjut Bayar ArtoPay ({formatRupiah(quote.fare.finalTotalAmount)})</span>
                              </>
                            )}
                          </button>

                          <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Tarif dihitung resmi di server · Invoice PDF otomatis tersedia setelah PAID</span>
                          </div>
                        </form>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
