import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ShieldCheck, Star, Send, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { LiveryStripe, SectionTechPattern } from './EvLiveryDecals';
import { api } from '../lib/api';
import { CustomerReview } from '../types';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'EV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const CustomerReviews: React.FC = () => {
  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [loading, setLoading] = useState(true);

  // Slider state: default otomatis geser setiap 5 detik, geser manual kiri/kanan menghentikan otomatis
  const trackRef = useRef<HTMLDivElement>(null);
  const currentSlideRef = useRef(0);
  const isProgrammaticScrollRef = useRef(false);
  const programmaticTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartXRef = useRef(0);

  const [activeSlide, setActiveSlide] = useState(0);
  const [autoSlideStopped, setAutoSlideStopped] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [perScreen, setPerScreen] = useState<number>(() => {
    if (typeof window === 'undefined') return 8;
    if (window.innerWidth >= 1024) return 8;
    if (window.innerWidth >= 640) return 6;
    return 3;
  });

  const dragStateRef = useRef({
    isDown: false,
    startX: 0,
    startScrollLeft: 0,
    hasMoved: false,
    lastDeltaX: 0
  });

  // Form kirim ulasan baru (masuk moderasi admin dulu, tidak langsung tampil)
  const [customerName, setCustomerName] = useState('');
  const [location, setLocation] = useState('Surabaya');
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.getPublishedReviews()
      .then((data: CustomerReview[]) => {
        if (active && Array.isArray(data)) {
          setReviews(data);
        }
      })
      .catch(err => console.error('Gagal memuat ulasan pelanggan:', err))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Sesuaikan jumlah kartu per slide agar tidak terlalu panjang di tablet & HP
  // Laptop/PC (>=1024px): 8 ulasan (4 kolom x 2 baris = 3 slide)
  // Tablet (640px-1023px): 6 ulasan (3 kolom x 2 baris / 2 kolom x 3 baris)
  // HP (<640px): 3 ulasan (1 kolom x 3 baris)
  useEffect(() => {
    const updatePerScreen = () => {
      const next = window.innerWidth >= 1024 ? 8 : window.innerWidth >= 640 ? 6 : 3;
      setPerScreen(prev => {
        if (prev !== next) {
          currentSlideRef.current = 0;
          setActiveSlide(0);
          if (trackRef.current) {
            trackRef.current.scrollTo({ left: 0, behavior: 'auto' });
          }
        }
        return next;
      });
    };
    window.addEventListener('resize', updatePerScreen);
    return () => window.removeEventListener('resize', updatePerScreen);
  }, []);

  const slides = useMemo(() => {
    const chunks: CustomerReview[][] = [];
    for (let i = 0; i < reviews.length; i += perScreen) {
      chunks.push(reviews.slice(i, i + perScreen));
    }
    return chunks;
  }, [reviews, perScreen]);

  const scrollToSlide = (targetIndex: number) => {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0 || slides.length === 0) return;
    const clamped = Math.max(0, Math.min(slides.length - 1, targetIndex));
    currentSlideRef.current = clamped;
    setActiveSlide(clamped);

    isProgrammaticScrollRef.current = true;
    if (programmaticTimerRef.current) clearTimeout(programmaticTimerRef.current);
    programmaticTimerRef.current = setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 750);

    track.scrollTo({
      left: clamped * track.clientWidth,
      behavior: 'smooth'
    });
  };

  useEffect(() => {
    return () => {
      if (programmaticTimerRef.current) clearTimeout(programmaticTimerRef.current);
    };
  }, []);

  // Default: otomatis geser ke kanan setiap 5 detik selama belum dihentikan oleh geseran manual
  useEffect(() => {
    if (autoSlideStopped || isDragging || slides.length <= 1) return;

    const timer = setInterval(() => {
      const nextIndex = (currentSlideRef.current + 1) % slides.length;
      scrollToSlide(nextIndex);
    }, 5000);

    return () => clearInterval(timer);
  }, [autoSlideStopped, isDragging, slides.length]);

  // Sinkronkan index slide & hentikan geser otomatis jika pengguna menggeser manual (touch/trackpad)
  const handleScroll = () => {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0 || dragStateRef.current.isDown) return;

    const expectedLeft = currentSlideRef.current * track.clientWidth;
    if (!isProgrammaticScrollRef.current && Math.abs(track.scrollLeft - expectedLeft) > 16) {
      setAutoSlideStopped(true);
    }

    const idx = Math.round(track.scrollLeft / track.clientWidth);
    const clamped = Math.max(0, Math.min(slides.length - 1, idx));
    if (clamped !== currentSlideRef.current) {
      currentSlideRef.current = clamped;
      setActiveSlide(clamped);
    }
  };

  // Mouse drag-to-swipe kiri & kanan untuk laptop/PC (menghentikan geser otomatis)
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    if (!track) return;
    dragStateRef.current = {
      isDown: true,
      startX: e.pageX,
      startScrollLeft: track.scrollLeft,
      hasMoved: false,
      lastDeltaX: 0
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.isDown) return;
    const track = trackRef.current;
    if (!track) return;

    const deltaX = e.pageX - dragStateRef.current.startX;
    dragStateRef.current.lastDeltaX = deltaX;

    if (Math.abs(deltaX) > 6) {
      dragStateRef.current.hasMoved = true;
      setAutoSlideStopped(true);
      e.preventDefault();
      track.scrollLeft = dragStateRef.current.startScrollLeft - deltaX;
    }
  };

  const finishMouseDrag = () => {
    if (!dragStateRef.current.isDown) return;
    const { hasMoved, lastDeltaX } = dragStateRef.current;
    dragStateRef.current.isDown = false;
    setIsDragging(false);

    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;

    if (hasMoved && slides.length > 1) {
      setAutoSlideStopped(true);
      let targetSlide = currentSlideRef.current;
      if (lastDeltaX < -60) {
        targetSlide = Math.min(slides.length - 1, currentSlideRef.current + 1);
      } else if (lastDeltaX > 60) {
        targetSlide = Math.max(0, currentSlideRef.current - 1);
      } else {
        targetSlide = Math.round(track.scrollLeft / track.clientWidth);
      }
      scrollToSlide(targetSlide);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? 0;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const currentX = e.touches[0]?.clientX ?? 0;
    if (Math.abs(currentX - touchStartXRef.current) > 10) {
      setAutoSlideStopped(true);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    if (customerName.trim().length < 2) {
      setSubmitError('Mohon isi nama lengkap Anda (minimal 2 karakter).');
      return;
    }
    if (comment.trim().length < 10) {
      setSubmitError('Mohon tulis ulasan pengalaman Anda minimal 10 karakter.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.submitReview({
        customerName: customerName.trim(),
        location: location.trim() || 'Surabaya',
        rating,
        comment: comment.trim()
      });
      setSubmitSuccess(
        res.message ||
          'Terima kasih! Ulasan Anda sudah masuk dan akan tampil setelah disetujui oleh admin.'
      );
      setCustomerName('');
      setLocation('Surabaya');
      setRating(5);
      setComment('');
    } catch (err: any) {
      setSubmitError(err.message || 'Gagal mengirim ulasan. Silakan coba lagi.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      id="reviews-section"
      className="relative py-12 sm:py-16 bg-slate-50 border-t border-slate-200 overflow-hidden"
    >
      <SectionTechPattern />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Header Section */}
        <div className="text-center max-w-2xl mx-auto mb-8 sm:mb-10">
          <div className="inline-flex items-center justify-center gap-2 mb-2">
            <LiveryStripe variant="compact" />
            <div className="inline-flex items-center gap-1.5 bg-white px-3 py-1 rounded-full border border-slate-200 text-slate-700 text-[11px] font-bold shadow-2xs font-mono">
              <ShieldCheck className="w-3.5 h-3.5 text-brand-teal" />
              <span>Pengalaman Nyata Pelanggan</span>
            </div>
            <LiveryStripe variant="compact" className="rotate-180" />
          </div>

          <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-brand-primary">
            ULASAN PELANGGAN SURABAYA EV RENT
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-2 font-medium">
            Cerita asli dari pengguna layanan rental mobil listrik kami di Surabaya dan Sidoarjo.
          </p>
        </div>

        {/* Carousel Ulasan: responsif PC (8/layar), Tablet (6/layar), HP (3/layar), otomatis 5 detik & geser manual */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4">
            {Array.from({ length: perScreen }).map((_, idx) => (
              <div
                key={idx}
                className="h-44 rounded-2xl bg-white border border-slate-200 p-4 animate-pulse space-y-3"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-slate-200" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-3 bg-slate-200 rounded w-2/3" />
                    <div className="h-2.5 bg-slate-100 rounded w-1/2" />
                  </div>
                </div>
                <div className="space-y-2 pt-1">
                  <div className="h-2.5 bg-slate-100 rounded w-full" />
                  <div className="h-2.5 bg-slate-100 rounded w-5/6" />
                  <div className="h-2.5 bg-slate-100 rounded w-4/6" />
                </div>
              </div>
            ))}
          </div>
        ) : slides.length === 0 ? (
          <div className="text-center py-10 bg-white rounded-2xl border border-slate-200 text-sm text-slate-500">
            Belum ada ulasan yang ditampilkan saat ini. Jadilah yang pertama membagikan pengalaman Anda!
          </div>
        ) : (
          <div>
            <div
              ref={trackRef}
              onScroll={handleScroll}
              onMouseLeave={finishMouseDrag}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={finishMouseDrag}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              className={`flex overflow-x-auto no-scrollbar select-none ${
                isDragging ? 'cursor-grabbing' : 'snap-x snap-mandatory cursor-grab'
              }`}
              aria-label="Daftar ulasan pelanggan Surabaya EV Rent"
            >
            {slides.map((group, slideIdx) => (
              <div
                key={slideIdx}
                className="w-full shrink-0 snap-start px-0.5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                  {group.map(item => (
                    <article
                      key={item.id}
                      className="bg-white rounded-2xl border border-slate-200/90 hover:border-brand-teal/60 p-3.5 sm:p-4 lg:p-5 shadow-2xs transition-colors flex flex-col justify-between h-full"
                    >
                      <div>
                        {/* Header Identitas & Rating */}
                        <div className="flex items-start justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-brand-mint text-brand-teal font-black text-xs flex items-center justify-center border border-brand-teal/20 shrink-0">
                              {getInitials(item.customer_name)}
                            </div>
                            <div className="min-w-0">
                              <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate leading-tight">
                                {item.customer_name}
                              </h3>
                              <span className="text-[11px] text-slate-500 font-medium block truncate">
                                {item.location}
                              </span>
                            </div>
                          </div>

                          <div
                            className="flex items-center gap-0.5 shrink-0 pt-0.5"
                            aria-label={`Rating ${item.rating} dari 5`}
                          >
                            {Array.from({ length: 5 }).map((_, starIdx) => (
                              <Star
                                key={starIdx}
                                className={`w-3 h-3 ${
                                  starIdx < item.rating
                                    ? 'text-amber-400 fill-amber-400'
                                    : 'text-slate-200'
                                }`}
                              />
                            ))}
                          </div>
                        </div>

                        {/* Isi Ulasan */}
                        <p className="text-xs text-slate-600 leading-relaxed font-normal">
                          &ldquo;{item.comment}&rdquo;
                        </p>
                      </div>

                      <div className="mt-3.5 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[10px]">
                        <span className="font-semibold text-brand-teal">
                          Rental Mobil Listrik
                        </span>
                        <span className="text-slate-400 font-medium">
                          Terverifikasi
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            ))}
            </div>

            {/* Navigasi Bar Penunjuk Posisi Slide */}
            {slides.length > 1 && (
              <div
                className="mt-5 sm:mt-6 flex items-center justify-center gap-2 sm:gap-2.5"
                aria-label="Posisi slide ulasan"
              >
                {slides.map((_, idx) => {
                  const isActive = idx === activeSlide;
                  return (
                    <div
                      key={idx}
                      role="presentation"
                      onClick={() => {
                        setAutoSlideStopped(true);
                        scrollToSlide(idx);
                      }}
                      className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                        isActive
                          ? 'w-10 sm:w-12 bg-brand-teal'
                          : 'w-4 sm:w-7 bg-slate-300 hover:bg-slate-400'
                      }`}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Form Tulis Ulasan (Masuk ke Moderasi Admin terlebih dahulu) */}
        <div className="mt-10 sm:mt-12 max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs">
          <div className="mb-4">
            <h3 className="text-base sm:text-lg font-extrabold text-brand-primary">
              Bagikan Pengalaman Anda
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Ulasan yang dikirim akan ditinjau terlebih dahulu oleh admin Surabaya EV Rent sebelum ditampilkan.
            </p>
          </div>

          <form onSubmit={handleReviewSubmit} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={customerName}
                  onChange={e => setCustomerName(e.target.value)}
                  placeholder="Contoh: Budi Santoso"
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-brand-teal text-slate-900 bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Wilayah / Kota
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={location}
                  onChange={e => setLocation(e.target.value)}
                  placeholder="Contoh: Surabaya Barat / Sidoarjo"
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-brand-teal text-slate-900 bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Penilaian Layanan
              </label>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map(starValue => {
                  const active = starValue <= (hoverRating || rating);
                  return (
                    <span
                      key={starValue}
                      role="radio"
                      aria-checked={rating === starValue}
                      tabIndex={0}
                      onClick={() => setRating(starValue)}
                      onMouseEnter={() => setHoverRating(starValue)}
                      onMouseLeave={() => setHoverRating(0)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setRating(starValue);
                        }
                      }}
                      className="cursor-pointer p-1"
                    >
                      <Star
                        className={`w-6 h-6 transition-colors ${
                          active ? 'text-amber-400 fill-amber-400' : 'text-slate-300'
                        }`}
                      />
                    </span>
                  );
                })}
                <span className="text-xs font-bold text-slate-600 ml-1">
                  {rating} / 5
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Ulasan Anda
              </label>
              <textarea
                required
                rows={3}
                maxLength={500}
                value={comment}
                onChange={e => setComment(e.target.value)}
                placeholder="Ceritakan pengalaman Anda menggunakan armada mobil listrik Surabaya EV Rent..."
                className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-brand-teal text-slate-900 bg-white resize-none"
              />
            </div>

            {submitError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {submitSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                <span>{submitSuccess}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-xs sm:text-sm font-bold text-white bg-brand-teal hover:bg-brand-teal-hover disabled:opacity-60 rounded-xl shadow-xs transition-colors cursor-pointer min-h-[44px]"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Mengirim Ulasan...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4 text-brand-lime" />
                  <span>Kirim Ulasan</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
};
