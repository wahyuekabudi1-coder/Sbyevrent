import React, { useState, useRef, useEffect } from 'react';
import { Logo } from './Logo';
import { LiveryDividerStripe } from './EvLiveryDecals';
import { Phone, Mail, MapPin, Headset } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallPrompt';

interface FooterProps {
  onNavigatePage: (page: string) => void;
  onOpenRental: () => void;
  onOpenTravel: () => void;
  onOpenCs: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  onNavigatePage,
  onOpenRental,
  onOpenTravel,
  onOpenCs
}) => {
  const [copyrightClicks, setCopyrightClicks] = useState<number>(0);
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showHiddenAdminButton = copyrightClicks >= 10 && copyrightClicks <= 13;

  useEffect(() => {
    return () => {
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    };
  }, []);

  const handleCopyrightClick = () => {
    if (clickTimerRef.current) clearTimeout(clickTimerRef.current);

    const nextClicks = copyrightClicks + 1;
    if (nextClicks >= 14) {
      setCopyrightClicks(0);
      return;
    }

    setCopyrightClicks(nextClicks);

    const timeoutMs = nextClicks >= 10 ? 5000 : 3000;
    clickTimerRef.current = setTimeout(() => {
      setCopyrightClicks(0);
    }, timeoutMs);
  };

  return (
    <footer className="bg-brand-dark text-slate-300 border-t border-brand-teal/20 relative">
      <LiveryDividerStripe className="opacity-75" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-10 pb-24 lg:pb-10">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-8 items-start">
          {/* Identitas Singkat */}
          <div className="space-y-2.5">
            <Logo className="h-12 sm:h-14" showSubtitle={true} lightMode={true} />
            <p className="type-body-sm text-slate-400">
              Rental Mobil Listrik · Surabaya &amp; Sidoarjo
            </p>
          </div>

          {/* Akses Cepat */}
          <div className="space-y-2.5">
            <h5 className="font-display text-xs font-bold text-white uppercase tracking-[0.06em]">
              Layanan
            </h5>
            <ul className="space-y-1.5 font-sans text-sm">
              <li>
                <button
                  onClick={onOpenRental}
                  className="font-sans font-medium text-slate-300 hover:text-brand-lime transition-colors cursor-pointer text-left py-0.5 block"
                >
                  Pesan Rental Mobil (H-1)
                </button>
              </li>
              <li>
                <button
                  onClick={onOpenTravel}
                  className="font-sans font-medium text-slate-300 hover:text-brand-lime transition-colors cursor-pointer text-left py-0.5 block"
                >
                  Pesan Travel (Jatim &amp; Jateng)
                </button>
              </li>
              <li>
                <button
                  onClick={() => onNavigatePage('driver')}
                  className="font-sans font-medium hover:text-white transition-colors cursor-pointer text-left py-0.5 block text-brand-lime"
                >
                  Portal Driver
                </button>
              </li>
            </ul>
          </div>

          {/* Kontak Penting */}
          <div className="space-y-2.5">
            <h5 className="font-display text-xs font-bold text-white uppercase tracking-[0.06em]">
              Customer Service
            </h5>
            <ul className="space-y-1.5 type-body-sm text-slate-400">
              <li className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-brand-lime shrink-0" />
                <span>Surabaya · Sidoarjo</span>
              </li>
              <li className="flex items-center gap-2 num-tabular">
                <Phone className="w-3.5 h-3.5 text-brand-lime shrink-0" />
                <span>CS Ana (Smart Journey): 0852-1234-7289</span>
              </li>
              <li className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-brand-lime shrink-0" />
                <span className="truncate">sjtrans.finance@gmail.com</span>
              </li>
            </ul>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenCs}
                className="inline-flex items-center gap-2 px-4 py-2.5 type-btn-sm text-white bg-brand-teal hover:bg-brand-teal-hover rounded-lg transition-colors shadow-xs cursor-pointer min-h-[44px]"
              >
                <Headset className="w-4 h-4 text-brand-lime shrink-0" />
                <span>Hubungi CS Ana</span>
              </button>
              <PWAInstallButton variant="footer" />
            </div>
          </div>
        </div>

        {/* Garis Bawah & Hak Cipta (Akses Tersembunyi Admin 10-13 Klik) */}
        <div className="mt-6 sm:mt-8 pt-5 border-t border-brand-teal/20 flex flex-col sm:flex-row items-center justify-between type-caption text-slate-500 gap-2 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
            <p
              onClick={handleCopyrightClick}
              className="cursor-default select-none font-normal"
            >
              &copy; {new Date().getFullYear()} Surabaya EV Rent. All Rights Reserved.
            </p>
            {showHiddenAdminButton && (
              <button
                type="button"
                onClick={() => {
                  if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
                  setCopyrightClicks(0);
                  onNavigatePage('admin');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="px-3 py-1 font-display text-xs font-bold rounded-lg bg-brand-teal text-white hover:bg-brand-teal-hover transition-colors cursor-pointer"
              >
                Dashboard Admin
              </button>
            )}
          </div>
          <span className="font-display text-brand-lime font-semibold tracking-[-0.01em]">
            Powered by Smart Journey
          </span>
        </div>
      </div>
    </footer>
  );
};
