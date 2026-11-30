import React, { useState, useEffect } from 'react';
import { Logo } from './Logo';
import { LiveryDividerStripe } from './EvLiveryDecals';
import { Menu, X, Car, Search } from 'lucide-react';

interface NavbarProps {
  onOpenRental: () => void;
  onOpenTracker: () => void;
  onNavigatePage: (page: string) => void;
  currentPage: string;
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenRental,
  onOpenTracker,
  onNavigatePage,
  currentPage
}) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 15);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Tutup menu mobile ketika layar di-resize ke desktop
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 1024 && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [mobileMenuOpen]);

  // Kunci scroll body saat menu mobile aktif
  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  const scrollToSection = (sectionId: string) => {
    setMobileMenuOpen(false);
    if (currentPage !== 'home') {
      onNavigatePage('home');
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <header
      className={`sticky top-0 z-40 w-full transition-all duration-200 ${
        isScrolled
          ? 'bg-white/95 backdrop-blur-md shadow-xs border-b border-brand-teal/20'
          : 'bg-white border-b border-slate-100'
      }`}
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-20 sm:h-24 gap-3">
          
          {/* Logo & Brand Identity */}
          <button
            onClick={() => {
              onNavigatePage('home');
              setMobileMenuOpen(false);
            }}
            className="flex items-center text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-teal rounded-lg shrink-0 min-h-[44px] py-1"
            aria-label="Kembali ke Beranda Surabaya EV Rent"
          >
            <Logo className="h-11 xs:h-12 sm:h-14 lg:h-16" showSubtitle={true} />
          </button>

          {/* Desktop Navigation: Menu Krusial Saja — Manrope 600, 14-15px */}
          <nav className="hidden lg:flex items-center gap-8">
            <button
              onClick={() => scrollToSection('pricing-section')}
              className="type-nav text-slate-700 hover:text-brand-teal transition-colors cursor-pointer py-2 whitespace-nowrap"
            >
              Paket &amp; Tarif
            </button>
            <button
              onClick={() => scrollToSection('about-section')}
              className="type-nav text-slate-700 hover:text-brand-teal transition-colors cursor-pointer py-2 whitespace-nowrap"
            >
              Tentang Kami
            </button>
          </nav>

          {/* Right Action Buttons: Desktop & Laptop (1024px+) — Manrope 700, 14-15px */}
          <div className="hidden lg:flex items-center gap-3">
            {/* Cek Booking Button */}
            <button
              onClick={onOpenTracker}
              className="inline-flex items-center gap-2 px-4 py-2.5 type-btn-sm text-slate-700 hover:text-brand-teal hover:bg-brand-mint rounded-xl border border-slate-200 transition-colors cursor-pointer min-h-[44px] whitespace-nowrap"
              title="Lacak status booking dan info supir/kendaraan"
            >
              <Search className="w-4 h-4 text-brand-teal shrink-0" />
              <span>Cek Booking</span>
            </button>

            {/* Primary Action: Pesan Rental */}
            <button
              onClick={onOpenRental}
              className="inline-flex items-center gap-2 px-5 py-2.5 type-btn-sm text-white bg-brand-teal hover:bg-brand-teal-hover rounded-xl shadow-xs hover:shadow-sm transition-all cursor-pointer min-h-[44px] whitespace-nowrap"
            >
              <Car className="w-4 h-4 text-brand-lime shrink-0" />
              <span>Pesan Rental</span>
            </button>
          </div>

          {/* Tablet & Mobile Right Bar (<1024px) */}
          <div className="flex lg:hidden items-center gap-1.5 sm:gap-2">
            {/* Quick Cek Booking on Mobile & Tablet */}
            <button
              onClick={onOpenTracker}
              className="inline-flex items-center justify-center p-2.5 sm:px-3.5 text-slate-700 hover:text-brand-teal hover:bg-brand-mint rounded-lg type-btn-sm min-h-[44px] min-w-[44px] cursor-pointer whitespace-nowrap"
              title="Cek Status Booking"
              aria-label="Cek status booking"
            >
              <Search className="w-5 h-5 text-brand-teal shrink-0" />
              <span className="hidden sm:inline ml-1.5">Cek Booking</span>
            </button>

            {/* Quick Pesan Rental on Tablet */}
            <button
              onClick={onOpenRental}
              className="hidden md:inline-flex items-center gap-1.5 px-4 py-2 type-btn-sm text-white bg-brand-teal hover:bg-brand-teal-hover rounded-xl shadow-xs min-h-[44px] cursor-pointer whitespace-nowrap"
            >
              <Car className="w-4 h-4 text-brand-lime shrink-0" />
              <span>Pesan Rental</span>
            </button>

            {/* Hamburger Button with WCAG 44x44px target */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="inline-flex items-center justify-center p-2.5 text-brand-primary hover:text-brand-teal hover:bg-brand-mint rounded-lg min-h-[44px] min-w-[44px] cursor-pointer"
              aria-label={mobileMenuOpen ? 'Tutup navigasi' : 'Buka navigasi'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>

        </div>
      </div>

      {/* Ornamen Garis Livery Mobil Listrik */}
      <LiveryDividerStripe className="opacity-90" />

      {/* Mobile & Tablet Drawer Modal */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-x-0 top-20 sm:top-24 bottom-0 z-50 bg-slate-900/40 backdrop-blur-xs flex flex-col justify-start"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="bg-white border-b border-brand-teal/20 px-4 py-5 shadow-xl space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* Header Identitas di Menu Mobile */}
            <div className="pb-3 border-b border-slate-100 flex items-center justify-between">
              <Logo className="h-10 sm:h-12" showSubtitle={true} />
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-500 hover:text-brand-teal rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer"
                aria-label="Tutup Menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Menu Krusial Mobile — Manrope 600 */}
            <div className="flex flex-col space-y-1">
              <button
                onClick={() => scrollToSection('pricing-section')}
                className="text-left px-3 py-2.5 type-nav text-slate-800 hover:bg-brand-mint hover:text-brand-teal rounded-lg min-h-[44px] flex items-center cursor-pointer"
              >
                Paket &amp; Tarif
              </button>

              <button
                onClick={() => scrollToSection('about-section')}
                className="text-left px-3 py-2.5 type-nav text-slate-800 hover:bg-brand-mint hover:text-brand-teal rounded-lg min-h-[44px] flex items-center cursor-pointer"
              >
                Tentang Kami
              </button>

              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenTracker();
                }}
                className="text-left px-3 py-2.5 type-nav text-slate-800 hover:bg-brand-mint hover:text-brand-teal rounded-lg min-h-[44px] flex items-center gap-2 cursor-pointer"
              >
                <Search className="w-4 h-4 text-brand-teal shrink-0" />
                <span>Cek Booking</span>
              </button>
            </div>

            {/* Action Button Prioritas Mobile — Manrope 700 */}
            <div className="pt-2 flex flex-col gap-2">
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenRental();
                }}
                className="w-full py-3.5 px-4 text-center type-btn text-white bg-brand-teal hover:bg-brand-teal-hover rounded-xl shadow-xs min-h-[48px] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Car className="w-4 h-4 text-brand-lime shrink-0" />
                <span>Pesan Rental</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
