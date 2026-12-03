import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Edit3,
  Trash2,
  Check,
  X,
  RefreshCw,
  Search,
  HelpCircle,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';
import { api } from '../lib/api';
import { AssistantFaqItem } from '../types';
import { AdminConfirmDialog } from './AdminConfirmDialog';

interface AdminFaqManagerProps {
  adminPin: string;
}

const FAQ_CATEGORIES: Array<{ value: string; label: string }> = [
  { value: 'umum', label: 'Umum' },
  { value: 'travel', label: 'Travel' },
  { value: 'rental', label: 'Rental Mobil' },
  { value: 'pembayaran', label: 'Pembayaran ArtoPay' },
  { value: 'pemesanan', label: 'Cara Pemesanan' },
];

const CATEGORY_LABELS: Record<string, string> = {
  umum: 'Umum',
  travel: 'Travel',
  rental: 'Rental Mobil',
  pembayaran: 'Pembayaran',
  pemesanan: 'Pemesanan',
};

export const AdminFaqManager: React.FC<AdminFaqManagerProps> = ({ adminPin }) => {
  const [faqs, setFaqs] = useState<AssistantFaqItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formQuestion, setFormQuestion] = useState('');
  const [formKeywords, setFormKeywords] = useState('');
  const [formCategory, setFormCategory] = useState('umum');
  const [formAnswer, setFormAnswer] = useState('');
  const [formIsActive, setFormIsActive] = useState(true);

  const [deleteTarget, setDeleteTarget] = useState<AssistantFaqItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const loadFaqs = async () => {
    setIsLoading(true);
    try {
      const data = await api.getAdminFaqs(adminPin);
      setFaqs(data);
    } catch (err: any) {
      showToast('error', err?.message || 'Gagal memuat daftar FAQ chatbot.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadFaqs();
  }, [adminPin]);

  const filteredFaqs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return faqs;
    return faqs.filter(
      (item) =>
        item.question.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [faqs, search]);

  const activeCount = useMemo(
    () => faqs.filter((item) => item.is_active === 1).length,
    [faqs]
  );

  const resetForm = () => {
    setEditingId(null);
    setFormQuestion('');
    setFormKeywords('');
    setFormCategory('umum');
    setFormAnswer('');
    setFormIsActive(true);
    setShowForm(false);
  };

  const openAddForm = () => {
    setEditingId(null);
    setFormQuestion('');
    setFormKeywords('');
    setFormCategory('umum');
    setFormAnswer('');
    setFormIsActive(true);
    setShowForm(true);
  };

  const openEditForm = (item: AssistantFaqItem) => {
    setEditingId(item.id);
    setFormQuestion(item.question);
    setFormKeywords(item.keywords);
    setFormCategory(item.category || 'umum');
    setFormAnswer(item.answer);
    setFormIsActive(item.is_active === 1);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const question = formQuestion.trim();
    const answer = formAnswer.trim();
    const keywords = formKeywords.trim();

    if (question.length < 3) {
      showToast('error', 'Pertanyaan FAQ minimal 3 karakter.');
      return;
    }
    if (answer.length < 5) {
      showToast('error', 'Jawaban FAQ minimal 5 karakter.');
      return;
    }

    setIsSaving(true);
    try {
      if (editingId) {
        const updated = await api.updateAdminFaq(adminPin, editingId, {
          question,
          keywords,
          answer,
          category: formCategory,
          isActive: formIsActive,
        });
        setFaqs((prev) => prev.map((item) => (item.id === editingId ? updated : item)));
        showToast('success', 'FAQ chatbot berhasil diperbarui.');
      } else {
        const created = await api.createAdminFaq(adminPin, {
          question,
          keywords,
          answer,
          category: formCategory,
          isActive: formIsActive,
        });
        setFaqs((prev) => [created, ...prev]);
        showToast('success', 'FAQ baru berhasil ditambahkan ke EV Rent Assistant.');
      }
      resetForm();
    } catch (err: any) {
      showToast('error', err?.message || 'Gagal menyimpan FAQ.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (item: AssistantFaqItem) => {
    setTogglingId(item.id);
    try {
      const updated = await api.updateAdminFaq(adminPin, item.id, {
        isActive: item.is_active !== 1,
      });
      setFaqs((prev) => prev.map((f) => (f.id === item.id ? updated : f)));
      showToast(
        'success',
        updated.is_active === 1 ? 'FAQ diaktifkan.' : 'FAQ dinonaktifkan.'
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Gagal mengubah status FAQ.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await api.deleteAdminFaq(adminPin, deleteTarget.id);
      setFaqs((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      if (editingId === deleteTarget.id) {
        resetForm();
      }
      showToast('success', 'FAQ berhasil dihapus.');
      setDeleteTarget(null);
    } catch (err: any) {
      showToast('error', err?.message || 'Gagal menghapus FAQ.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Header */}
      <div className="pb-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            FAQ EV Rent Assistant
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Kelola jawaban otomatis chatbot pelanggan tanpa API berbayar. Tarif Travel &amp; Rental tetap otomatis mengikuti database.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadFaqs()}
            disabled={isLoading}
            className="min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 font-display text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
          <button
            type="button"
            onClick={openAddForm}
            className="min-h-[44px] px-4 rounded-xl bg-brand-emerald hover:bg-emerald-700 text-white font-display text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah FAQ</span>
          </button>
        </div>
      </div>

      {/* Ringkasan Singkat */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="rounded-xl bg-white border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Total FAQ
          </div>
          <div className="mt-1 font-display text-2xl font-extrabold text-slate-900 num-tabular">
            {faqs.length}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Aktif di Chatbot
          </div>
          <div className="mt-1 font-display text-2xl font-extrabold text-brand-emerald num-tabular">
            {activeCount}
          </div>
        </div>
        <div className="col-span-2 sm:col-span-1 rounded-xl bg-white border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Mode Sistem
          </div>
          <div className="mt-1 font-display text-sm font-bold text-slate-800">
            Gratis · Live Database &amp; Keyword
          </div>
        </div>
      </div>

      {/* Notice Banner */}
      {notice && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs sm:text-sm font-medium flex items-center gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Form Ringkas Tambah / Edit FAQ */}
      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl bg-white border border-emerald-200 shadow-xs p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <h2 className="font-display text-base font-bold text-slate-900">
              {editingId ? 'Edit FAQ Chatbot' : 'Tambah FAQ Baru'}
            </h2>
            <button
              type="button"
              onClick={resetForm}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
              aria-label="Tutup form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Pertanyaan Umum *
              </label>
              <input
                type="text"
                required
                value={formQuestion}
                onChange={(e) => setFormQuestion(e.target.value)}
                placeholder="Contoh: Apakah layanan tersedia 24 jam?"
                maxLength={240}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:outline-none focus:border-brand-emerald focus:ring-2 focus:ring-emerald-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Kategori
              </label>
              <select
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:border-brand-emerald focus:ring-2 focus:ring-emerald-100"
              >
                {FAQ_CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Kata Kunci Pencocokan (pisahkan dengan koma)
            </label>
            <input
              type="text"
              value={formKeywords}
              onChange={(e) => setFormKeywords(e.target.value)}
              placeholder="Contoh: jam operasional, buka 24 jam, malam, subuh"
              maxLength={400}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:outline-none focus:border-brand-emerald focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Jawaban Resmi Chatbot *
            </label>
            <textarea
              required
              rows={4}
              value={formAnswer}
              onChange={(e) => setFormAnswer(e.target.value)}
              placeholder="Tulis jawaban yang ramah, ringkas, dan akurat untuk pelanggan..."
              maxLength={2000}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-brand-emerald focus:ring-2 focus:ring-emerald-100 resize-y"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formIsActive}
                onChange={(e) => setFormIsActive(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-brand-emerald focus:ring-brand-emerald"
              />
              <span>Aktifkan FAQ ini di EV Rent Assistant</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetForm}
                className="flex-1 sm:flex-none min-h-[44px] px-4 rounded-xl bg-white border border-slate-300 text-slate-700 font-display text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 sm:flex-none min-h-[44px] px-5 rounded-xl bg-brand-emerald hover:bg-emerald-700 disabled:opacity-60 text-white font-display text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>{editingId ? 'Simpan Perubahan' : 'Simpan FAQ'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Pencarian FAQ */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari pertanyaan, kata kunci, atau isi jawaban FAQ..."
          className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-brand-emerald focus:ring-2 focus:ring-emerald-100"
        />
      </div>

      {/* Daftar FAQ */}
      {isLoading ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
          <Loader2 className="w-6 h-6 animate-spin text-brand-emerald" />
          <span>Memuat daftar FAQ...</span>
        </div>
      ) : filteredFaqs.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-2">
          <HelpCircle className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="font-display text-sm font-bold text-slate-700">
            {search ? 'Tidak ada FAQ yang cocok dengan pencarian.' : 'Belum ada FAQ yang tersimpan.'}
          </p>
          <p className="text-xs text-slate-500">
            Tambahkan pertanyaan yang sering diajukan pelanggan agar EV Rent Assistant menjawab otomatis.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredFaqs.map((item) => {
            const isActive = item.is_active === 1;
            const keywordList = item.keywords
              .split(',')
              .map((k) => k.trim())
              .filter(Boolean);

            return (
              <div
                key={item.id}
                className={`rounded-2xl bg-white border p-4 space-y-3 transition-colors ${
                  isActive ? 'border-slate-200' : 'border-slate-200 bg-slate-50/70 opacity-80'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                        {CATEGORY_LABELS[item.category] || item.category}
                      </span>
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                          isActive
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                    <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                      {item.question}
                    </h3>
                  </div>

                  {/* Action Buttons (Mobile friendly 44px touch targets) */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(item)}
                      disabled={togglingId === item.id}
                      title={isActive ? 'Nonaktifkan FAQ' : 'Aktifkan FAQ'}
                      className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                        isActive
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                          : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {isActive ? (
                        <ToggleRight className="w-4 h-4 text-brand-emerald" />
                      ) : (
                        <ToggleLeft className="w-4 h-4 text-slate-400" />
                      )}
                      <span>{isActive ? 'Aktif' : 'Off'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditForm(item)}
                      className="min-h-[40px] px-3 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      className="min-h-[40px] px-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      aria-label={`Hapus FAQ ${item.question}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-slate-700 whitespace-pre-line leading-relaxed bg-slate-50 border border-slate-100 rounded-xl p-3">
                  {item.answer}
                </p>

                {keywordList.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-600">Kata kunci:</span>
                    {keywordList.map((kw, idx) => (
                      <span
                        key={`${kw}-${idx}`}
                        className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200/80"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Konfirmasi Hapus FAQ */}
      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus FAQ Chatbot?"
        description={
          deleteTarget
            ? `FAQ "${deleteTarget.question}" akan dihapus permanen dari EV Rent Assistant.`
            : ''
        }
        confirmLabel="Ya, Hapus FAQ"
        tone="danger"
        loading={isDeleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
};
