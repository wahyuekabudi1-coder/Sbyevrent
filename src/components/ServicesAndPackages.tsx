import React, { useState, useRef } from 'react';
import { Calendar, CheckCircle2, Info, ChevronLeft, ChevronRight, MoveHorizontal, Compass } from 'lucide-react';
import { LiveryStripe, CornerStrapDecal } from './EvLiveryDecals';
import { RentalPricingItem } from '../types';

interface ServicesAndPackagesProps {
  pricingList: RentalPricingItem[];
  onOpenRental: (prefill?: { model?: string; hours?: number }) => void;
  onOpenTravel: () => void;
}

export const ServicesAndPackages: React.FC<ServicesAndPackagesProps> = ({
  pricingList,
  onOpenRental,
  onOpenTravel
}) => {
  const [selectedModel] = useState<'VinFast VF e34'>('VinFast VF e34');
  const packagesScrollRef = useRef<HTMLDivElement>(null);

  const scrollPackages = (direction: 'left' | 'right') => {
    if (!packagesScrollRef.current) return;
    const amount = direction === 'left' ? -280 : 280;
    packagesScrollRef.current.scrollBy({ left: amount, behavior: 'smooth' });
  };

  // Filter paket berdasarkan model yang dipilih
  const modelPackages = pricingList.filter(p => p.vehicle_model === selectedModel && p.city === 'Surabaya');
  
  // Fallback data jika backend baru booting
  const defaultVFe34 = [
    { duration_hours: 3, km_limit: 45, price: 290000 },
    { duration_hours: 5, km_limit: 75, price: 460000 },
    { duration_hours: 8, km_limit: 120, price: 740000 },
    { duration_hours: 12, km_limit: 180, price: 1100000 },
  ];

  const displayPackages = modelPackages.length > 0 ? modelPackages : defaultVFe34;

  return (
    <div className="space-y-12 sm:space-y-16 lg:space-y-20 py-12 sm:py-16 lg:py-20 bg-white">
      {/* SECTION 5 — LAYANAN UTAMA */}
      <section id="services-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-14">
          <div className="flex items-center justify-center gap-2 mb-2.5">
            <LiveryStripe variant="slanted" />
            <span className="type-caption font-semibold tracking-[0.04em] text-brand-teal uppercase">
              Solusi Perjalanan Terpadu
            </span>
            <LiveryStripe variant="slanted" className="rotate-180" />
          </div>
          <h2 className="mt-1.5 type-h2 text-brand-primary">
            Layanan Utama Kami
          </h2>
          <div className="flex justify-center my-2.5">
            <LiveryStripe variant="horizontal" />
          </div>
          <p className="mt-1 type-body text-slate-600 max-w-2xl mx-auto">
            Fleksibilitas penuh untuk kebutuhan perjalanan harian, agenda bisnis, maupun wisata keluarga bersama driver berpengalaman.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* KARTU 1: RENTAL MOBIL LISTRIK */}
          <div
            id="rental-section"
            className="relative p-5 sm:p-8 rounded-2xl border-2 border-brand-teal/20 bg-brand-mint/40 flex flex-col justify-between hover:border-brand-teal transition-all shadow-xs overflow-hidden"
          >
            {/* Corner Livery Strap */}
            <div className="absolute top-0 right-0 z-10">
              <CornerStrapDecal label="RENTAL H-1" />
            </div>
            <div className="space-y-5 sm:space-y-6">
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-brand-teal text-white flex items-center justify-center shadow-xs">
                  <Calendar className="w-5 h-5 sm:w-6 sm:h-6 text-brand-lime" />
                </div>
                <span className="type-caption font-semibold text-brand-teal bg-white px-3 py-1 rounded-lg border border-brand-teal/20 shadow-2xs">
                  Layanan Resmi H-1
                </span>
              </div>

              <div>
                <span className="type-caption font-semibold text-brand-teal uppercase tracking-[0.04em]">
                  Sewa Per Jam &amp; Harian (H-1)
                </span>
                <h3 className="type-h3 text-brand-primary mt-1">
                  Rental Mobil Listrik
                </h3>
                <p className="type-body text-slate-600 mt-1.5 max-w-2xl">
                  Rasakan pengalaman perjalanan menggunakan mobil listrik dengan layanan rental bersama driver.
                </p>
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="flex items-start gap-2.5 type-body-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-brand-teal shrink-0 mt-0.5" />
                  <span>Pilihan wilayah Surabaya dan Sidoarjo</span>
                </div>
                <div className="flex items-start gap-2.5 type-body-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-brand-teal shrink-0 mt-0.5" />
                  <span>Armada resmi VinFast VF e34 (100% Listrik)</span>
                </div>
                <div className="flex items-start gap-2.5 type-body-sm text-slate-700 num-tabular">
                  <CheckCircle2 className="w-4 h-4 text-brand-teal shrink-0 mt-0.5" />
                  <span>Paket fleksibel: 3 jam, 5 jam, 8 jam, dan 12 jam</span>
                </div>
                <div className="flex items-start gap-2.5 type-body-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-brand-teal shrink-0 mt-0.5" />
                  <span>Termasuk driver dan listrik kendaraan</span>
                </div>
                <div className="flex items-start gap-2.5 type-body-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-brand-teal shrink-0 mt-0.5" />
                  <span>Pemesanan terverifikasi dengan pembayaran online ArtoPay</span>
                </div>
              </div>
            </div>

            <div className="pt-6 sm:pt-8">
              <button
                onClick={() => onOpenRental()}
                className="w-full py-3.5 px-5 text-center type-btn text-white bg-brand-teal hover:bg-brand-teal-hover rounded-xl shadow-xs transition-colors cursor-pointer min-h-[48px] flex items-center justify-center"
              >
                Pesan Rental Mobil Sekarang
              </button>
            </div>
          </div>

          {/* KARTU 2: LAYANAN TRAVEL (SURABAYA → JATIM & JATENG) */}
          <div
            id="travel-section"
            className="relative p-5 sm:p-8 rounded-2xl border-2 border-brand-primary/20 bg-slate-900 text-white flex flex-col justify-between hover:border-brand-lime transition-all shadow-sm overflow-hidden"
          >
            <div className="absolute top-0 right-0 z-10">
              <CornerStrapDecal label="JATIM & JATENG" />
            </div>
            <div className="space-y-5 sm:space-y-6">
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-brand-lime text-brand-primary flex items-center justify-center shadow-xs">
                  <Compass className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
                <span className="type-caption font-semibold text-brand-lime bg-brand-primary px-3 py-1 rounded-lg border border-brand-teal/40 shadow-2xs">
                  Rute Terverifikasi
                </span>
              </div>

              <div>
                <span className="type-caption font-semibold text-brand-lime uppercase tracking-[0.04em]">
                  Antar Kota &amp; Kabupaten
                </span>
                <h3 className="type-h3 text-white mt-1">
                  Layanan Travel
                </h3>
                <p className="type-body text-slate-300 mt-1.5">
                  Perjalanan penumpang dari Surabaya menuju berbagai kota/kabupaten di Jawa Timur &amp; Jawa Tengah.
                </p>
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="flex items-start gap-2.5 type-body-sm text-slate-200">
                  <CheckCircle2 className="w-4 h-4 text-brand-lime shrink-0 mt-0.5" />
                  <span>Titik keberangkatan resmi: Terminal Bungurasih, WARKOP BJS</span>
                </div>
                <div className="flex items-start gap-2.5 type-body-sm text-slate-200">
                  <CheckCircle2 className="w-4 h-4 text-brand-lime shrink-0 mt-0.5" />
                  <span>Pilihan Sekali Jalan maupun Pulang-Pergi (PP)</span>
                </div>
                <div className="flex items-start gap-2.5 type-body-sm text-slate-200">
                  <CheckCircle2 className="w-4 h-4 text-brand-lime shrink-0 mt-0.5" />
                  <span>Peta rute jalan riil, jarak &amp; estimasi waktu transparan</span>
                </div>
                <div className="flex items-start gap-2.5 type-body-sm text-slate-200">
                  <CheckCircle2 className="w-4 h-4 text-brand-lime shrink-0 mt-0.5" />
                  <span>Rincian tarif transparan dihitung otomatis oleh sistem</span>
                </div>
                <div className="flex items-start gap-2.5 type-body-sm text-slate-200">
                  <CheckCircle2 className="w-4 h-4 text-brand-lime shrink-0 mt-0.5" />
                  <span>Pembayaran aman via ArtoPay &amp; Invoice PDF otomatis</span>
                </div>
              </div>
            </div>

            <div className="pt-6 sm:pt-8">
              <button
                type="button"
                onClick={onOpenTravel}
                className="w-full py-3.5 px-5 text-center type-btn text-brand-primary bg-brand-lime hover:bg-brand-lime/90 rounded-xl shadow-xs transition-colors cursor-pointer min-h-[48px] flex items-center justify-center gap-2"
              >
                <Compass className="w-4 h-4" />
                <span>Pesan Travel Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 6 — PAKET RENTAL & HARGA RESMI */}
      <section id="pricing-section" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="border-t border-slate-200 pt-10 sm:pt-16">
          
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6 sm:mb-8">
            <div>
              <span className="type-caption font-semibold tracking-[0.04em] text-brand-teal uppercase">
                Daftar Paket Durasi
              </span>
              <h2 className="type-h2 text-brand-primary mt-1">
                Paket Rental Mobil Listrik
              </h2>
              <p className="type-body text-slate-600 mt-1.5">
                Tersedia 4 pilihan durasi waktu dengan batas kilometer yang jelas.
              </p>
            </div>

            {/* Model Selector Tabs & Slider Arrow Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <div className="flex items-center p-1 bg-slate-100 rounded-xl flex-1 sm:flex-initial">
                <div className="flex-1 sm:flex-initial px-4 py-2 type-btn-sm rounded-lg bg-brand-teal text-white shadow-xs min-h-[40px] flex items-center justify-center whitespace-nowrap">
                  VinFast VF e34
                </div>
              </div>

              {/* Slider Arrow Buttons for Mobile & Mini Tablet (< md) */}
              <div className="flex md:hidden items-center gap-1.5 ml-auto sm:ml-0">
                <button
                  type="button"
                  onClick={() => scrollPackages('left')}
                  className="w-10 h-10 rounded-xl bg-white border border-slate-300 hover:border-brand-teal hover:bg-brand-mint/50 text-brand-primary flex items-center justify-center transition-all cursor-pointer shadow-2xs"
                  aria-label="Geser Paket ke Kiri"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollPackages('right')}
                  className="w-10 h-10 rounded-xl bg-white border border-slate-300 hover:border-brand-teal hover:bg-brand-mint/50 text-brand-primary flex items-center justify-center transition-all cursor-pointer shadow-2xs"
                  aria-label="Geser Paket ke Kanan"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Hint geser paket di layar kecil (< md) */}
          <div className="flex md:hidden items-center gap-1.5 type-caption text-brand-teal bg-brand-mint/60 px-3 py-1.5 rounded-lg border border-brand-teal/20 mb-3 w-fit">
            <MoveHorizontal className="w-3.5 h-3.5" />
            <span>Geser ke samping untuk melihat seluruh paket durasi</span>
          </div>

          {/* 4 Paket Durasi: 1 baris geser di HP/mini-tablet (< md), langsung 4 sejajar di tablet (md) & desktop (lg) */}
          <div
            ref={packagesScrollRef}
            className="flex overflow-x-auto snap-x snap-mandatory pb-4 gap-3.5 scrollbar-none md:grid md:grid-cols-4 md:gap-3 lg:gap-5 md:overflow-visible md:pb-0"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
          >
            {displayPackages.map((pkg, idx) => (
              <div
                key={idx}
                className="shrink-0 w-[268px] sm:w-[276px] md:w-auto snap-center rounded-2xl border border-slate-200 bg-white p-5 md:p-3.5 lg:p-6 flex flex-col justify-between hover:border-brand-teal hover:shadow-md transition-all"
              >
                <div>
                  <div className="flex items-center justify-between gap-1 type-caption md:text-[11px] lg:text-[13px] text-slate-500 mb-2">
                    <span>Durasi</span>
                    <span className="font-semibold text-brand-teal whitespace-nowrap">Termasuk Driver</span>
                  </div>
                  <h3 className="font-display font-bold text-xl md:text-[17px] lg:text-[22px] text-brand-primary leading-tight tracking-[-0.02em] num-tabular">
                    Paket {pkg.duration_hours} Jam
                  </h3>
                  <div className="mt-1.5 type-spec-label md:text-xs lg:text-[13px] text-slate-600">
                    Batas Jarak:{' '}
                    <strong className="font-display font-bold text-brand-primary num-tabular">
                      {pkg.km_limit} km
                    </strong>
                  </div>

                  <div className="my-4 md:my-3.5 lg:my-6 py-3.5 md:py-3 lg:py-4 border-y border-slate-100">
                    <div className="flex items-baseline gap-1 flex-wrap">
                      <span className="font-display font-extrabold text-[28px] md:text-[20px] lg:text-[28px] xl:text-[30px] text-brand-primary leading-none tracking-[-0.03em] num-tabular whitespace-nowrap">
                        Rp{pkg.price.toLocaleString('id-ID')}
                      </span>
                      <span className="type-price-unit md:text-[11px] lg:text-[13px] text-slate-500 whitespace-nowrap">
                        / {pkg.duration_hours} jam
                      </span>
                    </div>
                    <span className="font-sans text-xs md:text-[11px] lg:text-[13px] text-slate-500 block mt-1.5 leading-snug">
                      {selectedModel} · All-in supir &amp; listrik
                    </span>
                  </div>
                </div>

                <button
                  onClick={() => onOpenRental({ model: selectedModel, hours: pkg.duration_hours })}
                  className="w-full py-2.5 px-3 md:px-2 lg:px-4 text-center font-display font-bold text-sm md:text-xs lg:text-sm tracking-[-0.01em] text-brand-teal bg-brand-mint hover:bg-brand-teal hover:text-white border border-brand-teal/20 rounded-xl transition-all cursor-pointer min-h-[44px] flex items-center justify-center whitespace-nowrap"
                >
                  Pilih Paket {pkg.duration_hours} Jam
                </button>
              </div>
            ))}
          </div>

          {/* Aturan & Kebijakan Transparan */}
          <div className="mt-6 sm:mt-8 p-5 sm:p-6 rounded-2xl bg-brand-mint/60 border border-brand-teal/20 space-y-2">
            <div className="flex items-center gap-2 font-display font-bold text-sm sm:text-base text-brand-primary">
              <Info className="w-4 h-4 text-brand-teal shrink-0" />
              <span>Ketentuan Pemakaian Rental Surabaya EV Rent</span>
            </div>
            <ul className="list-disc list-inside space-y-1.5 type-body-sm text-slate-600 pl-1 max-w-4xl">
              <li>Pemesanan rental wajib dilakukan minimal H-1 sebelum tanggal perjalanan.</li>
              <li>Satu kendaraan hanya melayani 1 penyewa per hari untuk menjamin kebersihan dan kesiapan daya baterai.</li>
              <li>Harga sudah termasuk driver dan pengisian daya baterai kendaraan.</li>
              <li>Biaya tol, parkir, dan tiket destinasi ditanggung oleh penyewa.</li>
              <li>Kapasitas maksimal 3 penumpang. Kelebihan jam atau kilometer dihitung sesuai tarif operasional resmi.</li>
            </ul>
          </div>

        </div>
      </section>
    </div>
  );
};
