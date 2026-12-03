import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Search, Loader2, MapPin, Crosshair, Plus, Minus, LocateFixed } from 'lucide-react';
import { api } from '../lib/api';

function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createPinIcon(label: string, bg: string, border: string, textColor = '#ffffff') {
  return L.divIcon({
    className: 'travel-custom-pin',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:${bg};border:2.5px solid ${border};color:${textColor};font-family:Manrope,sans-serif;font-weight:800;font-size:12px;box-shadow:0 4px 12px rgba(9,48,50,0.32);">${escapeHtml(label)}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -16],
  });
}

function createTouchPinIcon(label: string, bg: string, border: string, textColor = '#ffffff') {
  return L.divIcon({
    className: 'travel-custom-pin',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:9999px;background:${bg};border:3px solid ${border};color:${textColor};font-family:Manrope,sans-serif;font-weight:800;font-size:14px;box-shadow:0 6px 16px rgba(9,48,50,0.38);cursor:grab;">${escapeHtml(label)}</div>`,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
    popupAnchor: [0, -20],
  });
}

export interface TravelMapPoint {
  lat: number;
  lng: number;
  title: string;
  subtitle?: string;
}

interface TravelRouteMapProps {
  origin: TravelMapPoint;
  destination: TravelMapPoint;
  outboundGeometry: Array<[number, number]>;
  returnGeometry?: Array<[number, number]>;
  showReturnRoute?: boolean;
  heightClass?: string;
}

/**
 * Interactive Leaflet + OpenStreetMap Road Route Map
 * Renders 2 direct waypoints (Surabaya Origin -> City/Kabupaten Destination)
 * plus real OSRM driving polyline(s) and auto-fits bounds.
 */
export const TravelRouteMap: React.FC<TravelRouteMapProps> = ({
  origin,
  destination,
  outboundGeometry,
  returnGeometry = [],
  showReturnRoute = false,
  heightClass = 'h-72 sm:h-88',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [origin.lat, origin.lng],
      zoom: 10,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints: L.LatLngExpression[] = [];

    // 1. Outbound Road Polyline
    if (outboundGeometry && outboundGeometry.length >= 2) {
      const outLine = L.polyline(outboundGeometry, {
        color: '#017A83',
        weight: 5,
        opacity: 0.92,
      });
      outLine.addTo(group);
      outboundGeometry.forEach((pt) => boundsPoints.push(pt));
    }

    // 2. Return Road Polyline (when PP selected or previewed)
    if (showReturnRoute && returnGeometry && returnGeometry.length >= 2) {
      const retLine = L.polyline(returnGeometry, {
        color: '#d97706',
        weight: 3.5,
        opacity: 0.85,
        dashArray: '8 8',
      });
      retLine.addTo(group);
      returnGeometry.forEach((pt) => boundsPoints.push(pt));
    }

    // 3. Markers: 1 = Origin Bungurasih, 2 = Lokasi Tujuan Kota/Kabupaten
    const addMarker = (pt: TravelMapPoint, badge: string, bg: string, border: string, textColor = '#fff') => {
      if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) return;
      const m = L.marker([pt.lat, pt.lng], {
        icon: createPinIcon(badge, bg, border, textColor),
      });
      m.bindPopup(
        `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.45;min-width:180px;">
          <strong style="color:#093032;font-family:Manrope,sans-serif;display:block;margin-bottom:2px;">${escapeHtml(pt.title)}</strong>
          ${pt.subtitle ? `<span style="color:#475569;">${escapeHtml(pt.subtitle)}</span>` : ''}
        </div>`
      );
      m.addTo(group);
      boundsPoints.push([pt.lat, pt.lng]);
    };

    addMarker(origin, '1', '#093032', '#94C806', '#ffffff');
    addMarker(destination, '2', '#94C806', '#093032', '#093032');

    if (boundsPoints.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [36, 36] });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 13);
    }

    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    origin.lat,
    origin.lng,
    origin.title,
    origin.subtitle,
    destination.lat,
    destination.lng,
    destination.title,
    destination.subtitle,
    outboundGeometry,
    returnGeometry,
    showReturnRoute,
  ]);

  return (
    <div className="space-y-2.5">
      <div className={`relative w-full ${heightClass} rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 z-0`}>
        <div ref={containerRef} className="w-full h-full" />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-medium text-slate-700 px-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-full bg-brand-primary border border-brand-lime text-white text-[10px] font-bold inline-flex items-center justify-center">
            1
          </span>
          <span>Surabaya – Bungurasih (WARKOP BJS)</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-full bg-brand-lime border border-brand-primary text-brand-primary text-[10px] font-bold inline-flex items-center justify-center">
            2
          </span>
          <span>Tujuan Kota / Kabupaten</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-5 h-1 rounded-full bg-brand-teal inline-block" />
          <span>Jalur Pergi</span>
        </span>
        {showReturnRoute && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-5 h-0.5 border-t-2 border-dashed border-amber-600 inline-block" />
            <span>Jalur Pulang (PP)</span>
          </span>
        )}
      </div>
    </div>
  );
};

interface TravelCoordinatePickerProps {
  adminPin: string;
  lat: number | null;
  lng: number | null;
  defaultCenter?: [number, number];
  placeholder?: string;
  onChange: (coords: { lat: number; lng: number; address?: string }) => void;
}

/**
 * Interactive OpenStreetMap Coordinate Picker for Admin City/Kabupaten Forms
 * Allows searching real destination locations via server-side OSM Nominatim or clicking/dragging the map pin.
 */
export const TravelCoordinatePicker: React.FC<TravelCoordinatePickerProps> = ({
  adminPin,
  lat,
  lng,
  defaultCenter = [-7.55, 112.23],
  placeholder = 'Cari lokasi tujuan Kota/Kabupaten di OpenStreetMap...',
  onChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<Array<{ displayName: string; lat: number; lng: number }>>([]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialLat = Number.isFinite(Number(lat)) && Number(lat) !== 0 ? Number(lat) : defaultCenter[0];
    const initialLng = Number.isFinite(Number(lng)) && Number(lng) !== 0 ? Number(lng) : defaultCenter[1];

    const map = L.map(containerRef.current, {
      center: [initialLat, initialLng],
      zoom: Number.isFinite(Number(lat)) && Number(lat) !== 0 ? 15 : 8,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const clickedLat = Math.round(e.latlng.lat * 1_000_000) / 1_000_000;
      const clickedLng = Math.round(e.latlng.lng * 1_000_000) / 1_000_000;
      onChange({ lat: clickedLat, lng: clickedLng });
    });

    mapRef.current = map;

    const timer = window.setTimeout(() => map.invalidateSize(), 200);
    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
      return;
    }

    if (!markerRef.current) {
      const m = L.marker([lat, lng], {
        draggable: true,
        icon: createPinIcon('P', '#017A83', '#94C806', '#ffffff'),
      }).addTo(map);
      m.on('dragend', () => {
        const pos = m.getLatLng();
        onChange({
          lat: Math.round(pos.lat * 1_000_000) / 1_000_000,
          lng: Math.round(pos.lng * 1_000_000) / 1_000_000,
        });
      });
      markerRef.current = m;
    } else {
      markerRef.current.setLatLng([lat, lng]);
    }
    map.setView([lat, lng], Math.max(map.getZoom(), 14));
  }, [lat, lng]);

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setSearchError('Masukkan minimal 3 karakter nama kantor atau wilayah.');
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const items = await api.geocodeAdminTravelLocation(adminPin, trimmed);
      setResults(items);
      if (items.length === 0) {
        setSearchError('Lokasi tidak ditemukan. Coba kata kunci lebih spesifik atau klik langsung pada peta.');
      }
    } catch (err: any) {
      setSearchError(err?.message || 'Gagal mencari lokasi.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSearch();
              }
            }}
            placeholder={placeholder}
            className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-emerald/20 focus:border-brand-emerald"
          />
        </div>
        <button
          type="button"
          onClick={() => void handleSearch()}
          disabled={searching}
          className="h-10 px-4 rounded-xl bg-brand-emerald hover:bg-brand-emerald-hover disabled:bg-slate-200 disabled:text-slate-500 text-white font-display font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
        >
          {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Crosshair className="w-3.5 h-3.5" />}
          <span>Cari Lokasi</span>
        </button>
      </div>

      {searchError && (
        <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
          {searchError}
        </p>
      )}

      {results.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 max-h-40 overflow-y-auto shadow-xs">
          {results.map((item, idx) => (
            <button
              key={`${item.lat}-${item.lng}-${idx}`}
              type="button"
              onClick={() => {
                onChange({
                  lat: Math.round(item.lat * 1_000_000) / 1_000_000,
                  lng: Math.round(item.lng * 1_000_000) / 1_000_000,
                  address: item.displayName,
                });
                setResults([]);
              }}
              className="w-full text-left px-3 py-2.5 hover:bg-emerald-50/70 transition-colors flex items-start gap-2 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-brand-emerald shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 line-clamp-2">{item.displayName}</p>
                <span className="text-[11px] font-mono text-slate-600 num-tabular">
                  {item.lat.toFixed(6)}, {item.lng.toFixed(6)}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="relative w-full h-52 rounded-xl overflow-hidden border border-slate-300 bg-slate-100 z-0">
        <div ref={containerRef} className="w-full h-full" />
      </div>
      <p className="text-xs text-slate-600">
        Klik langsung pada peta atau seret pin untuk menentukan koordinat akurat lokasi tujuan Kota/Kabupaten.
      </p>
    </div>
  );
};

interface TravelDestinationMapPickerProps {
  origin: TravelMapPoint;
  pinLat: number | null;
  pinLng: number | null;
  pinTitle?: string;
  outboundGeometry?: Array<[number, number]>;
  returnGeometry?: Array<[number, number]>;
  showReturnRoute?: boolean;
  focusTrigger?: number;
  heightClass?: string;
  onPinChange: (coords: { lat: number; lng: number }) => void;
}

/**
 * Unified Interactive OpenStreetMap Pin Picker + OSRM Route Viewer for Admin Travel Routes.
 * - Shows fixed origin pin (1: Surabaya - Bungurasih WARKOP BJS)
 * - Click anywhere on map to drop/move destination pin (2)
 * - Drag pin (2) to fine-tune exact position (e.g. Kantor Wali Kota / Kantor Bupati)
 * - Displays OSRM outbound & return polylines once route is calculated
 */
export const TravelDestinationMapPicker: React.FC<TravelDestinationMapPickerProps> = ({
  origin,
  pinLat,
  pinLng,
  pinTitle = 'Titik Tujuan',
  outboundGeometry = [],
  returnGeometry = [],
  showReturnRoute = false,
  focusTrigger = 0,
  heightClass = 'h-80 sm:h-96',
  onPinChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const originMarkerRef = useRef<L.Marker | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const onPinChangeRef = useRef(onPinChange);
  onPinChangeRef.current = onPinChange;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [-7.55, 111.75],
      zoom: 8,
      zoomControl: false,
      scrollWheelZoom: true,
      touchZoom: true,
      dragging: true,
      tapTolerance: 22,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const routeGroup = L.layerGroup().addTo(map);
    routeLayerRef.current = routeGroup;

    map.on('click', (e: L.LeafletMouseEvent) => {
      const clickedLat = Math.round(e.latlng.lat * 1_000_000) / 1_000_000;
      const clickedLng = Math.round(e.latlng.lng * 1_000_000) / 1_000_000;
      onPinChangeRef.current({ lat: clickedLat, lng: clickedLng });
    });

    mapRef.current = map;

    const timer = window.setTimeout(() => map.invalidateSize(), 200);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      ro.observe(containerRef.current);
    }

    return () => {
      window.clearTimeout(timer);
      if (ro) ro.disconnect();
      map.remove();
      mapRef.current = null;
      originMarkerRef.current = null;
      destMarkerRef.current = null;
      routeLayerRef.current = null;
    };
  }, []);

  // Render fixed Origin Marker (Pin 1)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !Number.isFinite(origin.lat) || !Number.isFinite(origin.lng)) return;

    if (!originMarkerRef.current) {
      const m = L.marker([origin.lat, origin.lng], {
        icon: createPinIcon('1', '#093032', '#94C806', '#ffffff'),
      }).addTo(map);
      m.bindPopup(
        `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.45;min-width:180px;">
          <strong style="color:#093032;font-family:Manrope,sans-serif;display:block;margin-bottom:2px;">${escapeHtml(origin.title)}</strong>
          ${origin.subtitle ? `<span style="color:#475569;">${escapeHtml(origin.subtitle)}</span>` : ''}
        </div>`
      );
      originMarkerRef.current = m;
    } else {
      originMarkerRef.current.setLatLng([origin.lat, origin.lng]);
    }
  }, [origin.lat, origin.lng, origin.title, origin.subtitle]);

  // Render / move draggable Destination Marker (Pin 2) without jerking camera on click/drag
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const hasValidPin =
      pinLat !== null &&
      pinLng !== null &&
      Number.isFinite(pinLat) &&
      Number.isFinite(pinLng) &&
      !(pinLat === 0 && pinLng === 0);

    if (!hasValidPin) {
      if (destMarkerRef.current) {
        destMarkerRef.current.remove();
        destMarkerRef.current = null;
      }
      return;
    }

    if (!destMarkerRef.current) {
      const m = L.marker([pinLat, pinLng], {
        draggable: true,
        autoPan: true,
        icon: createTouchPinIcon('2', '#94C806', '#093032', '#093032'),
      }).addTo(map);

      m.on('dragend', () => {
        const pos = m.getLatLng();
        onPinChangeRef.current({
          lat: Math.round(pos.lat * 1_000_000) / 1_000_000,
          lng: Math.round(pos.lng * 1_000_000) / 1_000_000,
        });
      });

      destMarkerRef.current = m;
    } else {
      destMarkerRef.current.setLatLng([pinLat, pinLng]);
    }

    destMarkerRef.current.bindPopup(
      `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.45;min-width:160px;">
        <strong style="color:#093032;font-family:Manrope,sans-serif;display:block;margin-bottom:2px;">${escapeHtml(pinTitle)}</strong>
        <span style="color:#475569;font-family:monospace;">${pinLat.toFixed(6)}, ${pinLng.toFixed(6)}</span>
      </div>`
    );
  }, [pinLat, pinLng, pinTitle]);

  // Explicitly center map on pin only when requested (e.g. Edit Rute or manual coordinate edit)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || focusTrigger === 0) return;
    if (pinLat !== null && pinLng !== null && Number.isFinite(pinLat) && Number.isFinite(pinLng)) {
      map.setView([pinLat, pinLng], Math.max(map.getZoom(), 14), { animate: true });
    }
  }, [focusTrigger]);

  // Render OSRM driving route polylines when calculated
  useEffect(() => {
    const map = mapRef.current;
    const group = routeLayerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints: L.LatLngExpression[] = [];

    if (outboundGeometry && outboundGeometry.length >= 2) {
      L.polyline(outboundGeometry, {
        color: '#017A83',
        weight: 5,
        opacity: 0.92,
      }).addTo(group);
      outboundGeometry.forEach((pt) => boundsPoints.push(pt));
    }

    if (showReturnRoute && returnGeometry && returnGeometry.length >= 2) {
      L.polyline(returnGeometry, {
        color: '#d97706',
        weight: 3.5,
        opacity: 0.85,
        dashArray: '8 8',
      }).addTo(group);
      returnGeometry.forEach((pt) => boundsPoints.push(pt));
    }

    if (boundsPoints.length >= 2) {
      boundsPoints.push([origin.lat, origin.lng]);
      if (pinLat !== null && pinLng !== null && Number.isFinite(pinLat) && Number.isFinite(pinLng)) {
        boundsPoints.push([pinLat, pinLng]);
      }
      const bounds = L.latLngBounds(boundsPoints);
      map.fitBounds(bounds, { padding: [36, 36] });
      const timer = window.setTimeout(() => {
        map.invalidateSize({ animate: false });
        map.fitBounds(bounds, { padding: [36, 36] });
      }, 220);
      return () => window.clearTimeout(timer);
    }
  }, [outboundGeometry, returnGeometry, showReturnRoute]);

  const handleZoomIn = () => {
    mapRef.current?.zoomIn();
  };

  const handleZoomOut = () => {
    mapRef.current?.zoomOut();
  };

  const handleFocusSmart = () => {
    const map = mapRef.current;
    if (!map) return;
    if (outboundGeometry && outboundGeometry.length >= 2) {
      const pts: L.LatLngExpression[] = [...outboundGeometry, [origin.lat, origin.lng]];
      if (pinLat !== null && pinLng !== null && Number.isFinite(pinLat) && Number.isFinite(pinLng)) {
        pts.push([pinLat, pinLng]);
      }
      map.fitBounds(L.latLngBounds(pts), { padding: [36, 36] });
      return;
    }
    if (pinLat !== null && pinLng !== null && Number.isFinite(pinLat) && Number.isFinite(pinLng)) {
      map.setView([pinLat, pinLng], Math.max(map.getZoom(), 15), { animate: true });
      return;
    }
    map.setView([origin.lat, origin.lng], 12, { animate: true });
  };

  const hasRouteLine = outboundGeometry && outboundGeometry.length >= 2;

  return (
    <div className="space-y-2">
      <div
        className={`relative w-full ${heightClass} rounded-xl overflow-hidden border border-slate-300 bg-slate-100 z-0 touch-none`}
      >
        <div ref={containerRef} className="w-full h-full cursor-crosshair" />

        {/* Ergonomic One-Handed Floating Map Controls */}
        <div className="absolute right-2.5 bottom-3 z-[400] flex flex-col gap-1.5">
          <button
            type="button"
            onClick={handleFocusSmart}
            aria-label="Fokus ke pin tujuan atau rute"
            title="Fokus ke pin / rute"
            className="w-10 h-10 rounded-xl bg-white/95 text-slate-800 border border-slate-300 shadow-md flex items-center justify-center hover:bg-slate-50 active:bg-slate-100 cursor-pointer"
          >
            <LocateFixed className="w-4 h-4 text-emerald-700" />
          </button>
          <div className="flex flex-col rounded-xl overflow-hidden border border-slate-300 bg-white/95 shadow-md divide-y divide-slate-200">
            <button
              type="button"
              onClick={handleZoomIn}
              aria-label="Perbesar peta"
              title="Perbesar peta"
              className="w-10 h-10 text-slate-800 flex items-center justify-center hover:bg-slate-50 active:bg-slate-100 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleZoomOut}
              aria-label="Perkecil peta"
              title="Perkecil peta"
              className="w-10 h-10 text-slate-800 flex items-center justify-center hover:bg-slate-50 active:bg-slate-100 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs font-medium text-slate-600 px-0.5">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-full bg-brand-primary border border-brand-lime text-white text-[10px] font-bold inline-flex items-center justify-center">
            1
          </span>
          <span>Bungurasih</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-4 rounded-full bg-brand-lime border border-brand-primary text-brand-primary text-[10px] font-bold inline-flex items-center justify-center">
            2
          </span>
          <span>Pin Tujuan (ketuk / seret)</span>
        </span>
        {hasRouteLine && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-1 rounded-full bg-brand-teal inline-block" />
            <span>Rute Pergi</span>
          </span>
        )}
        {hasRouteLine && showReturnRoute && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 border-t-2 border-dashed border-amber-600 inline-block" />
            <span>Rute Pulang (PP)</span>
          </span>
        )}
      </div>
    </div>
  );
};

