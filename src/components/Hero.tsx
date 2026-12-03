import React from 'react';
import { Calendar, Shield, Zap, Sparkles, Headset, Compass } from 'lucide-react';
import {
  LiveryStripe,
  CornerStrapDecal,
  AeroSpeedGraphic,
  CarLiveryDecalTag
} from './EvLiveryDecals';

interface HeroProps {
  onOpenRental: () => void;
  onOpenTravel: () => void;
  onOpenCs: () => void;
}

export const Hero: React.FC<HeroProps> = ({ onOpenRental, onOpenTravel, onOpenCs }) => {
  return (
    <section className="relative overflow-hidden bg-radial-[at_top_right] from-brand-mint via-white to-white pt-8 pb-12 sm:pt-12 sm:pb-16 lg:pt-16 lg:pb-24 border-b border-brand-teal/15">
      
      {/* Ornamen Background: Garis Aerodinamis Livery Mobil Listrik */}
      <div className="absolute top-0 right-0 w-full max-w-2xl pointer-events-none opacity-35 -mr-16 -mt-4">
        <AeroSpeedGraphic />
      </div>
      <div className="absolute bottom-0 left-0 w-full max-w-xl pointer-events-none opacity-20 -ml-12 rotate-180">
        <AeroSpeedGraphic />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-10 lg:gap-8 items-center">
          
          {/* Sisi Kiri: Headline, Penjelasan & Tombol Aksi */}
          <div className="lg:col-span-7 space-y-5 sm:space-y-6">
            
            {/* Top Label Operasional */}
            <div className="flex flex-wrap items-center gap-2.5 type-caption text-slate-600">
              <LiveryStripe variant="slanted" />
              <span className="inline-flex items-center gap-1.5 bg-brand-mint border border-brand-teal/20 px-3 py-1 rounded-full text-brand-teal text-xs font-semibold uppercase tracking-[0.04em] shadow-2xs">
                <Zap className="w-3.5 h-3.5 text-brand-lime shrink-0 fill-brand-lime" />
                <span>100% Mobil Listrik Modern</span>
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-slate-600 font-medium">Surabaya · Sidoarjo</span>
            </div>

            {/* Main Headline — Manrope 800, 36-42px mobile, 46-52px tablet, 56-68px desktop */}
            <h1 className="type-h1 text-brand-primary">
              Belum Pernah Mencoba Mobil Listrik?{' '}
              <span className="text-brand-teal block sm:inline mt-1 sm:mt-0">
                Saatnya Bersama Surabaya EV Rent.
              </span>
            </h1>

            <p className="type-body-lg text-slate-600 max-w-xl">
              Nikmati kenyamanan mobilitas ramah lingkungan bersama <strong className="font-semibold text-brand-primary">Surabaya EV Rent</strong> (Powered by Smart Journey). Tersedia layanan <strong className="font-semibold text-brand-primary">Rental Mobil Listrik (H-1)</strong> di Surabaya &amp; Sidoarjo serta <strong className="font-semibold text-brand-primary">Travel</strong> dari Terminal Bungurasih Surabaya ke Jawa Timur &amp; Jawa Tengah.
            </p>

            {/* CTA Utama — Manrope 700, 14-15px */}
            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-1">
              <button
                onClick={onOpenRental}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 type-btn text-white bg-brand-teal hover:bg-brand-teal-hover rounded-xl shadow-xs hover:shadow-sm transition-all cursor-pointer min-h-[48px] whitespace-nowrap"
              >
                <Calendar className="w-4 h-4 sm:w-5 sm:h-5 text-brand-lime shrink-0" />
                <span>Pesan Rental Mobil</span>
              </button>
              <button
                type="button"
                onClick={onOpenTravel}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 type-btn text-brand-primary bg-brand-lime hover:bg-brand-lime/90 rounded-xl shadow-xs hover:shadow-sm transition-all cursor-pointer min-h-[48px] whitespace-nowrap"
              >
                <Compass className="w-4 h-4 sm:w-5 sm:h-5 text-brand-primary shrink-0" />
                <span>Pesan Travel</span>
              </button>
              <button
                type="button"
                onClick={onOpenCs}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3.5 type-btn text-brand-primary bg-white hover:bg-brand-mint border border-brand-teal/35 rounded-xl shadow-2xs hover:shadow-xs transition-all cursor-pointer min-h-[48px] whitespace-nowrap"
              >
                <Headset className="w-4 h-4 sm:w-5 sm:h-5 text-brand-teal shrink-0" />
                <span>Tanya CS Ana</span>
              </button>
            </div>

            {/* Badges Inklusi Layanan: Tampil Mendatar (Horizontal) di Semua Layar Termasuk HP */}
            <div className="pt-5 sm:pt-6 border-t border-slate-200">
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                {/* Badge 1: Termasuk Driver */}
                <div className="relative group flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1.5 sm:gap-2.5 p-2.5 sm:p-3 rounded-xl bg-white/95 border border-slate-200 hover:border-brand-teal/50 shadow-2xs transition-all text-center sm:text-left overflow-hidden">
                  <div className="w-8 h-8 rounded-lg bg-brand-mint text-brand-teal flex items-center justify-center shrink-0 border border-brand-teal/20">
                    <Shield className="w-4 h-4 text-brand-teal" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-display text-xs sm:text-[13px] font-bold text-brand-primary leading-tight block tracking-[-0.01em]">
                      Termasuk Driver
                    </span>
                    <span className="font-sans text-[11px] sm:text-xs text-slate-500 hidden sm:block leading-snug mt-0.5 font-normal">
                      Driver Profesional
                    </span>
                  </div>
                  <div className="absolute bottom-0 inset-x-0 h-0.5 bg-brand-teal opacity-60 group-hover:opacity-100 transition-opacity" />
                </div>

                {/* Badge 2: Termasuk Listrik */}
                <div className="relative group flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1.5 sm:gap-2.5 p-2.5 sm:p-3 rounded-xl bg-white/95 border border-slate-200 hover:border-brand-teal/50 shadow-2xs transition-all text-center sm:text-left overflow-hidden">
                  <div className="w-8 h-8 rounded-lg bg-brand-mint text-brand-lime flex items-center justify-center shrink-0 border border-brand-teal/20">
                    <Zap className="w-4 h-4 text-brand-lime fill-brand-lime" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-display text-xs sm:text-[13px] font-bold text-brand-primary leading-tight block tracking-[-0.01em]">
                      Termasuk Listrik
                    </span>
                    <span className="font-sans text-[11px] sm:text-xs text-slate-500 hidden sm:block leading-snug mt-0.5 font-normal">
                      Baterai Siap Pakai
                    </span>
                  </div>
                  <div className="absolute bottom-0 inset-x-0 h-0.5 bg-brand-lime opacity-60 group-hover:opacity-100 transition-opacity" />
                </div>

                {/* Badge 3: 3 Penumpang */}
                <div className="relative group flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1.5 sm:gap-2.5 p-2.5 sm:p-3 rounded-xl bg-white/95 border border-slate-200 hover:border-brand-teal/50 shadow-2xs transition-all text-center sm:text-left overflow-hidden">
                  <div className="w-8 h-8 rounded-lg bg-brand-mint text-brand-teal flex items-center justify-center shrink-0 border border-brand-teal/20">
                    <Sparkles className="w-4 h-4 text-brand-teal" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-display text-xs sm:text-[13px] font-bold text-brand-primary leading-tight block tracking-[-0.01em] num-tabular">
                      Maks. 3 Penumpang
                    </span>
                    <span className="font-sans text-[11px] sm:text-xs text-slate-500 hidden sm:block leading-snug mt-0.5 font-normal">
                      Kenyamanan Kabin
                    </span>
                  </div>
                  <div className="absolute bottom-0 inset-x-0 h-0.5 bg-brand-teal opacity-60 group-hover:opacity-100 transition-opacity" />
                </div>
              </div>
            </div>
          </div>

          {/* Sisi Kanan: Visual Card Kendaraan VinFast VF Modern */}
          <div className="lg:col-span-5 w-full">
            <div className="relative rounded-2xl bg-white border border-brand-teal/20 shadow-md p-4 sm:p-6 overflow-hidden">
              
              {/* Ornamen Pojok Kartu */}
              <div className="absolute top-0 right-0 z-10">
                <CornerStrapDecal label="EV LIVERY · JATIM" />
              </div>

              <div className="flex items-center justify-between pb-3 sm:pb-4 border-b border-slate-100 pr-28">
                <div>
                  <span className="type-caption font-semibold text-brand-teal uppercase tracking-[0.04em] block">
                    Armada Resmi
                  </span>
                  <h3 className="type-h4 font-bold text-brand-primary mt-0.5">
                    VinFast Electric Fleet
                  </h3>
                </div>
              </div>

              {/* Showcase Foto Model VinFast */}
              <div className="relative my-3.5 sm:my-4 aspect-16/10 rounded-xl overflow-hidden bg-brand-dark flex items-center justify-center border border-slate-800">
                <img
                  src="https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=1200&q=80"
                  alt="Armada Mobil Listrik VinFast Modern"
                  className="w-full h-full object-cover opacity-85 hover:scale-105 transition-transform duration-500"
                  loading="lazy"
                />
                
                {/* Gradients */}
                <div className="absolute inset-0 bg-gradient-to-t from-brand-dark via-transparent to-transparent pointer-events-none" />
                
                {/* Stiker Decal Tempelan Mobil di Atas Kiri Gambar */}
                <div className="absolute top-2.5 left-2.5 z-10">
                  <CarLiveryDecalTag
                    text="VINFAST VF FLEET"
                    sub="100% SMART EV LIVERY"
                  />
                </div>

                {/* Info Text Bawah Foto */}
                <div className="absolute bottom-2.5 sm:bottom-3 left-3 sm:left-4 right-3 sm:right-4 text-white flex items-end justify-between z-10">
                  <div>
                    <span className="font-sans text-xs font-medium text-brand-lime tracking-[0.04em] uppercase">
                      VF e34 Series
                    </span>
                    <h4 className="font-display text-base sm:text-lg font-semibold text-white leading-snug tracking-[-0.015em]">
                      100% Full Electric SUV
                    </h4>
                  </div>
                  <span className="font-sans text-xs bg-brand-dark/90 border border-brand-lime/40 backdrop-blur-xs px-2.5 py-1 rounded text-brand-lime font-medium">
                    Zero Emission
                  </span>
                </div>
              </div>

              {/* Informasi Singkat Layanan — Spec Label Inter 400 13px, Value Manrope 700 15px tabular */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 gap-2">
                  <span className="type-spec-label text-slate-500">Pilihan Layanan</span>
                  <span className="type-spec-value text-brand-primary text-right">Rental Mobil &amp; Travel</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100 gap-2">
                  <span className="type-spec-label text-slate-500">Paket Durasi</span>
                  <span className="type-spec-value text-brand-primary text-right">3, 5, 8, dan 12 Jam</span>
                </div>
                <div className="flex items-center justify-between py-1.5 gap-2">
                  <span className="type-spec-label text-slate-500">Tarif Paket Mulai</span>
                  <span className="font-display text-base font-extrabold text-brand-teal text-right num-tabular tracking-[-0.02em]">
                    Rp290.000 <span className="type-price-unit text-slate-500 font-normal">/ 3 jam</span>
                  </span>
                </div>
              </div>

              {/* Ornamen Garis Bawah Kartu */}
              <div className="mt-3 -mx-4 -mb-4 sm:-mx-6 sm:-mb-6 h-1.5 flex">
                <div className="w-1/4 bg-brand-lime" />
                <div className="w-1/2 bg-brand-teal" />
                <div className="w-1/4 bg-brand-primary" />
              </div>
            </div>
          </div>

        </div>
      </div>
    </section>
  );
};
