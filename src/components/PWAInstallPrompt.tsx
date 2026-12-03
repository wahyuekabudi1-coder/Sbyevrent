import React, { useState } from 'react';
import { Download, Share, PlusSquare, X, Smartphone, CheckCircle2 } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface IOSInstallGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const IOSInstallGuideModal: React.FC<IOSInstallGuideModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ios-install-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        <div className="px-5 pt-4 pb-3 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/icons/icon-192x192.png"
              alt="Surabaya EV Rent"
              className="w-11 h-11 rounded-xl border border-slate-200 bg-white object-contain p-1 shrink-0"
            />
            <div className="min-w-0">
              <h3 id="ios-install-title" className="font-display font-extrabold text-base text-brand-primary truncate">
                Pasang di iPhone / iPad
              </h3>
              <p className="text-xs text-slate-600 truncate">
                Akses Surabaya EV Rent langsung dari layar utama
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan instalasi iPhone"
            className="w-9 h-9 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-sm text-slate-700">
          <div className="flex items-start gap-3 p-3 rounded-xl bg-brand-mint/70 border border-brand-teal/15">
            <div className="w-8 h-8 rounded-lg bg-white border border-brand-teal/20 flex items-center justify-center shrink-0 text-brand-teal">
              <Share className="w-4 h-4" />
            </div>
            <div>
              <p className="font-display font-bold text-brand-primary text-sm">
                1. Ketuk tombol Bagikan (Share)
              </p>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Temukan ikon kotak dengan panah ke atas di bagian bawah layar browser <strong>Safari</strong>.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
            <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0 text-brand-teal">
              <PlusSquare className="w-4 h-4" />
            </div>
            <div>
              <p className="font-display font-bold text-brand-primary text-sm">
                2. Pilih &ldquo;Tambahkan ke Layar Utama&rdquo;
              </p>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Gulir daftar menu ke bawah lalu pilih <strong>Add to Home Screen</strong>.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
            <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0 text-brand-emerald">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div>
              <p className="font-display font-bold text-brand-primary text-sm">
                3. Ketuk &ldquo;Tambah&rdquo; (Add)
              </p>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Ikon <strong>EV Rent</strong> akan langsung muncul di layar utama dan terbuka layar penuh seperti aplikasi.
              </p>
            </div>
          </div>
        </div>

        <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[46px] rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-display font-bold text-sm cursor-pointer transition-colors"
          >
            Saya Mengerti
          </button>
        </div>
      </div>
    </div>
  );
};

interface PWAInstallButtonProps {
  variant?: 'header' | 'drawer' | 'footer';
  onAfterAction?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  onAfterAction,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!isInstallable && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      onAfterAction?.();
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  if (variant === 'drawer') {
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          className="w-full px-3.5 py-3 rounded-xl bg-brand-mint hover:bg-brand-mint-subtle border border-brand-teal/25 text-brand-primary font-display font-bold text-sm min-h-[48px] flex items-center justify-between gap-2 cursor-pointer transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <Smartphone className="w-4 h-4 text-brand-teal shrink-0" />
            <span>Install Aplikasi EV Rent</span>
          </span>
          <Download className="w-4 h-4 text-brand-teal shrink-0" />
        </button>
        <IOSInstallGuideModal open={showIOSGuide} onClose={() => setShowIOSGuide(false)} />
      </>
    );
  }

  if (variant === 'footer') {
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex items-center gap-2 px-4 py-2.5 type-btn-sm text-brand-primary bg-brand-lime hover:bg-brand-lime-hover rounded-lg transition-colors shadow-xs cursor-pointer min-h-[44px]"
        >
          <Download className="w-4 h-4 text-brand-primary shrink-0" />
          <span>Install Aplikasi</span>
        </button>
        <IOSInstallGuideModal open={showIOSGuide} onClose={() => setShowIOSGuide(false)} />
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 type-btn-sm text-brand-teal bg-brand-mint hover:bg-brand-mint-subtle rounded-xl border border-brand-teal/25 transition-colors cursor-pointer min-h-[44px] whitespace-nowrap"
        title="Pasang aplikasi Surabaya EV Rent di perangkat Anda"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Install App</span>
      </button>
      <IOSInstallGuideModal open={showIOSGuide} onClose={() => setShowIOSGuide(false)} />
    </>
  );
};

export const PWAInstallBanner: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, shouldShowBanner, dismissBanner, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || !shouldShowBanner) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <div
        role="region"
        aria-label="Pasang aplikasi Surabaya EV Rent"
        className="fixed bottom-[76px] inset-x-3 sm:inset-x-auto sm:left-5 sm:bottom-5 lg:bottom-5 z-40 sm:w-[370px] bg-white/98 backdrop-blur-md border border-brand-teal/25 rounded-2xl shadow-xl p-3.5 animate-in fade-in slide-in-from-bottom-3 duration-200"
      >
        <div className="flex items-start gap-3">
          <img
            src="/icons/icon-192x192.png"
            alt="Surabaya EV Rent"
            className="w-11 h-11 rounded-xl border border-slate-200 bg-brand-mint p-1 object-contain shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="font-display font-extrabold text-sm text-brand-primary leading-tight">
                Pasang Surabaya EV Rent
              </p>
              <button
                type="button"
                onClick={dismissBanner}
                aria-label="Tutup ajakan pasang aplikasi"
                className="w-7 h-7 -mr-1 -mt-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 mt-0.5 leading-snug">
              {isIOS
                ? 'Tambahkan ke layar utama iPhone untuk akses lebih cepat layar penuh.'
                : 'Akses pemesanan Rental & Travel lebih cepat langsung dari layar utama.'}
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={handleInstallClick}
                className="flex-1 min-h-[40px] px-3 rounded-xl bg-brand-teal hover:bg-brand-teal-hover text-white font-display font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-brand-lime shrink-0" />
                <span>{isIOS ? 'Cara Pasang' : 'Install App'}</span>
              </button>
              <button
                type="button"
                onClick={dismissBanner}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-display font-semibold text-xs cursor-pointer transition-colors"
              >
                Nanti
              </button>
            </div>
          </div>
        </div>
      </div>

      <IOSInstallGuideModal
        open={showIOSGuide}
        onClose={() => {
          setShowIOSGuide(false);
          dismissBanner();
        }}
      />
    </>
  );
};
