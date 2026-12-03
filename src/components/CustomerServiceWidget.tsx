import React, { useState } from 'react';
import { Headset, X, Send, MessageSquare, Clock } from 'lucide-react';

interface CustomerServiceWidgetProps {
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
}

const CS_PHONE_E164 = '6285212347289';
const CS_PHONE_DISPLAY = '0852-1234-7289';

const QUICK_TOPICS = [
  {
    label: 'Cek ketersediaan unit & jadwal',
    message: 'Halo Ana, saya mau cek ketersediaan mobil listrik untuk sewa di Surabaya/Sidoarjo.'
  },
  {
    label: 'Konsultasi paket 3 / 5 / 8 / 12 jam',
    message: 'Halo Ana, boleh minta informasi dan rekomendasi paket rental mobil listriknya?'
  },
  {
    label: 'Bantuan pesanan & penjemputan',
    message: 'Halo Ana, saya butuh bantuan terkait pesanan dan jadwal penjemputan rental saya.'
  }
];

function buildCsLink(text: string): string {
  const cleanText = text.trim() || 'Halo Ana, saya mau tanya informasi sewa mobil listrik Surabaya EV Rent.';
  return `https://wa.me/${CS_PHONE_E164}?text=${encodeURIComponent(cleanText)}`;
}

export const CustomerServiceWidget: React.FC<CustomerServiceWidgetProps> = ({
  isOpen,
  onToggle,
  onClose
}) => {
  const [customMessage, setCustomMessage] = useState('');

  return (
    <aside
      aria-label="Customer Service Smart Journey"
      className="fixed bottom-[76px] right-3.5 lg:bottom-5 lg:right-5 z-40 flex flex-col items-end gap-3"
    >
      {/* Panel Customer Service Ana */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="Hubungi Customer Service Ana"
          className="w-[calc(100vw-2rem)] max-w-[340px] rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-3 duration-200"
        >
          {/* Header CS Ana */}
          <div className="bg-brand-dark text-white px-4 py-3.5 flex items-center justify-between gap-3 border-b border-brand-teal/30">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                <div className="w-10 h-10 rounded-full bg-brand-teal text-white font-display font-bold text-base flex items-center justify-center border-2 border-brand-lime/60 shadow-xs">
                  A
                </div>
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-brand-lime border-2 border-brand-dark"
                  title="Online"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="font-display text-base font-bold text-white truncate tracking-[-0.015em]">Ana</h3>
                  <span className="font-sans text-[11px] font-semibold uppercase tracking-[0.04em] px-1.5 py-0.5 rounded bg-brand-teal/40 text-brand-lime">
                    CS Resmi
                  </span>
                </div>
                <p className="font-sans text-xs text-slate-300 truncate">
                  Customer Service · Smart Journey
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup jendela Customer Service"
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Isi Percakapan & Pilihan Topik */}
          <div className="p-4 bg-slate-50 space-y-3.5">
            {/* Sapaan Humanis dari Ana */}
            <div className="bg-white border border-slate-200/80 rounded-2xl rounded-tl-sm p-3.5 shadow-2xs">
              <p className="type-body-sm text-slate-700">
                Halo! Saya <strong className="font-semibold text-brand-primary">Ana</strong> dari Customer Service Smart Journey. Ada yang bisa saya bantu soal jadwal, armada, atau paket sewa mobil listrik hari ini?
              </p>
              <div className="mt-2 flex items-center gap-1.5 type-caption text-slate-400 num-tabular">
                <Clock className="w-3.5 h-3.5 text-brand-teal shrink-0" />
                <span>Respon cepat · {CS_PHONE_DISPLAY}</span>
              </div>
            </div>

            {/* Pilihan Pertanyaan Cepat */}
            <div className="space-y-1.5">
              <p className="font-sans text-xs font-semibold text-slate-500 uppercase tracking-[0.04em]">
                Pilih topik cepat
              </p>
              <div className="flex flex-col gap-1.5">
                {QUICK_TOPICS.map((topic) => (
                  <a
                    key={topic.label}
                    href={buildCsLink(topic.message)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 px-3 py-2.5 font-sans text-[13px] font-medium text-brand-primary bg-white hover:bg-brand-mint border border-slate-200 hover:border-brand-teal/40 rounded-xl transition-colors"
                  >
                    <span className="truncate">{topic.label}</span>
                    <MessageSquare className="w-3.5 h-3.5 text-brand-teal shrink-0" />
                  </a>
                ))}
              </div>
            </div>

            {/* Tulis Pesan Sendiri ke Ana */}
            <div className="pt-1 border-t border-slate-200/80 space-y-2">
              <label htmlFor="cs-ana-input" className="sr-only">
                Tulis pesan untuk Ana
              </label>
              <textarea
                id="cs-ana-input"
                rows={2}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="Tulis pertanyaan Anda untuk Ana di sini..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 type-input text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-brand-teal focus:ring-2 focus:ring-brand-teal/15 resize-none"
              />
              <a
                href={buildCsLink(customMessage)}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 type-btn-sm text-white bg-brand-teal hover:bg-brand-teal-hover rounded-xl shadow-xs transition-colors min-h-[44px]"
              >
                <Send className="w-4 h-4 text-brand-lime shrink-0" />
                <span>Hubungi CS Ana Sekarang</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Tombol CTA Melayang Customer Service */}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Tutup Customer Service' : 'Hubungi Customer Service Ana'}
        className="group flex items-center gap-2.5 bg-brand-primary hover:bg-brand-teal text-white px-4 py-3 sm:px-5 sm:py-3 rounded-full shadow-lg hover:shadow-xl hover:scale-[1.03] active:scale-95 transition-all duration-200 border border-brand-teal/40 cursor-pointer focus:outline-none focus:ring-4 focus:ring-brand-teal/30"
      >
        <div className="relative flex items-center justify-center">
          <Headset className="w-5 h-5 text-brand-lime shrink-0" />
          <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-brand-lime" />
        </div>
        <div className="flex flex-col leading-tight text-left">
          <span className="type-btn-sm">
            {isOpen ? 'Tutup CS' : 'Customer Service'}
          </span>
          {!isOpen && (
            <span className="hidden sm:block font-sans text-xs font-medium text-slate-300 group-hover:text-white/90">
              Ana · Siap Membantu
            </span>
          )}
        </div>
      </button>
    </aside>
  );
};
