import React from 'react';
import { Home, Car, Compass, Search } from 'lucide-react';

interface MobileAppBottomNavProps {
  currentPage: string;
  onNavigateHome: () => void;
  onOpenRental: () => void;
  onOpenTravel: () => void;
  onOpenTracker: () => void;
}

export const MobileAppBottomNav: React.FC<MobileAppBottomNavProps> = ({
  currentPage,
  onNavigateHome,
  onOpenRental,
  onOpenTravel,
  onOpenTracker,
}) => {
  const items = [
    {
      id: 'home',
      label: 'Beranda',
      icon: Home,
      active: currentPage === 'home' || currentPage.startsWith('seo-'),
      onClick: onNavigateHome,
    },
    {
      id: 'rental',
      label: 'Rental',
      icon: Car,
      active: currentPage === 'rental-booking',
      onClick: onOpenRental,
    },
    {
      id: 'travel',
      label: 'Travel',
      icon: Compass,
      active: currentPage === 'travel-booking',
      onClick: onOpenTravel,
    },
    {
      id: 'tracker',
      label: 'Cek Order',
      icon: Search,
      active:
        currentPage === 'payment-result' ||
        currentPage === 'payment-success' ||
        currentPage === 'payment-pending' ||
        currentPage === 'booking-confirmation',
      onClick: onOpenTracker,
    },
  ];

  return (
    <nav
      aria-label="Navigasi Cepat Aplikasi Mobile"
      className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/96 backdrop-blur-md border-t border-slate-200/90 shadow-[0_-6px_20px_-10px_rgba(9,48,50,0.14)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-4 h-[60px] max-w-lg mx-auto px-1">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-current={item.active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl my-1 transition-colors cursor-pointer select-none ${
                item.active
                  ? 'text-brand-teal font-bold'
                  : 'text-slate-500 hover:text-brand-primary font-medium'
              }`}
            >
              <span
                className={`w-10 h-7 rounded-full flex items-center justify-center transition-colors ${
                  item.active ? 'bg-brand-mint text-brand-teal' : 'bg-transparent'
                }`}
              >
                <Icon className="w-[19px] h-[19px]" />
              </span>
              <span className="font-display text-[11px] leading-none tracking-[-0.01em]">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
