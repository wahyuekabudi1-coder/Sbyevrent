import React, { useEffect } from 'react';
import { WifiOff, RefreshCw, Wifi, Sparkles, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const PWAConnectivityAndUpdate: React.FC = () => {
  const { isOnline, justReconnected } = useOnlineStatus();

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      // Check for deployed updates periodically (every 60 minutes)
      const intervalId = window.setInterval(() => {
        if (navigator.onLine) {
          registration.update().catch(() => {});
        }
      }, 60 * 60 * 1000);

      // Also check smoothly when user returns to standalone app from background
      const handleVisibility = () => {
        if (document.visibilityState === 'visible' && navigator.onLine) {
          registration.update().catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', handleVisibility);

      // Cleanup references if window unloads
      window.addEventListener(
        'beforeunload',
        () => {
          window.clearInterval(intervalId);
          document.removeEventListener('visibilitychange', handleVisibility);
        },
        { once: true }
      );
    },
    onRegisterError(error) {
      console.warn('[PWA] Service Worker registration skipped:', error);
    },
  });

  useEffect(() => {
    if (isOnline && needRefresh) {
      // Keeps prompt visible so user can reload cleanly without interrupting active forms
    }
  }, [isOnline, needRefresh]);

  return (
    <>
      {/* Offline Banner */}
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-0 inset-x-0 z-[80] bg-amber-600 text-white px-3.5 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] shadow-md"
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <WifiOff className="w-4 h-4 shrink-0 text-amber-100" />
              <p className="text-xs sm:text-sm font-medium leading-snug">
                <strong className="font-bold">Koneksi internet terputus.</strong> Pemesanan dan pembayaran memerlukan koneksi aktif.
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="shrink-0 min-h-[34px] px-3 rounded-lg bg-white/15 hover:bg-white/25 border border-white/30 text-white font-display font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Coba Lagi</span>
            </button>
          </div>
        </div>
      )}

      {/* Brief Reconnected Confirmation Toast */}
      {isOnline && justReconnected && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[80] bg-brand-emerald text-white px-4 py-2.5 rounded-full shadow-lg flex items-center gap-2 text-xs font-display font-bold animate-in fade-in slide-in-from-top-2 duration-200"
        >
          <Wifi className="w-4 h-4 text-brand-lime shrink-0" />
          <span>Koneksi internet kembali terhubung</span>
        </div>
      )}

      {/* Controlled Service Worker Update Toast */}
      {needRefresh && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[76px] inset-x-3 sm:inset-x-auto sm:left-5 sm:bottom-5 z-[75] sm:w-[360px] bg-brand-dark text-white border border-brand-teal/50 rounded-2xl shadow-2xl p-3.5 animate-in fade-in slide-in-from-bottom-3 duration-200"
        >
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-brand-teal/40 border border-brand-lime/40 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-brand-lime" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <p className="font-display font-bold text-sm text-white leading-tight">
                  Pembaruan Aplikasi Tersedia
                </p>
                <button
                  type="button"
                  onClick={() => setNeedRefresh(false)}
                  aria-label="Tutup notifikasi pembaruan"
                  className="text-slate-400 hover:text-white p-0.5 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Muat ulang agar fitur dan tarif terbaru Surabaya EV Rent langsung aktif.
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void updateServiceWorker(true)}
                  className="flex-1 min-h-[38px] px-3 rounded-xl bg-brand-lime hover:bg-brand-lime-hover text-brand-primary font-display font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Perbarui Sekarang</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNeedRefresh(false)}
                  className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 font-display font-semibold text-xs cursor-pointer"
                >
                  Nanti
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
