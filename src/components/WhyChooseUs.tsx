import React from 'react';
import {
  UserCheck,
  Clock,
  ShieldCheck,
  Zap,
  BatteryCharging,
  ReceiptText,
  Sparkles
} from 'lucide-react';
import { LiveryStripe } from './EvLiveryDecals';

interface BadgeItem {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  accentColor: string;
}

export const WhyChooseUs: React.FC = () => {
  const badges: BadgeItem[] = [
    {
      id: 'driver',
      title: 'Pengemudi Rajin',
      subtitle: 'Sopan & Berpengalaman',
      icon: UserCheck,
      accentColor: 'text-brand-teal'
    },
    {
      id: '24jam',
      title: 'Servis 24 Jam',
      subtitle: 'Siaga Setiap Saat',
      icon: Clock,
      accentColor: 'text-brand-teal'
    },
    {
      id: 'protection',
      title: 'Perlindungan',
      subtitle: 'Asuransi & Aman',
      icon: ShieldCheck,
      accentColor: 'text-brand-teal'
    },
    {
      id: 'ev',
      title: 'Mobil Listrik',
      subtitle: '100% Bebas Emisi',
      icon: Zap,
      accentColor: 'text-brand-lime'
    },
    {
      id: 'battery',
      title: 'Baterai Penuh',
      subtitle: 'Siap Langsung Jalan',
      icon: BatteryCharging,
      accentColor: 'text-brand-lime'
    },
    {
      id: 'pricing',
      title: 'Tarif Pasti',
      subtitle: 'Tanpa Biaya Siluman',
      icon: ReceiptText,
      accentColor: 'text-brand-teal'
    }
  ];

  return (
    <section
      id="about-section"
      className="py-6 sm:py-8 lg:py-10 bg-gradient-to-b from-white via-brand-mint/20 to-white border-b border-slate-200"
      aria-label="Mengapa Memilih Kami"
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        
        {/* Header Ringkas & Terpadu */}
        <div className="text-center max-w-2xl mx-auto mb-6 sm:mb-8">
          <div className="inline-flex items-center gap-2 mb-2.5">
            <LiveryStripe variant="slanted" />
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-mint border border-brand-teal/20 text-brand-teal text-xs font-semibold uppercase tracking-[0.04em]">
              <Sparkles className="w-3.5 h-3.5 text-brand-lime" />
              <span>Standar Layanan Resmi</span>
            </div>
            <LiveryStripe variant="slanted" className="rotate-180" />
          </div>

          <h2 className="type-h2 text-brand-primary">
            Mengapa Memilih Kami?
          </h2>
          <p className="mt-2 type-body text-slate-600">
            Kombinasi layanan terbaik untuk perjalanan nyaman di Surabaya dan Sidoarjo.
          </p>
        </div>

        {/* 6 Ikon Badges Bersih & Kompak */}
        <div className="grid grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3 lg:gap-4">
          {badges.map((b) => {
            const Icon = b.icon;

            return (
              <div
                key={b.id}
                tabIndex={0}
                className="group relative bg-white hover:bg-brand-primary focus-visible:bg-brand-primary rounded-xl sm:rounded-2xl p-3 sm:p-4 border border-slate-200/90 hover:border-brand-teal focus-visible:border-brand-teal shadow-2xs hover:shadow-lg hover:shadow-brand-primary/20 focus-visible:shadow-lg focus-visible:shadow-brand-primary/20 hover:-translate-y-[3px] focus-visible:-translate-y-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-teal focus-visible:ring-offset-2 transition-all duration-300 ease-out flex flex-col items-center text-center cursor-default overflow-hidden"
              >
                <div className="relative w-12 h-12 sm:w-14 sm:h-14 lg:w-15 lg:h-15 rounded-xl sm:rounded-2xl bg-brand-mint border-2 border-brand-teal/20 group-hover:border-brand-lime/70 group-focus-visible:border-brand-lime/70 group-hover:bg-brand-teal group-focus-visible:bg-brand-teal group-hover:scale-105 group-focus-visible:scale-105 transition-all duration-300 ease-out flex items-center justify-center shadow-xs shrink-0">
                  <Icon className="w-6 h-6 sm:w-7 sm:h-7 text-brand-teal group-hover:text-white group-focus-visible:text-white transition-colors duration-300 stroke-[2.2]" />
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-brand-lime border-2 border-white group-hover:border-brand-primary group-focus-visible:border-brand-primary shadow-2xs group-hover:scale-110 group-focus-visible:scale-110 transition-all duration-300" />
                </div>

                <h3 className="mt-2.5 font-display text-xs sm:text-sm font-semibold text-brand-primary leading-snug tracking-[-0.01em] group-hover:text-white group-focus-visible:text-white transition-colors duration-300">
                  {b.title}
                </h3>
                <p className="mt-0.5 font-sans text-[11px] sm:text-xs font-normal text-slate-600 group-hover:text-emerald-100 group-focus-visible:text-emerald-100 leading-snug transition-colors duration-300">
                  {b.subtitle}
                </p>

                <div className="absolute bottom-0 inset-x-0 h-0.5 flex opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-300">
                  <div className="w-1/2 bg-brand-lime" />
                  <div className="w-1/2 bg-brand-teal" />
                </div>
              </div>
            );
          })}
        </div>

      </div>
    </section>
  );
};
