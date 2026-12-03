import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Crosshair,
  Download,
  Edit3,
  Eye,
  Loader2,
  Lock,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  Route,
  Save,
  Settings,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  Booking,
  TravelAdminOverview,
  TravelCityItem,
  TravelInternalTaxiEstimate,
  TravelProvinceItem,
  TravelRoutePreviewResult,
} from '../types';
import { TravelDestinationMapPicker } from './TravelRouteMap';
import { AdminConfirmDialog } from './AdminConfirmDialog';

interface AdminTravelManagerProps {
  adminPin: string;
}

type AdminTravelView = 'routes' | 'bookings' | 'settings';
type MobileSettingsSubTab = 'general' | 'schedules' | 'provinces';
type MobileRouteStep = 1 | 2 | 3 | 4;

function formatRupiah(amount?: number | null): string {
  return `Rp${Math.round(Number(amount) || 0).toLocaleString('id-ID')}`;
}

function formatDuration(minutes?: number | null): string {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hrs = Math.floor(total / 60);
  const mins = total % 60;
  if (hrs <= 0) return `${mins} mnt`;
  if (mins === 0) return `${hrs} jam`;
  return `${hrs} jam ${mins} mnt`;
}

function isValidCoordNumber(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -11.5 &&
    lat <= 6.5 &&
    lng >= 94.5 &&
    lng <= 141.5
  );
}

export const AdminTravelManager: React.FC<AdminTravelManagerProps> = ({ adminPin }) => {
  const formTopRef = useRef<HTMLDivElement | null>(null);

  const [view, setView] = useState<AdminTravelView>('routes');
  const [settingsSubTab, setSettingsSubTab] = useState<MobileSettingsSubTab>('general');
  const [mobileRouteOpen, setMobileRouteOpen] = useState(false);
  const [mobileRouteStep, setMobileRouteStep] = useState<MobileRouteStep>(1);

  const [overview, setOverview] = useState<TravelAdminOverview | null>(null);
  const [travelBookings, setTravelBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Reusable Delete Confirmation State
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Main Route Form State (Coordinate-First Map Workflow)
  const [editingCityId, setEditingCityId] = useState<string | null>(null);
  const [provinceId, setProvinceId] = useState('');
  const [cityName, setCityName] = useState('');

  // Draft pin on the interactive map (updated immediately on click / drag)
  const [draftPinLat, setDraftPinLat] = useState<number | null>(null);
  const [draftPinLng, setDraftPinLng] = useState<number | null>(null);
  const [mapFocusTrigger, setMapFocusTrigger] = useState(0);

  // Confirmed coordinates (primary source of truth; can also be edited manually)
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [locationAddress, setLocationAddress] = useState('');
  const [officeNameOverride, setOfficeNameOverride] = useState('');
  const [reverseGeocoding, setReverseGeocoding] = useState(false);

  // Customer selling ticket price (separate from internal taxi fare)
  const [customerTicketFare, setCustomerTicketFare] = useState('');

  // Quick inline province add inside the main form & settings
  const [showAddProvince, setShowAddProvince] = useState(false);
  const [newProvinceName, setNewProvinceName] = useState('');
  const [savingQuickProvince, setSavingQuickProvince] = useState(false);

  // Inline Edit Province & Schedule in Settings
  const [editingProvinceId, setEditingProvinceId] = useState<string | null>(null);
  const [editProvinceName, setEditProvinceName] = useState('');
  const [savingEditProvince, setSavingEditProvince] = useState(false);

  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [editScheduleTime, setEditScheduleTime] = useState('07:00');
  const [editScheduleLabel, setEditScheduleLabel] = useState('');
  const [savingEditSchedule, setSavingEditSchedule] = useState(false);

  // Calculated OSRM Route Result
  const [calculatingRoute, setCalculatingRoute] = useState(false);
  const [calculatedPreview, setCalculatedPreview] = useState<TravelRoutePreviewResult | null>(null);

  // Internal Taxi Fare Section (Admin-only, backend-calculated)
  const [tripType, setTripType] = useState<'one_way' | 'round_trip'>('one_way');
  const [taxiRateInput, setTaxiRateInput] = useState('');
  const [passengerCountInput, setPassengerCountInput] = useState('4');
  const [taxiEstimate, setTaxiEstimate] = useState<TravelInternalTaxiEstimate | null>(null);
  const [calculatingTaxi, setCalculatingTaxi] = useState(false);

  // Save & List Actions
  const [savingRoute, setSavingRoute] = useState(false);
  const [busyCityId, setBusyCityId] = useState<string | null>(null);
  const [provinceFilter, setProvinceFilter] = useState('');

  // Secondary view: Travel Settings & Schedules
  const [settingsForm, setSettingsForm] = useState({
    isActive: true,
    serviceName: 'Travel Surabaya EV',
    minPassengers: 1,
    maxPassengers: 4,
    baseFare: 0,
    ratePerKm: 0,
    allowOneWay: true,
    allowRoundTrip: true,
    bookingTerms: '',
  });
  const [minPassengersInput, setMinPassengersInput] = useState('1');
  const [savingMinPassengers, setSavingMinPassengers] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [newScheduleTime, setNewScheduleTime] = useState('07:00');
  const [newScheduleLabel, setNewScheduleLabel] = useState('Pagi (07:00 WIB)');
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Secondary view: Travel Bookings Invoice PDF
  const [pdfBusyCode, setPdfBusyCode] = useState<string | null>(null);

  const parsedConfirmedLat = latInput.trim() !== '' ? Number(latInput) : NaN;
  const parsedConfirmedLng = lngInput.trim() !== '' ? Number(lngInput) : NaN;
  const hasConfirmedCoords = isValidCoordNumber(parsedConfirmedLat, parsedConfirmedLng);

  const isPinAlreadyUsed =
    draftPinLat !== null &&
    draftPinLng !== null &&
    hasConfirmedCoords &&
    Math.abs(draftPinLat - parsedConfirmedLat) < 0.000001 &&
    Math.abs(draftPinLng - parsedConfirmedLng) < 0.000001;

  const parsedTaxiRate = Math.max(0, Math.round(Number(taxiRateInput) || 0));
  const parsedPassengers = Math.min(50, Math.max(1, Math.round(Number(passengerCountInput) || 1)));

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, bks, taxiData] = await Promise.all([
        api.getAdminTravelOverview(adminPin),
        api.getAdminBookings(adminPin, { service: 'travel' }),
        api.getAdminTravelInternalTaxiCalculator(adminPin),
      ]);
      setOverview(ov);
      setTravelBookings(Array.isArray(bks) ? bks : []);
      setSettingsForm({
        isActive: ov.settings.isActive,
        serviceName: ov.settings.serviceName,
        minPassengers: ov.settings.minPassengers,
        maxPassengers: ov.settings.maxPassengers,
        baseFare: ov.settings.baseFare,
        ratePerKm: ov.settings.ratePerKm,
        allowOneWay: ov.settings.allowOneWay,
        allowRoundTrip: ov.settings.allowRoundTrip,
        bookingTerms: ov.settings.bookingTerms,
      });
      setMinPassengersInput(String(ov.settings.minPassengers || 1));

      setProvinceId((prev) => prev || ov.provinces[0]?.id || '');

      if (taxiData?.settings) {
        setTaxiRateInput((prev) => {
          if (prev !== '') return prev;
          return taxiData.settings.taxiRatePerKm > 0
            ? String(taxiData.settings.taxiRatePerKm)
            : '';
        });
        setPassengerCountInput((prev) => {
          if (prev && prev !== '4') return prev;
          return String(taxiData.settings.defaultPassengers || 4);
        });
      }
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Gagal memuat data Manajemen Rute Travel.' });
    } finally {
      setLoading(false);
    }
  }, [adminPin]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Backend-authoritative internal taxi fare calculation
  useEffect(() => {
    if (!calculatedPreview) {
      setTaxiEstimate(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCalculatingTaxi(true);
      try {
        const est = await api.calculateAdminInternalTaxiFare(adminPin, {
          outboundDistanceKm: calculatedPreview.route.outboundDistanceKm,
          returnDistanceKm: calculatedPreview.route.returnDistanceKm,
          tripType,
          taxiRatePerKm: parsedTaxiRate,
          passengerCount: parsedPassengers,
        });
        if (!cancelled) {
          setTaxiEstimate(est);
        }
      } catch {
        // Keep previous estimate while editing
      } finally {
        if (!cancelled) {
          setCalculatingTaxi(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    adminPin,
    calculatedPreview?.route.outboundDistanceKm,
    calculatedPreview?.route.returnDistanceKm,
    tripType,
    parsedTaxiRate,
    parsedPassengers,
  ]);

  const showSuccess = (text: string) => setNotice({ type: 'success', text });
  const showError = (text: string) => setNotice({ type: 'error', text });

  const resetRouteForm = () => {
    setEditingCityId(null);
    setCityName('');
    setDraftPinLat(null);
    setDraftPinLng(null);
    setLatInput('');
    setLngInput('');
    setLocationAddress('');
    setOfficeNameOverride('');
    setCustomerTicketFare(overview?.settings.baseFare ? String(overview.settings.baseFare) : '');
    setCalculatedPreview(null);
    setTaxiEstimate(null);
  };

  const openMobileAddRoute = () => {
    resetRouteForm();
    setMobileRouteStep(1);
    setMobileRouteOpen(true);
  };

  const stepMinPassengers = (delta: number) => {
    const current = Math.round(Number(minPassengersInput) || 1);
    const next = Math.min(50, Math.max(1, current + delta));
    setMinPassengersInput(String(next));
  };

  // Inline quick-add province
  const handleAddQuickProvince = async () => {
    const cleanName = newProvinceName.trim();
    if (cleanName.length < 2) {
      showError('Masukkan nama provinsi minimal 2 karakter.');
      return;
    }
    setSavingQuickProvince(true);
    setNotice(null);
    try {
      const res: any = await api.addAdminTravelProvince(adminPin, {
        name: cleanName,
        isActive: true,
      });
      setNewProvinceName('');
      setShowAddProvince(false);
      await loadAll();
      if (res?.data?.id) {
        setProvinceId(res.data.id);
      }
      showSuccess(`Provinsi "${cleanName}" berhasil ditambahkan.`);
    } catch (err: any) {
      showError(err?.message || 'Gagal menambahkan provinsi.');
    } finally {
      setSavingQuickProvince(false);
    }
  };

  // Map click or pin drag updates the draft pin position cleanly
  const handleMapPinChange = useCallback((coords: { lat: number; lng: number }) => {
    setDraftPinLat(coords.lat);
    setDraftPinLng(coords.lng);
  }, []);

  // Step 4: "Gunakan Lokasi Ini" — locks pin coordinates as Latitude & Longitude + optional non-blocking reverse geocode
  const handleConfirmPinLocation = async () => {
    if (draftPinLat === null || draftPinLng === null || !isValidCoordNumber(draftPinLat, draftPinLng)) {
      showError('Klik lokasi tujuan pada peta terlebih dahulu sebelum menekan "Gunakan Lokasi Ini".');
      return;
    }

    const latStr = draftPinLat.toFixed(6);
    const lngStr = draftPinLng.toFixed(6);
    setLatInput(latStr);
    setLngInput(lngStr);
    setCalculatedPreview(null);
    setTaxiEstimate(null);
    setNotice(null);

    // Optional background reverse geocoding (never blocks or errors if Nominatim has no address)
    setReverseGeocoding(true);
    try {
      const rev = await api.reverseGeocodeAdminTravelLocation(adminPin, draftPinLat, draftPinLng);
      if (rev?.displayName) {
        setLocationAddress(rev.displayName);
        setOfficeNameOverride(rev.shortName || rev.displayName.split(',')[0].trim());
      } else {
        setLocationAddress('');
        setOfficeNameOverride('');
      }
    } catch {
      // Ignore reverse-geocode errors — Latitude & Longitude remain the primary source of truth
    } finally {
      setReverseGeocoding(false);
    }
  };

  // Manual Latitude/Longitude edit syncs Pin 2 on the map immediately
  const handleManualLatChange = (val: string) => {
    setLatInput(val);
    setCalculatedPreview(null);
    setTaxiEstimate(null);
    const numLat = Number(val);
    const numLng = Number(lngInput);
    if (val.trim() !== '' && lngInput.trim() !== '' && isValidCoordNumber(numLat, numLng)) {
      setDraftPinLat(numLat);
      setDraftPinLng(numLng);
      setMapFocusTrigger((n) => n + 1);
    }
  };

  const handleManualLngChange = (val: string) => {
    setLngInput(val);
    setCalculatedPreview(null);
    setTaxiEstimate(null);
    const numLat = Number(latInput);
    const numLng = Number(val);
    if (latInput.trim() !== '' && val.trim() !== '' && isValidCoordNumber(numLat, numLng)) {
      setDraftPinLat(numLat);
      setDraftPinLng(numLng);
      setMapFocusTrigger((n) => n + 1);
    }
  };

  // Step 6: Hitung Rute via Backend OSRM using exact Latitude & Longitude (no Nominatim required!)
  const handleCalculatePreviewRoute = async () => {
    const selectedProv = overview?.provinces.find((p) => p.id === provinceId);
    if (!provinceId) {
      showError('Pilih provinsi tujuan terlebih dahulu.');
      return;
    }
    if (!cityName.trim()) {
      showError('Isi nama kota atau kabupaten tujuan terlebih dahulu.');
      return;
    }

    // Use confirmed coordinates (or if admin placed pin and clicked Hitung Rute directly, adopt pin coords)
    let targetLat = parsedConfirmedLat;
    let targetLng = parsedConfirmedLng;
    if (!isValidCoordNumber(targetLat, targetLng)) {
      if (draftPinLat !== null && draftPinLng !== null && isValidCoordNumber(draftPinLat, draftPinLng)) {
        targetLat = draftPinLat;
        targetLng = draftPinLng;
        setLatInput(draftPinLat.toFixed(6));
        setLngInput(draftPinLng.toFixed(6));
      } else {
        showError('Tentukan titik tujuan pada peta lalu klik "Gunakan Lokasi Ini", atau masukkan Latitude dan Longitude.');
        return;
      }
    }

    setCalculatingRoute(true);
    setNotice(null);
    try {
      const preview = await api.previewAdminTravelRoute(adminPin, {
        lat: targetLat,
        lng: targetLng,
        address: locationAddress.trim(),
        cityName: cityName.trim(),
        provinceName: selectedProv?.name || '',
        tripType,
        taxiRatePerKm: parsedTaxiRate,
        passengerCount: parsedPassengers,
      });

      setCalculatedPreview(preview);
      setTaxiEstimate(preview.taxiEstimate);
    } catch (err: any) {
      showError(err?.message || 'Gagal menghitung rute OSRM dari koordinat tersebut.');
    } finally {
      setCalculatingRoute(false);
    }
  };

  // Step 8: Simpan Rute (saves exact coordinates & OSRM route permanently to database)
  const handleSaveRoute = async () => {
    if (!provinceId || !cityName.trim()) {
      showError('Provinsi dan Kota/Kabupaten tujuan wajib diisi.');
      return;
    }
    if (!hasConfirmedCoords) {
      showError('Koordinat Latitude dan Longitude tujuan belum valid.');
      return;
    }
    if (!calculatedPreview) {
      showError('Tekan tombol "Hitung Rute" terlebih dahulu agar jarak dan jalur OSRM diverifikasi sebelum disimpan.');
      return;
    }

    const cleanAddr =
      locationAddress.trim().slice(0, 240) ||
      `Koordinat ${parsedConfirmedLat.toFixed(6)}, ${parsedConfirmedLng.toFixed(6)}`;
    const derivedOfficeName =
      officeNameOverride.trim().slice(0, 120) ||
      (locationAddress.trim() ? locationAddress.split(',')[0].trim().slice(0, 120) : '') ||
      cityName.trim();
    const cleanTicketFare = Math.max(0, Math.round(Number(customerTicketFare) || 0));

    setSavingRoute(true);
    setNotice(null);
    try {
      const payload = {
        provinceId,
        name: cityName.trim(),
        officeType: 'Lokasi Tujuan Travel',
        officeName: derivedOfficeName,
        officeAddress: cleanAddr,
        officeLat: parsedConfirmedLat,
        officeLng: parsedConfirmedLng,
        baseFare: cleanTicketFare,
        ratePerKm: parsedTaxiRate,
        tripType,
        isActive: true,
        calculatedRoute: calculatedPreview.route,
      };

      const savedRes = editingCityId
        ? await api.updateAdminTravelCity(adminPin, editingCityId, payload)
        : await api.addAdminTravelCity(adminPin, payload);

      if (!savedRes?.success || !savedRes?.data?.id) {
        throw new Error(
          savedRes?.message || 'Server belum mengonfirmasi penyimpanan rute ke database.'
        );
      }

      if (parsedTaxiRate > 0) {
        try {
          await api.updateAdminTravelInternalTaxiSettings(adminPin, {
            taxiRatePerKm: parsedTaxiRate,
            defaultPassengers: parsedPassengers,
          });
        } catch {
          // Non-blocking
        }
      }

      resetRouteForm();
      setMobileRouteOpen(false);
      await loadAll();
      showSuccess(
        savedRes.message ||
          (editingCityId
            ? `Rute Surabaya → ${payload.name} berhasil diperbarui permanen di database.`
            : `Rute Surabaya → ${payload.name} berhasil disimpan permanen ke database.`)
      );
    } catch (err: any) {
      showError(err?.message || 'Gagal menyimpan rute Travel ke database server.');
    } finally {
      setSavingRoute(false);
    }
  };

  // Edit existing saved route — loads exact stored Latitude, Longitude, pin, tripType, ratePerKm, and OSRM route onto map
  const handleEditSavedRoute = (c: TravelCityItem) => {
    const storedLat = Number(c.officeLat);
    const storedLng = Number(c.officeLng);

    setEditingCityId(c.id);
    setProvinceId(c.provinceId);
    setCityName(c.name);
    setDraftPinLat(storedLat);
    setDraftPinLng(storedLng);
    setLatInput(storedLat.toFixed(6));
    setLngInput(storedLng.toFixed(6));
    setLocationAddress(c.officeAddress || '');
    setOfficeNameOverride(c.officeName || '');
    setCustomerTicketFare(String(c.baseFare || 0));
    if (c.tripType === 'one_way' || c.tripType === 'round_trip') {
      setTripType(c.tripType);
    }
    if (typeof c.ratePerKm === 'number' && c.ratePerKm > 0) {
      setTaxiRateInput(String(c.ratePerKm));
    }
    setMapFocusTrigger((n) => n + 1);
    setNotice(null);

    if (c.route && c.route.outboundDistanceKm > 0 && c.route.outboundGeometry.length >= 2) {
      setCalculatedPreview({
        resolvedLat: storedLat,
        resolvedLng: storedLng,
        resolvedAddress: c.officeAddress || c.officeName || c.name,
        route: {
          outboundDistanceKm: c.route.outboundDistanceKm,
          outboundDurationMin: c.route.outboundDurationMin,
          outboundGeometry: c.route.outboundGeometry,
          returnDistanceKm: c.route.returnDistanceKm,
          returnDurationMin: c.route.returnDurationMin,
          returnGeometry: c.route.returnGeometry,
          roundTripDistanceKm: c.route.roundTripDistanceKm,
          roundTripDurationMin: c.route.roundTripDurationMin,
          routingProvider: c.route.routingProvider || 'osrm-driving',
          calculatedAt: c.route.calculatedAt || new Date().toISOString(),
        },
        taxiEstimate: {
          tripType,
          outboundDistanceKm: c.route.outboundDistanceKm,
          returnDistanceKm: c.route.returnDistanceKm,
          totalDistanceKm:
            tripType === 'round_trip'
              ? c.route.outboundDistanceKm + c.route.returnDistanceKm
              : c.route.outboundDistanceKm,
          taxiRatePerKm: parsedTaxiRate,
          outboundTaxiFare: 0,
          returnTaxiFare: 0,
          totalTaxiFare: 0,
          passengerCount: parsedPassengers,
          farePerPassenger: 0,
        },
      });
    } else {
      setCalculatedPreview(null);
      setTaxiEstimate(null);
    }

    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileRouteStep(1);
      setMobileRouteOpen(true);
    } else {
      formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleApproveRoute = async (cityId: string) => {
    setBusyCityId(cityId);
    setNotice(null);
    try {
      const res: any = await api.approveAdminTravelRoute(adminPin, cityId);
      showSuccess(res?.message || 'Rute disetujui dan aktif untuk pelanggan.');
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal menyetujui rute.');
    } finally {
      setBusyCityId(null);
    }
  };

  const handleDeactivateRoute = async (cityId: string) => {
    setBusyCityId(cityId);
    setNotice(null);
    try {
      const res: any = await api.deactivateAdminTravelRoute(adminPin, cityId);
      showSuccess(res?.message || 'Rute dinonaktifkan.');
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal menonaktifkan rute.');
    } finally {
      setBusyCityId(null);
    }
  };

  const handleDeleteCity = async (c: TravelCityItem) => {
    setBusyCityId(c.id);
    setNotice(null);
    try {
      const res: any = await api.deleteAdminTravelCity(adminPin, c.id);
      if (editingCityId === c.id) {
        resetRouteForm();
      }
      showSuccess(res?.message || `Rute ${c.name} berhasil dihapus.`);
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal menghapus rute.');
    } finally {
      setBusyCityId(null);
    }
  };

  const requestDeleteCity = (c: TravelCityItem) => {
    setConfirmState({
      title: `Hapus Rute ${c.name}?`,
      description: `Rute Travel Surabaya → ${c.name} (${c.provinceName || 'Wilayah'}) akan dihapus dari daftar layanan.`,
      confirmLabel: 'Ya, Hapus Rute',
      onConfirm: async () => {
        await handleDeleteCity(c);
      },
    });
  };

  // --- Quick Minimum Passenger Handler (Main Manajemen Travel View) ---
  const handleSaveMinPassengers = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = minPassengersInput.trim();
    const parsed = Number(trimmed);
    if (!trimmed || !Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1 || parsed > 50) {
      showError('Jumlah minimal penumpang harus berupa angka bulat antara 1 hingga 50 orang.');
      return;
    }

    setSavingMinPassengers(true);
    setNotice(null);
    try {
      const res = await api.updateAdminTravelMinPassengers(adminPin, parsed);
      const updatedSettings = res.data;
      setOverview((prev) => (prev ? { ...prev, settings: updatedSettings } : prev));
      setSettingsForm((prev) => ({
        ...prev,
        minPassengers: updatedSettings.minPassengers,
        maxPassengers: updatedSettings.maxPassengers,
      }));
      setMinPassengersInput(String(updatedSettings.minPassengers));
      showSuccess(
        res?.message ||
          `Jumlah minimal penumpang berhasil disimpan (${updatedSettings.minPassengers} orang).`
      );
    } catch (err: any) {
      showError(err?.message || 'Gagal menyimpan jumlah minimal penumpang.');
    } finally {
      setSavingMinPassengers(false);
    }
  };

  // --- Secondary View Handlers ---
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setNotice(null);
    try {
      const res: any = await api.updateAdminTravelSettings(adminPin, settingsForm);
      showSuccess(res?.message || 'Pengaturan layanan Travel berhasil disimpan.');
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal menyimpan pengaturan Travel.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSchedule(true);
    setNotice(null);
    try {
      await api.addAdminTravelSchedule(adminPin, {
        departureTime: newScheduleTime,
        label: newScheduleLabel || `Keberangkatan (${newScheduleTime} WIB)`,
      });
      showSuccess('Jadwal keberangkatan ditambahkan.');
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal menambah jadwal.');
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleToggleSchedule = async (id: string, departureTime: string, label: string, isActive: boolean) => {
    try {
      await api.updateAdminTravelSchedule(adminPin, id, { departureTime, label, isActive: !isActive });
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal mengubah status jadwal.');
    }
  };

  const handleSaveEditSchedule = async (id: string, isActive: boolean) => {
    const cleanLabel = editScheduleLabel.trim();
    if (!editScheduleTime || cleanLabel.length < 2) {
      showError('Jam dan label jadwal wajib diisi.');
      return;
    }
    setSavingEditSchedule(true);
    setNotice(null);
    try {
      await api.updateAdminTravelSchedule(adminPin, id, {
        departureTime: editScheduleTime,
        label: cleanLabel,
        isActive,
      });
      setEditingScheduleId(null);
      showSuccess('Jadwal keberangkatan berhasil diperbarui.');
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal memperbarui jadwal.');
    } finally {
      setSavingEditSchedule(false);
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    try {
      await api.deleteAdminTravelSchedule(adminPin, id);
      showSuccess('Jadwal keberangkatan dihapus.');
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal menghapus jadwal.');
    }
  };

  const requestDeleteSchedule = (s: { id: string; departureTime: string; label: string }) => {
    setConfirmState({
      title: `Hapus Jadwal ${s.departureTime} WIB?`,
      description: `Jadwal "${s.label}" akan dihapus dari opsi keberangkatan pelanggan.`,
      confirmLabel: 'Ya, Hapus Jadwal',
      onConfirm: async () => {
        await handleDeleteSchedule(s.id);
      },
    });
  };

  const handleToggleProvince = async (p: TravelProvinceItem) => {
    try {
      await api.updateAdminTravelProvince(adminPin, p.id, {
        name: p.name,
        code: p.code,
        isActive: !p.isActive,
      });
      showSuccess(`Provinsi ${p.name} ${!p.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`);
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal memperbarui status provinsi.');
    }
  };

  const handleSaveEditProvince = async (p: TravelProvinceItem) => {
    const cleanName = editProvinceName.trim();
    if (cleanName.length < 2) {
      showError('Nama provinsi minimal 2 karakter.');
      return;
    }
    setSavingEditProvince(true);
    setNotice(null);
    try {
      await api.updateAdminTravelProvince(adminPin, p.id, {
        name: cleanName,
        code: p.code,
        isActive: p.isActive,
      });
      setEditingProvinceId(null);
      showSuccess(`Provinsi berhasil diubah menjadi "${cleanName}".`);
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal memperbarui nama provinsi.');
    } finally {
      setSavingEditProvince(false);
    }
  };

  const handleDeleteProvince = async (p: TravelProvinceItem) => {
    try {
      const res: any = await api.deleteAdminTravelProvince(adminPin, p.id);
      showSuccess(res?.message || 'Provinsi dihapus.');
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal menghapus provinsi.');
    }
  };

  const requestDeleteProvince = (p: TravelProvinceItem) => {
    setConfirmState({
      title: `Hapus Provinsi ${p.name}?`,
      description: `Provinsi "${p.name}" akan dihapus dari sistem Travel. Pastikan tidak ada rute aktif yang masih memakainya.`,
      confirmLabel: 'Ya, Hapus Provinsi',
      onConfirm: async () => {
        await handleDeleteProvince(p);
      },
    });
  };

  const handleUpdateBookingStatus = async (bookingId: string, bookingStatus: string) => {
    try {
      await api.updateAdminBooking(adminPin, bookingId, { bookingStatus });
      showSuccess('Status operasional booking Travel diperbarui.');
      await loadAll();
    } catch (err: any) {
      showError(err?.message || 'Gagal memperbarui status pesanan.');
    }
  };

  const handleAdminPdf = async (bookingNumber: string, mode: 'view' | 'download') => {
    setPdfBusyCode(`${bookingNumber}-${mode}`);
    try {
      await api.downloadAdminInvoicePdf(adminPin, bookingNumber, mode);
    } catch (err: any) {
      showError(err?.message || 'Gagal membuka Invoice PDF.');
    } finally {
      setPdfBusyCode(null);
    }
  };

  const filteredCities = (overview?.cities || []).filter(
    (c) => !provinceFilter || c.provinceId === provinceFilter
  );

  if (loading && !overview) {
    return (
      <div className="max-w-4xl bg-white rounded-2xl border border-slate-200 shadow-2xs p-10 text-center space-y-3">
        <Loader2 className="w-6 h-6 animate-spin text-brand-emerald mx-auto" />
        <p className="text-sm font-medium text-slate-600">Memuat Manajemen Rute Travel...</p>
      </div>
    );
  }

  return (
    <div ref={formTopRef} className="space-y-4 sm:space-y-5 max-w-4xl text-slate-900">
      {/* Compact Header & Segmented Navigation */}
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              {view === 'routes'
                ? 'Manajemen Travel'
                : view === 'bookings'
                ? 'Booking Travel'
                : 'Pengaturan Travel'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              {view === 'routes'
                ? 'Kelola rute kota tujuan, koordinat peta, jarak OSRM, dan tarif tiket.'
                : view === 'bookings'
                ? 'Pantau pemesanan, ubah status, dan unduh invoice resmi pelanggan.'
                : 'Atur batas penumpang, jadwal keberangkatan, dan daftar provinsi.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            title="Muat ulang data"
            aria-label="Muat ulang data"
            className="h-10 w-10 sm:h-10 sm:w-10 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-4 h-4 text-brand-emerald ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Clean 3-Tab Segmented Bar (Thumb-Friendly >= 44px) */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-white border border-slate-200 shadow-2xs">
          {[
            { id: 'routes' as const, label: 'Rute', count: overview?.cities.length ?? 0, icon: Route },
            { id: 'bookings' as const, label: 'Booking', count: travelBookings.length, icon: Users },
            { id: 'settings' as const, label: 'Pengaturan', count: null, icon: Settings },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = view === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setView(tab.id)}
                className={`min-h-[44px] px-2.5 rounded-xl font-display text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-brand-emerald text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
                {tab.count !== null && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold num-tabular ${
                      active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Peringatan Kritis jika Deployment Serverless Belum Terhubung Database Persisten */}
      {overview?.database && !overview.database.persistent && (
        <div className="px-4 py-3.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 text-xs sm:text-sm flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-display font-bold">
              Database Permanen Belum Terkonfigurasi di Deployment Serverless
            </p>
            <p className="text-xs text-amber-900 leading-relaxed">
              Server saat ini masih berjalan di penyimpanan sementara (<code>/tmp</code>). Agar rute Travel tersimpan permanen dan tidak hilang setelah refresh atau deploy ulang, tambahkan <strong>TURSO_DATABASE_URL</strong> dan <strong>TURSO_AUTH_TOKEN</strong> di Environment Variables Vercel lalu lakukan redeploy.
            </p>
          </div>
        </div>
      )}

      {/* Feedback Banner (Visible outside Mobile Sheet) */}
      {notice && !mobileRouteOpen && (
        <div
          className={`px-4 py-3 rounded-xl border flex items-start justify-between gap-3 text-xs sm:text-sm font-medium ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-slate-500 hover:text-slate-900 p-0.5 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 1 (DEFAULT): MANAJEMEN RUTE TRAVEL                           */}
      {/* ================================================================= */}
      {view === 'routes' && (
        <div className="space-y-4 sm:space-y-5">
          {/* Pengaturan Cepat: Jumlah Minimal Penumpang Travel (One-Handed Stepper) */}
          <form
            onSubmit={handleSaveMinPassengers}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4 text-brand-emerald" />
              </div>
              <div className="min-w-0">
                <label
                  htmlFor="admin-travel-min-passengers"
                  className="font-display font-bold text-sm text-slate-900 block"
                >
                  Jumlah Minimal Penumpang
                </label>
                <p className="text-xs text-slate-600 mt-0.5 num-tabular">
                  Aktif: <strong className="text-slate-900">min. {overview?.settings.minPassengers ?? 1}</strong> · maks.{' '}
                  <strong className="text-slate-900">{overview?.settings.maxPassengers ?? 4} org</strong>
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => stepMinPassengers(-1)}
                  aria-label="Kurangi minimal penumpang"
                  className="w-11 h-11 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  id="admin-travel-min-passengers"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={50}
                  step={1}
                  value={minPassengersInput}
                  onChange={(e) => setMinPassengersInput(e.target.value)}
                  className="w-16 h-11 px-2 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm font-bold text-center num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                />
                <button
                  type="button"
                  onClick={() => stepMinPassengers(1)}
                  aria-label="Tambah minimal penumpang"
                  className="w-11 h-11 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              <button
                type="submit"
                disabled={savingMinPassengers}
                className="h-11 px-4 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover disabled:opacity-50 text-white font-display font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {savingMinPassengers ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Simpan</span>
              </button>
            </div>
          </form>

          {/* MOBILE PRIMARY ACTION BAR (< lg): Tambah Rute Cepat langsung di atas daftar */}
          <div className="lg:hidden flex flex-col gap-2.5">
            <button
              type="button"
              onClick={openMobileAddRoute}
              className="w-full h-12 px-4 rounded-2xl bg-brand-emerald hover:bg-brand-emerald-hover active:scale-[0.99] text-white font-display font-bold text-sm shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              <Plus className="w-5 h-5" />
              <span>Tambah Rute Travel Baru</span>
            </button>
          </div>

          {/* =============================================================== */}
          {/* DESKTOP INLINE ROUTE FORM (hidden on < lg, preserved on lg+)    */}
          {/* =============================================================== */}
          <div className="hidden lg:block bg-white rounded-2xl border border-slate-200 shadow-2xs p-6 space-y-5">
            {editingCityId && (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm">
                <span className="font-display font-bold text-emerald-950">
                  Mengedit Rute: Surabaya → {cityName}
                </span>
                <button
                  type="button"
                  onClick={resetRouteForm}
                  className="text-xs font-bold text-emerald-800 hover:text-emerald-950 underline cursor-pointer"
                >
                  Batal Edit
                </button>
              </div>
            )}

            {/* 1. Titik Keberangkatan (Locked) */}
            <div className="space-y-1.5">
              <span className="text-xs font-display font-bold uppercase tracking-wider text-slate-500 block">
                Titik Keberangkatan
              </span>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-brand-emerald shrink-0 mt-0.5" />
                  <div>
                    <p className="font-display font-bold text-sm text-slate-900">
                      {overview?.origin.name || 'Surabaya – Terminal Bungurasih (Bungur Ase), WARKOP BJS'}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">{overview?.origin.address}</p>
                  </div>
                </div>
                {overview && (
                  <span className="text-xs font-mono text-slate-500 num-tabular shrink-0">
                    {overview.origin.lat.toFixed(6)}, {overview.origin.lng.toFixed(6)}
                  </span>
                )}
              </div>
            </div>

            {/* 2. Provinsi & Kota / Kabupaten */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">1. Provinsi *</label>
                  <button
                    type="button"
                    onClick={() => setShowAddProvince((v) => !v)}
                    className="text-xs font-semibold text-brand-emerald hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Tambah Provinsi</span>
                  </button>
                </div>
                <select
                  value={provinceId}
                  onChange={(e) => setProvinceId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                >
                  <option value="" className="bg-white text-slate-900">
                    -- Pilih Provinsi --
                  </option>
                  {(overview?.provinces || []).map((p) => (
                    <option key={p.id} value={p.id} className="bg-white text-slate-900">
                      {p.name}
                    </option>
                  ))}
                </select>

                {showAddProvince && (
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      value={newProvinceName}
                      onChange={(e) => setNewProvinceName(e.target.value)}
                      placeholder="Nama provinsi baru..."
                      className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                    />
                    <button
                      type="button"
                      disabled={savingQuickProvince}
                      onClick={() => void handleAddQuickProvince()}
                      className="h-9 px-3 rounded-lg bg-brand-emerald hover:bg-brand-emerald-hover text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {savingQuickProvince ? '...' : 'Simpan'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddProvince(false);
                        setNewProvinceName('');
                      }}
                      className="h-9 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">
                  2. Kota / Kabupaten *
                </label>
                <input
                  type="text"
                  value={cityName}
                  onChange={(e) => setCityName(e.target.value)}
                  placeholder="Contoh: Kota Malang / Kabupaten Malang"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                />
              </div>
            </div>

            {/* 3. Tentukan Titik Tujuan (Interactive Map) */}
            {overview && (
              <div className="space-y-3 pt-1">
                <div>
                  <span className="text-xs font-display font-bold uppercase tracking-wider text-slate-700 block">
                    3. Tentukan Titik Tujuan
                  </span>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Geser dan perbesar peta, klik tepat pada lokasi tujuan, lalu seret pin untuk menyempurnakan posisi.
                  </p>
                </div>

                <TravelDestinationMapPicker
                  origin={{
                    lat: overview.origin.lat,
                    lng: overview.origin.lng,
                    title: overview.origin.name,
                    subtitle: overview.origin.address,
                  }}
                  pinLat={draftPinLat}
                  pinLng={draftPinLng}
                  pinTitle={cityName.trim() || 'Titik Tujuan'}
                  outboundGeometry={calculatedPreview?.route.outboundGeometry || []}
                  returnGeometry={calculatedPreview?.route.returnGeometry || []}
                  showReturnRoute={tripType === 'round_trip'}
                  focusTrigger={mapFocusTrigger}
                  onPinChange={handleMapPinChange}
                />

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <Crosshair className="w-4 h-4 text-brand-emerald shrink-0" />
                    {draftPinLat !== null && draftPinLng !== null ? (
                      <span className="text-slate-700">
                        Posisi pin:{' '}
                        <strong className="font-mono text-slate-900 num-tabular">
                          {draftPinLat.toFixed(6)}, {draftPinLng.toFixed(6)}
                        </strong>
                      </span>
                    ) : (
                      <span className="text-slate-500">
                        Klik lokasi tujuan pada peta untuk meletakkan pin.
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={draftPinLat === null || draftPinLng === null}
                    onClick={() => void handleConfirmPinLocation()}
                    className={`h-9 px-4 rounded-xl font-display font-bold text-xs inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed ${
                      isPinAlreadyUsed
                        ? 'bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-brand-emerald hover:bg-brand-emerald-hover text-white shadow-2xs'
                    }`}
                  >
                    {isPinAlreadyUsed ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Lokasi Digunakan</span>
                      </>
                    ) : (
                      <>
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Gunakan Lokasi Ini</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* 4. Koordinat Tujuan & Hitung Rute */}
            <div className="space-y-4 pt-1">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 block">Latitude Tujuan *</label>
                  <input
                    type="number"
                    step="any"
                    value={latInput}
                    onChange={(e) => handleManualLatChange(e.target.value)}
                    placeholder="Otomatis dari pin peta (mis. -7.977123)"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm font-mono num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 block">Longitude Tujuan *</label>
                  <input
                    type="number"
                    step="any"
                    value={lngInput}
                    onChange={(e) => handleManualLngChange(e.target.value)}
                    placeholder="Otomatis dari pin peta (mis. 112.634012)"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm font-mono num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Nama / Alamat Lokasi (Otomatis jika tersedia, opsional)
                  </label>
                  {reverseGeocoding && (
                    <span className="text-[11px] text-brand-emerald inline-flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Mengambil alamat...</span>
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={locationAddress}
                  onChange={(e) => {
                    setLocationAddress(e.target.value);
                    setOfficeNameOverride('');
                  }}
                  placeholder="Terisi otomatis jika tersedia, atau isi catatan lokasi (mis. Kantor Wali Kota Malang)"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={calculatingRoute}
                  onClick={() => void handleCalculatePreviewRoute()}
                  className="h-10 px-4 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover disabled:bg-slate-200 disabled:text-slate-500 text-white font-display font-bold text-sm inline-flex items-center gap-2 cursor-pointer shadow-2xs transition-colors"
                >
                  {calculatingRoute ? <Loader2 className="w-4 h-4 animate-spin" /> : <Route className="w-4 h-4" />}
                  <span>{calculatingRoute ? 'Menghitung...' : 'Hitung Rute'}</span>
                </button>
                <span className="text-xs text-slate-500">
                  Menghitung jarak jalan nyata dan menampilkan garis rute OSRM pada peta di atas.
                </span>
              </div>
            </div>

            {/* Hasil Rute & Bagian Tarif Desktop */}
            {calculatedPreview && overview && (
              <div className="pt-5 border-t border-slate-200 space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-display font-bold uppercase tracking-wider text-slate-500">
                    Hasil Rute &amp; Estimasi
                  </span>

                  <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setTripType('one_way')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-display font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        tripType === 'one_way'
                          ? 'bg-brand-emerald text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>Sekali Jalan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTripType('round_trip')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-display font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        tripType === 'round_trip'
                          ? 'bg-brand-emerald text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      <span>Pulang-Pergi (PP)</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-medium text-slate-500 block">Rute</span>
                    <p className="font-display font-bold text-sm text-slate-900 mt-0.5">
                      Surabaya → {cityName.trim() || 'Tujuan'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-medium text-slate-500 block">Jarak (OSRM)</span>
                    <p className="font-display font-bold text-sm text-slate-900 num-tabular mt-0.5">
                      {tripType === 'round_trip'
                        ? `${(
                            calculatedPreview.route.outboundDistanceKm +
                            calculatedPreview.route.returnDistanceKm
                          ).toFixed(2)} km`
                        : `${calculatedPreview.route.outboundDistanceKm.toFixed(2)} km`}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-medium text-slate-500 block">Estimasi Waktu</span>
                    <p className="font-display font-bold text-sm text-slate-900 num-tabular mt-0.5">
                      {tripType === 'round_trip'
                        ? formatDuration(
                            calculatedPreview.route.outboundDurationMin +
                              calculatedPreview.route.returnDurationMin
                          )
                        : formatDuration(calculatedPreview.route.outboundDurationMin)}
                    </p>
                  </div>
                </div>

                {/* Perhitungan Tarif Taksi Internal */}
                <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-display font-bold text-sm text-slate-900">
                        Perhitungan Tarif Taksi Internal
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200/80 text-[11px] font-semibold text-slate-700">
                        <Lock className="w-3 h-3" />
                        <span>Khusus Admin</span>
                      </span>
                    </div>
                    {calculatingTaxi && <Loader2 className="w-4 h-4 animate-spin text-brand-emerald" />}
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700 block">
                        Tarif taksi per kilometer (Rp)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={10000000}
                        step={500}
                        value={taxiRateInput}
                        onChange={(e) => setTaxiRateInput(e.target.value)}
                        placeholder="Masukkan tarif per km"
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-xs font-semibold text-slate-700 block">Total tarif taksi</span>
                      <div className="min-h-10 px-3.5 py-2 rounded-xl border border-slate-200 bg-white flex flex-col justify-center">
                        <span className="font-display font-extrabold text-base text-slate-900 num-tabular">
                          {parsedTaxiRate > 0 && taxiEstimate ? formatRupiah(taxiEstimate.totalTaxiFare) : '—'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700 block">Jumlah penumpang</label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={passengerCountInput}
                        onChange={(e) => setPassengerCountInput(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-xs font-semibold text-slate-700 block">
                        Estimasi biaya taksi per orang
                      </span>
                      <div className="min-h-10 px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 flex flex-col justify-center">
                        <span className="font-display font-extrabold text-base text-emerald-900 num-tabular">
                          {parsedTaxiRate > 0 && taxiEstimate ? formatRupiah(taxiEstimate.farePerPassenger) : '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-200 flex items-end justify-between gap-3">
                    <div className="space-y-1.5 flex-1 max-w-xs">
                      <label className="text-xs font-semibold text-slate-700 block">
                        Harga Jual Tiket Travel Pelanggan (Rp / org / arah)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={5000}
                        value={customerTicketFare}
                        onChange={(e) => setCustomerTicketFare(e.target.value)}
                        placeholder="Contoh: 150000"
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      {editingCityId && (
                        <button
                          type="button"
                          onClick={resetRouteForm}
                          className="h-10 px-4 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-display font-bold text-sm cursor-pointer transition-colors"
                        >
                          Batal
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={savingRoute}
                        onClick={() => void handleSaveRoute()}
                        className="h-10 px-5 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover disabled:bg-slate-200 disabled:text-slate-500 text-white font-display font-bold text-sm inline-flex items-center gap-2 cursor-pointer shadow-2xs transition-colors"
                      >
                        {savingRoute ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                        <span>{editingCityId ? 'Simpan Perubahan Rute' : 'Simpan Rute'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Daftar Rute Tersimpan (Mobile-First Cards + Desktop Rows) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                Rute Travel Tersimpan ({filteredCities.length})
              </h3>
              <select
                value={provinceFilter}
                onChange={(e) => setProvinceFilter(e.target.value)}
                className="h-11 sm:h-9 px-3 rounded-xl sm:rounded-lg border border-slate-300 bg-white text-slate-900 text-xs sm:text-xs font-medium focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald w-full sm:w-fit"
              >
                <option value="" className="bg-white text-slate-900">
                  Semua Provinsi
                </option>
                {(overview?.provinces || []).map((p) => (
                  <option key={p.id} value={p.id} className="bg-white text-slate-900">
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {filteredCities.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 space-y-3">
                <p>Belum ada rute tersimpan pada filter ini.</p>
                <button
                  type="button"
                  onClick={openMobileAddRoute}
                  className="lg:hidden inline-flex items-center gap-1.5 h-11 px-4 rounded-xl bg-brand-emerald text-white font-display font-bold text-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Rute Pertama</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredCities.map((c) => {
                  const isApprovedActive =
                    c.route?.approvalStatus === 'approved' && c.route?.isActive && c.isActive;
                  const isBusy = busyCityId === c.id;
                  return (
                    <div
                      key={c.id}
                      className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        editingCityId === c.id ? 'bg-emerald-50/50' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="font-display font-bold text-sm sm:text-sm text-slate-900">
                              Surabaya → {c.name}
                            </span>
                            <span className="text-xs text-slate-500">· {c.provinceName}</span>
                          </div>
                          <span
                            className={`text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${
                              isApprovedActive
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {isApprovedActive ? 'Aktif' : 'Menunggu'}
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 truncate">
                          {c.officeAddress || c.officeName}
                        </p>

                        <p className="text-xs text-slate-600 num-tabular">
                          {c.route ? (
                            <>
                              <strong className="text-slate-800">{c.route.outboundDistanceKm.toFixed(1)} km</strong> (
                              {formatDuration(c.route.outboundDurationMin)}) ·{' '}
                            </>
                          ) : (
                            'Belum dihitung · '
                          )}
                          Tiket <strong className="text-brand-emerald">{formatRupiah(c.baseFare)}</strong>/org
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-1 sm:pt-0">
                        <button
                          type="button"
                          onClick={() => handleEditSavedRoute(c)}
                          className="flex-1 sm:flex-none min-h-[42px] sm:min-h-0 sm:h-8 px-3 rounded-xl sm:rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-display font-bold text-slate-800 inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-brand-emerald" />
                          <span>Edit</span>
                        </button>

                        {isApprovedActive ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeactivateRoute(c.id)}
                            className="flex-1 sm:flex-none min-h-[42px] sm:min-h-0 sm:h-8 px-3 rounded-xl sm:rounded-lg bg-white border border-slate-300 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-xs font-bold text-slate-700 cursor-pointer transition-colors disabled:opacity-50"
                          >
                            Nonaktif
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleApproveRoute(c.id)}
                            className="flex-1 sm:flex-none min-h-[42px] sm:min-h-0 sm:h-8 px-3 rounded-xl sm:rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-brand-emerald hover:text-white hover:border-brand-emerald text-xs font-display font-bold text-emerald-800 inline-flex items-center justify-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Setujui</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => requestDeleteCity(c)}
                          title="Hapus rute"
                          aria-label={`Hapus rute ${c.name}`}
                          className="min-h-[42px] min-w-[42px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 rounded-xl sm:rounded-lg text-rose-600 bg-rose-50 sm:bg-transparent hover:bg-rose-100 border border-rose-200 sm:border-transparent sm:hover:border-rose-200 inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 2: DATA BOOKING TRAVEL (MOBILE CARDS + DESKTOP TABLE)        */}
      {/* ================================================================= */}
      {view === 'bookings' && (
        <div className="space-y-3">
          {travelBookings.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-600 bg-white rounded-2xl border border-slate-200">
              Belum ada data pemesanan Travel.
            </div>
          ) : (
            <>
              {/* Mobile Booking Cards (Zero Horizontal Scroll) */}
              <div className="md:hidden space-y-3">
                {travelBookings.map((b) => (
                  <div
                    key={b.id}
                    className="p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-display font-extrabold text-sm text-slate-900 num-tabular">
                          {b.booking_number}
                        </div>
                        <div className="text-xs text-slate-700 font-semibold mt-0.5 truncate">
                          {b.customer_name} · <span className="num-tabular text-slate-500">{b.customer_phone}</span>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${
                          b.payment_status === 'paid'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : b.payment_status === 'pending'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-rose-50 text-rose-800 border-rose-200'
                        }`}
                      >
                        {b.payment_status.toUpperCase()}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1 text-xs">
                      <div className="font-display font-bold text-slate-900">
                        Surabaya → {b.travel_city_name || b.city}
                        {b.travel_province_name ? `, ${b.travel_province_name}` : ''}
                      </div>
                      <div className="text-slate-600 num-tabular">
                        {b.booking_date} · {b.booking_time} WIB ·{' '}
                        {b.travel_trip_type === 'round_trip' ? 'PP' : 'Sekali Jalan'} · {b.passenger_count || 1} org
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-slate-500 num-tabular">
                          {Number(b.travel_total_distance_km || b.distance_km || 0).toFixed(1)} km ·{' '}
                          {formatDuration(b.travel_total_duration_min)}
                        </span>
                        <strong className="font-display text-sm text-brand-emerald num-tabular">
                          {formatRupiah(b.total_amount)}
                        </strong>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <select
                        value={b.booking_status}
                        onChange={(e) => handleUpdateBookingStatus(b.id, e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                      >
                        <option value="pending_payment" className="bg-white text-slate-900">Status: Menunggu Bayar</option>
                        <option value="confirmed" className="bg-white text-slate-900">Status: Terkonfirmasi</option>
                        <option value="in_progress" className="bg-white text-slate-900">Status: Dalam Perjalanan</option>
                        <option value="completed" className="bg-white text-slate-900">Status: Selesai</option>
                        <option value="cancelled" className="bg-white text-slate-900">Status: Dibatalkan</option>
                      </select>

                      {b.payment_status === 'paid' && (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={Boolean(pdfBusyCode)}
                            onClick={() => handleAdminPdf(b.booking_number, 'view')}
                            className="h-11 rounded-xl bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-4 h-4 text-brand-emerald" />
                            <span>Lihat Invoice</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(pdfBusyCode)}
                            onClick={() => handleAdminPdf(b.booking_number, 'download')}
                            className="h-11 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Download className="w-4 h-4" />
                            <span>Unduh PDF</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Booking Table */}
              <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70">
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Daftar Pemesanan Layanan Travel ({travelBookings.length})
                  </h3>
                </div>
                <div className="responsive-table-container">
                  <table className="w-full text-left text-xs sm:text-sm min-w-[820px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs uppercase font-display">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Booking &amp; Pelanggan</th>
                        <th className="py-3 px-4 font-semibold">Rute &amp; Tujuan</th>
                        <th className="py-3 px-4 font-semibold">Jadwal &amp; Jenis</th>
                        <th className="py-3 px-4 font-semibold">Jarak &amp; Total</th>
                        <th className="py-3 px-4 font-semibold">Pembayaran</th>
                        <th className="py-3 px-4 font-semibold">Status &amp; Invoice</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {travelBookings.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50/80 align-top transition-colors">
                          <td className="py-3.5 px-4 space-y-1">
                            <span className="font-display font-bold text-slate-900 num-tabular block">
                              {b.booking_number}
                            </span>
                            <span className="font-semibold text-slate-800 block">{b.customer_name}</span>
                            <span className="text-xs text-slate-600 num-tabular block">{b.customer_phone}</span>
                            <span className="text-xs text-brand-emerald font-semibold num-tabular block">
                              {b.passenger_count || 1} Penumpang
                            </span>
                          </td>
                          <td className="py-3.5 px-4 space-y-1 max-w-xs">
                            <span className="font-semibold text-slate-900 block">
                              {b.travel_city_name || b.city}
                            </span>
                            <span className="text-xs text-slate-600 block">
                              {b.travel_province_name || '-'}
                            </span>
                            <span className="text-[11px] text-slate-500 block">
                              Dari: Terminal Bungurasih (WARKOP BJS)
                            </span>
                          </td>
                          <td className="py-3.5 px-4 space-y-1">
                            <span className="font-semibold text-slate-900 num-tabular block">
                              {b.booking_date} · {b.booking_time} WIB
                            </span>
                            {b.travel_trip_type === 'round_trip' && b.travel_return_date && (
                              <span className="text-[11px] font-medium text-slate-600 num-tabular block">
                                Pulang: {b.travel_return_date}
                                {b.travel_return_time ? ` · ${b.travel_return_time} WIB` : ''}
                              </span>
                            )}
                            <span className="inline-block text-xs font-bold px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
                              {b.travel_trip_type === 'round_trip' ? 'Pulang-Pergi (PP)' : 'Sekali Jalan'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 space-y-1 num-tabular">
                            <span className="font-display font-bold text-slate-900 block">
                              {formatRupiah(b.total_amount)}
                            </span>
                            <span className="text-xs text-slate-600 block">
                              {Number(b.travel_total_distance_km || b.distance_km || 0).toFixed(1)} km ·{' '}
                              {formatDuration(b.travel_total_duration_min)}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 space-y-1">
                            <span
                              className={`inline-block text-xs font-bold px-2.5 py-0.5 rounded border ${
                                b.payment_status === 'paid'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : b.payment_status === 'pending'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-rose-50 text-rose-800 border-rose-200'
                              }`}
                            >
                              {b.payment_status.toUpperCase()}
                            </span>
                            {b.invoice_number && (
                              <span className="text-[11px] font-mono text-slate-600 block">
                                {b.invoice_number}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 space-y-2">
                            <select
                              value={b.booking_status}
                              onChange={(e) => handleUpdateBookingStatus(b.id, e.target.value)}
                              className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                            >
                              <option value="pending_payment" className="bg-white text-slate-900">Menunggu Bayar</option>
                              <option value="confirmed" className="bg-white text-slate-900">Terkonfirmasi</option>
                              <option value="in_progress" className="bg-white text-slate-900">Dalam Perjalanan</option>
                              <option value="completed" className="bg-white text-slate-900">Selesai</option>
                              <option value="cancelled" className="bg-white text-slate-900">Dibatalkan</option>
                            </select>

                            {b.payment_status === 'paid' && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={Boolean(pdfBusyCode)}
                                  onClick={() => handleAdminPdf(b.booking_number, 'view')}
                                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3 text-brand-emerald" />
                                  <span>PDF</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(pdfBusyCode)}
                                  onClick={() => handleAdminPdf(b.booking_number, 'download')}
                                  className="px-2.5 py-1 rounded-lg bg-brand-emerald hover:bg-brand-emerald-hover text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Unduh</span>
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 3: PENGATURAN LAYANAN, JADWAL & PROVINSI                     */}
      {/* ================================================================= */}
      {view === 'settings' && (
        <div className="space-y-4 sm:space-y-6">
          {/* Mobile Sub-Tab Switcher (Hanya tampilkan 1 grup ringkas di HP) */}
          <div className="lg:hidden grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-200/70">
            {[
              { id: 'general' as const, label: 'Umum' },
              { id: 'schedules' as const, label: `Jadwal (${overview?.schedules.length || 0})` },
              { id: 'provinces' as const, label: `Provinsi (${overview?.provinces.length || 0})` },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setSettingsSubTab(st.id)}
                className={`min-h-[42px] px-2 rounded-lg font-display text-xs font-bold transition-colors cursor-pointer ${
                  settingsSubTab === st.id
                    ? 'bg-white text-brand-emerald shadow-2xs'
                    : 'text-slate-600'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
            {/* Pengaturan Umum */}
            <form
              onSubmit={handleSaveSettings}
              className={`${
                settingsSubTab === 'general' ? 'block' : 'hidden lg:block'
              } lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-4`}
            >
              <h3 className="font-display text-base font-bold text-slate-900 pb-2 border-b border-slate-100">
                Pengaturan Umum Layanan Travel
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 block">Nama Layanan</label>
                  <input
                    type="text"
                    required
                    value={settingsForm.serviceName}
                    onChange={(e) => setSettingsForm({ ...settingsForm, serviceName: e.target.value })}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                  />
                </div>
                <label className="flex items-center justify-between p-3 min-h-[48px] rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                  <div>
                    <span className="font-display text-sm font-bold text-slate-900 block">Status Layanan</span>
                    <span className="text-xs text-slate-600">
                      {settingsForm.isActive ? 'Aktif untuk pelanggan' : 'Nonaktif'}
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settingsForm.isActive}
                    onChange={(e) => setSettingsForm({ ...settingsForm, isActive: e.target.checked })}
                    className="w-5 h-5 accent-brand-emerald cursor-pointer"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 block">Min. Penumpang</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={50}
                    value={settingsForm.minPassengers}
                    onChange={(e) => setSettingsForm({ ...settingsForm, minPassengers: Number(e.target.value) })}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm num-tabular"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 block">Maks. Penumpang</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={50}
                    value={settingsForm.maxPassengers}
                    onChange={(e) => setSettingsForm({ ...settingsForm, maxPassengers: Number(e.target.value) })}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm num-tabular"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 block">Tarif Dasar Default (Rp)</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1000}
                    value={settingsForm.baseFare}
                    onChange={(e) => setSettingsForm({ ...settingsForm, baseFare: Number(e.target.value) })}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm num-tabular"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 block">Tarif Jarak Pelanggan / KM (Opsional)</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={100}
                    value={settingsForm.ratePerKm}
                    onChange={(e) => setSettingsForm({ ...settingsForm, ratePerKm: Number(e.target.value) })}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm num-tabular"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex items-center gap-2.5 p-3 min-h-[46px] rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsForm.allowOneWay}
                    onChange={(e) => setSettingsForm({ ...settingsForm, allowOneWay: e.target.checked })}
                    className="w-5 h-5 accent-brand-emerald"
                  />
                  <span className="text-sm font-semibold text-slate-800">Izinkan Sekali Jalan</span>
                </label>
                <label className="flex items-center gap-2.5 p-3 min-h-[46px] rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsForm.allowRoundTrip}
                    onChange={(e) => setSettingsForm({ ...settingsForm, allowRoundTrip: e.target.checked })}
                    className="w-5 h-5 accent-brand-emerald"
                  />
                  <span className="text-sm font-semibold text-slate-800">Izinkan Pulang-Pergi (PP)</span>
                </label>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 block">Ketentuan Pemesanan</label>
                <textarea
                  rows={3}
                  value={settingsForm.bookingTerms}
                  onChange={(e) => setSettingsForm({ ...settingsForm, bookingTerms: e.target.value })}
                  className="w-full p-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="w-full sm:w-auto h-12 sm:h-11 px-5 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover text-white font-display font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>Simpan Pengaturan</span>
              </button>
            </form>

            {/* Jadwal Jam Keberangkatan (Tambah, Edit Inline, Toggle, Hapus Konfirmasi) */}
            <div
              className={`${
                settingsSubTab === 'schedules' ? 'block' : 'hidden lg:block'
              } lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-5 space-y-4 h-fit`}
            >
              <h3 className="font-display text-base font-bold text-slate-900 pb-2 border-b border-slate-100">
                Jadwal Keberangkatan
              </h3>

              <form onSubmit={handleAddSchedule} className="space-y-2.5">
                <div className="grid grid-cols-12 gap-2">
                  <input
                    type="time"
                    required
                    value={newScheduleTime}
                    onChange={(e) => setNewScheduleTime(e.target.value)}
                    className="col-span-5 h-11 px-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm num-tabular"
                  />
                  <input
                    type="text"
                    required
                    value={newScheduleLabel}
                    onChange={(e) => setNewScheduleLabel(e.target.value)}
                    placeholder="Label jadwal"
                    className="col-span-7 h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingSchedule}
                  className="w-full h-11 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover text-white font-display font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {savingSchedule ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>Tambah Jadwal</span>
                </button>
              </form>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {(overview?.schedules || []).map((s) => {
                  const isEditing = editingScheduleId === s.id;
                  return (
                    <div key={s.id} className="p-3 bg-white space-y-2.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <div className="grid grid-cols-12 gap-2">
                            <input
                              type="time"
                              value={editScheduleTime}
                              onChange={(e) => setEditScheduleTime(e.target.value)}
                              className="col-span-5 h-11 px-2.5 rounded-xl border border-brand-emerald bg-white text-slate-900 text-sm num-tabular"
                            />
                            <input
                              type="text"
                              value={editScheduleLabel}
                              onChange={(e) => setEditScheduleLabel(e.target.value)}
                              className="col-span-7 h-11 px-3 rounded-xl border border-brand-emerald bg-white text-slate-900 text-sm"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingScheduleId(null)}
                              className="h-10 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              disabled={savingEditSchedule}
                              onClick={() => void handleSaveEditSchedule(s.id, s.isActive)}
                              className="h-10 rounded-xl bg-brand-emerald text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              {savingEditSchedule ? 'Menyimpan...' : 'Simpan'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Clock className="w-4 h-4 text-brand-emerald shrink-0" />
                            <div className="min-w-0">
                              <p className="font-display font-bold text-sm text-slate-900 num-tabular">
                                {s.departureTime} WIB
                              </p>
                              <span className="text-xs text-slate-600 block truncate">{s.label}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleToggleSchedule(s.id, s.departureTime, s.label, s.isActive)}
                              className={`min-h-[38px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                                s.isActive
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {s.isActive ? 'Aktif' : 'Off'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingScheduleId(s.id);
                                setEditScheduleTime(s.departureTime);
                                setEditScheduleLabel(s.label);
                              }}
                              aria-label="Edit jadwal"
                              className="w-9 h-9 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => requestDeleteSchedule(s)}
                              aria-label="Hapus jadwal"
                              className="w-9 h-9 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Kelola Provinsi (Tambah Cepat, Edit Inline, Toggle, Hapus Konfirmasi) */}
          <div
            className={`${
              settingsSubTab === 'provinces' ? 'block' : 'hidden lg:block'
            } bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden`}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 space-y-3">
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                Daftar Provinsi ({overview?.provinces.length || 0})
              </h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newProvinceName}
                  onChange={(e) => setNewProvinceName(e.target.value)}
                  placeholder="Tambah provinsi baru (mis. Jawa Tengah)"
                  className="flex-1 h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                />
                <button
                  type="button"
                  disabled={savingQuickProvince}
                  onClick={() => void handleAddQuickProvince()}
                  className="h-11 px-4 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover text-white font-display font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {savingQuickProvince ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>Tambah</span>
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {(overview?.provinces || []).map((p) => {
                const isEditing = editingProvinceId === p.id;
                return (
                  <div key={p.id} className="p-4 space-y-2.5">
                    {isEditing ? (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={editProvinceName}
                          onChange={(e) => setEditProvinceName(e.target.value)}
                          className="flex-1 h-11 px-3 rounded-xl border border-brand-emerald bg-white text-slate-900 text-sm font-semibold"
                        />
                        <div className="grid grid-cols-2 sm:flex gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingProvinceId(null)}
                            className="h-11 px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={savingEditProvince}
                            onClick={() => void handleSaveEditProvince(p)}
                            className="h-11 px-4 rounded-xl bg-brand-emerald text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            {savingEditProvince ? 'Menyimpan...' : 'Simpan'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="font-display font-bold text-sm text-slate-900 block sm:inline">
                            {p.name}
                          </span>
                          <span className="text-xs text-slate-500 sm:ml-2 num-tabular block sm:inline">
                            {p.cityCount || 0} Kota/Kab · {p.approvedRouteCount || 0} Rute Aktif
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProvinceId(p.id);
                              setEditProvinceName(p.name);
                            }}
                            className="flex-1 sm:flex-none min-h-[40px] sm:min-h-0 sm:h-8 px-3 rounded-xl sm:rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-brand-emerald" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleProvince(p)}
                            className="flex-1 sm:flex-none min-h-[40px] sm:min-h-0 sm:h-8 px-3 rounded-xl sm:rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                          >
                            {p.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => requestDeleteProvince(p)}
                            aria-label={`Hapus provinsi ${p.name}`}
                            className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 rounded-xl sm:rounded-lg bg-rose-50 sm:bg-transparent text-rose-600 hover:bg-rose-100 border border-rose-200 sm:border-transparent inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* FULL-SCREEN MOBILE ROUTE WIZARD SHEET (< lg ONLY)                 */}
      {/* 4 Focused Thumb-Friendly Steps Covering All 6 Route Stages        */}
      {/* ================================================================= */}
      {mobileRouteOpen && (
        <div
          className="lg:hidden fixed inset-0 z-[60] bg-slate-50 flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label="Form Rute Travel Mobile"
        >
          {/* Sheet Header */}
          <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <h3 className="font-display font-extrabold text-base text-slate-900 truncate">
                {editingCityId ? `Edit Rute: ${cityName}` : 'Tambah Rute Travel'}
              </h3>
              <p className="text-[11px] text-slate-500">
                Langkah {mobileRouteStep} dari 4 ·{' '}
                {mobileRouteStep === 1
                  ? 'Pilih Wilayah'
                  : mobileRouteStep === 2
                  ? 'Titik Peta & Koordinat'
                  : mobileRouteStep === 3
                  ? 'Hitung Rute OSRM'
                  : 'Tarif & Simpan'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMobileRouteOpen(false)}
              aria-label="Tutup form rute"
              className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Clickable 4-Step Progress Bar */}
          <div className="bg-white border-b border-slate-200 px-3 py-2 grid grid-cols-4 gap-1.5 shrink-0">
            {[
              { step: 1 as const, label: '1. Wilayah' },
              { step: 2 as const, label: '2. Peta' },
              { step: 3 as const, label: '3. Rute' },
              { step: 4 as const, label: '4. Tarif' },
            ].map((item) => {
              const active = mobileRouteStep === item.step;
              const completed = mobileRouteStep > item.step;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => setMobileRouteStep(item.step)}
                  className={`h-9 rounded-lg font-display text-[11px] font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-brand-emerald text-white shadow-2xs'
                      : completed
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Scrollable Focused Step Body */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {notice && (
              <div
                className={`px-3.5 py-3 rounded-xl border flex items-start justify-between gap-2 text-xs font-medium ${
                  notice.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <div className="flex items-start gap-2">
                  {notice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <span>{notice.text}</span>
                </div>
                <button type="button" onClick={() => setNotice(null)} className="p-0.5">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* STEP 1: WILAYAH (PROVINSI + KOTA/KABUPATEN) */}
            {mobileRouteStep === 1 && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-1">
                  <span className="text-[11px] font-display font-bold uppercase tracking-wider text-slate-500">
                    Titik Keberangkatan (Tetap)
                  </span>
                  <div className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-brand-emerald shrink-0 mt-0.5" />
                    <p className="text-xs font-bold text-slate-900 leading-snug">
                      {overview?.origin.name || 'Surabaya – Terminal Bungurasih (WARKOP BJS)'}
                    </p>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-700">Provinsi Tujuan *</label>
                      <button
                        type="button"
                        onClick={() => setShowAddProvince((v) => !v)}
                        className="text-xs font-bold text-brand-emerald inline-flex items-center gap-0.5 cursor-pointer py-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Provinsi Baru</span>
                      </button>
                    </div>
                    <select
                      value={provinceId}
                      onChange={(e) => setProvinceId(e.target.value)}
                      className="w-full h-12 px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                    >
                      <option value="" className="bg-white text-slate-900">
                        -- Pilih Provinsi --
                      </option>
                      {(overview?.provinces || []).map((p) => (
                        <option key={p.id} value={p.id} className="bg-white text-slate-900">
                          {p.name}
                        </option>
                      ))}
                    </select>

                    {showAddProvince && (
                      <div className="flex items-center gap-1.5 pt-1">
                        <input
                          type="text"
                          value={newProvinceName}
                          onChange={(e) => setNewProvinceName(e.target.value)}
                          placeholder="Nama provinsi baru..."
                          className="flex-1 h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm"
                        />
                        <button
                          type="button"
                          disabled={savingQuickProvince}
                          onClick={() => void handleAddQuickProvince()}
                          className="h-11 px-3.5 rounded-xl bg-brand-emerald text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {savingQuickProvince ? '...' : 'Simpan'}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 block">
                      Kota / Kabupaten Tujuan *
                    </label>
                    <input
                      type="text"
                      value={cityName}
                      onChange={(e) => setCityName(e.target.value)}
                      placeholder="Mis. Kota Malang / Kabupaten Kediri"
                      className="w-full h-12 px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2: PETA SENTUH & KOORDINAT LAT/LNG */}
            {mobileRouteStep === 2 && overview && (
              <div className="space-y-3.5">
                <div className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-3">
                  <div>
                    <span className="text-xs font-display font-bold text-slate-900 block">
                      Ketuk peta atau seret pin hijau ke titik tujuan
                    </span>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Gunakan tombol + / − di kanan peta untuk memperbesar lokasi.
                    </p>
                  </div>

                  <TravelDestinationMapPicker
                    origin={{
                      lat: overview.origin.lat,
                      lng: overview.origin.lng,
                      title: overview.origin.name,
                      subtitle: overview.origin.address,
                    }}
                    pinLat={draftPinLat}
                    pinLng={draftPinLng}
                    pinTitle={cityName.trim() || 'Titik Tujuan'}
                    outboundGeometry={calculatedPreview?.route.outboundGeometry || []}
                    returnGeometry={calculatedPreview?.route.returnGeometry || []}
                    showReturnRoute={tripType === 'round_trip'}
                    focusTrigger={mapFocusTrigger}
                    heightClass="h-[270px]"
                    onPinChange={handleMapPinChange}
                  />

                  <button
                    type="button"
                    disabled={draftPinLat === null || draftPinLng === null}
                    onClick={() => void handleConfirmPinLocation()}
                    className={`w-full h-12 rounded-xl font-display font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:bg-slate-200 disabled:text-slate-400 ${
                      isPinAlreadyUsed
                        ? 'bg-emerald-50 border border-emerald-300 text-emerald-800'
                        : 'bg-brand-emerald hover:bg-brand-emerald-hover text-white shadow-xs'
                    }`}
                  >
                    {isPinAlreadyUsed ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Lokasi Pin Digunakan</span>
                      </>
                    ) : (
                      <>
                        <MapPin className="w-4 h-4" />
                        <span>Gunakan Lokasi Ini</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Periksa & Edit Latitude / Longitude */}
                <div className="p-3.5 rounded-2xl bg-white border border-slate-200 space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700 block">Latitude *</label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        value={latInput}
                        onChange={(e) => handleManualLatChange(e.target.value)}
                        placeholder="-7.977123"
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-mono num-tabular"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-bold text-slate-700 block">Longitude *</label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        value={lngInput}
                        onChange={(e) => handleManualLngChange(e.target.value)}
                        placeholder="112.634012"
                        className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-mono num-tabular"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-slate-700">Catatan Alamat (Opsional)</label>
                      {reverseGeocoding && (
                        <span className="text-[10px] text-brand-emerald inline-flex items-center gap-1">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Mencari...</span>
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={locationAddress}
                      onChange={(e) => {
                        setLocationAddress(e.target.value);
                        setOfficeNameOverride('');
                      }}
                      placeholder="Mis. Kantor Wali Kota / Alun-alun"
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3: HITUNG RUTE (OSRM) */}
            {mobileRouteStep === 3 && overview && (
              <div className="space-y-3.5">
                <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-semibold text-slate-500 block">Rute Tujuan</span>
                      <strong className="font-display text-sm text-slate-900">
                        Surabaya → {cityName.trim() || 'Belum diisi'}
                      </strong>
                    </div>
                    {hasConfirmedCoords && (
                      <span className="text-[10px] font-mono text-slate-600 bg-slate-100 px-2 py-1 rounded-lg num-tabular">
                        {parsedConfirmedLat.toFixed(4)}, {parsedConfirmedLng.toFixed(4)}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={calculatingRoute}
                    onClick={() => void handleCalculatePreviewRoute()}
                    className="w-full h-12 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover disabled:bg-slate-200 disabled:text-slate-500 text-white font-display font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                  >
                    {calculatingRoute ? <Loader2 className="w-4 h-4 animate-spin" /> : <Route className="w-4 h-4" />}
                    <span>{calculatingRoute ? 'Menghitung Rute OSRM...' : 'Hitung Rute (OSRM)'}</span>
                  </button>
                </div>

                {calculatedPreview && (
                  <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3.5">
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100">
                      <button
                        type="button"
                        onClick={() => setTripType('one_way')}
                        className={`h-10 rounded-lg text-xs font-display font-bold flex items-center justify-center gap-1 cursor-pointer ${
                          tripType === 'one_way' ? 'bg-brand-emerald text-white shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                        <span>Sekali Jalan</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTripType('round_trip')}
                        className={`h-10 rounded-lg text-xs font-display font-bold flex items-center justify-center gap-1 cursor-pointer ${
                          tripType === 'round_trip' ? 'bg-brand-emerald text-white shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>Pulang-Pergi</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-[11px] text-slate-500 block">Jarak Jalan</span>
                        <strong className="font-display text-base text-slate-900 num-tabular">
                          {tripType === 'round_trip'
                            ? `${(
                                calculatedPreview.route.outboundDistanceKm +
                                calculatedPreview.route.returnDistanceKm
                              ).toFixed(1)} km`
                            : `${calculatedPreview.route.outboundDistanceKm.toFixed(1)} km`}
                        </strong>
                      </div>
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-[11px] text-slate-500 block">Estimasi Waktu</span>
                        <strong className="font-display text-base text-slate-900 num-tabular">
                          {tripType === 'round_trip'
                            ? formatDuration(
                                calculatedPreview.route.outboundDurationMin +
                                  calculatedPreview.route.returnDurationMin
                              )
                            : formatDuration(calculatedPreview.route.outboundDurationMin)}
                        </strong>
                      </div>
                    </div>

                    <TravelDestinationMapPicker
                      origin={{
                        lat: overview.origin.lat,
                        lng: overview.origin.lng,
                        title: overview.origin.name,
                        subtitle: overview.origin.address,
                      }}
                      pinLat={parsedConfirmedLat}
                      pinLng={parsedConfirmedLng}
                      pinTitle={cityName.trim() || 'Titik Tujuan'}
                      outboundGeometry={calculatedPreview.route.outboundGeometry}
                      returnGeometry={calculatedPreview.route.returnGeometry}
                      showReturnRoute={tripType === 'round_trip'}
                      heightClass="h-[200px]"
                      onPinChange={handleMapPinChange}
                    />
                  </div>
                )}
              </div>
            )}

            {/* STEP 4: TARIF TAKSI INTERNAL & HARGA JUAL TIKET PELANGGAN */}
            {mobileRouteStep === 4 && (
              <div className="space-y-3.5">
                {!calculatedPreview ? (
                  <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-3">
                    <p className="font-semibold">
                      Rute OSRM belum dihitung. Hitung rute terlebih dahulu agar jarak jalan dan estimasi tarif tersedia.
                    </p>
                    <button
                      type="button"
                      onClick={() => setMobileRouteStep(3)}
                      className="h-11 px-4 rounded-xl bg-brand-emerald text-white font-display font-bold text-xs cursor-pointer"
                    >
                      Ke Langkah 3 · Hitung Rute
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-bold text-sm text-slate-900">
                          Simulasi Tarif Taksi Internal
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-[10px] font-bold text-slate-600">
                          <Lock className="w-3 h-3" />
                          <span>Admin</span>
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-700 block">Tarif / km (Rp)</label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={500}
                            value={taxiRateInput}
                            onChange={(e) => setTaxiRateInput(e.target.value)}
                            placeholder="Mis. 5000"
                            className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm num-tabular"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-700 block">Penumpang</label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={50}
                            value={passengerCountInput}
                            onChange={(e) => setPassengerCountInput(e.target.value)}
                            className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm num-tabular"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                          <span className="text-[11px] text-slate-500 block">Total Taksi</span>
                          <strong className="font-display text-sm text-slate-900 num-tabular">
                            {parsedTaxiRate > 0 && taxiEstimate ? formatRupiah(taxiEstimate.totalTaxiFare) : '—'}
                          </strong>
                        </div>
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                          <span className="text-[11px] text-emerald-800 block">Estimasi / Orang</span>
                          <strong className="font-display text-sm text-emerald-900 num-tabular">
                            {parsedTaxiRate > 0 && taxiEstimate ? formatRupiah(taxiEstimate.farePerPassenger) : '—'}
                          </strong>
                        </div>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-white border-2 border-brand-emerald/35 space-y-2">
                      <label className="text-xs font-display font-bold text-slate-900 block">
                        Harga Jual Tiket Travel Pelanggan (Rp / org / arah)
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={5000}
                        value={customerTicketFare}
                        onChange={(e) => setCustomerTicketFare(e.target.value)}
                        placeholder="Contoh: 150000"
                        className="w-full h-12 px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-base font-bold num-tabular focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
                      />
                      <p className="text-[11px] text-slate-500">
                        Hanya harga tiket pelanggan ini yang tampil di website pemesanan.
                      </p>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Sticky Bottom Thumb Action Bar */}
          <div className="bg-white border-t border-slate-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center gap-2.5 shrink-0">
            {mobileRouteStep > 1 ? (
              <button
                type="button"
                onClick={() => setMobileRouteStep((s) => Math.max(1, s - 1) as MobileRouteStep)}
                className="h-12 px-4 rounded-xl border border-slate-300 bg-white text-slate-700 font-display font-bold text-sm inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMobileRouteOpen(false)}
                className="h-12 px-4 rounded-xl border border-slate-300 bg-white text-slate-700 font-display font-bold text-sm cursor-pointer"
              >
                Batal
              </button>
            )}

            {mobileRouteStep < 4 ? (
              mobileRouteStep === 3 && !calculatedPreview ? (
                <button
                  type="button"
                  disabled={calculatingRoute}
                  onClick={() => void handleCalculatePreviewRoute()}
                  className="flex-1 h-12 px-5 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover disabled:bg-slate-200 disabled:text-slate-500 text-white font-display font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                >
                  {calculatingRoute ? <Loader2 className="w-4 h-4 animate-spin" /> : <Route className="w-4 h-4" />}
                  <span>{calculatingRoute ? 'Menghitung Rute...' : 'Hitung Rute (OSRM)'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (mobileRouteStep === 1 && (!provinceId || !cityName.trim())) {
                      showError('Pilih provinsi dan isi nama kota/kabupaten terlebih dahulu.');
                      return;
                    }
                    if (mobileRouteStep === 2) {
                      if (
                        !isPinAlreadyUsed &&
                        draftPinLat !== null &&
                        draftPinLng !== null &&
                        isValidCoordNumber(draftPinLat, draftPinLng)
                      ) {
                        void handleConfirmPinLocation();
                      } else if (!hasConfirmedCoords) {
                        showError('Tentukan titik tujuan pada peta atau isi Latitude & Longitude terlebih dahulu.');
                        return;
                      }
                    }
                    setNotice(null);
                    setMobileRouteStep((s) => Math.min(4, s + 1) as MobileRouteStep);
                  }}
                  className="flex-1 h-12 px-5 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover text-white font-display font-bold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <span>
                    {mobileRouteStep === 1
                      ? 'Lanjut ke Peta'
                      : mobileRouteStep === 2
                      ? 'Lanjut Hitung Rute'
                      : 'Lanjut ke Tarif'}
                  </span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              )
            ) : (
              <button
                type="button"
                disabled={savingRoute || !calculatedPreview}
                onClick={() => void handleSaveRoute()}
                className="flex-1 h-12 px-5 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover disabled:bg-slate-200 disabled:text-slate-500 text-white font-display font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer shadow-xs"
              >
                {savingRoute ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{editingCityId ? 'Simpan Perubahan' : 'Simpan Rute'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Dialog Konfirmasi Hapus (Rute / Jadwal / Provinsi) */}
      <AdminConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Hapus'}
        tone="danger"
        loading={confirmLoading}
        onCancel={() => {
          if (!confirmLoading) setConfirmState(null);
        }}
        onConfirm={async () => {
          if (!confirmState) return;
          setConfirmLoading(true);
          try {
            await confirmState.onConfirm();
            setConfirmState(null);
          } finally {
            setConfirmLoading(false);
          }
        }}
      />
    </div>
  );
};
