import React, { useState, useEffect, useRef } from 'react';
import {
  Headset,
  X,
  Send,
  RotateCcw,
  ArrowRight,
  MessageCircle,
  ExternalLink,
  WifiOff,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  AssistantBookingAction,
  AssistantChatContext,
  AssistantResponseCard,
  TravelBookingPrefill,
} from '../types';

export interface EvRentAssistantWidgetProps {
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  onBookTravel: (prefill?: TravelBookingPrefill) => void;
  onBookRental: (prefill?: { model?: string; hours?: number; city?: string; date?: string }) => void;
  onOpenTracker: () => void;
}

interface ChatMessage {
  id: string;
  sender: 'assistant' | 'user';
  text: string;
  timestamp: string;
  card?: AssistantResponseCard;
  action?: AssistantBookingAction;
  quickReplies?: string[];
  isFallback?: boolean;
}

const CS_PHONE_E164 = '6285212347289';
const CS_PHONE_DISPLAY = '0852-1234-7289';

const INITIAL_QUICK_QUESTIONS: string[] = [
  'Berapa tarif Travel?',
  'Rute Travel tersedia?',
  'Saya ingin booking Travel.',
  'Berapa harga Rental Mobil?',
  'Bagaimana cara pembayaran?',
  'Bagaimana cara booking?',
];

function formatCurrentTime(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    return '';
  }
}

function buildWhatsAppUrl(text: string): string {
  const safeText =
    text.trim() ||
    'Halo CS Ana Surabaya EV Rent, saya membutuhkan bantuan terkait pemesanan Travel / Rental Mobil Listrik.';
  return `https://wa.me/${CS_PHONE_E164}?text=${encodeURIComponent(safeText)}`;
}

function createWelcomeMessage(): ChatMessage {
  return {
    id: `welcome-${Date.now()}`,
    sender: 'assistant',
    text: 'Halo! Selamat datang di Surabaya EV Rent. Saya EV Rent Assistant, asisten layanan pelanggan otomatis kami.\n\nSaya siap membantu cek rute & tarif resmi Travel, harga Rental Mobil Listrik, cara booking, hingga informasi pembayaran ArtoPay. Pilih pertanyaan cepat di bawah atau ketik pesan Anda.',
    timestamp: formatCurrentTime(),
    quickReplies: INITIAL_QUICK_QUESTIONS,
  };
}

export const EvRentAssistantWidget: React.FC<EvRentAssistantWidgetProps> = ({
  isOpen,
  onToggle,
  onClose,
  onBookTravel,
  onBookRental,
  onOpenTracker,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [createWelcomeMessage()]);
  const [context, setContext] = useState<AssistantChatContext>({});
  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isOpen, messages, isSending]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleResetChat = () => {
    setMessages([createWelcomeMessage()]);
    setContext({});
    setInputValue('');
    setIsSending(false);
  };

  const handleSendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'user',
      text: trimmed,
      timestamp: formatCurrentTime(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputValue('');

    if (!isOnline) {
      setMessages((prev) => [
        ...prev,
        {
          id: `offline-${Date.now()}`,
          sender: 'assistant',
          text: 'Koneksi internet Anda sedang terputus. Sambungkan kembali internet untuk mengecek rute, tarif resmi, dan ketersediaan armada terbaru.',
          timestamp: formatCurrentTime(),
          quickReplies: INITIAL_QUICK_QUESTIONS,
        },
      ]);
      return;
    }

    setIsSending(true);
    try {
      const response = await api.sendAssistantMessage(trimmed, context);
      setContext(response.context || {});

      const assistantMsg: ChatMessage = {
        id: `bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender: 'assistant',
        text: response.reply,
        timestamp: formatCurrentTime(),
        card: response.card,
        action: response.action,
        quickReplies: response.quickReplies,
        isFallback: response.isFallback,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'assistant',
          text: 'Maaf, layanan EV Rent Assistant sedang mengalami gangguan sementara. Silakan coba kirim ulang atau hubungi Customer Service Ana langsung.',
          timestamp: formatCurrentTime(),
          action: {
            type: 'contact_cs',
            label: 'Hubungi CS Ana via WhatsApp',
          },
          quickReplies: ['Travel', 'Rental Mobil', 'Informasi Pembayaran'],
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSendMessage(inputValue);
  };

  const handleActionClick = (action: AssistantBookingAction) => {
    if (action.type === 'book_travel') {
      onClose();
      onBookTravel(
        action.prefill
          ? {
              provinceId: action.prefill.provinceId,
              cityId: action.prefill.cityId,
              tripType: action.prefill.tripType,
              passengerCount: action.prefill.passengerCount,
            }
          : undefined
      );
      return;
    }

    if (action.type === 'book_rental') {
      onClose();
      onBookRental(
        action.prefill
          ? {
              city: action.prefill.city,
              model: action.prefill.model,
              date: action.prefill.date,
            }
          : undefined
      );
      return;
    }

    if (action.type === 'open_tracker') {
      onClose();
      onOpenTracker();
    }
  };

  return (
    <>
      {/* Jendela Chat EV Rent Assistant (Full-screen mobile sheet / Floating desktop popover) */}
      {isOpen && (
        <section
          role="dialog"
          aria-modal="false"
          aria-label="EV Rent Assistant Customer Service"
          className="fixed inset-0 z-[70] flex flex-col bg-slate-50 h-[100dvh] sm:inset-auto sm:bottom-20 sm:right-5 sm:w-[400px] sm:h-[600px] sm:max-h-[82vh] sm:rounded-2xl sm:border sm:border-slate-200/90 sm:shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-3 duration-200"
        >
          {/* Header Chat */}
          <header className="shrink-0 bg-brand-dark text-white px-4 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] sm:pt-3.5 flex items-center justify-between gap-2 border-b border-brand-teal/30">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                <div className="w-10 h-10 rounded-full bg-brand-teal text-white flex items-center justify-center border-2 border-brand-lime/70 shadow-xs">
                  <Headset className="w-5 h-5 text-brand-lime" />
                </div>
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-brand-dark ${
                    isOnline ? 'bg-brand-lime' : 'bg-amber-400'
                  }`}
                  title={isOnline ? 'Online' : 'Offline'}
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="font-display text-[15px] font-bold text-white truncate tracking-[-0.015em]">
                    EV Rent Assistant
                  </h2>
                  <span className="font-sans text-[10px] font-semibold uppercase tracking-[0.05em] px-1.5 py-0.5 rounded bg-brand-teal/50 text-brand-lime shrink-0">
                    CS Otomatis
                  </span>
                </div>
                <p className="font-sans text-xs text-slate-300 truncate">
                  {isOnline
                    ? 'Customer Service · Surabaya EV Rent'
                    : 'Sedang Offline · Menunggu koneksi'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleResetChat}
                title="Mulai ulang percakapan"
                aria-label="Mulai ulang percakapan"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                title="Tutup chat"
                aria-label="Tutup EV Rent Assistant"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </header>

          {/* Banner Offline bila tidak ada koneksi */}
          {!isOnline && (
            <div className="shrink-0 bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center gap-2 text-xs text-amber-800">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>Koneksi internet terputus. Data tarif terbaru memerlukan internet.</span>
            </div>
          )}

          {/* Area Riwayat Percakapan */}
          <div className="flex-1 overflow-y-auto overscroll-contain px-3.5 py-4 space-y-3.5">
            {messages.map((msg, index) => {
              const isUser = msg.sender === 'user';
              const isLatestAssistant =
                !isUser && index === messages.length - 1 && !isSending;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 shadow-2xs ${
                      isUser
                        ? 'bg-brand-teal text-white rounded-br-sm'
                        : 'bg-white border border-slate-200/90 text-slate-800 rounded-tl-sm'
                    }`}
                  >
                    <p
                      className={`font-sans text-[13.5px] leading-relaxed whitespace-pre-line break-words ${
                        isUser ? 'text-white' : 'text-slate-700'
                      }`}
                    >
                      {msg.text}
                    </p>

                    {/* Structured Info / Fare Card */}
                    {!isUser && msg.card && (
                      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/90 p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="inline-block font-sans text-[10px] font-bold uppercase tracking-[0.05em] text-brand-teal bg-brand-mint px-2 py-0.5 rounded">
                              {msg.card.badge}
                            </span>
                            <h3 className="mt-1 font-display text-sm font-bold text-slate-900 leading-snug">
                              {msg.card.title}
                            </h3>
                            {msg.card.subtitle && (
                              <p className="font-sans text-[11.5px] text-slate-500 mt-0.5">
                                {msg.card.subtitle}
                              </p>
                            )}
                          </div>
                          <CheckCircle2 className="w-4 h-4 text-brand-teal shrink-0 mt-0.5" />
                        </div>

                        <div className="divide-y divide-slate-200/80 border-t border-slate-200/80 pt-1">
                          {msg.card.rows.map((row, rowIdx) => (
                            <div
                              key={`${row.label}-${rowIdx}`}
                              className="py-1.5 flex items-baseline justify-between gap-3 text-xs"
                            >
                              <span className="text-slate-500 shrink-0">{row.label}</span>
                              <span
                                className={`text-right num-tabular ${
                                  row.highlight
                                    ? 'font-bold text-brand-primary text-[13px]'
                                    : 'font-semibold text-slate-800'
                                }`}
                              >
                                {row.value}
                              </span>
                            </div>
                          ))}
                        </div>

                        {msg.card.note && (
                          <p className="font-sans text-[11px] text-slate-500 leading-relaxed pt-1 border-t border-slate-200/70">
                            {msg.card.note}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Primary Action CTA Button */}
                    {!isUser && msg.action && (
                      <div className="mt-3">
                        {msg.action.type === 'contact_cs' ? (
                          <a
                            href={buildWhatsAppUrl(
                              'Halo CS Ana Surabaya EV Rent, saya butuh bantuan dari EV Rent Assistant.'
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-sans text-xs font-semibold transition-colors min-h-[42px]"
                          >
                            <MessageCircle className="w-4 h-4 text-brand-lime shrink-0" />
                            <span>{msg.action.label}</span>
                            <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" />
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleActionClick(msg.action!)}
                            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-brand-primary hover:bg-brand-teal text-white font-sans text-xs font-semibold transition-colors cursor-pointer min-h-[42px] shadow-xs"
                          >
                            <span>{msg.action.label}</span>
                            <ArrowRight className="w-4 h-4 text-brand-lime shrink-0" />
                          </button>
                        )}
                      </div>
                    )}

                    <div
                      className={`mt-1.5 text-[10px] num-tabular ${
                        isUser ? 'text-white/75 text-right' : 'text-slate-400 text-left'
                      }`}
                    >
                      {msg.timestamp}
                    </div>
                  </div>

                  {/* Quick-Reply Buttons pada pesan asisten terakhir */}
                  {isLatestAssistant && msg.quickReplies && msg.quickReplies.length > 0 && (
                    <div className="mt-2.5 w-full flex flex-wrap gap-1.5">
                      {msg.quickReplies.map((qr) => (
                        <button
                          key={qr}
                          type="button"
                          onClick={() => void handleSendMessage(qr)}
                          className="text-left font-sans text-xs font-medium text-brand-primary bg-white hover:bg-brand-mint border border-slate-200 hover:border-brand-teal/50 px-3 py-2 rounded-xl transition-colors cursor-pointer active:scale-[0.98] min-h-[36px]"
                        >
                          {qr}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Indikator Mengetik */}
            {isSending && (
              <div className="flex items-start">
                <div className="bg-white border border-slate-200/90 rounded-2xl rounded-tl-sm px-3.5 py-2.5 shadow-2xs flex items-center gap-2">
                  <span className="flex items-center gap-1" aria-hidden="true">
                    <span className="w-1.5 h-1.5 rounded-full bg-brand-teal animate-bounce [animation-delay:-0.25s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-brand-teal animate-bounce [animation-delay:-0.12s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-brand-teal animate-bounce" />
                  </span>
                  <span className="font-sans text-xs text-slate-500">
                    EV Rent Assistant sedang menyiapkan jawaban...
                  </span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Shortcut CS Humanis & Area Input Pesan */}
          <footer className="shrink-0 bg-white border-t border-slate-200 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">
            <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
              <label htmlFor="ev-rent-assistant-input" className="sr-only">
                Tulis pertanyaan Anda
              </label>
              <input
                ref={inputRef}
                id="ev-rent-assistant-input"
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Tanya rute, tarif Travel, Rental, atau ArtoPay..."
                maxLength={500}
                disabled={isSending}
                className="flex-1 min-w-0 h-11 rounded-xl border border-slate-200 bg-slate-50 px-3.5 font-sans text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-brand-teal focus:ring-2 focus:ring-brand-teal/15 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isSending || !inputValue.trim()}
                aria-label="Kirim pesan"
                className="w-11 h-11 shrink-0 rounded-xl bg-brand-teal hover:bg-brand-teal-hover disabled:bg-slate-200 disabled:text-slate-400 text-white flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>

            <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1 truncate">
                <Sparkles className="w-3 h-3 text-brand-teal shrink-0" />
                <span>Data tarif langsung dari sistem resmi</span>
              </span>
              <a
                href={buildWhatsAppUrl(
                  'Halo CS Ana Surabaya EV Rent, saya ingin berbicara dengan Customer Service.'
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-brand-teal hover:underline shrink-0"
              >
                WA CS Ana ({CS_PHONE_DISPLAY})
              </a>
            </div>
          </footer>
        </section>
      )}

      {/* Tombol Chat Melayang (disembunyikan di mobile saat sheet chat terbuka agar tidak mengganggu input) */}
      <aside
        aria-label="Tombol EV Rent Assistant"
        className={`fixed bottom-[76px] right-3.5 lg:bottom-5 lg:right-5 z-40 ${
          isOpen ? 'hidden sm:flex' : 'flex'
        }`}
      >
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isOpen}
          aria-label={isOpen ? 'Tutup EV Rent Assistant' : 'Buka EV Rent Assistant'}
          className="group flex items-center gap-2.5 bg-brand-primary hover:bg-brand-teal text-white px-4 py-3 sm:px-5 sm:py-3 rounded-full shadow-lg hover:shadow-xl hover:scale-[1.03] active:scale-95 transition-all duration-200 border border-brand-teal/40 cursor-pointer focus:outline-none focus:ring-4 focus:ring-brand-teal/30"
        >
          <div className="relative flex items-center justify-center">
            {isOpen ? (
              <X className="w-5 h-5 text-brand-lime shrink-0" />
            ) : (
              <Headset className="w-5 h-5 text-brand-lime shrink-0" />
            )}
            {!isOpen && (
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-brand-lime" />
            )}
          </div>
          <div className="flex flex-col leading-tight text-left">
            <span className="type-btn-sm">
              {isOpen ? 'Tutup Chat' : 'EV Rent Assistant'}
            </span>
            {!isOpen && (
              <span className="hidden sm:block font-sans text-xs font-medium text-slate-300 group-hover:text-white/90">
                Customer Service · 24/7
              </span>
            )}
          </div>
        </button>
      </aside>
    </>
  );
};
