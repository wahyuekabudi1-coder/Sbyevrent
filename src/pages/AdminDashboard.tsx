import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ShieldCheck, TrendingUp, Car, Calendar, FileText, Settings,
  ArrowLeft, RefreshCw, Download, CheckCircle2,
  Loader2, KeyRound, ExternalLink, Search,
  AlertCircle, ChevronRight, ChevronLeft, Bell, Trash2, Edit3,
  UserCheck, Check, X, CreditCard, Database,
  MessageSquare, Star, XCircle, Compass, Menu, LogOut, HelpCircle
} from 'lucide-react';
import { api } from '../lib/api';
import { Logo } from '../components/Logo';
import { AdminTravelManager } from '../components/AdminTravelManager';
import { AdminFaqManager } from '../components/AdminFaqManager';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';

interface AdminDashboardProps {
  onBackHome: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ onBackHome }) => {
  const [adminPin, setAdminPin] = useState('admin2026');
  const [showPin, setShowPin] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Menu Pengelola
  const [activeTab, setActiveTab] = useState<
    'analytics' | 'vehicles' | 'calendar' | 'bookings' | 'travel' | 'reviews' | 'pricing' | 'faqs'
  >('analytics');

  // Lonceng Notifikasi Order Baru & Sheet Mobile "Lainnya"
  const [showNotificationDropdown, setShowNotificationDropdown] = useState(false);
  const [showMobileMoreSheet, setShowMobileMoreSheet] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  // Dialog Konfirmasi Hapus / Batal
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone?: 'danger' | 'warning' | 'primary';
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Data Analitik & Status Payment Gateway ArtoPay
  const [stats, setStats] = useState<any>(null);
  const [reportData, setReportData] = useState<any>(null);
  const [isLoadingAnalytics, setIsLoadingAnalytics] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [cancellingBookingId, setCancellingBookingId] = useState<string | null>(null);
  const [downloadingInvoiceKey, setDownloadingInvoiceKey] = useState<string | null>(null);

  // Data Mobil (CRUD Lengkap: Tambah, Edit, Hapus, Kurangi)
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [isLoadingVehicles, setIsLoadingVehicles] = useState(false);
  const [showVehicleForm, setShowVehicleForm] = useState(false);
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [vehicleFormData, setVehicleFormData] = useState({
    code: '',
    model: 'VinFast VF e34' as 'VinFast VF e34',
    plateNumber: '',
    city: 'Surabaya' as 'Surabaya' | 'Sidoarjo',
    driverName: 'Driver Profesional',
    driverPhone: '081234567890',
    notes: ''
  });

  // Data Kalender Bulanan
  const today = new Date();
  const [calendarYear, setCalendarYear] = useState<number>(today.getFullYear());
  const [calendarMonth, setCalendarMonth] = useState<number>(today.getMonth()); // 0-11
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(
    today.toISOString().split('T')[0]
  );

  // Data Pemesanan
  const [bookings, setBookings] = useState<any[]>([]);
  const [isLoadingBookings, setIsLoadingBookings] = useState(false);
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingFilterService, setBookingFilterService] = useState('');
  const [bookingFilterCity, setBookingFilterCity] = useState('');
  const [bookingFilterPaymentStatus, setBookingFilterPaymentStatus] = useState('');

  // Detail & Dispatch Driver Terintegrasi untuk Pesanan Terpilih (Inline Halaman)
  const [selectedBookingDetail, setSelectedBookingDetail] = useState<any | null>(null);

  // Data Pengaturan Tarif
  const [pricingList, setPricingList] = useState<any[]>([]);
  const [editPriceId, setEditPriceId] = useState<string | null>(null);
  const [editPriceValue, setEditPriceValue] = useState<number>(0);

  // Data Moderasi Ulasan Pelanggan
  const [reviewsList, setReviewsList] = useState<any[]>([]);
  const [isLoadingReviews, setIsLoadingReviews] = useState(false);
  const [reviewActionId, setReviewActionId] = useState<string | null>(null);

  // Klik di luar dropdown notifikasi untuk menutup
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setShowNotificationDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Login handler
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setIsLoggingIn(true);
    try {
      const data = await api.getAdminOverview(adminPin);
      setStats(data);
      setIsAuthenticated(true);
    } catch {
      setAuthError('PIN Admin tidak valid. Silakan gunakan PIN resmi (Default: admin2026)');
    } finally {
      setIsLoggingIn(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      if (activeTab === 'analytics') {
        loadAnalytics();
        loadBookings();
        loadReviews();
      }
      if (activeTab === 'vehicles') loadVehicles();
      if (activeTab === 'calendar') {
        loadBookings();
        loadVehicles();
      }
      if (activeTab === 'bookings') loadBookings();
      if (activeTab === 'reviews') loadReviews();
      if (activeTab === 'pricing') loadPricing();
    }
  }, [isAuthenticated, activeTab]);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setActionNotice({ type, text });
    setTimeout(() => {
      setActionNotice(prev => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // Loaders
  const loadAnalytics = async () => {
    setIsLoadingAnalytics(true);
    try {
      const [s, rep] = await Promise.all([
        api.getAdminOverview(adminPin),
        api.getAdminReports(adminPin).catch(() => null),
      ]);
      setStats(s);
      setReportData(rep);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingAnalytics(false);
    }
  };

  const loadVehicles = async () => {
    setIsLoadingVehicles(true);
    try {
      const data = await api.getAdminVehicles(adminPin);
      setVehicles(data);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingVehicles(false);
    }
  };

  const loadBookings = async () => {
    setIsLoadingBookings(true);
    try {
      const data = await api.getAdminBookings(adminPin, {
        search: bookingSearch,
        service: bookingFilterService,
        city: bookingFilterCity,
        paymentStatus: bookingFilterPaymentStatus,
      });
      setBookings(data);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingBookings(false);
    }
  };

  const loadPricing = async () => {
    try {
      const data = await api.getPricing();
      setPricingList(data);
    } catch (e) {
      console.error(e);
    }
  };

  const loadReviews = async () => {
    setIsLoadingReviews(true);
    try {
      const data = await api.getAdminReviews(adminPin);
      setReviewsList(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingReviews(false);
    }
  };

  const handlePublishReview = async (id: string, status: 'published' | 'pending' = 'published') => {
    setReviewActionId(id);
    try {
      await api.publishAdminReview(adminPin, id, status);
      await loadReviews();
    } catch (e: any) {
      console.error(e);
    } finally {
      setReviewActionId(null);
    }
  };

  const handleDeleteReview = async (id: string) => {
    setReviewActionId(id);
    try {
      await api.deleteAdminReview(adminPin, id);
      setReviewsList(prev => prev.filter(r => r.id !== id));
      showNotice('success', 'Ulasan berhasil dihapus.');
    } catch (e: any) {
      showNotice('error', e?.message || 'Gagal menghapus ulasan.');
    } finally {
      setReviewActionId(null);
    }
  };

  const requestDeleteReview = (review: any) => {
    setConfirmState({
      title: 'Hapus Ulasan Pelanggan?',
      description: `Ulasan dari ${review.customer_name} akan dihapus permanen dan tidak dapat dikembalikan.`,
      confirmLabel: 'Ya, Hapus Ulasan',
      tone: 'danger',
      onConfirm: async () => {
        await handleDeleteReview(review.id);
      },
    });
  };

  // Batalkan Booking oleh Admin (Melepas jadwal & membatalkan link ArtoPay bila belum bayar)
  const handleCancelBooking = async (booking: any) => {
    setCancellingBookingId(booking.id);
    try {
      await api.cancelAdminBooking(adminPin, booking.id, 'Dibatalkan oleh Admin melalui Dashboard');
      showNotice('success', `Booking ${booking.booking_number} berhasil dibatalkan.`);
      if (selectedBookingDetail?.id === booking.id) {
        setSelectedBookingDetail(null);
      }
      await loadBookings();
      await loadAnalytics();
    } catch (err: any) {
      showNotice('error', err.message || 'Gagal membatalkan booking.');
    } finally {
      setCancellingBookingId(null);
    }
  };

  const requestCancelBooking = (booking: any) => {
    setConfirmState({
      title: `Batalkan ${booking.booking_number}?`,
      description: `Pesanan atas nama ${booking.customer_name} akan dibatalkan dan unit mobil akan kembali tersedia.`,
      confirmLabel: 'Ya, Batalkan Pesanan',
      tone: 'danger',
      onConfirm: async () => {
        await handleCancelBooking(booking);
      },
    });
  };

  // CRUD Mobil (Tambah, Edit, Hapus)
  const handleOpenAddVehicle = () => {
    setEditingVehicleId(null);
    setVehicleFormData({
      code: `SJT-${vehicles.length < 9 ? '0' : ''}${vehicles.length + 1}`,
      model: 'VinFast VF e34',
      plateNumber: '',
      city: 'Surabaya',
      driverName: 'Driver Profesional',
      driverPhone: '081234567890',
      notes: ''
    });
    setShowVehicleForm(true);
  };

  const handleOpenEditVehicle = (veh: any) => {
    setEditingVehicleId(veh.id);
    setVehicleFormData({
      code: veh.code || '',
      model: veh.model || 'VinFast VF e34',
      plateNumber: veh.plate_number || '',
      city: veh.city || 'Surabaya',
      driverName: veh.dedicated_driver_name || 'Driver Profesional',
      driverPhone: veh.driver_phone || '081234567890',
      notes: veh.notes || ''
    });
    setShowVehicleForm(true);
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingVehicleId) {
        await api.updateAdminVehicle(adminPin, editingVehicleId, vehicleFormData);
      } else {
        await api.addAdminVehicle(adminPin, vehicleFormData);
      }
      setShowVehicleForm(false);
      setEditingVehicleId(null);
      showNotice('success', editingVehicleId ? 'Data armada berhasil diperbarui.' : 'Unit armada baru berhasil didaftarkan.');
      loadVehicles();
    } catch (err: any) {
      showNotice('error', err.message || 'Gagal menyimpan unit mobil.');
    }
  };

  const handleDeleteVehicle = async (veh: any) => {
    try {
      await api.deleteAdminVehicle(adminPin, veh.id);
      showNotice('success', `Unit ${veh.plate_number} berhasil diperbarui/dihapus.`);
      loadVehicles();
    } catch (err: any) {
      showNotice('error', err.message || 'Gagal menghapus unit mobil.');
    }
  };

  const requestDeleteVehicle = (veh: any) => {
    setConfirmState({
      title: `Hapus Unit ${veh.plate_number}?`,
      description: `Unit ${veh.model} (${veh.code}) di ${veh.city} akan dihapus atau dinonaktifkan dari daftar armada.`,
      confirmLabel: 'Ya, Hapus Unit',
      tone: 'danger',
      onConfirm: async () => {
        await handleDeleteVehicle(veh);
      },
    });
  };

  const handleToggleMaintenance = async (veh: any) => {
    try {
      await api.updateAdminVehicle(adminPin, veh.id, {
        ...veh,
        inMaintenance: !veh.in_maintenance
      });
      loadVehicles();
    } catch (err: any) {
      showNotice('error', err.message || 'Gagal mengubah status perawatan.');
    }
  };

  // Update Harga
  const handleSavePrice = async (id: string) => {
    try {
      await api.updatePricing(adminPin, id, editPriceValue);
      setEditPriceId(null);
      showNotice('success', 'Tarif sewa berhasil diperbarui.');
      loadPricing();
    } catch (err: any) {
      showNotice('error', err.message || 'Gagal menyimpan tarif.');
    }
  };

  // Export CSV (dengan kolom ArtoPay)
  const handleExportCSV = () => {
    if (!bookings.length) return;
    const headers = [
      'Nomor Booking',
      'Layanan',
      'Kota',
      'Tanggal',
      'Pelanggan',
      'WhatsApp',
      'Total',
      'Provider',
      'ID Transaksi ArtoPay',
      'Metode Pembayaran',
      'Status Pembayaran',
      'Status Webhook',
      'Waktu Bayar',
      'Status Booking'
    ];
    const rows = bookings.map(b => [
      b.booking_number,
      b.service_type,
      b.city,
      b.booking_date,
      `"${String(b.customer_name || '').replace(/"/g, '""')}"`,
      b.customer_phone,
      b.total_amount,
      b.payment_provider || 'artopay',
      b.provider_transaction_id || '-',
      `"${String(b.payment_method || '-').replace(/"/g, '""')}"`,
      b.payment_status,
      b.webhook_status || 'waiting',
      b.payment_paid_at || b.paid_at || '-',
      b.booking_status
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Laporan_ArtoPay_SJT_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // List Order yang Menunggu Pembayaran (Pending)
  const pendingBookings = useMemo(() => {
    return bookings.filter(
      b => b.payment_status === 'pending' || b.payment_status === 'waiting_verification'
    );
  }, [bookings]);

  // Kalender Bulanan Helpers
  const monthNames = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  const handlePrevMonth = () => {
    if (calendarMonth === 0) {
      setCalendarMonth(11);
      setCalendarYear(calendarYear - 1);
    } else {
      setCalendarMonth(calendarMonth - 1);
    }
  };

  const handleNextMonth = () => {
    if (calendarMonth === 11) {
      setCalendarMonth(0);
      setCalendarYear(calendarYear + 1);
    } else {
      setCalendarMonth(calendarMonth + 1);
    }
  };

  const handleJumpToday = () => {
    const now = new Date();
    setCalendarYear(now.getFullYear());
    setCalendarMonth(now.getMonth());
    setSelectedCalendarDate(now.toISOString().split('T')[0]);
  };

  // Hitung matriks hari dalam bulan
  const calendarDays = useMemo(() => {
    const firstDayIndex = new Date(calendarYear, calendarMonth, 1).getDay(); // 0 = Sun
    // Sesuaikan agar Senin = 0, Minggu = 6
    const adjustedFirstDay = firstDayIndex === 0 ? 6 : firstDayIndex - 1;
    const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();

    // Map bookings berdasarkan tanggal format 'YYYY-MM-DD'
    const dateMap: { [key: string]: any[] } = {};
    for (const b of bookings) {
      if (b.booking_date && b.booking_status !== 'cancelled') {
        if (!dateMap[b.booking_date]) dateMap[b.booking_date] = [];
        dateMap[b.booking_date].push(b);
      }
    }

    const cells: Array<{
      dateNumber: number;
      dateStr: string;
      isCurrentMonth: boolean;
      isToday: boolean;
      bookings: any[];
      vfe34Count: number;
      totalBooked: number;
    }> = [];

    // Slot kosong sebelum tanggal 1
    for (let i = 0; i < adjustedFirstDay; i++) {
      cells.push({
        dateNumber: 0,
        dateStr: '',
        isCurrentMonth: false,
        isToday: false,
        bookings: [],
        vfe34Count: 0,
        totalBooked: 0
      });
    }

    // Tanggal 1 sampai akhir bulan
    for (let d = 1; d <= daysInMonth; d++) {
      const mStr = String(calendarMonth + 1).padStart(2, '0');
      const dStr = String(d).padStart(2, '0');
      const dateStr = `${calendarYear}-${mStr}-${dStr}`;
      const dayBookings = dateMap[dateStr] || [];

      const vfe34Count = dayBookings.length;

      const isToday = dateStr === today.toISOString().split('T')[0];

      cells.push({
        dateNumber: d,
        dateStr,
        isCurrentMonth: true,
        isToday,
        bookings: dayBookings,
        vfe34Count,
        totalBooked: dayBookings.length
      });
    }

    return cells;
  }, [calendarYear, calendarMonth, bookings]);

  // Kapasitas harian aktual unit VinFast VF e34 aktif & tidak perawatan
  const dailyCapacity = useMemo(() => {
    const active = vehicles.filter(v => v.is_active !== 0 && !v.in_maintenance).length;
    return active > 0 ? active : 2;
  }, [vehicles]);

  // Pesanan pada tanggal yang sedang dipilih di Kalender
  const selectedDateBookings = useMemo(() => {
    return bookings.filter(b => b.booking_date === selectedCalendarDate && b.booking_status !== 'cancelled');
  }, [bookings, selectedCalendarDate]);

  const pendingReviewsCount = useMemo(
    () => reviewsList.filter(r => r.status === 'pending').length,
    [reviewsList]
  );

  // Definisi Menu Navigasi
  const navItems = [
    { id: 'analytics', label: 'Analitik', icon: TrendingUp },
    { id: 'vehicles', label: 'Mobil', icon: Car },
    { id: 'calendar', label: 'Kalender', icon: Calendar },
    { id: 'bookings', label: 'Data Pemesanan', icon: FileText, badge: pendingBookings.length },
    { id: 'travel', label: 'Manajemen Travel', icon: Compass },
    { id: 'faqs', label: 'FAQ Chatbot', icon: HelpCircle },
    { id: 'reviews', label: 'Ulasan', icon: MessageSquare, badge: pendingReviewsCount },
    { id: 'pricing', label: 'Pengaturan Tarif', icon: Settings },
  ];

  // =========================================================================
  // HALAMAN MASUK / LOGIN DEDIKASI (RINGKAS & SIAP SATU TANGAN DI HP)
  // =========================================================================
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
        <header className="h-14 sm:h-16 border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <Logo className="h-8 sm:h-10" showSubtitle={false} lightMode={false} />
            <span className="hidden sm:inline type-caption font-semibold text-slate-600 border-l border-slate-200 pl-3 truncate">
              Konsol Pengelola Resmi
            </span>
          </div>
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 min-h-[40px] px-3 rounded-lg hover:bg-slate-100 border border-slate-200 sm:border-transparent sm:hover:border-slate-200 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="sm:hidden">Web Utama</span>
            <span className="hidden sm:inline">Kembali ke Website Utama</span>
          </button>
        </header>

        <div className="flex-1 flex flex-col lg:flex-row">
          <div className="hidden lg:flex lg:w-3/5 p-12 lg:p-16 flex-col justify-between border-r border-slate-200 bg-brand-primary text-white">
            <div className="space-y-6 max-w-xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-white/10 border border-white/20 text-brand-lime type-caption font-semibold uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5 text-brand-lime" />
                <span>PT Sawah Jaya Trans · Surabaya EV Rent</span>
              </div>
              <h1 className="type-h2 font-extrabold text-white">
                Konsol Operasional &amp; Manajemen Pemesanan Mobil Listrik
              </h1>
              <p className="type-body text-slate-200 leading-relaxed">
                Akses terpusat untuk memantau analitik pendapatan terverifikasi ArtoPay, ketersediaan unit mobil listrik VinFast VF e34, kalender booking harian, rute layanan Travel, status transaksi &amp; webhook otomatis, serta pengaturan tarif operasional Surabaya &amp; Sidoarjo.
              </p>
            </div>
            <div className="pt-8 type-caption text-slate-300 num-tabular">
              Sistem Terverifikasi · Enkripsi TLS 256-Bit
            </div>
          </div>

          <div className="flex-1 lg:w-2/5 p-4 sm:p-10 lg:p-16 flex items-center justify-center bg-slate-50">
            <div className="w-full max-w-sm bg-white p-5 sm:p-8 rounded-2xl border border-slate-200 shadow-xs space-y-5">
              <div className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                <ShieldCheck className="w-3.5 h-3.5 text-brand-emerald" />
                <span>Admin Surabaya EV Rent</span>
              </div>
              <div>
                <h2 className="font-display text-xl font-extrabold text-slate-900">Otentikasi Pengelola</h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  Masukkan PIN keamanan untuk membuka akses administrasi
                </p>
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="text-xs font-semibold text-slate-700 mb-1.5 flex items-center justify-between gap-2">
                    <span>PIN Keamanan Admin</span>
                    <span className="text-[11px] text-slate-500 num-tabular">Default: admin2026</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showPin ? 'text' : 'password'}
                      required
                      value={adminPin}
                      onChange={e => setAdminPin(e.target.value)}
                      placeholder="admin2026"
                      className="w-full h-12 px-3.5 pr-24 text-sm rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 num-tabular tracking-wider focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin(!showPin)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-9 px-2.5 font-display text-xs font-semibold text-slate-600 hover:text-brand-emerald cursor-pointer"
                    >
                      {showPin ? 'Sembunyikan' : 'Tampilkan'}
                    </button>
                  </div>
                </div>

                {authError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{authError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="w-full h-12 px-4 font-display font-bold text-sm text-white bg-brand-emerald hover:bg-brand-emerald-hover disabled:bg-slate-200 disabled:text-slate-500 rounded-xl transition-all shadow-xs cursor-pointer flex items-center justify-center gap-2"
                >
                  {isLoggingIn ? <Loader2 className="w-4 h-4 animate-spin text-white" /> : <KeyRound className="w-4 h-4 text-white" />}
                  <span>Buka Konsol Pengelola</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // HALAMAN UTAMA WORKSPACE ADMIN
  // =========================================================================
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      {/* Top Header */}
      <header className="h-14 sm:h-16 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between sticky top-0 z-30 shrink-0 gap-2">
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 border border-transparent hover:border-slate-200 transition-colors shrink-0 cursor-pointer"
            title="Kembali ke Web Publik"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Web Publik</span>
          </button>

          <div className="h-4 w-px bg-slate-200 hidden sm:block shrink-0" />

          {/* Breadcrumb */}
          <div className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm min-w-0">
            <span className="font-display font-bold text-slate-900 tracking-tight truncate hidden sm:inline">
              Surabaya EV Rent
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:inline" />
            <span className="font-display text-brand-emerald font-extrabold truncate text-sm sm:text-sm">
              {navItems.find(item => item.id === activeTab)?.label}
            </span>
          </div>
        </div>

        {/* Notifikasi Lonceng & Aksi Profil */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          {/* Lonceng Notifikasi Order Baru */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => setShowNotificationDropdown(!showNotificationDropdown)}
              className="relative w-10 h-10 flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              title="Notifikasi Pemesanan Baru"
              aria-label="Notifikasi Pemesanan Baru"
            >
              <Bell className="w-5 h-5" />
              {pendingBookings.length > 0 && (
                <span className="absolute top-1 right-1 min-w-[17px] h-[17px] px-1 bg-rose-600 text-white font-display text-[10px] font-extrabold num-tabular rounded-full flex items-center justify-center">
                  {pendingBookings.length}
                </span>
              )}
            </button>

            {/* Dropdown Notifikasi Responsif (Aman di 360px HP & Desktop) */}
            {showNotificationDropdown && (
              <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-xl p-4 z-50 space-y-3">
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                  <span className="font-display text-sm font-bold text-slate-900 flex items-center gap-1.5 num-tabular">
                    <Bell className="w-4 h-4 text-brand-emerald" />
                    <span>Order Masuk ({pendingBookings.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNotificationDropdown(false)}
                    className="w-8 h-8 flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
                    aria-label="Tutup notifikasi"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="max-h-72 overflow-y-auto space-y-2">
                  {pendingBookings.length === 0 ? (
                    <div className="p-4 text-center text-xs sm:text-sm text-slate-500">
                      Tidak ada pesanan baru yang menunggu tindakan saat ini.
                    </div>
                  ) : (
                    pendingBookings.map(b => (
                      <div
                        key={b.id}
                        onClick={() => {
                          setSelectedBookingDetail(b);
                          setActiveTab('bookings');
                          setShowNotificationDropdown(false);
                        }}
                        className="p-3 rounded-xl bg-slate-50 hover:bg-emerald-50/70 border border-slate-200 hover:border-emerald-200 cursor-pointer transition-colors space-y-1"
                      >
                        <div className="flex justify-between items-start gap-2">
                          <span className="font-display font-bold text-sm text-slate-900 truncate">
                            {b.customer_name}
                          </span>
                          <span className="font-display text-xs font-bold text-brand-emerald num-tabular shrink-0">
                            Rp{b.total_amount?.toLocaleString('id-ID')}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 num-tabular">
                          {b.service_type === 'travel' ? `Travel ${b.travel_city_name || b.city}` : b.vehicle_model || 'VinFast'} · {b.booking_date} ({b.booking_time} WIB)
                        </div>
                        <div className="flex items-center justify-between pt-1 text-xs">
                          <span className="text-amber-700 font-semibold">
                            Menunggu Bayar
                          </span>
                          <span className="font-display text-brand-teal font-bold hover:underline">
                            Lihat Order →
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsAuthenticated(false)}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] font-display text-xs font-bold text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Kunci &amp; Keluar</span>
          </button>
        </div>
      </header>

      {/* Main Container: Sidebar di Samping + Content Viewport */}
      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Desktop Sidebar di Samping (240px) */}
        <aside className="hidden lg:flex w-60 bg-white border-r border-slate-200 p-4 flex-col justify-between shrink-0">
          <div className="space-y-5">
            <div className="type-caption font-bold uppercase tracking-widest text-slate-500 px-3 pb-2.5 border-b border-slate-100">
              Menu Pengelola
            </div>

            <nav className="space-y-1">
              {navItems.map(item => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id as any);
                      setSelectedBookingDetail(null);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl font-display text-sm text-left transition-all cursor-pointer border ${
                      isActive
                        ? 'bg-emerald-50 text-brand-emerald font-bold border-emerald-200 shadow-2xs'
                        : 'text-slate-600 font-semibold hover:text-slate-900 hover:bg-slate-100 border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-brand-emerald' : 'text-slate-500'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {item.badge ? (
                      <span className="px-1.5 py-0.5 font-display text-[10px] font-extrabold num-tabular rounded bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="pt-4 border-t border-slate-200 type-caption text-slate-600 space-y-1 px-2">
            <div className="font-display font-bold text-slate-900">PT Sawah Jaya Trans</div>
            <div className="text-brand-emerald font-semibold">Payment: ArtoPay Link</div>
            <div className="text-slate-500">Surabaya &amp; Sidoarjo</div>
          </div>
        </aside>

        {/* Content Viewport */}
        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 pb-24 lg:pb-8 overflow-x-hidden max-w-full bg-slate-50 text-slate-900">
          {actionNotice && (
            <div
              className={`mb-5 max-w-6xl p-3.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 shadow-2xs ${
                actionNotice.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {actionNotice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{actionNotice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionNotice(null)}
                className="text-slate-500 hover:text-slate-900 p-1 rounded-lg hover:bg-black/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {/* ========================================================================= */}
          {/* MENU 1: ANALITIK (MENGGANTIKAN OVERVIEW & LAPORAN) */}
          {/* ========================================================================= */}
          {activeTab === 'analytics' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                    Analitik &amp; Performa Penjualan
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Statistik pendapatan, performa per model mobil, dan distribusi kota operasional
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadAnalytics}
                  disabled={isLoadingAnalytics}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-slate-700 hover:text-slate-900 transition-colors min-h-[38px] self-start sm:self-auto cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-brand-emerald ${isLoadingAnalytics ? 'animate-spin' : ''}`} />
                  <span>Segarkan Analitik</span>
                </button>
              </div>

              {stats && (
                <>
                  {/* KPI Strip Utama */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs">
                      <span className="type-caption font-semibold text-slate-600 block">
                        Pendapatan Terverifikasi
                      </span>
                      <span className="font-display text-2xl font-extrabold text-brand-emerald mt-1 block num-tabular tracking-tight">
                        Rp{(stats.paymentMetrics?.verifiedRevenue ?? stats.totalRevenue ?? 0).toLocaleString('id-ID')}
                      </span>
                      <div className="type-helper text-slate-600 mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap justify-between gap-1 num-tabular">
                        <span>Rental: Rp{(stats.rentalRevenue ?? 0).toLocaleString('id-ID')}</span>
                        <span>Travel: Rp{(stats.travelRevenue ?? 0).toLocaleString('id-ID')}</span>
                      </div>
                    </div>

                    <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs">
                      <span className="type-caption font-semibold text-slate-600 block">
                        Total Transaksi &amp; Status
                      </span>
                      <span className="font-display text-2xl font-extrabold text-slate-900 mt-1 block num-tabular tracking-tight">
                        {stats.paymentMetrics?.totalTransactions ?? stats.totalBookings ?? 0} Transaksi
                      </span>
                      <div className="type-helper text-slate-600 mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap justify-between gap-1 num-tabular">
                        <span className="text-emerald-700 font-semibold">
                          Lunas: {stats.paymentMetrics?.paid ?? 0}
                        </span>
                        <span className="text-amber-700 font-semibold">
                          Pending: {stats.paymentMetrics?.pending ?? 0}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs">
                      <span className="type-caption font-semibold text-slate-600 block">
                        Gagal &amp; Kedaluwarsa
                      </span>
                      <span className="font-display text-2xl font-extrabold text-slate-900 mt-1 block num-tabular tracking-tight">
                        {(stats.paymentMetrics?.failed ?? 0) + (stats.paymentMetrics?.expired ?? 0)} Transaksi
                      </span>
                      <div className="type-helper text-slate-600 mt-2.5 pt-2.5 border-t border-slate-100 flex justify-between num-tabular">
                        <span className="text-rose-700 font-semibold">
                          Failed: {stats.paymentMetrics?.failed ?? 0}
                        </span>
                        <span className="text-slate-600">
                          Expired: {stats.paymentMetrics?.expired ?? 0}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs">
                      <span className="type-caption font-semibold text-slate-600 block">
                        Kesiapan Mobil Listrik
                      </span>
                      <span className="font-display text-2xl font-extrabold text-slate-900 mt-1 block num-tabular tracking-tight">
                        {stats.totalFleet} Unit EV
                      </span>
                      <div className="type-helper text-slate-600 mt-2.5 pt-2.5 border-t border-slate-100 flex justify-between num-tabular">
                        <span className="text-emerald-700 font-semibold">
                          {stats.availableFleetNow} Siap Jalan
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="text-amber-700 font-semibold">
                          {stats.maintenanceFleet} Perawatan
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Ringkasan Status Pembayaran Detail */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200">
                      <span className="text-xs font-medium text-slate-600 block">Total Transaksi</span>
                      <strong className="font-display text-xl font-extrabold text-slate-900 num-tabular mt-0.5 block">
                        {stats.paymentMetrics?.totalTransactions ?? 0}
                      </strong>
                    </div>
                    <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200">
                      <span className="text-xs font-semibold text-amber-800 block">Pending</span>
                      <strong className="font-display text-xl font-extrabold text-amber-900 num-tabular mt-0.5 block">
                        {stats.paymentMetrics?.pending ?? 0}
                      </strong>
                    </div>
                    <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200">
                      <span className="text-xs font-semibold text-emerald-800 block">Paid (Lunas)</span>
                      <strong className="font-display text-xl font-extrabold text-emerald-900 num-tabular mt-0.5 block">
                        {stats.paymentMetrics?.paid ?? 0}
                      </strong>
                    </div>
                    <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200">
                      <span className="text-xs font-semibold text-rose-800 block">Failed</span>
                      <strong className="font-display text-xl font-extrabold text-rose-900 num-tabular mt-0.5 block">
                        {stats.paymentMetrics?.failed ?? 0}
                      </strong>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-100/80 border border-slate-200">
                      <span className="text-xs font-semibold text-slate-600 block">Expired</span>
                      <strong className="font-display text-xl font-extrabold text-slate-800 num-tabular mt-0.5 block">
                        {stats.paymentMetrics?.expired ?? 0}
                      </strong>
                    </div>
                  </div>

                  {/* Status Integrasi ArtoPay Payment Link & Audit Webhook */}
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-5 sm:p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3.5 border-b border-slate-100 gap-2">
                      <div>
                        <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                          <CreditCard className="w-4 h-4 text-brand-emerald" />
                          <span>Integrasi Otomatis ArtoPay Payment Link</span>
                        </h2>
                        <p className="type-body-sm text-slate-600 mt-0.5">
                          Pembayaran diverifikasi otomatis melalui HMAC-SHA256 webhook ArtoPay tanpa upload bukti manual.
                        </p>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-lg font-display text-xs font-bold border self-start sm:self-auto ${
                          stats.gatewayStatus?.ready
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-900 border-amber-200'
                        }`}
                      >
                        {stats.gatewayStatus?.ready
                          ? `Aktif (${stats.gatewayStatus.env?.toUpperCase()})`
                          : stats.gatewayStatus?.configError
                          ? 'Konfigurasi Mode ArtoPay Tidak Cocok'
                          : 'Kredensial Secret Key ArtoPay Belum Diisi'}
                      </span>
                    </div>

                    {stats.gatewayStatus?.configError && (
                      <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{stats.gatewayStatus.configError}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                        <span className="text-slate-600 font-medium block">Mode &amp; Base URL ArtoPay</span>
                        <strong className="font-display text-slate-900 block uppercase text-sm">
                          {stats.gatewayStatus?.env || 'sandbox'}
                        </strong>
                        <span className="font-mono text-[11px] text-slate-600 break-all block">
                          {stats.gatewayStatus?.baseUrl || 'https://api-sandbox.arto-pay.com'}
                        </span>
                        {stats.gatewayStatus?.secretKeySource && (
                          <span className="font-mono text-[11px] text-emerald-700 font-semibold block">
                            Key: {stats.gatewayStatus.secretKeySource}
                          </span>
                        )}
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                        <span className="text-slate-600 font-medium block">Webhook &amp; Return URL Resmi</span>
                        <strong className="font-mono text-brand-emerald block text-xs">
                          POST /api/webhooks/artopay
                        </strong>
                        <span className="font-mono text-[11px] text-brand-teal block break-all">
                          Return: {stats.gatewayStatus?.recommendedReturnPath || '/payment/result'}
                        </span>
                        <span className="text-[11px] text-slate-600">
                          Signature: HMAC-SHA256 (X-Signature)
                        </span>
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                        <span className="text-slate-600 font-medium flex items-center gap-1.5">
                          <Database className="w-3.5 h-3.5 text-brand-teal" />
                          <span>Penyimpanan Database</span>
                        </span>
                        <strong className="font-display text-slate-900 block text-sm">
                          {stats.databaseMode === 'turso-libsql'
                            ? 'Turso / LibSQL (Persisten)'
                            : stats.databaseMode === 'local-sqlite'
                            ? 'SQLite Lokal (./data/sjtrans.db)'
                            : 'SQLite Sementara (/tmp)'}
                        </strong>
                        <span className="text-[11px] text-slate-600">
                          {stats.persistentDatabase
                            ? 'Data tersimpan permanen'
                            : 'Isi TURSO_DATABASE_URL untuk Vercel'}
                        </span>
                      </div>
                    </div>

                    {/* Log Callback Webhook Terkini */}
                    {Array.isArray(stats.recentCallbacks) && stats.recentCallbacks.length > 0 && (
                      <div className="pt-2 space-y-2">
                        <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-700">
                          Audit Log Callback Webhook Terkini
                        </h3>

                        {/* Mobile Card Stack */}
                        <div className="md:hidden space-y-2">
                          {stats.recentCallbacks.slice(0, 8).map((cb: any) => (
                            <div key={cb.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-display font-bold text-slate-900 num-tabular truncate">
                                  {cb.booking_number || '-'}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold border shrink-0 ${
                                    cb.signature_valid
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-rose-50 text-rose-800 border-rose-200'
                                  }`}
                                >
                                  {cb.signature_valid ? 'VALID' : 'INVALID'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 num-tabular">
                                <span>{cb.event_status || '-'} · {cb.processing_status}</span>
                                <span className="shrink-0">{cb.received_at ? new Date(cb.received_at).toLocaleDateString('id-ID') : '-'}</span>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Desktop Table */}
                        <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
                          <table className="w-full text-left text-xs text-slate-700 min-w-[600px]">
                            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                              <tr>
                                <th className="p-2.5">Waktu</th>
                                <th className="p-2.5">No. Booking</th>
                                <th className="p-2.5">Status Event</th>
                                <th className="p-2.5">Signature</th>
                                <th className="p-2.5">Hasil Proses</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 num-tabular bg-white">
                              {stats.recentCallbacks.slice(0, 8).map((cb: any) => (
                                <tr key={cb.id} className="hover:bg-slate-50">
                                  <td className="p-2.5 text-slate-600">
                                    {cb.received_at ? new Date(cb.received_at).toLocaleString('id-ID') : '-'}
                                  </td>
                                  <td className="p-2.5 font-display font-bold text-slate-900">
                                    {cb.booking_number || '-'}
                                  </td>
                                  <td className="p-2.5 text-slate-700">{cb.event_status || '-'}</td>
                                  <td className="p-2.5">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                        cb.signature_valid
                                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                          : 'bg-rose-50 text-rose-800 border-rose-200'
                                      }`}
                                    >
                                      {cb.signature_valid ? 'VALID' : 'INVALID'}
                                    </span>
                                  </td>
                                  <td className="p-2.5 font-mono text-[11px] text-slate-700">
                                    {cb.processing_status}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Diagnostik Validasi URL Pembayaran ArtoPay */}
                    {Array.isArray(stats.paymentUrlDiagnostics) &&
                      stats.paymentUrlDiagnostics.length > 0 && (
                        <div className="pt-2 space-y-2">
                          <h3 className="font-display text-xs font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                            <span>Diagnostik Validasi URL Pembayaran ArtoPay</span>
                          </h3>

                          {/* Mobile Cards */}
                          <div className="md:hidden space-y-2">
                            {stats.paymentUrlDiagnostics.map((diag: any) => (
                              <div key={diag.id} className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 text-xs space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-display font-bold text-slate-900">{diag.bookingNumber || '-'}</span>
                                  <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                                    {diag.code}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-700 leading-relaxed">{diag.reason || '-'}</div>
                                <div className="font-mono text-[10px] text-slate-500 break-all">
                                  {diag.urlFieldName || '-'} · {diag.hostname || '-'}
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* Desktop Table */}
                          <div className="hidden md:block overflow-x-auto rounded-xl border border-amber-200">
                            <table className="w-full text-left text-xs text-slate-700 min-w-[680px]">
                              <thead className="bg-amber-50/70 border-b border-amber-200 text-amber-900 font-bold">
                                <tr>
                                  <th className="p-2.5">Waktu &amp; Booking</th>
                                  <th className="p-2.5">Kode</th>
                                  <th className="p-2.5">Field URL</th>
                                  <th className="p-2.5">Protocol</th>
                                  <th className="p-2.5">Hostname</th>
                                  <th className="p-2.5">Alasan Gagal Validasi</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 bg-white">
                                {stats.paymentUrlDiagnostics.map((diag: any) => (
                                  <tr key={diag.id} className="hover:bg-slate-50">
                                    <td className="p-2.5 text-slate-600 num-tabular whitespace-nowrap">
                                      <div>
                                        {diag.createdAt
                                          ? new Date(diag.createdAt).toLocaleString('id-ID')
                                          : '-'}
                                      </div>
                                      <div className="font-display font-bold text-slate-900">
                                        {diag.bookingNumber || '-'}
                                      </div>
                                    </td>
                                    <td className="p-2.5">
                                      <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200 whitespace-nowrap">
                                        {diag.code}
                                      </span>
                                    </td>
                                    <td className="p-2.5 font-mono text-[11px] text-slate-800">
                                      {diag.urlFieldName || '-'}
                                    </td>
                                    <td className="p-2.5 font-mono text-[11px] text-amber-800">
                                      {diag.protocol || '-'}
                                    </td>
                                    <td className="p-2.5 font-mono text-[11px] text-brand-teal">
                                      {diag.hostname || '-'}
                                    </td>
                                    <td className="p-2.5 text-slate-700 leading-relaxed">
                                      {diag.reason || '-'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* ========================================================================= */}
          {/* MENU 2: MOBIL (CRUD LENGKAP: TAMBAH, EDIT, HAPUS, KURANGI) */}
          {/* ========================================================================= */}
          {activeTab === 'vehicles' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                    Manajemen Mobil Listrik
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Model mobil resmi: VinFast VF e34. Unit dapat ditambah, diedit, atau dihapus.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenAddVehicle}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover text-white font-display font-bold text-xs shadow-2xs cursor-pointer min-h-[42px] transition-colors self-start sm:self-auto"
                >
                  <Car className="w-4 h-4" />
                  <span>Tambah Mobil Baru</span>
                </button>
              </div>

              {/* Form Tambah / Edit Mobil (Inline Halaman) */}
              {showVehicleForm && (
                <form
                  onSubmit={handleSaveVehicle}
                  className="p-5 sm:p-6 rounded-2xl bg-white border border-brand-emerald/40 shadow-xs space-y-4"
                >
                  <div className="flex justify-between items-center pb-3 border-b border-slate-100">
                    <h2 className="font-display text-sm font-bold uppercase tracking-wider text-brand-emerald">
                      {editingVehicleId ? 'Edit Data Mobil' : 'Pendaftaran Mobil Baru'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowVehicleForm(false)}
                      className="text-slate-500 hover:text-slate-900 hover:bg-slate-100 p-1.5 rounded-lg cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">Kode Unit *</label>
                      <input
                        type="text"
                        required
                        placeholder="SJT-VFE34-03"
                        value={vehicleFormData.code}
                        onChange={e => setVehicleFormData({ ...vehicleFormData, code: e.target.value })}
                        className="w-full h-11 px-3 text-sm rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">Model Mobil *</label>
                      <select
                        value={vehicleFormData.model}
                        onChange={e => setVehicleFormData({ ...vehicleFormData, model: e.target.value as any })}
                        className="w-full h-11 px-3 text-sm rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                      >
                        <option value="VinFast VF e34" className="bg-white text-slate-900">
                          VinFast VF e34 (Spacious SUV)
                        </option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">Nomor Polisi *</label>
                      <input
                        type="text"
                        required
                        placeholder="L 1826 EV"
                        value={vehicleFormData.plateNumber}
                        onChange={e => setVehicleFormData({ ...vehicleFormData, plateNumber: e.target.value })}
                        className="w-full h-11 px-3 text-sm rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">Kota Layanan *</label>
                      <select
                        value={vehicleFormData.city}
                        onChange={e => setVehicleFormData({ ...vehicleFormData, city: e.target.value as any })}
                        className="w-full h-11 px-3 text-sm rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                      >
                        <option value="Surabaya" className="bg-white text-slate-900">Surabaya</option>
                        <option value="Sidoarjo" className="bg-white text-slate-900">Sidoarjo</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setShowVehicleForm(false)}
                      className="w-full sm:w-auto px-4 min-h-[44px] text-xs sm:text-sm font-semibold bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 border border-slate-300 rounded-xl cursor-pointer transition-colors"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="w-full sm:w-auto px-5 min-h-[44px] text-xs sm:text-sm font-bold text-white bg-brand-emerald hover:bg-brand-emerald-hover rounded-xl cursor-pointer shadow-2xs transition-colors"
                    >
                      {editingVehicleId ? 'Simpan Perubahan' : 'Daftarkan Mobil'}
                    </button>
                  </div>
                </form>
              )}

              {/* Daftar Mobil Mobile Cards (Tanpa Scroll Horizontal) */}
              <div className="md:hidden space-y-3">
                {vehicles.map(v => (
                  <div key={v.id} className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-display font-extrabold text-base text-slate-900 num-tabular">
                          {v.plate_number}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          <span className="font-semibold text-brand-teal">{v.model}</span> · {v.code} · {v.city}
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold border shrink-0 ${
                          v.in_maintenance
                            ? 'bg-amber-50 text-amber-900 border-amber-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        {v.in_maintenance ? 'Perawatan' : 'Aktif'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => handleToggleMaintenance(v)}
                        className="min-h-[42px] px-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold cursor-pointer"
                      >
                        {v.in_maintenance ? 'Set Siap' : 'Perawatan'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEditVehicle(v)}
                        className="min-h-[42px] px-2 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-slate-600" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDeleteVehicle(v)}
                        className="min-h-[42px] px-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Tabel Daftar Mobil Desktop */}
              <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-x-auto">
                <table className="w-full text-left type-body-sm text-slate-700 min-w-[750px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs uppercase font-display font-bold">
                    <tr>
                      <th className="p-3.5">Kode Unit</th>
                      <th className="p-3.5">Jenis Model Mobil</th>
                      <th className="p-3.5">Nomor Polisi</th>
                      <th className="p-3.5">Kota Operasional</th>
                      <th className="p-3.5">Status Unit</th>
                      <th className="p-3.5 text-right">Aksi Kelola</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 num-tabular">
                    {vehicles.map(v => (
                      <tr key={v.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="p-3.5 font-display font-bold text-slate-900">{v.code}</td>
                        <td className="p-3.5">
                          <span className="font-display font-bold text-brand-teal">
                            {v.model}
                          </span>
                        </td>
                        <td className="p-3.5 font-display font-bold text-slate-900">{v.plate_number}</td>
                        <td className="p-3.5 text-slate-700">{v.city}</td>
                        <td className="p-3.5">
                          <span
                            className={`px-2.5 py-0.5 rounded font-sans text-xs font-semibold border ${
                              v.in_maintenance
                                ? 'bg-amber-50 text-amber-900 border-amber-200'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            }`}
                          >
                            {v.in_maintenance ? 'Perawatan / Bengkel' : 'Aktif / Siaga'}
                          </span>
                        </td>
                        <td className="p-3.5 text-right font-sans">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleMaintenance(v)}
                              className="text-xs px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 hover:text-slate-900 border border-slate-300 font-semibold cursor-pointer transition-colors"
                              title="Ganti status siaga atau perawatan"
                            >
                              {v.in_maintenance ? 'Set Siap' : 'Perawatan'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEditVehicle(v)}
                              className="text-xs px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 hover:text-slate-900 border border-slate-300 font-semibold cursor-pointer inline-flex items-center gap-1 transition-colors"
                              title="Edit data mobil"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-slate-600" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => requestDeleteVehicle(v)}
                              className="text-xs px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold cursor-pointer inline-flex items-center gap-1 transition-colors"
                              title="Hapus / Kurangi unit mobil"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* MENU 3: KALENDER BOOKING (BULANAN + KUOTA UNIT VF e34 / HARI) */}
          {/* ========================================================================= */}
          {activeTab === 'calendar' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                    Kalender Booking Bulanan
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Kapasitas {dailyCapacity} mobil/hari. Terlihat tanggal mana yang laku dan yang sepi beserta kuota VinFast VF e34.
                  </p>
                </div>

                {/* Kontrol Navigasi Bulan */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    className="p-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 cursor-pointer transition-colors"
                    title="Bulan Sebelumnya"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <span className="font-display font-bold text-sm text-slate-900 px-3 num-tabular">
                    {monthNames[calendarMonth]} {calendarYear}
                  </span>

                  <button
                    type="button"
                    onClick={handleNextMonth}
                    className="p-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 cursor-pointer transition-colors"
                    title="Bulan Berikutnya"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={handleJumpToday}
                    className="ml-2 px-3.5 py-2 rounded-xl bg-emerald-50 text-brand-emerald border border-emerald-200 hover:bg-emerald-100 font-display text-xs font-bold cursor-pointer transition-colors"
                  >
                    Hari Ini
                  </button>
                </div>
              </div>

              {/* Legenda Indikator */}
              <div className="p-3.5 rounded-2xl bg-white border border-slate-200 flex flex-wrap items-center justify-between type-caption text-slate-600 gap-3 shadow-2xs">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-brand-teal" />
                    <span className="font-medium text-slate-700">VinFast VF e34</span>
                  </div>
                  <div className="flex items-center gap-1.5 num-tabular">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                    <span className="font-medium text-slate-700">Penuh ({dailyCapacity}/{dailyCapacity} Unit)</span>
                  </div>
                </div>
                <div className="num-tabular text-slate-600">
                  Total Kapasitas:{' '}
                  <strong className="font-display text-slate-900">{dailyCapacity} Unit EV Per Hari</strong>
                </div>
              </div>

              {/* Grid Kalender Bulanan */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-2.5 sm:p-5">
                {/* Header Hari (Ringkas di HP agar tidak pecah di 360px) */}
                <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center font-display text-[11px] sm:text-xs font-bold text-slate-600 pb-2 border-b border-slate-200">
                  <span><span className="sm:hidden">Sen</span><span className="hidden sm:inline">Senin</span></span>
                  <span><span className="sm:hidden">Sel</span><span className="hidden sm:inline">Selasa</span></span>
                  <span><span className="sm:hidden">Rab</span><span className="hidden sm:inline">Rabu</span></span>
                  <span><span className="sm:hidden">Kam</span><span className="hidden sm:inline">Kamis</span></span>
                  <span><span className="sm:hidden">Jum</span><span className="hidden sm:inline">Jumat</span></span>
                  <span className="text-amber-700"><span className="sm:hidden">Sab</span><span className="hidden sm:inline">Sabtu</span></span>
                  <span className="text-rose-700"><span className="sm:hidden">Min</span><span className="hidden sm:inline">Minggu</span></span>
                </div>

                {/* Sel Tanggal */}
                <div className="grid grid-cols-7 gap-1 sm:gap-2 pt-2">
                  {calendarDays.map((cell, idx) => {
                    if (!cell.isCurrentMonth) {
                      return (
                        <div
                          key={idx}
                          className="min-h-[60px] sm:min-h-[90px] rounded-xl bg-slate-50/70 border border-slate-100"
                        />
                      );
                    }

                    const isSelected = cell.dateStr === selectedCalendarDate;
                    const isFullyBooked = cell.totalBooked >= dailyCapacity;

                    return (
                      <div
                        key={idx}
                        onClick={() => setSelectedCalendarDate(cell.dateStr)}
                        className={`min-h-[60px] sm:min-h-[95px] p-1 sm:p-2 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                          isSelected
                            ? 'border-brand-emerald bg-emerald-50/70 ring-2 ring-brand-emerald/20'
                            : cell.totalBooked > 0
                            ? 'border-slate-300 bg-white hover:bg-slate-50'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-0.5">
                          <span
                            className={`font-display text-[11px] sm:text-xs font-bold num-tabular ${
                              cell.isToday
                                ? 'w-5 h-5 rounded-full bg-brand-emerald text-white flex items-center justify-center font-extrabold'
                                : isSelected
                                ? 'text-brand-emerald font-extrabold'
                                : 'text-slate-800'
                            }`}
                          >
                            {cell.dateNumber}
                          </span>

                          {cell.totalBooked > 0 && (
                            <span
                              className={`font-display text-[9px] sm:text-[10px] font-bold num-tabular px-1 sm:px-1.5 py-0.5 rounded border ${
                                isFullyBooked
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {cell.totalBooked}/{dailyCapacity}
                            </span>
                          )}
                        </div>

                        {/* Rincian Mobil Terisi */}
                        <div className="space-y-1 mt-1">
                          {cell.totalBooked === 0 ? (
                            <span className="text-[9px] sm:text-[10px] text-slate-500 block truncate num-tabular">
                              <span className="sm:hidden">{dailyCapacity} Free</span>
                              <span className="hidden sm:inline">{dailyCapacity} Kosong</span>
                            </span>
                          ) : (
                            <>
                              {cell.vfe34Count > 0 && (
                                <div className="text-[9px] sm:text-[10px] font-semibold text-brand-teal bg-brand-mint px-1 sm:px-1.5 py-0.5 rounded truncate border border-brand-teal/25 num-tabular">
                                  e34: {cell.vfe34Count}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Rincian Pemesanan Tanggal Terpilih di Kalender (Inline Bawah) */}
              <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 gap-2">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2 num-tabular">
                      <Calendar className="w-4 h-4 text-brand-emerald" />
                      <span>Rincian Tanggal: {selectedCalendarDate}</span>
                    </h2>
                    <p className="type-body-sm text-slate-600 mt-0.5 num-tabular">
                      {selectedDateBookings.length} dari {dailyCapacity} unit mobil telah terpesan pada tanggal ini
                    </p>
                  </div>
                  <div className="type-body-sm text-slate-700 num-tabular">
                    Sisa Unit Tersedia:{' '}
                    <strong className="font-display text-brand-emerald">
                      {Math.max(0, dailyCapacity - selectedDateBookings.length)} Unit
                    </strong>
                  </div>
                </div>

                {selectedDateBookings.length === 0 ? (
                  <div className="p-8 text-center type-body-sm text-slate-600 bg-slate-50 rounded-xl border border-slate-100">
                    Belum ada penyewaan pada tanggal ini. Seluruh {dailyCapacity} armada VinFast VF e34 dalam posisi siap jalan.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {selectedDateBookings.map(b => (
                      <div
                        key={b.id}
                        className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs"
                      >
                        <div className="flex justify-between items-start gap-2">
                          <span className="font-display font-bold text-slate-900 num-tabular">
                            {b.booking_number}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded font-sans text-[10px] font-semibold border ${
                              b.booking_status === 'confirmed' || b.payment_status === 'paid'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-900 border-amber-200'
                            }`}
                          >
                            {b.booking_status === 'confirmed' ? 'Lunas / Terkonfirmasi' : 'Menunggu Konfirmasi'}
                          </span>
                        </div>
                        <div>
                          <strong className="font-display text-slate-900 block text-sm">
                            {b.customer_name}
                          </strong>
                          <span className="type-caption text-brand-emerald font-semibold num-tabular">
                            {b.customer_phone}
                          </span>
                        </div>
                        <div className="text-slate-600 type-helper pt-1.5 border-t border-slate-200 num-tabular">
                          <span>
                            {b.vehicle_model} · Mulai {b.booking_time} WIB
                          </span>
                          <strong className="block font-display text-sm text-slate-900 mt-0.5">
                            Rp{b.total_amount?.toLocaleString('id-ID')}
                          </strong>
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedBookingDetail(b);
                              setActiveTab('bookings');
                            }}
                            className="font-display text-xs text-brand-emerald font-bold hover:underline cursor-pointer"
                          >
                            Buka Detail &amp; Dispatch →
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* MENU 4: DATA PEMESANAN (DISPATCH DRIVER & BUKTI TERINTEGRASI) */}
          {/* ========================================================================= */}
          {activeTab === 'bookings' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                    Data Pemesanan &amp; Transaksi ArtoPay
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Status pembayaran terverifikasi otomatis oleh webhook ArtoPay, follow-up WhatsApp, dan penugasan driver
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover text-white font-display font-bold text-xs shadow-2xs cursor-pointer min-h-[42px] self-start sm:self-auto transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Ekspor CSV</span>
                </button>
              </div>

              {/* Panel Detail & Dispatch Driver Pelanggan (Inline Halaman) */}
              {selectedBookingDetail && (
                <div className="p-5 sm:p-6 rounded-2xl bg-white border-2 border-brand-emerald/35 shadow-sm space-y-5">
                  <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-5 h-5 text-brand-emerald shrink-0" />
                      <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
                        Detail Pemesanan: {selectedBookingDetail.customer_name} ({selectedBookingDetail.booking_number})
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedBookingDetail(null)}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-700 hover:text-slate-900 transition-colors cursor-pointer shrink-0"
                    >
                      Tutup Detail
                    </button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
                    {/* Kolom 1: Informasi Pelanggan & Booking */}
                    <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200 type-body-sm">
                      <span className="type-caption font-bold uppercase tracking-wider text-slate-600 block pb-1.5 border-b border-slate-200">
                        Data Pelanggan &amp; Rute
                      </span>
                      <div className="space-y-2.5">
                        <div>
                          <span className="text-slate-500 block text-xs">Nama Lengkap</span>
                          <strong className="font-display text-slate-900 text-sm">
                            {selectedBookingDetail.customer_name}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-xs">Nomor WhatsApp</span>
                          <span className="font-display text-brand-emerald font-bold num-tabular">
                            {selectedBookingDetail.customer_phone}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-xs">
                            {selectedBookingDetail.service_type === 'travel'
                              ? 'Titik Keberangkatan (Tetap)'
                              : 'Alamat Penjemputan'}
                          </span>
                          <span className="text-slate-800 leading-relaxed block">
                            {selectedBookingDetail.pickup_address}
                          </span>
                        </div>
                        {selectedBookingDetail.service_type === 'travel' && (
                          <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200 space-y-1 text-xs">
                            <span className="text-brand-emerald font-bold block">
                              Tujuan Travel: {selectedBookingDetail.travel_city_name || selectedBookingDetail.city}
                              {selectedBookingDetail.travel_province_name
                                ? `, ${selectedBookingDetail.travel_province_name}`
                                : ''}
                            </span>
                            <span className="text-slate-800 block">
                              Tipe: {selectedBookingDetail.travel_trip_type === 'round_trip' ? 'Pulang-Pergi (PP)' : 'Sekali Jalan'} ·{' '}
                              {selectedBookingDetail.passenger_count || 1} Penumpang
                            </span>
                            {selectedBookingDetail.travel_trip_type === 'round_trip' &&
                              selectedBookingDetail.travel_return_date && (
                                <span className="text-emerald-800 font-semibold block num-tabular">
                                  Jadwal Pulang (PP): {selectedBookingDetail.travel_return_date}
                                  {selectedBookingDetail.travel_return_time
                                    ? ` · ${selectedBookingDetail.travel_return_time} WIB`
                                    : ' · Fleksibel'}
                                </span>
                              )}
                            {selectedBookingDetail.travel_total_distance_km ? (
                              <span className="text-slate-600 block num-tabular">
                                Jarak Jalan: {Number(selectedBookingDetail.travel_total_distance_km).toFixed(1)} km (
                                {selectedBookingDetail.travel_total_duration_min || '-'} menit)
                              </span>
                            ) : null}
                          </div>
                        )}
                        {selectedBookingDetail.notes && (
                          <div>
                            <span className="text-slate-500 block text-xs">Keterangan / Patokan</span>
                            <span className="text-slate-700 italic">{selectedBookingDetail.notes}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Kolom 2: Dispatch Driver H-1 */}
                    <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200 type-body-sm">
                      <span className="type-caption font-bold uppercase tracking-wider text-brand-emerald pb-1.5 border-b border-slate-200 flex items-center justify-between">
                        <span>Dispatcher Driver (H-1)</span>
                        <UserCheck className="w-4 h-4 text-brand-emerald" />
                      </span>
                      <div className="space-y-2.5">
                        <div>
                          <span className="text-slate-500 block text-xs">Driver Bertugas</span>
                          <strong className="font-display text-slate-900">
                            {selectedBookingDetail.assigned_driver_name || 'Driver Siaga Surabaya EV Rent'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-xs">Armada Kendaraan</span>
                          <span className="text-slate-800 num-tabular">
                            {selectedBookingDetail.vehicle_model || 'VinFast VF e34'} (
                            {selectedBookingDetail.plate_number || 'L 1855 EV'})
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-xs">Jadwal Penjemputan</span>
                          <span className="text-slate-800 font-medium num-tabular">
                            {selectedBookingDetail.booking_date} · {selectedBookingDetail.booking_time} WIB
                          </span>
                        </div>
                        <div className="pt-2 border-t border-slate-200">
                          <span className="text-slate-500 block text-xs mb-1.5">Status Kesiapan Pengemudi</span>
                          <span className="inline-block px-2.5 py-0.5 rounded font-sans text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            ✓ Siap Bertugas &amp; Telah Dijadwalkan
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Kolom 3: Status Pembayaran ArtoPay & Webhook */}
                    <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200 type-body-sm">
                      <span className="type-caption font-bold uppercase tracking-wider text-slate-600 block pb-1.5 border-b border-slate-200">
                        Detail Transaksi ArtoPay
                      </span>
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-slate-600 font-medium">Total Tagihan</span>
                        <span className="font-display font-extrabold text-brand-emerald num-tabular text-base">
                          Rp{selectedBookingDetail.total_amount?.toLocaleString('id-ID')}
                        </span>
                      </div>

                      <div className="space-y-1.5 text-xs pt-2 border-t border-slate-200">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Provider</span>
                          <span className="font-semibold text-slate-900 uppercase">
                            {selectedBookingDetail.payment_provider || 'artopay'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Status Pembayaran</span>
                          <span
                            className={`font-display font-bold uppercase ${
                              selectedBookingDetail.payment_status === 'paid'
                                ? 'text-emerald-700'
                                : selectedBookingDetail.payment_status === 'failed'
                                ? 'text-rose-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {selectedBookingDetail.payment_status === 'paid'
                              ? 'PAID (LUNAS)'
                              : selectedBookingDetail.payment_status}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">No. Invoice</span>
                          <span className="font-mono text-[11px] font-semibold text-brand-emerald text-right break-all">
                            {selectedBookingDetail.invoice_number ||
                              (selectedBookingDetail.payment_status === 'paid'
                                ? `INV-${selectedBookingDetail.booking_number}`
                                : '-')}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">ID Transaksi ArtoPay</span>
                          <span className="font-mono text-[11px] text-slate-800 text-right break-all">
                            {selectedBookingDetail.provider_transaction_id || '-'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Metode Bayar</span>
                          <span className="font-semibold text-slate-800 text-right">
                            {selectedBookingDetail.payment_method || '-'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Waktu Bayar</span>
                          <span className="text-slate-800 num-tabular text-right">
                            {selectedBookingDetail.payment_paid_at || selectedBookingDetail.paid_at
                              ? new Date(selectedBookingDetail.payment_paid_at || selectedBookingDetail.paid_at).toLocaleString('id-ID')
                              : '-'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Status Webhook</span>
                          <span className="font-mono text-[11px] font-semibold text-brand-teal uppercase">
                            {selectedBookingDetail.webhook_status || 'waiting'}
                          </span>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
                        Status <strong className="text-emerald-700">PAID</strong> ditetapkan otomatis setelah webhook ArtoPay terverifikasi (admin tidak dapat menandai lunas secara manual).
                      </div>

                      <div className="pt-1 space-y-2">
                        {selectedBookingDetail.payment_status === 'paid' && (
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={downloadingInvoiceKey === `${selectedBookingDetail.booking_number}:view`}
                              onClick={async () => {
                                const key = `${selectedBookingDetail.booking_number}:view`;
                                setDownloadingInvoiceKey(key);
                                setActionNotice(null);
                                try {
                                  await api.downloadAdminInvoicePdf(
                                    adminPin,
                                    selectedBookingDetail.booking_number,
                                    'view'
                                  );
                                } catch (err: any) {
                                  setActionNotice({
                                    type: 'error',
                                    text: err?.message || 'Gagal membuka Invoice PDF.',
                                  });
                                } finally {
                                  setDownloadingInvoiceKey(null);
                                }
                              }}
                              className="py-2.5 px-3 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                            >
                              {downloadingInvoiceKey === `${selectedBookingDetail.booking_number}:view` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-emerald" />
                              ) : (
                                <FileText className="w-3.5 h-3.5 text-brand-emerald" />
                              )}
                              <span>Lihat Invoice</span>
                            </button>

                            <button
                              type="button"
                              disabled={downloadingInvoiceKey === `${selectedBookingDetail.booking_number}:download`}
                              onClick={async () => {
                                const key = `${selectedBookingDetail.booking_number}:download`;
                                setDownloadingInvoiceKey(key);
                                setActionNotice(null);
                                try {
                                  await api.downloadAdminInvoicePdf(
                                    adminPin,
                                    selectedBookingDetail.booking_number,
                                    'download'
                                  );
                                  setActionNotice({
                                    type: 'success',
                                    text: `Invoice PDF untuk ${selectedBookingDetail.booking_number} berhasil diunduh.`,
                                  });
                                } catch (err: any) {
                                  setActionNotice({
                                    type: 'error',
                                    text: err?.message || 'Gagal mengunduh Invoice PDF.',
                                  });
                                } finally {
                                  setDownloadingInvoiceKey(null);
                                }
                              }}
                              className="py-2.5 px-3 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                            >
                              {downloadingInvoiceKey === `${selectedBookingDetail.booking_number}:download` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                              ) : (
                                <Download className="w-3.5 h-3.5 text-white" />
                              )}
                              <span>Unduh PDF</span>
                            </button>
                          </div>
                        )}

                        {selectedBookingDetail.booking_status !== 'cancelled' && selectedBookingDetail.payment_status !== 'paid' && (
                          <button
                            type="button"
                            disabled={cancellingBookingId === selectedBookingDetail.id}
                            onClick={() => requestCancelBooking(selectedBookingDetail)}
                            className="w-full min-h-[44px] py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                          >
                            {cancellingBookingId === selectedBookingDetail.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <XCircle className="w-4 h-4" />
                            )}
                            <span>Batalkan Pesanan &amp; Lepas Unit</span>
                          </button>
                        )}

                        <a
                          href={`https://wa.me/${(selectedBookingDetail.customer_phone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                            `Halo Kak ${selectedBookingDetail.customer_name}, kami dari Surabaya EV Rent terkait pesanan No. Booking ${selectedBookingDetail.booking_number} (${selectedBookingDetail.booking_date}).`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <ExternalLink className="w-4 h-4 text-brand-emerald" />
                          <span>Follow-up WhatsApp Pelanggan</span>
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Filter Bar */}
              <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5 text-xs">
                <div className="relative col-span-2 sm:flex-1 sm:min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Cari No. Booking / Nama / ID..."
                    value={bookingSearch}
                    onChange={e => setBookingSearch(e.target.value)}
                    className="w-full h-11 pl-9 pr-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                  />
                </div>
                <select
                  value={bookingFilterService}
                  onChange={e => setBookingFilterService(e.target.value)}
                  className="h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                >
                  <option value="" className="bg-white text-slate-900">Semua Layanan</option>
                  <option value="rental" className="bg-white text-slate-900">Rental Mobil</option>
                  <option value="travel" className="bg-white text-slate-900">Travel</option>
                </select>
                <select
                  value={bookingFilterCity}
                  onChange={e => setBookingFilterCity(e.target.value)}
                  className="h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                >
                  <option value="" className="bg-white text-slate-900">Semua Kota</option>
                  <option value="Surabaya" className="bg-white text-slate-900">Surabaya</option>
                  <option value="Sidoarjo" className="bg-white text-slate-900">Sidoarjo</option>
                </select>
                <select
                  value={bookingFilterPaymentStatus}
                  onChange={e => setBookingFilterPaymentStatus(e.target.value)}
                  className="col-span-2 sm:col-span-1 h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                >
                  <option value="" className="bg-white text-slate-900">Semua Status Bayar</option>
                  <option value="paid" className="bg-white text-slate-900">Lunas (Paid)</option>
                  <option value="pending" className="bg-white text-slate-900">Pending</option>
                  <option value="failed" className="bg-white text-slate-900">Failed</option>
                  <option value="expired" className="bg-white text-slate-900">Expired</option>
                  <option value="cancelled" className="bg-white text-slate-900">Cancelled</option>
                </select>
                <button
                  type="button"
                  onClick={loadBookings}
                  className="col-span-2 sm:col-span-1 h-11 px-5 bg-brand-emerald hover:bg-brand-emerald-hover text-white rounded-xl font-display font-bold flex items-center justify-center cursor-pointer transition-colors shadow-2xs"
                >
                  Terapkan Filter
                </button>
              </div>

              {/* Daftar Pemesanan Mobile Cards (Tanpa Scroll Horizontal) */}
              <div className="md:hidden space-y-3">
                {bookings.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-600 bg-white rounded-2xl border border-slate-200">
                    Belum ada data pemesanan yang cocok.
                  </div>
                ) : (
                  bookings.map(b => {
                    const isPaid = b.payment_status === 'paid';
                    const isFailed = b.payment_status === 'failed';
                    const isExpired = b.payment_status === 'expired';
                    const isCancelled = b.booking_status === 'cancelled' || b.payment_status === 'cancelled';
                    const waLink = `https://wa.me/${(b.customer_phone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                      `Halo Kak ${b.customer_name}, kami dari Surabaya EV Rent terkait pesanan No. Booking ${b.booking_number} tanggal ${b.booking_date}.`
                    )}`;

                    return (
                      <div key={b.id} className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-display font-extrabold text-sm text-slate-900 num-tabular">
                              {b.booking_number}
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5 truncate">
                              {b.customer_name} · <span className="num-tabular">{b.customer_phone}</span>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${
                              isPaid
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : isFailed
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : isExpired || isCancelled
                                ? 'bg-slate-100 text-slate-700 border-slate-200'
                                : 'bg-amber-50 text-amber-900 border-amber-200'
                            }`}
                          >
                            {isPaid
                              ? 'Lunas'
                              : isFailed
                              ? 'Gagal'
                              : isExpired
                              ? 'Kedaluwarsa'
                              : isCancelled
                              ? 'Dibatalkan'
                              : 'Pending'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-xs pt-2 border-t border-slate-100">
                          <div className="text-slate-700 min-w-0 truncate">
                            <span className="font-semibold text-slate-900">
                              {b.service_type === 'travel'
                                ? `Travel ${b.travel_city_name || b.city}`
                                : `Rental · ${b.city}`}
                            </span>
                            <span className="block text-[11px] text-slate-500 num-tabular">
                              {b.booking_date} · {b.booking_time} WIB
                            </span>
                          </div>
                          <div className="font-display font-extrabold text-sm text-brand-emerald num-tabular shrink-0">
                            Rp{b.total_amount?.toLocaleString('id-ID')}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setSelectedBookingDetail(b)}
                            className="flex-1 min-w-[80px] min-h-[42px] px-3 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-300 font-semibold text-xs cursor-pointer"
                          >
                            Detail
                          </button>

                          {isPaid && (
                            <button
                              type="button"
                              disabled={downloadingInvoiceKey === `${b.booking_number}:download`}
                              onClick={async () => {
                                const key = `${b.booking_number}:download`;
                                setDownloadingInvoiceKey(key);
                                setActionNotice(null);
                                try {
                                  await api.downloadAdminInvoicePdf(adminPin, b.booking_number, 'download');
                                  setActionNotice({
                                    type: 'success',
                                    text: `Invoice PDF untuk ${b.booking_number} berhasil diunduh.`,
                                  });
                                } catch (err: any) {
                                  setActionNotice({
                                    type: 'error',
                                    text: err?.message || 'Gagal mengunduh Invoice PDF.',
                                  });
                                } finally {
                                  setDownloadingInvoiceKey(null);
                                }
                              }}
                              className="flex-1 min-w-[90px] min-h-[42px] px-3 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-bold text-xs inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              {downloadingInvoiceKey === `${b.booking_number}:download` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              <span>Invoice</span>
                            </button>
                          )}

                          {!isPaid && !isCancelled && (
                            <button
                              type="button"
                              disabled={cancellingBookingId === b.id}
                              onClick={() => requestCancelBooking(b)}
                              className="min-h-[42px] px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs cursor-pointer disabled:opacity-50"
                            >
                              Batal
                            </button>
                          )}

                          <a
                            href={waLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[42px] px-3.5 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover text-white font-bold text-xs inline-flex items-center justify-center"
                          >
                            WA
                          </a>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Tabel Pemesanan Lengkap Desktop */}
              <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700 min-w-[960px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-display font-bold">
                    <tr>
                      <th className="p-3.5">No. Booking</th>
                      <th className="p-3.5">Layanan &amp; Kota</th>
                      <th className="p-3.5">Pelanggan</th>
                      <th className="p-3.5">Jadwal</th>
                      <th className="p-3.5">ArtoPay Tx ID &amp; Metode</th>
                      <th className="p-3.5">Total Tagihan</th>
                      <th className="p-3.5">Status &amp; Webhook</th>
                      <th className="p-3.5 text-right">Aksi Admin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bookings.map(b => {
                      const isPaid = b.payment_status === 'paid';
                      const isFailed = b.payment_status === 'failed';
                      const isExpired = b.payment_status === 'expired';
                      const isCancelled = b.booking_status === 'cancelled' || b.payment_status === 'cancelled';
                      const waLink = `https://wa.me/${(b.customer_phone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                        `Halo Kak ${b.customer_name}, kami dari Surabaya EV Rent terkait pesanan No. Booking ${b.booking_number} tanggal ${b.booking_date}.`
                      )}`;

                      return (
                        <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="p-3.5">
                            <span className="font-display font-bold text-slate-900 num-tabular block">
                              {b.booking_number}
                            </span>
                            {isPaid && (
                              <span className="font-mono text-[10px] font-semibold text-brand-emerald block">
                                {b.invoice_number || `INV-${b.booking_number}`}
                              </span>
                            )}
                            <span className="text-[10px] text-slate-500 uppercase">
                              {b.payment_provider || 'artopay'}
                            </span>
                          </td>
                          <td className="p-3.5">
                            {b.service_type === 'travel' ? (
                              <div className="space-y-0.5">
                                <span className="inline-block px-2 py-0.5 rounded bg-emerald-50 text-brand-emerald border border-emerald-200 font-display text-[10px] font-bold uppercase">
                                  Travel · {b.travel_trip_type === 'round_trip' ? 'PP' : 'Sekali Jalan'}
                                </span>
                                <span className="block text-slate-900 font-semibold">
                                  {b.travel_city_name || b.city}
                                  {b.travel_province_name ? `, ${b.travel_province_name}` : ''}
                                </span>
                                <span className="block text-[11px] text-slate-600 num-tabular">
                                  {b.passenger_count || 1} penumpang
                                  {b.travel_total_distance_km
                                    ? ` · ${Number(b.travel_total_distance_km).toFixed(1)} km`
                                    : ''}
                                </span>
                              </div>
                            ) : (
                              <div className="capitalize">
                                <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 font-display text-[10px] font-bold uppercase mb-0.5">
                                  {b.service_type === 'taxi' ? 'Taksi' : 'Rental Mobil'}
                                </span>
                                <span className="block text-slate-800 font-medium">{b.city}</span>
                              </div>
                            )}
                          </td>
                          <td className="p-3.5">
                            <strong className="font-display text-slate-900 block truncate">
                              {b.customer_name}
                            </strong>
                            <span className="type-helper text-slate-600 num-tabular">{b.customer_phone}</span>
                          </td>
                          <td className="p-3.5 num-tabular text-xs">
                            <span className="font-medium text-slate-900">{b.booking_date}</span>
                            <span className="text-slate-600 block">{b.booking_time} WIB</span>
                          </td>
                          <td className="p-3.5">
                            <span
                              className="font-mono text-[11px] text-slate-800 block max-w-[165px] truncate"
                              title={b.provider_transaction_id || '-'}
                            >
                              {b.provider_transaction_id || '-'}
                            </span>
                            <span className="text-[11px] text-slate-600 block">
                              {b.payment_method || 'Belum dibayar'}
                            </span>
                            {(b.payment_paid_at || b.paid_at) && (
                              <span className="text-[10px] text-emerald-700 font-medium num-tabular block">
                                {new Date(b.payment_paid_at || b.paid_at).toLocaleString('id-ID')}
                              </span>
                            )}
                          </td>
                          <td className="p-3.5 font-display font-bold text-slate-900 num-tabular">
                            Rp{b.total_amount?.toLocaleString('id-ID')}
                          </td>
                          <td className="p-3.5 space-y-1">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${
                                isPaid
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : isFailed
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : isExpired || isCancelled
                                  ? 'bg-slate-100 text-slate-700 border-slate-200'
                                  : 'bg-amber-50 text-amber-900 border-amber-200'
                              }`}
                            >
                              {isPaid
                                ? 'Lunas (Paid)'
                                : isFailed
                                ? 'Gagal (Failed)'
                                : isExpired
                                ? 'Kedaluwarsa'
                                : isCancelled
                                ? 'Dibatalkan'
                                : 'Pending'}
                            </span>
                            <span className="block text-[10px] font-mono text-slate-500">
                              wh: {b.webhook_status || 'waiting'}
                            </span>
                          </td>
                          <td className="p-3.5 text-right">
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setSelectedBookingDetail(b)}
                                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 hover:text-slate-900 border border-slate-300 font-semibold text-[11px] cursor-pointer transition-colors"
                                title="Buka Detail Pesanan & Transaksi ArtoPay"
                              >
                                Detail
                              </button>

                              {isPaid && (
                                <button
                                  type="button"
                                  disabled={downloadingInvoiceKey === `${b.booking_number}:download`}
                                  onClick={async () => {
                                    const key = `${b.booking_number}:download`;
                                    setDownloadingInvoiceKey(key);
                                    setActionNotice(null);
                                    try {
                                      await api.downloadAdminInvoicePdf(
                                        adminPin,
                                        b.booking_number,
                                        'download'
                                      );
                                      setActionNotice({
                                        type: 'success',
                                        text: `Invoice PDF untuk ${b.booking_number} berhasil diunduh.`,
                                      });
                                    } catch (err: any) {
                                      setActionNotice({
                                        type: 'error',
                                        text: err?.message || 'Gagal mengunduh Invoice PDF.',
                                      });
                                    } finally {
                                      setDownloadingInvoiceKey(null);
                                    }
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-brand-teal hover:bg-brand-teal-hover text-white font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 transition-colors"
                                  title="Unduh Invoice PDF Resmi"
                                >
                                  {downloadingInvoiceKey === `${b.booking_number}:download` ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Download className="w-3 h-3 text-white" />
                                  )}
                                  <span>Invoice</span>
                                </button>
                              )}

                              {!isPaid && !isCancelled && (
                                <button
                                  type="button"
                                  disabled={cancellingBookingId === b.id}
                                  onClick={() => requestCancelBooking(b)}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-[11px] transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  Batalkan
                                </button>
                              )}

                              <a
                                href={waLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1.5 rounded-lg bg-brand-emerald hover:bg-brand-emerald-hover text-white font-bold text-[11px] inline-flex items-center gap-1 transition-colors"
                                title="Kirim Pesan WhatsApp"
                              >
                                <span>WA</span>
                              </a>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* MENU BARU: MANAJEMEN TRAVEL (PROVINSI, KOTA/KABUPATEN, RUTE & JADWAL)     */}
          {/* ========================================================================= */}
          {activeTab === 'travel' && <AdminTravelManager adminPin={adminPin} />}

          {/* ========================================================================= */}
          {/* MENU: KELOLA FAQ EV RENT ASSISTANT                                        */}
          {/* ========================================================================= */}
          {activeTab === 'faqs' && <AdminFaqManager adminPin={adminPin} />}

          {/* ========================================================================= */}
          {/* MENU 5: PENGATURAN TARIF */}
          {/* ========================================================================= */}
          {activeTab === 'pricing' && (
            <div className="space-y-6 max-w-6xl">
              <div className="pb-4 border-b border-slate-200">
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                  Pengaturan Tarif Rental Mobil Listrik
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Penyesuaian harga sewa VinFast VF e34 untuk wilayah Surabaya &amp; Sidoarjo
                </p>
              </div>

              {/* Mobile Pricing Cards */}
              <div className="md:hidden space-y-3">
                {pricingList.map(p => (
                  <div key={p.id} className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-display font-bold text-sm text-slate-900">{p.vehicle_model}</div>
                        <div className="text-xs text-slate-600 mt-0.5 num-tabular">
                          {p.city} · {p.duration_hours} Jam · Maks {p.km_limit} km
                        </div>
                      </div>
                      {editPriceId !== p.id && (
                        <div className="font-display font-extrabold text-base text-brand-emerald num-tabular shrink-0">
                          Rp{p.price.toLocaleString('id-ID')}
                        </div>
                      )}
                    </div>

                    {editPriceId === p.id ? (
                      <div className="space-y-2.5 pt-2 border-t border-slate-100">
                        <input
                          type="number"
                          inputMode="numeric"
                          value={editPriceValue}
                          onChange={e => setEditPriceValue(Number(e.target.value))}
                          className="w-full h-11 px-3 text-sm rounded-xl border border-brand-emerald bg-white text-slate-900 font-bold num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald/20"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setEditPriceId(null)}
                            className="min-h-[44px] text-xs font-semibold bg-white text-slate-700 border border-slate-300 rounded-xl cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSavePrice(p.id)}
                            className="min-h-[44px] text-xs font-bold bg-brand-emerald text-white rounded-xl cursor-pointer"
                          >
                            Simpan Tarif
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditPriceId(p.id);
                          setEditPriceValue(p.price);
                        }}
                        className="w-full min-h-[44px] text-xs font-bold text-brand-emerald bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl cursor-pointer"
                      >
                        Ubah Tarif
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Pricing Table */}
              <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm text-slate-700 min-w-[650px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs uppercase font-display font-bold">
                    <tr>
                      <th className="p-3.5">Model Kendaraan</th>
                      <th className="p-3.5">Kota Layanan</th>
                      <th className="p-3.5">Durasi Sewa</th>
                      <th className="p-3.5">Batas Jarak</th>
                      <th className="p-3.5">Tarif Saat Ini</th>
                      <th className="p-3.5 text-right">Aksi Penyesuaian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 num-tabular">
                    {pricingList.map(p => (
                      <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="p-3.5 font-display font-bold text-slate-900">{p.vehicle_model}</td>
                        <td className="p-3.5 text-slate-700">{p.city}</td>
                        <td className="p-3.5 text-slate-700">{p.duration_hours} Jam</td>
                        <td className="p-3.5 text-slate-700">{p.km_limit} km</td>
                        <td className="p-3.5">
                          {editPriceId === p.id ? (
                            <input
                              type="number"
                              value={editPriceValue}
                              onChange={e => setEditPriceValue(Number(e.target.value))}
                              className="w-36 px-3 py-1.5 text-sm rounded-lg border border-brand-emerald bg-white text-slate-900 font-semibold num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald/20"
                            />
                          ) : (
                            <strong className="font-display font-bold text-brand-emerald">
                              Rp{p.price.toLocaleString('id-ID')}
                            </strong>
                          )}
                        </td>
                        <td className="p-3.5 text-right font-sans">
                          {editPriceId === p.id ? (
                            <div className="flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleSavePrice(p.id)}
                                className="px-3 py-1.5 text-xs bg-brand-emerald hover:bg-brand-emerald-hover text-white rounded-lg font-bold min-h-[32px] cursor-pointer transition-colors"
                              >
                                Simpan
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditPriceId(null)}
                                className="px-3 py-1.5 text-xs bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg font-semibold min-h-[32px] cursor-pointer transition-colors"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditPriceId(p.id);
                                setEditPriceValue(p.price);
                              }}
                              className="text-xs text-brand-emerald hover:bg-emerald-50 border border-emerald-200 rounded-lg font-bold px-3 py-1.5 min-h-[32px] cursor-pointer transition-colors"
                            >
                              Ubah Tarif
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* MENU MODERASI ULASAN PELANGGAN (PUBLISH / HAPUS) */}
          {/* ========================================================================= */}
          {activeTab === 'reviews' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h1 className="font-display text-lg sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                    Moderasi Ulasan Pelanggan
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Ulasan baru masuk ke daftar tunggu terlebih dahulu. Admin dapat mempublish atau menghapus ulasan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadReviews}
                  disabled={isLoadingReviews}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-slate-700 hover:text-slate-900 transition-colors min-h-[38px] self-start sm:self-auto cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-brand-emerald ${isLoadingReviews ? 'animate-spin' : ''}`} />
                  <span>Segarkan Ulasan</span>
                </button>
              </div>

              {/* Ringkasan Status Ulasan */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs">
                  <span className="type-caption font-semibold text-slate-600 block">Total Ulasan</span>
                  <span className="font-display text-2xl font-extrabold text-slate-900 mt-1 block num-tabular">
                    {reviewsList.length}
                  </span>
                </div>
                <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 shadow-2xs">
                  <span className="type-caption font-semibold text-amber-800 block">Menunggu Persetujuan</span>
                  <span className="font-display text-2xl font-extrabold text-amber-900 mt-1 block num-tabular">
                    {pendingReviewsCount}
                  </span>
                </div>
                <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 shadow-2xs">
                  <span className="type-caption font-semibold text-emerald-800 block">Tayang (Published)</span>
                  <span className="font-display text-2xl font-extrabold text-emerald-900 mt-1 block num-tabular">
                    {reviewsList.filter(r => r.status === 'published').length}
                  </span>
                </div>
              </div>

              {/* Daftar Ulasan */}
              <div className="space-y-3">
                {isLoadingReviews && reviewsList.length === 0 ? (
                  <div className="p-8 text-center type-body-sm text-slate-600 bg-white rounded-2xl border border-slate-200">
                    Memuat daftar ulasan pelanggan...
                  </div>
                ) : reviewsList.length === 0 ? (
                  <div className="p-8 text-center type-body-sm text-slate-600 bg-white rounded-2xl border border-slate-200">
                    Belum ada ulasan masuk.
                  </div>
                ) : (
                  reviewsList.map(r => {
                    const isPending = r.status === 'pending';
                    const isBusy = reviewActionId === r.id;
                    return (
                      <div
                        key={r.id}
                        className={`p-4 sm:p-5 rounded-2xl border shadow-2xs transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                          isPending ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="space-y-1.5 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display font-bold text-sm text-slate-900">
                              {r.customer_name}
                            </span>
                            <span className="type-caption text-slate-600">· {r.location}</span>
                            <div className="flex items-center gap-0.5 ml-1">
                              {Array.from({ length: 5 }).map((_, i) => (
                                <Star
                                  key={i}
                                  className={`w-3.5 h-3.5 ${
                                    i < (r.rating || 5)
                                      ? 'text-amber-500 fill-amber-400'
                                      : 'text-slate-300'
                                  }`}
                                />
                              ))}
                            </div>
                            {isPending ? (
                              <span className="px-2.5 py-0.5 font-sans text-xs font-semibold rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                                Menunggu Persetujuan
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 font-sans text-xs font-semibold rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                                Published
                              </span>
                            )}
                          </div>

                          <p className="type-body-sm text-slate-700 leading-relaxed">
                            &ldquo;{r.comment}&rdquo;
                          </p>

                          <div className="type-helper text-slate-500 num-tabular">
                            ID: {r.id} · Dikirim: {r.created_at}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isPending ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handlePublishReview(r.id, 'published')}
                              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer min-h-[44px]"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              <span>Publish</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handlePublishReview(r.id, 'pending')}
                              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 hover:text-slate-900 text-xs font-semibold border border-slate-300 transition-colors cursor-pointer min-h-[44px]"
                            >
                              <span>Sembunyikan</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => requestDeleteReview(r)}
                            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 border border-rose-200 text-xs font-bold transition-colors cursor-pointer min-h-[44px]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Navigasi Bawah Ergonomis Satu Tangan untuk HP (lg:hidden) */}
      <nav
        aria-label="Navigasi Admin Mobile"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-16">
          {[
            { id: 'analytics', label: 'Analitik', icon: TrendingUp },
            { id: 'bookings', label: 'Order', icon: FileText, badge: pendingBookings.length },
            { id: 'travel', label: 'Travel', icon: Compass },
            { id: 'vehicles', label: 'Mobil', icon: Car },
          ].map(item => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id as any);
                  setSelectedBookingDetail(null);
                  setShowMobileMoreSheet(false);
                }}
                className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-display transition-colors cursor-pointer ${
                  isActive ? 'text-brand-emerald font-bold' : 'text-slate-500 font-medium'
                }`}
              >
                <div className="relative">
                  <Icon className={`w-5 h-5 ${isActive ? 'text-brand-emerald' : 'text-slate-500'}`} />
                  {item.badge ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-extrabold num-tabular flex items-center justify-center">
                      {item.badge}
                    </span>
                  ) : null}
                </div>
                <span className="leading-none truncate max-w-full px-1">{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setShowMobileMoreSheet(true)}
            className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-display transition-colors cursor-pointer ${
              ['calendar', 'pricing', 'reviews', 'faqs'].includes(activeTab)
                ? 'text-brand-emerald font-bold'
                : 'text-slate-500 font-medium'
            }`}
          >
            <div className="relative">
              <Menu className="w-5 h-5" />
              {pendingReviewsCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-extrabold num-tabular flex items-center justify-center">
                  {pendingReviewsCount}
                </span>
              )}
            </div>
            <span className="leading-none">Lainnya</span>
          </button>
        </div>
      </nav>

      {/* Bottom Sheet Menu Lainnya (Mobile) */}
      {showMobileMoreSheet && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-end"
          onClick={() => setShowMobileMoreSheet(false)}
        >
          <div
            className="w-full bg-white rounded-t-2xl border-t border-slate-200 shadow-2xl p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-center pb-1">
              <div className="w-10 h-1 rounded-full bg-slate-300" />
            </div>

            <div className="flex items-center justify-between px-1">
              <span className="font-display text-sm font-bold text-slate-900">Menu Admin Lainnya</span>
              <button
                type="button"
                onClick={() => setShowMobileMoreSheet(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
                aria-label="Tutup menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              {[
                { id: 'faqs', label: 'FAQ Chatbot Assistant', icon: HelpCircle },
                { id: 'calendar', label: 'Kalender Booking', icon: Calendar },
                { id: 'pricing', label: 'Pengaturan Tarif Rental', icon: Settings },
                { id: 'reviews', label: 'Moderasi Ulasan', icon: MessageSquare, badge: pendingReviewsCount },
              ].map(item => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id as any);
                      setSelectedBookingDetail(null);
                      setShowMobileMoreSheet(false);
                    }}
                    className={`w-full min-h-[48px] px-3.5 rounded-xl flex items-center justify-between text-sm font-display font-semibold border transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-emerald-50 text-brand-emerald border-emerald-200 font-bold'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className={`w-4 h-4 ${isActive ? 'text-brand-emerald' : 'text-slate-600'}`} />
                      <span>{item.label}</span>
                    </span>
                    {item.badge ? (
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-xs font-extrabold num-tabular">
                        {item.badge}
                      </span>
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-200 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowMobileMoreSheet(false);
                  onBackHome();
                }}
                className="min-h-[46px] px-3 rounded-xl bg-white border border-slate-300 text-slate-700 font-display font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Web Publik</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileMoreSheet(false);
                  setIsAuthenticated(false);
                }}
                className="min-h-[46px] px-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-display font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Kunci &amp; Keluar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dialog Konfirmasi Hapus / Batalkan */}
      <AdminConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Konfirmasi'}
        tone={confirmState?.tone || 'danger'}
        loading={confirmLoading}
        onCancel={() => {
          if (!confirmLoading) setConfirmState(null);
        }}
        onConfirm={async () => {
          if (!confirmState) return;
          setConfirmLoading(true);
          try {
            await confirmState.onConfirm();
            setConfirmState(null);
          } finally {
            setConfirmLoading(false);
          }
        }}
      />
    </div>
  );
};
