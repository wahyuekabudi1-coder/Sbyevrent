import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ShieldCheck, TrendingUp, Car, Calendar, FileText, Settings,
  ArrowLeft, RefreshCw, Download, CheckCircle2,
  Loader2, KeyRound, ExternalLink, Search,
  AlertCircle, ChevronRight, ChevronLeft, Bell, Trash2, Edit3,
  UserCheck, Check, X, CreditCard, Database,
  MessageSquare, Star, XCircle
} from 'lucide-react';
import { api } from '../lib/api';
import { Logo } from '../components/Logo';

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
    'analytics' | 'vehicles' | 'calendar' | 'bookings' | 'reviews' | 'pricing'
  >('analytics');

  // Lonceng Notifikasi Order Baru
  const [showNotificationDropdown, setShowNotificationDropdown] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  // Data Analitik & Status Payment Gateway ArtoPay
  const [stats, setStats] = useState<any>(null);
  const [reportData, setReportData] = useState<any>(null);
  const [isLoadingAnalytics, setIsLoadingAnalytics] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [cancellingBookingId, setCancellingBookingId] = useState<string | null>(null);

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
    } catch (e: any) {
      console.error(e);
    } finally {
      setReviewActionId(null);
    }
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
    { id: 'reviews', label: 'Ulasan', icon: MessageSquare, badge: pendingReviewsCount },
    { id: 'pricing', label: 'Pengaturan Tarif', icon: Settings },
  ];

  // =========================================================================
  // HALAMAN MASUK / LOGIN DEDIKASI
  // =========================================================================
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
        <header className="h-16 border-b border-slate-800 px-6 flex items-center justify-between bg-slate-900/60">
          <div className="flex items-center gap-3">
            <Logo className="h-10" showSubtitle={false} lightMode={true} />
            <span className="type-caption font-semibold text-slate-400 border-l border-slate-700 pl-3">
              Konsol Pengelola Resmi
            </span>
          </div>
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-2 type-btn-sm text-slate-400 hover:text-white py-2 px-3 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Website Utama</span>
          </button>
        </header>

        <div className="flex-1 flex flex-col lg:flex-row">
          <div className="lg:w-3/5 p-8 sm:p-12 lg:p-16 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-800 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950">
            <div className="space-y-6 max-w-xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-brand-primary border border-brand-teal/40 text-brand-lime type-caption font-semibold uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5 text-brand-lime" />
                <span>PT Sawah Jaya Trans · Surabaya EV Rent</span>
              </div>
              <h1 className="type-h2 font-extrabold text-white">
                Konsol Operasional &amp; Manajemen Pemesanan Mobil Listrik
              </h1>
              <p className="type-body text-slate-400">
                Akses terpusat untuk memantau analitik pendapatan terverifikasi ArtoPay, ketersediaan unit mobil listrik VinFast VF e34, kalender booking harian, status transaksi &amp; webhook otomatis, serta pengaturan tarif operasional Surabaya &amp; Sidoarjo.
              </p>
            </div>
            <div className="pt-8 type-caption text-slate-500 num-tabular">
              Sistem Terverifikasi · Enkripsi TLS 256-Bit
            </div>
          </div>

          <div className="lg:w-2/5 p-8 sm:p-12 lg:p-16 flex items-center justify-center bg-slate-900/50">
            <div className="w-full max-w-sm space-y-6">
              <div>
                <h2 className="type-h3 text-white">Otentikasi Pengelola</h2>
                <p className="type-body-sm text-slate-400 mt-1">Masukkan PIN keamanan untuk membuka akses administrasi</p>
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="type-label text-slate-300 mb-1.5 flex items-center justify-between">
                    <span>PIN Keamanan Admin</span>
                    <span className="type-helper text-slate-500 num-tabular">Default: admin2026</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showPin ? 'text' : 'password'}
                      required
                      value={adminPin}
                      onChange={e => setAdminPin(e.target.value)}
                      placeholder="admin2026"
                      className="w-full px-3.5 py-3 type-input rounded-xl border border-slate-700 bg-slate-950 text-white num-tabular tracking-wider focus:outline-none focus:border-brand-teal"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin(!showPin)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 font-display text-xs font-semibold text-slate-400 hover:text-white"
                    >
                      {showPin ? 'Sembunyikan' : 'Tampilkan'}
                    </button>
                  </div>
                </div>

                {authError && (
                  <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-300 type-body-sm flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{authError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="w-full py-3 px-4 type-btn text-slate-950 bg-brand-lime hover:bg-brand-lime/90 rounded-xl transition-all shadow-md cursor-pointer flex items-center justify-center gap-2 min-h-[46px]"
                >
                  {isLoggingIn ? <Loader2 className="w-4 h-4 animate-spin text-slate-950" /> : <KeyRound className="w-4 h-4 text-slate-950" />}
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
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col font-sans">
      {/* Top Header */}
      <header className="h-14 sm:h-16 bg-slate-950 border-b border-slate-800 px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30 shrink-0">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white px-2.5 py-1.5 rounded-lg hover:bg-slate-800 transition-colors shrink-0"
            title="Kembali ke Web Publik"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Web Publik</span>
          </button>

          <div className="h-4 w-px bg-slate-800 hidden sm:block shrink-0" />

          {/* Breadcrumb */}
          <div className="flex items-center gap-2 text-xs truncate">
            <span className="font-bold text-white tracking-wide truncate">Surabaya EV Rent</span>
            <ChevronRight className="w-3 h-3 text-slate-600 shrink-0" />
            <span className="text-brand-lime font-bold capitalize truncate">
              {navItems.find(item => item.id === activeTab)?.label}
            </span>
          </div>
        </div>

        {/* Notifikasi Lonceng & Aksi Profil */}
        <div className="flex items-center gap-3 shrink-0">
          {/* Lonceng Notifikasi Order Baru */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => setShowNotificationDropdown(!showNotificationDropdown)}
              className="relative p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              title="Notifikasi Pemesanan Baru"
            >
              <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
              {pendingBookings.length > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 bg-rose-500 text-white font-display text-[10px] font-extrabold num-tabular rounded-full flex items-center justify-center animate-pulse">
                  {pendingBookings.length}
                </span>
              )}
            </button>

            {/* Dropdown Notifikasi */}
            {showNotificationDropdown && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-slate-950 border border-slate-700 rounded-2xl shadow-2xl p-4 z-50 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                  <span className="font-display text-sm font-bold text-white flex items-center gap-1.5 num-tabular">
                    <Bell className="w-3.5 h-3.5 text-brand-lime" />
                    <span>Notifikasi Order Masuk ({pendingBookings.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNotificationDropdown(false)}
                    className="text-slate-400 hover:text-white p-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="max-h-72 overflow-y-auto space-y-2">
                  {pendingBookings.length === 0 ? (
                    <div className="p-4 text-center type-body-sm text-slate-500">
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
                        className="p-3 rounded-xl bg-slate-900 hover:bg-slate-800/80 border border-slate-800 cursor-pointer transition-colors space-y-1"
                      >
                        <div className="flex justify-between items-start gap-2">
                          <span className="font-display font-bold text-sm text-white truncate">{b.customer_name}</span>
                          <span className="font-display text-xs font-bold text-brand-lime num-tabular shrink-0">
                            Rp{b.total_amount?.toLocaleString('id-ID')}
                          </span>
                        </div>
                        <div className="type-helper text-slate-400 num-tabular">
                          {b.vehicle_model || 'VinFast'} · {b.booking_date} ({b.booking_time} WIB)
                        </div>
                        <div className="flex items-center justify-between pt-1 text-xs">
                          <span className="text-amber-400 font-medium">
                            Menunggu Pembayaran ArtoPay
                          </span>
                          <span className="font-display text-brand-teal font-bold hover:underline">Lihat Order →</span>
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
            className="px-3 py-1.5 font-display text-xs font-bold text-rose-300 hover:text-white hover:bg-rose-950/70 border border-rose-900/50 rounded-lg transition-colors cursor-pointer"
          >
            Kunci &amp; Keluar
          </button>
        </div>
      </header>

      {/* Navigasi Bar Tab untuk Mobile */}
      <div className="lg:hidden bg-slate-950 border-b border-slate-800 px-3 py-2 overflow-x-auto flex gap-1.5 sticky top-14 z-20">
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
              className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg font-display text-xs font-semibold transition-all cursor-pointer min-h-[38px] ${
                isActive
                  ? 'bg-brand-primary text-brand-lime border border-brand-teal/50 shadow-sm'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
              {item.badge ? (
                <span className="ml-1 px-1.5 py-0.2 font-display text-[10px] font-extrabold num-tabular rounded bg-amber-400 text-slate-950">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Main Container: Sidebar di Samping + Content Viewport */}
      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Desktop Sidebar di Samping (240px) */}
        <aside className="hidden lg:flex w-60 bg-slate-950 border-r border-slate-800 p-4 flex-col justify-between shrink-0">
          <div className="space-y-6">
            <div className="type-caption uppercase tracking-widest text-slate-400 px-3 pb-2 border-b border-slate-800/80">
              Menu Pengelola
            </div>

            <div className="space-y-1.5">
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
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl font-display text-sm font-semibold text-left transition-all cursor-pointer ${
                      isActive
                        ? 'bg-slate-800 text-white font-bold border border-slate-700'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/80'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className={`w-4 h-4 ${isActive ? 'text-brand-lime' : 'text-slate-400'}`} />
                      <span>{item.label}</span>
                    </div>
                    {item.badge ? (
                      <span className="px-1.5 py-0.5 font-display text-[10px] font-extrabold num-tabular rounded bg-amber-400 text-slate-950">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-800 type-caption text-slate-400 space-y-1">
            <div className="font-display font-bold text-slate-200">PT Sawah Jaya Trans</div>
            <div className="text-brand-lime font-semibold">Payment: ArtoPay Link</div>
            <div className="text-slate-500">Surabaya &amp; Sidoarjo</div>
          </div>
        </aside>

        {/* Content Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto max-w-full">
          {actionNotice && (
            <div
              className={`mb-5 max-w-6xl p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
                actionNotice.type === 'success'
                  ? 'bg-emerald-950/80 border-emerald-700 text-emerald-200'
                  : 'bg-rose-950/80 border-rose-700 text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {actionNotice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{actionNotice.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionNotice(null)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {/* ========================================================================= */}
          {/* MENU 1: ANALITIK (MENGGANTIKAN OVERVIEW & LAPORAN) */}
          {/* ========================================================================= */}
          {activeTab === 'analytics' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div>
                  <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                    Analitik &amp; Performa Penjualan
                  </h1>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Statistik pendapatan, performa per model mobil, dan distribusi kota operasional
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadAnalytics}
                  disabled={isLoadingAnalytics}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors min-h-[38px] self-start sm:self-auto cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingAnalytics ? 'animate-spin' : ''}`} />
                  <span>Segarkan Analitik</span>
                </button>
              </div>

              {stats && (
                <>
                  {/* KPI Strip Utama */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
                      <span className="type-caption text-slate-400 block">Pendapatan Terverifikasi</span>
                      <span className="font-display text-2xl font-extrabold text-brand-lime mt-1 block num-tabular tracking-tight">
                        Rp{(stats.paymentMetrics?.verifiedRevenue ?? stats.totalRevenue ?? 0).toLocaleString('id-ID')}
                      </span>
                      <div className="type-helper text-slate-400 mt-2 pt-2 border-t border-slate-800 flex justify-between num-tabular">
                        <span>Rental: Rp{(stats.rentalRevenue ?? 0).toLocaleString('id-ID')}</span>
                        <span>Taksi: Rp{(stats.taxiRevenue ?? 0).toLocaleString('id-ID')}</span>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
                      <span className="type-caption text-slate-400 block">Total Transaksi &amp; Status</span>
                      <span className="font-display text-2xl font-extrabold text-white mt-1 block num-tabular tracking-tight">
                        {stats.paymentMetrics?.totalTransactions ?? stats.totalBookings ?? 0} Transaksi
                      </span>
                      <div className="type-helper text-slate-400 mt-2 pt-2 border-t border-slate-800 flex flex-wrap justify-between gap-1 num-tabular">
                        <span className="text-emerald-400 font-semibold">Lunas: {stats.paymentMetrics?.paid ?? 0}</span>
                        <span className="text-amber-400">Pending: {stats.paymentMetrics?.pending ?? 0}</span>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
                      <span className="type-caption text-slate-400 block">Gagal &amp; Kedaluwarsa</span>
                      <span className="font-display text-2xl font-extrabold text-white mt-1 block num-tabular tracking-tight">
                        {(stats.paymentMetrics?.failed ?? 0) + (stats.paymentMetrics?.expired ?? 0)} Transaksi
                      </span>
                      <div className="type-helper text-slate-400 mt-2 pt-2 border-t border-slate-800 flex justify-between num-tabular">
                        <span className="text-rose-400">Failed: {stats.paymentMetrics?.failed ?? 0}</span>
                        <span className="text-slate-300">Expired: {stats.paymentMetrics?.expired ?? 0}</span>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
                      <span className="type-caption text-slate-400 block">Kesiapan Mobil Listrik</span>
                      <span className="font-display text-2xl font-extrabold text-white mt-1 block num-tabular tracking-tight">
                        {stats.totalFleet} Unit EV
                      </span>
                      <div className="type-helper text-slate-400 mt-2 pt-2 border-t border-slate-800 flex justify-between num-tabular">
                        <span className="text-emerald-400 font-semibold">{stats.availableFleetNow} Siap Jalan</span>
                        <span>·</span>
                        <span className="text-amber-400">{stats.maintenanceFleet} Perawatan</span>
                      </div>
                    </div>
                  </div>

                  {/* Ringkasan Status Pembayaran Detail */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                      <span className="text-[11px] text-slate-400 block">Total Transaksi</span>
                      <strong className="font-display text-xl font-bold text-white num-tabular">
                        {stats.paymentMetrics?.totalTransactions ?? 0}
                      </strong>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-950 border border-amber-500/30">
                      <span className="text-[11px] text-amber-400 block">Pending</span>
                      <strong className="font-display text-xl font-bold text-amber-300 num-tabular">
                        {stats.paymentMetrics?.pending ?? 0}
                      </strong>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-950 border border-emerald-500/30">
                      <span className="text-[11px] text-emerald-400 block">Paid (Lunas)</span>
                      <strong className="font-display text-xl font-bold text-emerald-300 num-tabular">
                        {stats.paymentMetrics?.paid ?? 0}
                      </strong>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-950 border border-rose-500/30">
                      <span className="text-[11px] text-rose-400 block">Failed</span>
                      <strong className="font-display text-xl font-bold text-rose-300 num-tabular">
                        {stats.paymentMetrics?.failed ?? 0}
                      </strong>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-700">
                      <span className="text-[11px] text-slate-400 block">Expired</span>
                      <strong className="font-display text-xl font-bold text-slate-200 num-tabular">
                        {stats.paymentMetrics?.expired ?? 0}
                      </strong>
                    </div>
                  </div>

                  {/* Status Integrasi ArtoPay Payment Link & Audit Webhook */}
                  <div className="bg-slate-950 rounded-2xl border border-slate-800 p-5 sm:p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-800 gap-2">
                      <div>
                        <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                          <CreditCard className="w-4 h-4 text-brand-lime" />
                          <span>Integrasi Otomatis ArtoPay Payment Link</span>
                        </h2>
                        <p className="type-body-sm text-slate-400 mt-0.5">
                          Pembayaran diverifikasi otomatis melalui HMAC-SHA256 webhook ArtoPay tanpa upload bukti manual.
                        </p>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-lg font-display text-xs font-bold border self-start sm:self-auto ${
                          stats.gatewayStatus?.ready
                            ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700'
                            : 'bg-amber-950/70 text-amber-300 border-amber-700'
                        }`}
                      >
                        {stats.gatewayStatus?.ready
                          ? `Aktif (${stats.gatewayStatus.env?.toUpperCase()})`
                          : 'Kredensial ARTOPAY_SECRET_KEY Belum Diisi'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                        <span className="text-slate-400 block">Mode &amp; Base URL ArtoPay</span>
                        <strong className="font-display text-white block uppercase">
                          {stats.gatewayStatus?.env || 'sandbox'}
                        </strong>
                        <span className="font-mono text-[11px] text-slate-400 break-all">
                          {stats.gatewayStatus?.baseUrl || 'https://api-sandbox.arto-pay.com'}
                        </span>
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                        <span className="text-slate-400 block">Webhook Endpoint Resmi</span>
                        <strong className="font-mono text-brand-lime block">
                          POST /api/webhooks/artopay
                        </strong>
                        <span className="text-[11px] text-slate-400">
                          Signature: HMAC-SHA256 (X-Signature)
                        </span>
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                        <span className="text-slate-400 flex items-center gap-1">
                          <Database className="w-3.5 h-3.5 text-brand-teal" />
                          <span>Penyimpanan Database</span>
                        </span>
                        <strong className="font-display text-white block">
                          {stats.databaseMode === 'turso-libsql'
                            ? 'Turso / LibSQL (Persisten)'
                            : stats.databaseMode === 'local-sqlite'
                            ? 'SQLite Lokal (./data/sjtrans.db)'
                            : 'SQLite Sementara (/tmp)'}
                        </strong>
                        <span className="text-[11px] text-slate-400">
                          {stats.persistentDatabase
                            ? 'Data tersimpan permanen'
                            : 'Isi TURSO_DATABASE_URL untuk Vercel'}
                        </span>
                      </div>
                    </div>

                    {/* Log Callback Webhook Terkini */}
                    {Array.isArray(stats.recentCallbacks) && stats.recentCallbacks.length > 0 && (
                      <div className="pt-2 space-y-2">
                        <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-300">
                          Audit Log Callback Webhook Terkini
                        </h3>
                        <div className="overflow-x-auto rounded-xl border border-slate-800">
                          <table className="w-full text-left text-xs text-slate-300 min-w-[600px]">
                            <thead className="bg-slate-900 text-slate-400">
                              <tr>
                                <th className="p-2.5">Waktu</th>
                                <th className="p-2.5">No. Booking</th>
                                <th className="p-2.5">Status Event</th>
                                <th className="p-2.5">Signature</th>
                                <th className="p-2.5">Hasil Proses</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70 num-tabular">
                              {stats.recentCallbacks.slice(0, 8).map((cb: any) => (
                                <tr key={cb.id}>
                                  <td className="p-2.5 text-slate-400">
                                    {cb.received_at ? new Date(cb.received_at).toLocaleString('id-ID') : '-'}
                                  </td>
                                  <td className="p-2.5 font-display font-bold text-white">
                                    {cb.booking_number || '-'}
                                  </td>
                                  <td className="p-2.5">{cb.event_status || '-'}</td>
                                  <td className="p-2.5">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                        cb.signature_valid
                                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                          : 'bg-rose-950 text-rose-300 border border-rose-800'
                                      }`}
                                    >
                                      {cb.signature_valid ? 'VALID' : 'INVALID'}
                                    </span>
                                  </td>
                                  <td className="p-2.5 font-mono text-[11px] text-slate-300">
                                    {cb.processing_status}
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
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div>
                  <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                    Manajemen Mobil Listrik
                  </h1>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Model mobil resmi: VinFast VF e34. Unit dapat ditambah, diedit, atau dihapus.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenAddVehicle}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-brand-lime hover:bg-brand-lime/90 text-slate-950 font-bold text-xs shadow-sm cursor-pointer min-h-[42px]"
                >
                  <Car className="w-4 h-4" />
                  <span>Tambah Mobil Baru</span>
                </button>
              </div>

              {/* Form Tambah / Edit Mobil (Inline Halaman) */}
              {showVehicleForm && (
                <form onSubmit={handleSaveVehicle} className="p-5 rounded-2xl bg-slate-950 border-2 border-brand-teal/50 space-y-4">
                  <div className="flex justify-between items-center pb-2 border-b border-slate-800">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-brand-lime">
                      {editingVehicleId ? 'Edit Data Mobil' : 'Pendaftaran Mobil Baru'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowVehicleForm(false)}
                      className="text-slate-400 hover:text-white p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-300 block mb-1">Kode Unit *</label>
                      <input
                        type="text"
                        required
                        placeholder="SJT-VFE34-03"
                        value={vehicleFormData.code}
                        onChange={e => setVehicleFormData({ ...vehicleFormData, code: e.target.value })}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-700 bg-slate-900 text-white min-h-[40px]"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-300 block mb-1">Model Mobil *</label>
                      <select
                        value={vehicleFormData.model}
                        onChange={e => setVehicleFormData({ ...vehicleFormData, model: e.target.value as any })}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-700 bg-slate-900 text-white min-h-[40px]"
                      >
                        <option value="VinFast VF e34">VinFast VF e34 (Spacious SUV)</option>
                      </select>
                    </div>

                    <div>
                      <label className="type-caption text-slate-300 block mb-1">Nomor Polisi *</label>
                      <input
                        type="text"
                        required
                        placeholder="L 1826 EV"
                        value={vehicleFormData.plateNumber}
                        onChange={e => setVehicleFormData({ ...vehicleFormData, plateNumber: e.target.value })}
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-700 bg-slate-900 text-white num-tabular min-h-[40px]"
                      />
                    </div>

                    <div>
                      <label className="type-caption text-slate-300 block mb-1">Kota Layanan *</label>
                      <select
                        value={vehicleFormData.city}
                        onChange={e => setVehicleFormData({ ...vehicleFormData, city: e.target.value as any })}
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-700 bg-slate-900 text-white min-h-[40px]"
                      >
                        <option value="Surabaya">Surabaya</option>
                        <option value="Sidoarjo">Sidoarjo</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => setShowVehicleForm(false)}
                      className="px-4 py-2 type-btn-sm text-slate-400 hover:text-white min-h-[38px] cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 type-btn-sm text-slate-950 bg-brand-lime hover:bg-brand-lime/90 rounded-xl min-h-[38px] cursor-pointer"
                    >
                      {editingVehicleId ? 'Simpan Perubahan' : 'Daftarkan Mobil'}
                    </button>
                  </div>
                </form>
              )}

              {/* Tabel Daftar Mobil dengan Fitur Edit & Hapus Lengkap */}
              <div className="bg-slate-950 rounded-2xl border border-slate-800 overflow-x-auto">
                <table className="w-full text-left type-body-sm text-slate-300 min-w-[750px]">
                  <thead className="bg-slate-900/90 border-b border-slate-800 text-slate-400 font-semibold">
                    <tr>
                      <th className="p-3.5">Kode Unit</th>
                      <th className="p-3.5">Jenis Model Mobil</th>
                      <th className="p-3.5">Nomor Polisi</th>
                      <th className="p-3.5">Kota Operasional</th>
                      <th className="p-3.5">Status Unit</th>
                      <th className="p-3.5 text-right">Aksi Kelola</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 num-tabular">
                    {vehicles.map(v => (
                      <tr key={v.id} className="hover:bg-slate-900/40">
                        <td className="p-3.5 font-display font-bold text-white">{v.code}</td>
                        <td className="p-3.5">
                          <span className="font-display font-bold text-brand-teal">
                            {v.model}
                          </span>
                        </td>
                        <td className="p-3.5 font-display font-bold text-white">{v.plate_number}</td>
                        <td className="p-3.5">{v.city}</td>
                        <td className="p-3.5">
                          <span className={`px-2 py-0.5 rounded font-sans text-xs font-semibold ${
                            v.in_maintenance ? 'bg-amber-950 text-amber-300 border border-amber-800' : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          }`}>
                            {v.in_maintenance ? 'Perawatan / Bengkel' : 'Aktif / Siaga'}
                          </span>
                        </td>
                        <td className="p-3.5 text-right font-sans">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleMaintenance(v)}
                              className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer"
                              title="Ganti status siaga atau perawatan"
                            >
                              {v.in_maintenance ? 'Set Siap' : 'Perawatan'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEditVehicle(v)}
                              className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer inline-flex items-center gap-1"
                              title="Edit data mobil"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteVehicle(v)}
                              className="text-[11px] px-2.5 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900 text-rose-300 border border-rose-800/60 font-semibold cursor-pointer inline-flex items-center gap-1"
                              title="Hapus / Kurangi unit mobil"
                            >
                              <Trash2 className="w-3 h-3 text-rose-400" />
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
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div>
                  <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                    Kalender Booking Bulanan
                  </h1>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Kapasitas {dailyCapacity} mobil/hari. Terlihat tanggal mana yang laku dan yang sepi beserta kuota VinFast VF e34.
                  </p>
                </div>

                {/* Kontrol Navigasi Bulan */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                    title="Bulan Sebelumnya"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <span className="font-display font-bold text-sm text-white px-3 num-tabular">
                    {monthNames[calendarMonth]} {calendarYear}
                  </span>

                  <button
                    type="button"
                    onClick={handleNextMonth}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                    title="Bulan Berikutnya"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={handleJumpToday}
                    className="ml-2 px-3 py-1.5 rounded-xl bg-brand-primary text-brand-lime border border-brand-teal hover:bg-brand-primary/80 font-display text-xs font-bold cursor-pointer"
                  >
                    Hari Ini
                  </button>
                </div>
              </div>

              {/* Legenda Indikator */}
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between type-caption text-slate-400 gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-cyan-400" />
                    <span>VinFast VF e34</span>
                  </div>
                  <div className="flex items-center gap-1.5 num-tabular">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                    <span>Penuh ({dailyCapacity}/{dailyCapacity} Unit)</span>
                  </div>
                </div>
                <div className="num-tabular text-slate-400">
                  Total Kapasitas: <strong className="font-display text-slate-200">{dailyCapacity} Unit EV Per Hari</strong>
                </div>
              </div>

              {/* Grid Kalender Bulanan */}
              <div className="bg-slate-950 rounded-2xl border border-slate-800 p-3 sm:p-5">
                {/* Header Hari (Senin - Minggu) */}
                <div className="grid grid-cols-7 gap-1.5 sm:gap-2 text-center font-display text-xs font-bold text-slate-400 pb-2 border-b border-slate-800">
                  <span>Senin</span>
                  <span>Selasa</span>
                  <span>Rabu</span>
                  <span>Kamis</span>
                  <span>Jumat</span>
                  <span className="text-amber-400">Sabtu</span>
                  <span className="text-rose-400">Minggu</span>
                </div>

                {/* Sel Tanggal */}
                <div className="grid grid-cols-7 gap-1.5 sm:gap-2 pt-2">
                  {calendarDays.map((cell, idx) => {
                    if (!cell.isCurrentMonth) {
                      return <div key={idx} className="min-h-[75px] sm:min-h-[90px] rounded-xl bg-slate-900/20" />;
                    }

                    const isSelected = cell.dateStr === selectedCalendarDate;
                    const isFullyBooked = cell.totalBooked >= dailyCapacity;

                    return (
                      <div
                        key={idx}
                        onClick={() => setSelectedCalendarDate(cell.dateStr)}
                        className={`min-h-[75px] sm:min-h-[95px] p-1.5 sm:p-2 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                          isSelected
                            ? 'border-brand-lime bg-slate-800 ring-2 ring-brand-lime/30'
                            : cell.totalBooked > 0
                            ? 'border-slate-700 bg-slate-900/90 hover:bg-slate-800/60'
                            : 'border-slate-800/80 bg-slate-900/40 hover:bg-slate-900'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className={`font-display text-xs font-bold num-tabular ${
                            cell.isToday
                              ? 'w-5 h-5 rounded-full bg-brand-lime text-slate-950 flex items-center justify-center font-extrabold'
                              : isSelected ? 'text-brand-lime font-extrabold' : 'text-slate-300'
                          }`}>
                            {cell.dateNumber}
                          </span>

                          {cell.totalBooked > 0 && (
                            <span className={`font-display text-[10px] font-bold num-tabular px-1 py-0.2 rounded ${
                              isFullyBooked ? 'bg-rose-950 text-rose-300 border border-rose-800' : 'bg-slate-800 text-slate-300'
                            }`}>
                              {cell.totalBooked}/{dailyCapacity}
                            </span>
                          )}
                        </div>

                        {/* Rincian Mobil Terisi */}
                        <div className="space-y-1 mt-1">
                          {cell.totalBooked === 0 ? (
                            <span className="text-[10px] text-slate-500 block truncate num-tabular">{dailyCapacity} Kosong</span>
                          ) : (
                            <>
                              {cell.vfe34Count > 0 && (
                                <div className="text-[10px] font-semibold text-cyan-400 bg-slate-950/80 px-1 py-0.5 rounded truncate border border-cyan-800/40 num-tabular">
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
              <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-800 gap-2">
                  <div>
                    <h2 className="font-display text-base font-bold text-white flex items-center gap-2 num-tabular">
                      <Calendar className="w-4 h-4 text-brand-lime" />
                      <span>Rincian Tanggal: {selectedCalendarDate}</span>
                    </h2>
                    <p className="type-body-sm text-slate-400 mt-0.5 num-tabular">
                      {selectedDateBookings.length} dari {dailyCapacity} unit mobil telah terpesan pada tanggal ini
                    </p>
                  </div>
                  <div className="type-body-sm text-slate-300 num-tabular">
                    Sisa Unit Tersedia: <strong className="font-display text-brand-lime">{Math.max(0, dailyCapacity - selectedDateBookings.length)} Unit</strong>
                  </div>
                </div>

                {selectedDateBookings.length === 0 ? (
                  <div className="p-8 text-center type-body-sm text-slate-500">
                    Belum ada penyewaan pada tanggal ini. Seluruh {dailyCapacity} armada VinFast VF e34 dalam posisi siap jalan.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {selectedDateBookings.map(b => (
                      <div
                        key={b.id}
                        className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2 text-xs"
                      >
                        <div className="flex justify-between items-start gap-2">
                          <span className="font-display font-bold text-white num-tabular">{b.booking_number}</span>
                          <span className={`px-2 py-0.5 rounded font-sans text-[10px] font-semibold ${
                            b.booking_status === 'confirmed' || b.payment_status === 'paid'
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                              : 'bg-amber-950 text-amber-300 border border-amber-800'
                          }`}>
                            {b.booking_status === 'confirmed' ? 'Lunas / Terkonfirmasi' : 'Menunggu Konfirmasi'}
                          </span>
                        </div>
                        <div>
                          <strong className="font-display text-slate-100 block text-sm">{b.customer_name}</strong>
                          <span className="type-caption text-brand-lime num-tabular">{b.customer_phone}</span>
                        </div>
                        <div className="text-slate-400 type-helper pt-1 border-t border-slate-800/80 num-tabular">
                          <span>{b.vehicle_model} · Mulai {b.booking_time} WIB</span>
                          <strong className="block font-display text-sm text-white mt-0.5">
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
                            className="font-display text-xs text-brand-lime font-bold hover:underline"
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
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div>
                  <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                    Data Pemesanan &amp; Transaksi ArtoPay
                  </h1>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Status pembayaran terverifikasi otomatis oleh webhook ArtoPay, follow-up WhatsApp, dan penugasan driver
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-sm cursor-pointer min-h-[42px] self-start sm:self-auto"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Ekspor CSV</span>
                </button>
              </div>

              {/* Panel Detail & Dispatch Driver Pelanggan (Inline Halaman) */}
              {selectedBookingDetail && (
                <div className="p-5 sm:p-6 rounded-2xl bg-slate-950 border-2 border-brand-teal/50 space-y-5">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <FileText className="w-5 h-5 text-brand-lime" />
                      <h2 className="text-sm sm:text-base font-bold text-white">
                        Detail Pemesanan: {selectedBookingDetail.customer_name} ({selectedBookingDetail.booking_number})
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedBookingDetail(null)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 transition-colors cursor-pointer"
                    >
                      Tutup Detail
                    </button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                    {/* Kolom 1: Informasi Pelanggan & Booking */}
                    <div className="space-y-3 p-4 rounded-xl bg-slate-900 border border-slate-800 type-body-sm">
                      <span className="type-caption uppercase tracking-wider text-slate-400 block pb-1 border-b border-slate-800">
                        Data Pelanggan &amp; Rute
                      </span>
                      <div className="space-y-2">
                        <div>
                          <span className="text-slate-400 block text-xs">Nama Lengkap</span>
                          <strong className="font-display text-white text-sm">{selectedBookingDetail.customer_name}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-xs">Nomor WhatsApp</span>
                          <span className="font-display text-brand-lime font-bold num-tabular">{selectedBookingDetail.customer_phone}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-xs">Alamat Penjemputan</span>
                          <span className="text-slate-200 leading-relaxed block">{selectedBookingDetail.pickup_address}</span>
                        </div>
                        {selectedBookingDetail.notes && (
                          <div>
                            <span className="text-slate-400 block text-xs">Keterangan / Patokan</span>
                            <span className="text-slate-300 italic">{selectedBookingDetail.notes}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Kolom 2: Dispatch Driver H-1 (Sesuai Permintaan Poin 8) */}
                    <div className="space-y-3 p-4 rounded-xl bg-slate-900 border border-slate-800 type-body-sm">
                      <span className="type-caption uppercase tracking-wider text-brand-lime pb-1 border-b border-slate-800 flex items-center justify-between">
                        <span>Dispatcher Driver (H-1)</span>
                        <UserCheck className="w-3.5 h-3.5 text-brand-lime" />
                      </span>
                      <div className="space-y-2">
                        <div>
                          <span className="text-slate-400 block text-xs">Driver Bertugas</span>
                          <strong className="font-display text-white">
                            {selectedBookingDetail.assigned_driver_name || 'Driver Siaga Surabaya EV Rent'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-xs">Armada Kendaraan</span>
                          <span className="text-slate-200 num-tabular">
                            {selectedBookingDetail.vehicle_model || 'VinFast VF e34'} ({selectedBookingDetail.plate_number || 'L 1855 EV'})
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-xs">Jadwal Penjemputan</span>
                          <span className="text-slate-200 num-tabular">
                            {selectedBookingDetail.booking_date} · {selectedBookingDetail.booking_time} WIB
                          </span>
                        </div>
                        <div className="pt-2 border-t border-slate-800">
                          <span className="text-slate-400 block text-xs mb-1">Status Kesiapan Pengemudi</span>
                          <span className="px-2 py-0.5 rounded font-sans text-xs font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800">
                            ✓ Siap Bertugas &amp; Telah Dijadwalkan
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Kolom 3: Status Pembayaran ArtoPay & Webhook */}
                    <div className="space-y-3 p-4 rounded-xl bg-slate-900 border border-slate-800 type-body-sm">
                      <span className="type-caption uppercase tracking-wider text-slate-400 block pb-1 border-b border-slate-800">
                        Detail Transaksi ArtoPay
                      </span>
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-slate-400">Total Tagihan</span>
                        <span className="font-display font-extrabold text-brand-lime num-tabular text-base">
                          Rp{selectedBookingDetail.total_amount?.toLocaleString('id-ID')}
                        </span>
                      </div>

                      <div className="space-y-1.5 text-xs pt-1 border-t border-slate-800/80">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Provider</span>
                          <span className="font-semibold text-white uppercase">
                            {selectedBookingDetail.payment_provider || 'artopay'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">ID Transaksi ArtoPay</span>
                          <span className="font-mono text-[11px] text-slate-200 text-right break-all">
                            {selectedBookingDetail.provider_transaction_id || '-'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Metode Bayar</span>
                          <span className="font-semibold text-slate-200 text-right">
                            {selectedBookingDetail.payment_method || '-'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Waktu Bayar</span>
                          <span className="text-slate-200 num-tabular text-right">
                            {selectedBookingDetail.payment_paid_at || selectedBookingDetail.paid_at
                              ? new Date(selectedBookingDetail.payment_paid_at || selectedBookingDetail.paid_at).toLocaleString('id-ID')
                              : '-'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Status Webhook</span>
                          <span className="font-mono text-[11px] text-brand-lime uppercase">
                            {selectedBookingDetail.webhook_status || 'waiting'}
                          </span>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-400 leading-relaxed">
                        Status <strong className="text-emerald-400">LUNAS</strong> ditetapkan otomatis setelah webhook ArtoPay terverifikasi (admin tidak dapat menandai lunas secara manual).
                      </div>

                      <div className="pt-1 space-y-2">
                        {selectedBookingDetail.booking_status !== 'cancelled' && selectedBookingDetail.payment_status !== 'paid' && (
                          <button
                            type="button"
                            disabled={cancellingBookingId === selectedBookingDetail.id}
                            onClick={() => handleCancelBooking(selectedBookingDetail)}
                            className="w-full py-2.5 rounded-xl bg-rose-950/80 hover:bg-rose-700 text-rose-200 hover:text-white border border-rose-800 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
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
                          className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ExternalLink className="w-4 h-4 text-emerald-400" />
                          <span>Follow-up WhatsApp Pelanggan</span>
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Filter Bar */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row flex-wrap gap-2 text-xs">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Cari No. Booking / Nama / ID Transaksi ArtoPay..."
                    value={bookingSearch}
                    onChange={e => setBookingSearch(e.target.value)}
                    className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-slate-700 bg-slate-900 text-white min-h-[40px] focus:outline-none focus:border-brand-teal"
                  />
                </div>
                <select
                  value={bookingFilterCity}
                  onChange={e => setBookingFilterCity(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-700 bg-slate-900 text-white min-h-[40px]"
                >
                  <option value="">Semua Kota</option>
                  <option value="Surabaya">Surabaya</option>
                  <option value="Sidoarjo">Sidoarjo</option>
                </select>
                <select
                  value={bookingFilterPaymentStatus}
                  onChange={e => setBookingFilterPaymentStatus(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-700 bg-slate-900 text-white min-h-[40px]"
                >
                  <option value="">Semua Status Bayar</option>
                  <option value="paid">Lunas (Paid)</option>
                  <option value="pending">Pending</option>
                  <option value="failed">Failed</option>
                  <option value="expired">Expired</option>
                  <option value="cancelled">Cancelled</option>
                </select>
                <button
                  type="button"
                  onClick={loadBookings}
                  className="px-5 py-2 bg-brand-primary text-brand-lime border border-brand-teal hover:bg-brand-primary/80 rounded-xl font-bold min-h-[40px] flex items-center justify-center cursor-pointer transition-colors"
                >
                  Terapkan Filter
                </button>
              </div>

              {/* Tabel Pemesanan Lengkap */}
              <div className="bg-slate-950 rounded-2xl border border-slate-800 overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-300 min-w-[960px]">
                  <thead className="bg-slate-900/90 border-b border-slate-800 text-slate-400 font-bold">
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
                  <tbody className="divide-y divide-slate-800/60">
                    {bookings.map(b => {
                      const isPaid = b.payment_status === 'paid';
                      const isFailed = b.payment_status === 'failed';
                      const isExpired = b.payment_status === 'expired';
                      const isCancelled = b.booking_status === 'cancelled' || b.payment_status === 'cancelled';
                      const waLink = `https://wa.me/${(b.customer_phone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                        `Halo Kak ${b.customer_name}, kami dari Surabaya EV Rent terkait pesanan No. Booking ${b.booking_number} tanggal ${b.booking_date}.`
                      )}`;

                      return (
                        <tr key={b.id} className="hover:bg-slate-900/40">
                          <td className="p-3.5">
                            <span className="font-display font-bold text-white num-tabular block">
                              {b.booking_number}
                            </span>
                            <span className="text-[10px] text-slate-500 uppercase">
                              {b.payment_provider || 'artopay'}
                            </span>
                          </td>
                          <td className="p-3.5 capitalize">
                            {b.service_type} ({b.city})
                          </td>
                          <td className="p-3.5">
                            <strong className="font-display text-white block truncate">{b.customer_name}</strong>
                            <span className="type-helper text-slate-400 num-tabular">{b.customer_phone}</span>
                          </td>
                          <td className="p-3.5 num-tabular text-xs">
                            <span>{b.booking_date}</span>
                            <span className="text-slate-400 block">{b.booking_time} WIB</span>
                          </td>
                          <td className="p-3.5">
                            <span className="font-mono text-[11px] text-slate-200 block max-w-[165px] truncate" title={b.provider_transaction_id || '-'}>
                              {b.provider_transaction_id || '-'}
                            </span>
                            <span className="text-[11px] text-slate-400 block">
                              {b.payment_method || 'Belum dibayar'}
                            </span>
                            {(b.payment_paid_at || b.paid_at) && (
                              <span className="text-[10px] text-emerald-400 num-tabular block">
                                {new Date(b.payment_paid_at || b.paid_at).toLocaleString('id-ID')}
                              </span>
                            )}
                          </td>
                          <td className="p-3.5 font-display font-bold text-white num-tabular">
                            Rp{b.total_amount?.toLocaleString('id-ID')}
                          </td>
                          <td className="p-3.5 space-y-1">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                                isPaid
                                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                  : isFailed
                                  ? 'bg-rose-950 text-rose-300 border border-rose-800'
                                  : isExpired || isCancelled
                                  ? 'bg-slate-800 text-slate-300 border border-slate-700'
                                  : 'bg-amber-950 text-amber-300 border border-amber-800'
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
                                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-[11px] cursor-pointer"
                                title="Buka Detail Pesanan & Transaksi ArtoPay"
                              >
                                Detail
                              </button>

                              {!isPaid && !isCancelled && (
                                <button
                                  type="button"
                                  disabled={cancellingBookingId === b.id}
                                  onClick={() => handleCancelBooking(b)}
                                  className="px-2.5 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-700 text-rose-300 hover:text-white border border-rose-800/70 font-bold text-[11px] transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  Batalkan
                                </button>
                              )}

                              <a
                                href={waLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1 rounded-lg bg-emerald-700/80 hover:bg-emerald-600 text-white font-bold text-[11px] inline-flex items-center gap-1"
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
          {/* MENU 5: PENGATURAN TARIF */}
          {/* ========================================================================= */}
          {activeTab === 'pricing' && (
            <div className="space-y-6 max-w-6xl">
              <div className="pb-4 border-b border-slate-800">
                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                  Pengaturan Tarif Rental Mobil Listrik
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  Penyesuaian harga sewa VinFast VF e34 untuk wilayah Surabaya &amp; Sidoarjo
                </p>
              </div>

              <div className="bg-slate-950 rounded-2xl border border-slate-800 overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-300 min-w-[650px]">
                  <thead className="bg-slate-900/90 border-b border-slate-800 text-slate-400 font-bold">
                    <tr>
                      <th className="p-3.5">Model Kendaraan</th>
                      <th className="p-3.5">Kota Layanan</th>
                      <th className="p-3.5">Durasi Sewa</th>
                      <th className="p-3.5">Batas Jarak</th>
                      <th className="p-3.5">Tarif Saat Ini</th>
                      <th className="p-3.5 text-right">Aksi Penyesuaian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 num-tabular">
                    {pricingList.map(p => (
                      <tr key={p.id} className="hover:bg-slate-900/40">
                        <td className="p-3.5 font-display font-bold text-white">{p.vehicle_model}</td>
                        <td className="p-3.5">{p.city}</td>
                        <td className="p-3.5">{p.duration_hours} Jam</td>
                        <td className="p-3.5">{p.km_limit} km</td>
                        <td className="p-3.5">
                          {editPriceId === p.id ? (
                            <input
                              type="number"
                              value={editPriceValue}
                              onChange={e => setEditPriceValue(Number(e.target.value))}
                              className="w-32 px-2.5 py-1.5 text-sm rounded-lg border border-slate-600 bg-slate-900 text-white font-semibold num-tabular"
                            />
                          ) : (
                            <strong className="font-display font-bold text-brand-lime">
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
                                className="px-3 py-1 text-[11px] bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold min-h-[30px] cursor-pointer"
                              >
                                Simpan
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditPriceId(null)}
                                className="px-3 py-1 text-[11px] bg-slate-800 text-slate-300 rounded-lg min-h-[30px] cursor-pointer"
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
                              className="text-[11px] text-brand-lime font-bold hover:underline px-2.5 py-1 min-h-[32px] cursor-pointer"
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
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div>
                  <h1 className="text-lg sm:text-2xl font-extrabold text-white tracking-tight">
                    Moderasi Ulasan Pelanggan
                  </h1>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Ulasan baru masuk ke daftar tunggu terlebih dahulu. Admin dapat mempublish atau menghapus ulasan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadReviews}
                  disabled={isLoadingReviews}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors min-h-[38px] self-start sm:self-auto cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingReviews ? 'animate-spin' : ''}`} />
                  <span>Segarkan Ulasan</span>
                </button>
              </div>

              {/* Ringkasan Status Ulasan */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
                  <span className="type-caption text-slate-400 block">Total Ulasan</span>
                  <span className="font-display text-2xl font-extrabold text-white mt-1 block num-tabular">
                    {reviewsList.length}
                  </span>
                </div>
                <div className="p-4 rounded-2xl bg-slate-950 border border-amber-500/30">
                  <span className="type-caption text-amber-400 block">Menunggu Persetujuan</span>
                  <span className="font-display text-2xl font-extrabold text-amber-300 mt-1 block num-tabular">
                    {pendingReviewsCount}
                  </span>
                </div>
                <div className="p-4 rounded-2xl bg-slate-950 border border-emerald-500/30">
                  <span className="type-caption text-emerald-400 block">Tayang (Published)</span>
                  <span className="font-display text-2xl font-extrabold text-emerald-300 mt-1 block num-tabular">
                    {reviewsList.filter(r => r.status === 'published').length}
                  </span>
                </div>
              </div>

              {/* Daftar Ulasan */}
              <div className="space-y-3">
                {isLoadingReviews && reviewsList.length === 0 ? (
                  <div className="p-8 text-center type-body-sm text-slate-400 bg-slate-950 rounded-2xl border border-slate-800">
                    Memuat daftar ulasan pelanggan...
                  </div>
                ) : reviewsList.length === 0 ? (
                  <div className="p-8 text-center type-body-sm text-slate-400 bg-slate-950 rounded-2xl border border-slate-800">
                    Belum ada ulasan masuk.
                  </div>
                ) : (
                  reviewsList.map(r => {
                    const isPending = r.status === 'pending';
                    const isBusy = reviewActionId === r.id;
                    return (
                      <div
                        key={r.id}
                        className={`p-4 sm:p-5 rounded-2xl bg-slate-950 border transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                          isPending ? 'border-amber-500/50 bg-amber-950/10' : 'border-slate-800'
                        }`}
                      >
                        <div className="space-y-1.5 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display font-bold text-sm text-white">{r.customer_name}</span>
                            <span className="type-caption text-slate-400">· {r.location}</span>
                            <div className="flex items-center gap-0.5 ml-1">
                              {Array.from({ length: 5 }).map((_, i) => (
                                <Star
                                  key={i}
                                  className={`w-3.5 h-3.5 ${
                                    i < (r.rating || 5)
                                      ? 'text-amber-400 fill-amber-400'
                                      : 'text-slate-700'
                                  }`}
                                />
                              ))}
                            </div>
                            {isPending ? (
                              <span className="px-2 py-0.5 font-sans text-xs font-semibold rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                                Menunggu Persetujuan
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 font-sans text-xs font-semibold rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                Published
                              </span>
                            )}
                          </div>

                          <p className="type-body-sm text-slate-300">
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
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer min-h-[38px]"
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
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-300 text-xs font-semibold border border-slate-700 transition-colors cursor-pointer min-h-[38px]"
                            >
                              <span>Sembunyikan</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteReview(r.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-950/70 hover:bg-rose-600 disabled:opacity-50 text-rose-300 hover:text-white border border-rose-800/80 text-xs font-bold transition-colors cursor-pointer min-h-[38px]"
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
    </div>
  );
};
