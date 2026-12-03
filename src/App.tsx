import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { WhyChooseUs } from './components/WhyChooseUs';
import { VehicleFleet } from './components/VehicleFleet';
import { ServicesAndPackages } from './components/ServicesAndPackages';
import { CustomerReviews } from './components/CustomerReviews';
import { Footer } from './components/Footer';
import { EvRentAssistantWidget } from './components/EvRentAssistantWidget';
import { RentalBookingPage } from './pages/RentalBookingPage';
import { TravelBookingPage } from './pages/TravelBookingPage';
import { PaymentModal } from './components/PaymentModal';
import { BookingTrackerModal } from './components/BookingTrackerModal';
import { CitySeoPage } from './components/CitySeoPage';
import { AdminDashboard } from './pages/AdminDashboard';
import { DriverPortal } from './pages/DriverPortal';
import { PaymentResultPage } from './pages/PaymentResultPage';
import { PWAConnectivityAndUpdate } from './components/PWAConnectivityAndUpdate';
import { PWAInstallBanner } from './components/PWAInstallPrompt';
import { MobileAppBottomNav } from './components/MobileAppBottomNav';
import { api } from './lib/api';
import { RentalPricingItem, TravelBookingPrefill } from './types';

export default function App() {
  const [currentPage, setCurrentPage] = useState<string>('home');
  const [pricingList, setPricingList] = useState<RentalPricingItem[]>([]);

  // Fixed Page Rental & Travel Prefill
  const [rentalPrefill, setRentalPrefill] = useState<
    { model?: string; hours?: number; city?: string; date?: string } | undefined
  >();
  const [travelPrefill, setTravelPrefill] = useState<TravelBookingPrefill | undefined>();
  
  // Tracker Modal
  const [isTrackerOpen, setIsTrackerOpen] = useState(false);
  const [trackerCode, setTrackerCode] = useState('');
  
  // Payment Gateway Modal & Dedicated Result Page
  const [paymentBookingNumber, setPaymentBookingNumber] = useState<string | null>(null);
  const [returnedFromGateway, setReturnedFromGateway] = useState<boolean>(false);
  const [paymentResultIdentifier, setPaymentResultIdentifier] = useState<string | null>(null);

  // Customer Service Widget (Ana)
  const [isCsOpen, setIsCsOpen] = useState(false);

  // Sync route from URL path, query params (?booking=...&payment=return), or hash
  useEffect(() => {
    const checkPath = () => {
      const rawPath = window.location.pathname;
      const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
      const hash = window.location.hash.replace('#', '');
      const params = new URLSearchParams(window.location.search);
      const queryBooking =
        params.get('booking') ||
        params.get('referenceCode') ||
        params.get('orderId') ||
        params.get('reference') ||
        params.get('id');
      const paymentParam = params.get('payment');
      const actionParam = params.get('action');

      if (actionParam === 'tracker') {
        setIsTrackerOpen(true);
      }

      if (path === '/payment/result') {
        setPaymentBookingNumber(null);
        setReturnedFromGateway(false);
        setPaymentResultIdentifier(queryBooking ? queryBooking.trim().toUpperCase() : null);
        setCurrentPage('payment-result');
        return;
      }

      if (path === '/payment/success') {
        setPaymentBookingNumber(null);
        setReturnedFromGateway(false);
        setPaymentResultIdentifier(queryBooking ? queryBooking.trim().toUpperCase() : null);
        setCurrentPage('payment-success');
        return;
      }

      if (path === '/payment/pending') {
        setPaymentBookingNumber(null);
        setReturnedFromGateway(false);
        setPaymentResultIdentifier(queryBooking ? queryBooking.trim().toUpperCase() : null);
        setCurrentPage('payment-pending');
        return;
      }

      if (path === '/booking/confirmation') {
        setPaymentBookingNumber(null);
        setReturnedFromGateway(false);
        setPaymentResultIdentifier(queryBooking ? queryBooking.trim().toUpperCase() : null);
        setCurrentPage('booking-confirmation');
        return;
      }

      if (queryBooking) {
        setPaymentBookingNumber(queryBooking.trim().toUpperCase());
        setReturnedFromGateway(Boolean(paymentParam));
      }

      if (path === '/admin' || hash === 'admin') {
        setCurrentPage('admin');
      } else if (path === '/driver' || hash === 'driver') {
        setCurrentPage('driver');
      } else if (path === '/pesan-rental' || path === '/rental' || hash === 'rental') {
        setCurrentPage('rental-booking');
      } else if (path === '/travel' || path === '/pesan-travel' || hash === 'travel') {
        setCurrentPage('travel-booking');
      } else if (path === '/rental-mobil-listrik-surabaya') {
        setCurrentPage('seo-surabaya');
      } else if (path === '/rental-mobil-listrik-sidoarjo') {
        setCurrentPage('seo-sidoarjo');
      } else if (path.startsWith('/payment/')) {
        const bNum = decodeURIComponent(path.replace('/payment/', '')).trim();
        if (bNum && bNum !== 'result' && bNum !== 'success' && bNum !== 'pending') {
          setPaymentBookingNumber(bNum.toUpperCase());
          setReturnedFromGateway(Boolean(paymentParam));
        }
      } else {
        setCurrentPage('home');
      }
    };

    checkPath();
    window.addEventListener('popstate', checkPath);
    return () => window.removeEventListener('popstate', checkPath);
  }, []);

  // Fetch Pricing Data
  useEffect(() => {
    api.getPricing()
      .then(data => setPricingList(data))
      .catch(err => console.error('Gagal memuat tarif awal:', err));
  }, []);

  // Navigation handler with browser URL synchronization (benar-benar ke URL halaman, bukan jendela mengambang)
  const handleNavigatePage = (page: string) => {
    setCurrentPage(page);
    let targetPath = '/';
    if (page === 'admin') targetPath = '/admin';
    else if (page === 'driver') targetPath = '/driver';
    else if (page === 'rental-booking' || page === 'rental') targetPath = '/pesan-rental';
    else if (page === 'travel-booking' || page === 'travel') targetPath = '/travel';
    else if (page === 'seo-surabaya') targetPath = '/rental-mobil-listrik-surabaya';
    else if (page === 'seo-sidoarjo') targetPath = '/rental-mobil-listrik-sidoarjo';
    try {
      window.history.pushState(null, '', targetPath);
    } catch {
      // fallback if in strict iframe
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Handler ke Halaman Fix Rental Booking (Bukan Modal/Jendela Mengambang)
  const handleOpenRental = (prefill?: { model?: string; hours?: number; city?: string; date?: string }) => {
    setRentalPrefill(prefill);
    handleNavigatePage('rental-booking');
  };

  // Handler ke Halaman Layanan Travel (mendukung prefill dari EV Rent Assistant)
  const handleOpenTravel = (prefill?: TravelBookingPrefill) => {
    setTravelPrefill(prefill);
    handleNavigatePage('travel-booking');
  };

  const handleOpenTrackerWithCode = (code: string) => {
    setTrackerCode(code);
    setIsTrackerOpen(true);
  };

  const handlePaymentSuccess = (bookingNumber: string) => {
    // Ketika pembayaran selesai, buka pelacak booking
    setTimeout(() => {
      setTrackerCode(bookingNumber);
      setIsTrackerOpen(true);
    }, 400);
  };

  // Automatic transition from checkout modal to dedicated /payment/result page (zero user clicks needed)
  const handleRedirectToPaymentResult = (bookingNumber: string) => {
    const clean = bookingNumber.trim().toUpperCase();
    setPaymentBookingNumber(null);
    setReturnedFromGateway(false);
    setPaymentResultIdentifier(clean);
    setCurrentPage('payment-result');
    try {
      window.history.pushState(null, '', `/payment/result?booking=${encodeURIComponent(clean)}`);
    } catch {
      // Fallback in restricted iframe
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Automatic return after 10-second verified payment countdown to permanent booking confirmation page
  const handleAutoReturnToBookingConfirmation = (bookingNumber: string) => {
    const clean = bookingNumber.trim().toUpperCase();
    setPaymentBookingNumber(null);
    setReturnedFromGateway(false);
    setPaymentResultIdentifier(clean);
    setCurrentPage('booking-confirmation');
    try {
      window.history.replaceState(
        null,
        '',
        `/booking/confirmation?booking=${encodeURIComponent(clean)}`
      );
    } catch {
      // Fallback in restricted iframe
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Render Admin Dashboard Page (Halaman Penuh, Bukan Jendela Mengambang)
  if (currentPage === 'admin') {
    return <AdminDashboard onBackHome={() => handleNavigatePage('home')} />;
  }

  // Render Driver Portal Page
  if (currentPage === 'driver') {
    return <DriverPortal onBackHome={() => handleNavigatePage('home')} />;
  }

  // Render Dedicated Post-Payment Result & Booking Confirmation Pages
  if (
    currentPage === 'payment-result' ||
    currentPage === 'payment-success' ||
    currentPage === 'payment-pending' ||
    currentPage === 'booking-confirmation'
  ) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 font-sans text-slate-900">
        <Navbar
          currentPage={currentPage}
          onNavigatePage={handleNavigatePage}
          onOpenRental={() => handleOpenRental()}
          onOpenTravel={() => handleOpenTravel()}
          onOpenTracker={() => setIsTrackerOpen(true)}
        />
        <main className="flex-1">
          <PaymentResultPage
            routeMode={
              currentPage === 'booking-confirmation'
                ? 'confirmation'
                : currentPage === 'payment-pending'
                ? 'pending'
                : currentPage === 'payment-success'
                ? 'success'
                : 'result'
            }
            initialBookingIdentifier={paymentResultIdentifier}
            onBackHome={() => handleNavigatePage('home')}
            onOpenTracker={handleOpenTrackerWithCode}
            onOpenRental={() => handleOpenRental()}
            onAutoReturnToConfirmation={handleAutoReturnToBookingConfirmation}
          />
        </main>
        <Footer
          onNavigatePage={handleNavigatePage}
          onOpenRental={() => handleOpenRental()}
          onOpenTravel={() => handleOpenTravel()}
          onOpenCs={() => setIsCsOpen(true)}
        />

        <BookingTrackerModal
          isOpen={isTrackerOpen}
          initialCode={trackerCode}
          onClose={() => setIsTrackerOpen(false)}
          onOpenPayment={(bNum) => {
            setReturnedFromGateway(false);
            setPaymentBookingNumber(bNum);
          }}
        />

        <PaymentModal
          isOpen={Boolean(paymentBookingNumber)}
          bookingNumber={paymentBookingNumber}
          returnedFromGateway={returnedFromGateway}
          onClose={() => {
            setPaymentBookingNumber(null);
            setReturnedFromGateway(false);
          }}
          onPaymentSuccess={handlePaymentSuccess}
          onRedirectToPaymentResult={handleRedirectToPaymentResult}
        />

        <EvRentAssistantWidget
          isOpen={isCsOpen}
          onToggle={() => setIsCsOpen((prev) => !prev)}
          onClose={() => setIsCsOpen(false)}
          onBookTravel={handleOpenTravel}
          onBookRental={handleOpenRental}
          onOpenTracker={() => setIsTrackerOpen(true)}
        />

        <MobileAppBottomNav
          currentPage={currentPage}
          onNavigateHome={() => handleNavigatePage('home')}
          onOpenRental={() => handleOpenRental()}
          onOpenTravel={() => handleOpenTravel()}
          onOpenTracker={() => setIsTrackerOpen(true)}
        />
        <PWAConnectivityAndUpdate />
      </div>
    );
  }

  // Render Dedicated Fixed Rental Booking Page (Bukan Jendela Mengambang)
  if (currentPage === 'rental-booking') {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 font-sans text-slate-900">
        <RentalBookingPage
          pricingList={pricingList}
          prefill={rentalPrefill}
          onBackHome={() => handleNavigatePage('home')}
          onOpenPaymentModal={(bNum) => setPaymentBookingNumber(bNum)}
          onOpenTracker={handleOpenTrackerWithCode}
        />

        <PaymentModal
          isOpen={Boolean(paymentBookingNumber)}
          bookingNumber={paymentBookingNumber}
          returnedFromGateway={returnedFromGateway}
          onClose={() => {
            setPaymentBookingNumber(null);
            setReturnedFromGateway(false);
          }}
          onPaymentSuccess={handlePaymentSuccess}
          onRedirectToPaymentResult={handleRedirectToPaymentResult}
        />

        <BookingTrackerModal
          isOpen={isTrackerOpen}
          initialCode={trackerCode}
          onClose={() => setIsTrackerOpen(false)}
          onOpenPayment={(bNum) => {
            setReturnedFromGateway(false);
            setPaymentBookingNumber(bNum);
          }}
        />

        <EvRentAssistantWidget
          isOpen={isCsOpen}
          onToggle={() => setIsCsOpen((prev) => !prev)}
          onClose={() => setIsCsOpen(false)}
          onBookTravel={handleOpenTravel}
          onBookRental={handleOpenRental}
          onOpenTracker={() => setIsTrackerOpen(true)}
        />

        <MobileAppBottomNav
          currentPage={currentPage}
          onNavigateHome={() => handleNavigatePage('home')}
          onOpenRental={() => handleOpenRental()}
          onOpenTravel={() => handleOpenTravel()}
          onOpenTracker={() => setIsTrackerOpen(true)}
        />
        <PWAInstallBanner />
        <PWAConnectivityAndUpdate />
      </div>
    );
  }

  // Render Dedicated Travel Booking Page (Surabaya → Jawa Timur & Jawa Tengah)
  if (currentPage === 'travel-booking') {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 font-sans text-slate-900">
        <Navbar
          currentPage={currentPage}
          onNavigatePage={handleNavigatePage}
          onOpenRental={() => handleOpenRental()}
          onOpenTravel={() => handleOpenTravel()}
          onOpenTracker={() => setIsTrackerOpen(true)}
        />
        <main className="flex-1">
          <TravelBookingPage
            prefill={travelPrefill}
            onBackHome={() => handleNavigatePage('home')}
            onOpenRental={() => handleOpenRental()}
            onOpenPaymentModal={(bNum) => setPaymentBookingNumber(bNum)}
            onOpenTracker={handleOpenTrackerWithCode}
          />
        </main>
        <Footer
          onNavigatePage={handleNavigatePage}
          onOpenRental={() => handleOpenRental()}
          onOpenTravel={() => handleOpenTravel()}
          onOpenCs={() => setIsCsOpen(true)}
        />

        <PaymentModal
          isOpen={Boolean(paymentBookingNumber)}
          bookingNumber={paymentBookingNumber}
          returnedFromGateway={returnedFromGateway}
          onClose={() => {
            setPaymentBookingNumber(null);
            setReturnedFromGateway(false);
          }}
          onPaymentSuccess={handlePaymentSuccess}
          onRedirectToPaymentResult={handleRedirectToPaymentResult}
        />

        <BookingTrackerModal
          isOpen={isTrackerOpen}
          initialCode={trackerCode}
          onClose={() => setIsTrackerOpen(false)}
          onOpenPayment={(bNum) => {
            setReturnedFromGateway(false);
            setPaymentBookingNumber(bNum);
          }}
        />

        <EvRentAssistantWidget
          isOpen={isCsOpen}
          onToggle={() => setIsCsOpen((prev) => !prev)}
          onClose={() => setIsCsOpen(false)}
          onBookTravel={handleOpenTravel}
          onBookRental={handleOpenRental}
          onOpenTracker={() => setIsTrackerOpen(true)}
        />

        <MobileAppBottomNav
          currentPage={currentPage}
          onNavigateHome={() => handleNavigatePage('home')}
          onOpenRental={() => handleOpenRental()}
          onOpenTravel={() => handleOpenTravel()}
          onOpenTracker={() => setIsTrackerOpen(true)}
        />
        <PWAInstallBanner />
        <PWAConnectivityAndUpdate />
      </div>
    );
  }

  // Render SEO City Pages
  if (currentPage.startsWith('seo-')) {
    const rawKey = currentPage.replace('seo-', '');
    const cityKey: 'surabaya' | 'sidoarjo' = rawKey === 'sidoarjo' ? 'sidoarjo' : 'surabaya';
    return (
      <div className="min-h-screen flex flex-col bg-slate-50">
        <Navbar
          currentPage={currentPage}
          onNavigatePage={handleNavigatePage}
          onOpenRental={() => handleOpenRental()}
          onOpenTravel={() => handleOpenTravel()}
          onOpenTracker={() => setIsTrackerOpen(true)}
        />
        <main className="flex-1">
          <CitySeoPage
            cityKey={cityKey}
            onBackHome={() => handleNavigatePage('home')}
            onOpenRental={city => handleOpenRental({ city })}
          />
        </main>
        <Footer
          onNavigatePage={handleNavigatePage}
          onOpenRental={() => handleOpenRental()}
          onOpenTravel={() => handleOpenTravel()}
          onOpenCs={() => setIsCsOpen(true)}
        />

        <PaymentModal
          isOpen={Boolean(paymentBookingNumber)}
          bookingNumber={paymentBookingNumber}
          returnedFromGateway={returnedFromGateway}
          onClose={() => {
            setPaymentBookingNumber(null);
            setReturnedFromGateway(false);
          }}
          onPaymentSuccess={handlePaymentSuccess}
          onRedirectToPaymentResult={handleRedirectToPaymentResult}
        />
        <BookingTrackerModal
          isOpen={isTrackerOpen}
          initialCode={trackerCode}
          onClose={() => setIsTrackerOpen(false)}
          onOpenPayment={(bNum) => {
            setReturnedFromGateway(false);
            setPaymentBookingNumber(bNum);
          }}
        />

        <EvRentAssistantWidget
          isOpen={isCsOpen}
          onToggle={() => setIsCsOpen((prev) => !prev)}
          onClose={() => setIsCsOpen(false)}
          onBookTravel={handleOpenTravel}
          onBookRental={handleOpenRental}
          onOpenTracker={() => setIsTrackerOpen(true)}
        />

        <MobileAppBottomNav
          currentPage={currentPage}
          onNavigateHome={() => handleNavigatePage('home')}
          onOpenRental={() => handleOpenRental()}
          onOpenTravel={() => handleOpenTravel()}
          onOpenTracker={() => setIsTrackerOpen(true)}
        />
        <PWAInstallBanner />
        <PWAConnectivityAndUpdate />
      </div>
    );
  }

  // Default Home Page View
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 font-sans text-slate-900 selection:bg-sky-200">
      
      {/* SECTION 1 — HEADER */}
      <Navbar
        currentPage={currentPage}
        onNavigatePage={handleNavigatePage}
        onOpenRental={() => handleOpenRental()}
        onOpenTravel={() => handleOpenTravel()}
        onOpenTracker={() => setIsTrackerOpen(true)}
      />

      <main className="flex-1">
        {/* SECTION 2 — HERO */}
        <Hero
          onOpenRental={() => handleOpenRental()}
          onOpenTravel={() => handleOpenTravel()}
          onOpenCs={() => setIsCsOpen(true)}
        />

        {/* SECTION 3 — WHY CHOOSE US */}
        <WhyChooseUs />

        {/* SECTION 4 — PILIHAN KENDARAAN */}
        <VehicleFleet
          onSelectVehicle={model => handleOpenRental({ model })}
        />

        {/* SECTION 5 & 6 — LAYANAN KAMI & PAKET RENTAL */}
        <ServicesAndPackages
          pricingList={pricingList}
          onOpenRental={prefill => handleOpenRental(prefill)}
          onOpenTravel={() => handleOpenTravel()}
        />

        {/* SECTION 7 — ULASAN PELANGGAN (DI ATAS FOOTER) */}
        <CustomerReviews />
      </main>

      {/* SECTION 13 — FOOTER DAN IDENTITAS PERUSAHAAN */}
      <Footer
        onNavigatePage={handleNavigatePage}
        onOpenRental={() => handleOpenRental()}
        onOpenTravel={() => handleOpenTravel()}
        onOpenCs={() => setIsCsOpen(true)}
      />

      {/* PAYMENT & TRACKER MODALS */}
      <PaymentModal
        isOpen={Boolean(paymentBookingNumber)}
        bookingNumber={paymentBookingNumber}
        returnedFromGateway={returnedFromGateway}
        onClose={() => {
          setPaymentBookingNumber(null);
          setReturnedFromGateway(false);
        }}
        onPaymentSuccess={handlePaymentSuccess}
        onRedirectToPaymentResult={handleRedirectToPaymentResult}
      />

      <BookingTrackerModal
        isOpen={isTrackerOpen}
        initialCode={trackerCode}
        onClose={() => setIsTrackerOpen(false)}
        onOpenPayment={(bNum) => {
          setReturnedFromGateway(false);
          setPaymentBookingNumber(bNum);
        }}
      />

      <EvRentAssistantWidget
        isOpen={isCsOpen}
        onToggle={() => setIsCsOpen((prev) => !prev)}
        onClose={() => setIsCsOpen(false)}
        onBookTravel={handleOpenTravel}
        onBookRental={handleOpenRental}
        onOpenTracker={() => setIsTrackerOpen(true)}
      />

      <MobileAppBottomNav
        currentPage={currentPage}
        onNavigateHome={() => handleNavigatePage('home')}
        onOpenRental={() => handleOpenRental()}
        onOpenTravel={() => handleOpenTravel()}
        onOpenTracker={() => setIsTrackerOpen(true)}
      />
      <PWAInstallBanner />
      <PWAConnectivityAndUpdate />

    </div>
  );
}
