import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Car,
  CheckCircle2,
  Compass,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Save,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { normalizeBookingForCalendar } from '../lib/calendarAdapter';

interface AdminBookingDetailModalProps {
  open: boolean;
  booking: any | null;
  adminPin: string;
  cancellingBookingId: string | null;
  downloadingInvoiceKey: string | null;
  onClose: () => void;
  onRequestCancel: (booking: any) => void;
  onDownloadInvoice: (
    bookingNumber: string,
    mode: 'view' | 'download'
  ) => Promise<{ ok: boolean; message?: string } | void>;
  onBookingUpdated: (updatedMessage: string, updatedFields?: Partial<any>) => Promise<void> | void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const AdminBookingDetailModal: React.FC<AdminBookingDetailModalProps> = ({
  open,
  booking,
  adminPin,
  cancellingBookingId,
  downloadingInvoiceKey,
  onClose,
  onRequestCancel,
  onDownloadInvoice,
  onBookingUpdated,
  onNotify,
}) => {
  const [selectedStatus, setSelectedStatus] = useState<string>('pending_payment');
  const [adminNotes, setAdminNotes] = useState<string>('');
  const [isSavingStatus, setIsSavingStatus] = useState(false);
  const [modalFeedback, setModalFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!booking) return;
    setSelectedStatus(booking.booking_status || 'pending_payment');
    setAdminNotes(booking.admin_notes || '');
    setModalFeedback(null);
  }, [booking?.id]);

  useEffect(() => {
    if (!open) {
      setModalFeedback(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !booking) return null;

  const normalized = normalizeBookingForCalendar(booking);
  const isTravel = booking.service_type === 'travel';
  const isPaid = booking.payment_status === 'paid';
  const isFailed = booking.payment_status === 'failed';
  const isCancelled =
    booking.booking_status === 'cancelled' || booking.payment_status === 'cancelled';

  const rawPhoneDigits = String(booking.customer_phone || '').replace(/[^0-9]/g, '');
  const waPhoneDigits = rawPhoneDigits.startsWith('0')
    ? `62${rawPhoneDigits.slice(1)}`
    : rawPhoneDigits.startsWith('8')
    ? `62${rawPhoneDigits}`
    : rawPhoneDigits;
  const waUrl = `https://wa.me/${waPhoneDigits}?text=${encodeURIComponent(
    `Halo Kak ${booking.customer_name}, kami dari Surabaya EV Rent terkait pesanan No. Booking ${booking.booking_number} (${booking.booking_date}).`
  )}`;

  const statusOptions: Array<{ value: string; label: string; disabled?: boolean }> = [
    { value: 'pending_payment', label: 'Menunggu Pembayaran' },
    {
      value: 'confirmed',
      label: isPaid ? 'Terkonfirmasi (Lunas)' : 'Terkonfirmasi (Perlu Lunas ArtoPay)',
      disabled: !isPaid,
    },
    { value: 'driver_pending', label: 'Menunggu Driver' },
    { value: 'driver_ready', label: 'Driver Siap' },
    { value: 'in_progress', label: 'Sedang Berjalan' },
    { value: 'completed', label: 'Selesai' },
  ];

  const handleSaveOperationalUpdate = async () => {
    if (selectedStatus === 'cancelled') {
      onRequestCancel(booking);
      return;
    }

    setIsSavingStatus(true);
    setModalFeedback(null);
    try {
      await api.updateAdminBooking(adminPin, booking.id, {
        bookingStatus: selectedStatus,
        adminNotes: adminNotes.trim(),
      });
      const successMsg = `Status & catatan booking ${booking.booking_number} berhasil diperbarui.`;
      setModalFeedback({ type: 'success', text: successMsg });
      onNotify('success', successMsg);
      await onBookingUpdated(`Status booking ${booking.booking_number} diperbarui.`, {
        booking_status: selectedStatus,
        admin_notes: adminNotes.trim(),
      });
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal memperbarui status booking.';
      setModalFeedback({ type: 'error', text: errMsg });
      onNotify('error', errMsg);
    } finally {
      setIsSavingStatus(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[105] bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-booking-detail-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-5xl max-h-[92vh] bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-white">
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 bg-white flex items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md font-display text-[11px] font-bold border ${
                  isTravel
                    ? 'bg-blue-50 text-blue-800 border-blue-200'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                }`}
              >
                {isTravel ? <Compass className="w-3 h-3" /> : <Car className="w-3 h-3" />}
                <span>{isTravel ? 'Travel' : 'Rental Mobil'}</span>
              </span>
              <span className="font-mono text-xs font-bold text-slate-700 num-tabular">
                {booking.booking_number}
              </span>
              {normalized?.needsAttention && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">
                  <AlertTriangle className="w-3 h-3" />
                  <span>{normalized.attentionReason}</span>
                </span>
              )}
              {isCancelled && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold">
                  Dibatalkan
                </span>
              )}
            </div>
            <h2
              id="admin-booking-detail-title"
              className="font-display text-base sm:text-lg font-extrabold text-slate-900 truncate"
            >
              Detail Pemesanan: {booking.customer_name}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            aria-label="Tutup detail booking"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pinned In-Modal Feedback Banner (Always Visible Even When Scrolled) */}
        {modalFeedback && (
          <div className="px-4 sm:px-6 pt-3 pb-2 bg-white border-b border-slate-100 shrink-0">
            <div
              role={modalFeedback.type === 'error' ? 'alert' : 'status'}
              className={`p-3 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 ${
                modalFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {modalFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{modalFeedback.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setModalFeedback(null)}
                className="p-1 rounded-lg hover:bg-black/5 text-slate-500 hover:text-slate-900 shrink-0 cursor-pointer"
                aria-label="Tutup pemberitahuan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 bg-slate-50/60">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5 items-start">
            {/* Kolom 1: Informasi Pelanggan & Rute */}
            <div className="space-y-3 p-4 rounded-xl bg-white border border-slate-200 type-body-sm">
              <span className="type-caption font-bold uppercase tracking-wider text-slate-600 block pb-1.5 border-b border-slate-100">
                Data Pelanggan &amp; Rute
              </span>
              <div className="space-y-2.5">
                <div>
                  <span className="text-slate-500 block text-xs">Nama Lengkap</span>
                  <strong className="font-display text-slate-900 text-sm">
                    {booking.customer_name}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block text-xs">Nomor WhatsApp</span>
                  <span className="font-display text-brand-emerald font-bold num-tabular">
                    {booking.customer_phone}
                  </span>
                </div>
                {booking.customer_email && (
                  <div>
                    <span className="text-slate-500 block text-xs">Email</span>
                    <span className="text-slate-800 text-xs break-all">{booking.customer_email}</span>
                  </div>
                )}
                <div>
                  <span className="text-slate-500 block text-xs">
                    {isTravel ? 'Titik Keberangkatan (Tetap)' : 'Alamat Penjemputan'}
                  </span>
                  <span className="text-slate-800 leading-relaxed block text-xs sm:text-sm">
                    {booking.pickup_address}
                  </span>
                </div>

                {!isTravel && booking.dropoff_address && (
                  <div>
                    <span className="text-slate-500 block text-xs">Tujuan / Area Pengantaran</span>
                    <span className="text-slate-800 leading-relaxed block text-xs sm:text-sm">
                      {booking.dropoff_address}
                    </span>
                  </div>
                )}

                {isTravel && (
                  <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200 space-y-1 text-xs">
                    <span className="text-blue-800 font-bold block">
                      Tujuan Travel: {booking.travel_city_name || booking.city}
                      {booking.travel_province_name ? `, ${booking.travel_province_name}` : ''}
                    </span>
                    <span className="text-slate-800 block">
                      Tipe:{' '}
                      {booking.travel_trip_type === 'round_trip' ? 'Pulang-Pergi (PP)' : 'Sekali Jalan'}{' '}
                      · {booking.passenger_count || 1} Penumpang
                    </span>
                    {booking.travel_trip_type === 'round_trip' && booking.travel_return_date && (
                      <span className="text-blue-800 font-semibold block num-tabular">
                        Jadwal Pulang (PP): {booking.travel_return_date}
                        {booking.travel_return_time
                          ? ` · ${booking.travel_return_time} WIB`
                          : ' · Fleksibel'}
                      </span>
                    )}
                    {booking.travel_total_distance_km ? (
                      <span className="text-slate-600 block num-tabular">
                        Jarak Jalan: {Number(booking.travel_total_distance_km).toFixed(1)} km (
                        {booking.travel_total_duration_min || '-'} menit)
                      </span>
                    ) : null}
                  </div>
                )}

                {booking.notes && (
                  <div>
                    <span className="text-slate-500 block text-xs">Keterangan / Patokan</span>
                    <span className="text-slate-700 italic text-xs">{booking.notes}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Kolom 2: Jadwal, Armada & Manajemen Status Operasional */}
            <div className="space-y-3 p-4 rounded-xl bg-white border border-slate-200 type-body-sm">
              <span className="type-caption font-bold uppercase tracking-wider text-brand-emerald pb-1.5 border-b border-slate-100 flex items-center justify-between">
                <span>Jadwal, Armada &amp; Status</span>
                <UserCheck className="w-4 h-4 text-brand-emerald" />
              </span>

              <div className="space-y-2.5">
                <div>
                  <span className="text-slate-500 block text-xs">
                    {normalized?.isMultiDay ? 'Rentang Penggunaan Kendaraan (WIB)' : 'Jadwal Penjemputan (WIB)'}
                  </span>
                  <span className="text-slate-900 font-semibold num-tabular flex items-center gap-1.5 mt-0.5">
                    <Calendar className="w-3.5 h-3.5 text-brand-emerald shrink-0" />
                    <span>
                      {normalized?.isMultiDay
                        ? `${normalized.dateRangeLabel} · Mulai ${booking.booking_time} WIB`
                        : `${booking.booking_date} · ${booking.booking_time} WIB`}
                    </span>
                  </span>
                  {!isTravel && booking.duration_hours ? (
                    <span className="text-xs text-slate-600 block mt-0.5 num-tabular">
                      Paket Sewa: {booking.duration_hours} Jam
                      {booking.km_limit ? ` · Batas ${booking.km_limit} km` : ''}
                    </span>
                  ) : null}
                </div>

                <div>
                  <span className="text-slate-500 block text-xs">Driver Bertugas</span>
                  <strong className="font-display text-slate-900">
                    {booking.assigned_driver_name || booking.driver_name || 'Driver Siaga Surabaya EV Rent'}
                  </strong>
                  {booking.driver_phone && (
                    <span className="block text-xs text-slate-500 num-tabular">{booking.driver_phone}</span>
                  )}
                </div>

                <div>
                  <span className="text-slate-500 block text-xs">Armada / Layanan</span>
                  <span className="text-slate-800 num-tabular">
                    {booking.vehicle_model_name || booking.vehicle_model || 'VinFast VF e34'}
                    {booking.plate_number ? ` (${booking.plate_number})` : ''}
                  </span>
                </div>

                {/* Form Ubah Status Operasional & Catatan Admin */}
                {!isCancelled && (
                  <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        Status Operasional Booking
                      </label>
                      <select
                        value={selectedStatus}
                        onChange={(e) => setSelectedStatus(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                      >
                        {statusOptions.map((opt) => (
                          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1">
                        Catatan Admin
                      </label>
                      <textarea
                        rows={2}
                        value={adminNotes}
                        onChange={(e) => setAdminNotes(e.target.value)}
                        placeholder="Catatan operasional atau instruksi driver..."
                        className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={isSavingStatus}
                      onClick={handleSaveOperationalUpdate}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover disabled:opacity-50 text-white font-display font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      {isSavingStatus ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      <span>Simpan Status &amp; Catatan</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Kolom 3: Detail Transaksi ArtoPay, Invoice & Pembatalan */}
            <div className="space-y-3 p-4 rounded-xl bg-white border border-slate-200 type-body-sm">
              <span className="type-caption font-bold uppercase tracking-wider text-slate-600 block pb-1.5 border-b border-slate-100">
                Detail Transaksi ArtoPay
              </span>
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-600 font-medium">Total Tagihan</span>
                <span className="font-display font-extrabold text-brand-emerald num-tabular text-base">
                  Rp{Number(booking.total_amount || 0).toLocaleString('id-ID')}
                </span>
              </div>

              <div className="space-y-1.5 text-xs pt-2 border-t border-slate-100">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Provider</span>
                  <span className="font-semibold text-slate-900 uppercase">
                    {booking.payment_provider || 'artopay'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Status Pembayaran</span>
                  <span
                    className={`font-display font-bold uppercase ${
                      isPaid
                        ? 'text-emerald-700'
                        : isFailed
                        ? 'text-rose-700'
                        : isCancelled
                        ? 'text-slate-600'
                        : 'text-amber-700'
                    }`}
                  >
                    {isPaid ? 'PAID (LUNAS)' : booking.payment_status}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">No. Invoice</span>
                  <span className="font-mono text-[11px] font-semibold text-brand-emerald text-right break-all">
                    {booking.invoice_number || (isPaid ? `INV-${booking.booking_number}` : '-')}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">ID Transaksi ArtoPay</span>
                  <span className="font-mono text-[11px] text-slate-800 text-right break-all">
                    {booking.provider_transaction_id || '-'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Metode Bayar</span>
                  <span className="font-semibold text-slate-800 text-right">
                    {booking.payment_method || '-'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Waktu Bayar</span>
                  <span className="text-slate-800 num-tabular text-right">
                    {booking.payment_paid_at || booking.paid_at
                      ? new Date(booking.payment_paid_at || booking.paid_at).toLocaleString('id-ID', {
                          timeZone: 'Asia/Jakarta',
                        })
                      : '-'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Status Webhook</span>
                  <span className="font-mono text-[11px] font-semibold text-brand-teal uppercase">
                    {booking.webhook_status || 'waiting'}
                  </span>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
                Status <strong className="text-emerald-700">PAID</strong> ditetapkan otomatis setelah
                webhook ArtoPay terverifikasi.
              </div>

              <div className="pt-1 space-y-2">
                {isPaid && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={downloadingInvoiceKey === `${booking.booking_number}:view`}
                      onClick={async () => {
                        setModalFeedback(null);
                        const result = await onDownloadInvoice(booking.booking_number, 'view');
                        if (result && !result.ok && result.message) {
                          setModalFeedback({ type: 'error', text: result.message });
                        }
                      }}
                      className="min-h-[40px] py-2 px-3 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                    >
                      {downloadingInvoiceKey === `${booking.booking_number}:view` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-emerald" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-brand-emerald" />
                      )}
                      <span>Lihat Invoice</span>
                    </button>

                    <button
                      type="button"
                      disabled={downloadingInvoiceKey === `${booking.booking_number}:download`}
                      onClick={async () => {
                        setModalFeedback(null);
                        const result = await onDownloadInvoice(booking.booking_number, 'download');
                        if (result && result.message) {
                          setModalFeedback({
                            type: result.ok ? 'success' : 'error',
                            text: result.message,
                          });
                        }
                      }}
                      className="min-h-[40px] py-2 px-3 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                    >
                      {downloadingInvoiceKey === `${booking.booking_number}:download` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-white" />
                      )}
                      <span>Unduh PDF</span>
                    </button>
                  </div>
                )}

                {!isCancelled && !isPaid && (
                  <button
                    type="button"
                    disabled={cancellingBookingId === booking.id}
                    onClick={() => onRequestCancel(booking)}
                    className="w-full min-h-[42px] py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {cancellingBookingId === booking.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <XCircle className="w-4 h-4" />
                    )}
                    <span>Batalkan Pesanan &amp; Lepas Unit</span>
                  </button>
                )}

                {isPaid && !isCancelled && booking.booking_status !== 'confirmed' && (
                  <button
                    type="button"
                    disabled={isSavingStatus}
                    onClick={async () => {
                      setIsSavingStatus(true);
                      setModalFeedback(null);
                      try {
                        await api.updateAdminBooking(adminPin, booking.id, {
                          bookingStatus: 'confirmed',
                        });
                        const successMsg = `Booking ${booking.booking_number} berhasil dikonfirmasi.`;
                        setModalFeedback({ type: 'success', text: successMsg });
                        onNotify('success', successMsg);
                        await onBookingUpdated(`Booking ${booking.booking_number} dikonfirmasi.`, {
                          booking_status: 'confirmed',
                        });
                      } catch (err: any) {
                        const errMsg = err?.message || 'Gagal mengonfirmasi booking.';
                        setModalFeedback({ type: 'error', text: errMsg });
                        onNotify('error', errMsg);
                      } finally {
                        setIsSavingStatus(false);
                      }
                    }}
                    className="w-full min-h-[42px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Konfirmasi Booking Lunas</span>
                  </button>
                )}

                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[42px] py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ExternalLink className="w-4 h-4 text-brand-emerald" />
                  <span>Follow-up WhatsApp Pelanggan</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
