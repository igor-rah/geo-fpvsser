import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Loader2,
  MapPin,
  MoveHorizontal,
  Satellite,
  Settings,
  X,
} from 'lucide-react';
import { fetchGroundRecon, GroundReconResponse } from '../services/api';
import { useGameStore } from '../store/gameStore';

interface StreetViewModalProps {
  lat: number;
  lng: number;
  heading: number;
  onHeadingChange: (heading: number) => void;
  onClose: () => void;
  useGoogleMaps: boolean;
}

export const StreetViewModal: React.FC<StreetViewModalProps> = ({
  lat,
  lng,
  heading,
  onHeadingChange,
  onClose,
  useGoogleMaps,
}) => {
  const { setSettingsOpen } = useGameStore();
  const containerRef = useRef<HTMLDivElement>(null);

  const [svStatus, setSvStatus] = useState<'loading' | 'ready' | 'no_coverage'>('loading');
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  const [recon, setRecon] = useState<GroundReconResponse | null>(null);
  const [reconLoading, setReconLoading] = useState(false);
  const [demoTab, setDemoTab] = useState<'satellite' | 'photos'>('satellite');
  const [photoIndex, setPhotoIndex] = useState(0);

  const [dragging, setDragging] = useState(false);
  const dragStartX = useRef(0);
  const dragStartHeading = useRef(heading);

  // Reset image load state when coordinates change
  useEffect(() => {
    setImgLoaded(false);
    setImgError(false);
    setPhotoIndex(0);
    setDemoTab('satellite');
  }, [lat, lng]);

  // Fetch ground recon (street name, landmarks, Wikimedia geotagged photos) in Demo mode
  useEffect(() => {
    if (useGoogleMaps) return;
    let cancelled = false;
    setReconLoading(true);
    fetchGroundRecon(lat, lng)
      .then((data) => {
        if (!cancelled) {
          setRecon(data);
          if (data.photos.length > 0) {
            setDemoTab('photos');
          }
        }
      })
      .catch(() => {
        if (!cancelled) setRecon(null);
      })
      .finally(() => {
        if (!cancelled) setReconLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lat, lng, useGoogleMaps]);

  // Initialize Google Street View when Google Maps API key is active
  useEffect(() => {
    if (!useGoogleMaps) {
      setSvStatus('ready');
      return;
    }

    const g = (window as unknown as { google?: any }).google;
    if (!g?.maps || !containerRef.current) {
      setSvStatus('no_coverage');
      return;
    }

    setSvStatus('loading');
    const svService = new g.maps.StreetViewService();
    svService.getPanorama(
      { location: { lat, lng }, radius: 500, source: g.maps.StreetViewSource.OUTDOOR },
      (data: any, status: string) => {
        if (status === 'OK' && data?.location?.latLng && containerRef.current) {
          setSvStatus('ready');
          const panorama = new g.maps.StreetViewPanorama(containerRef.current, {
            position: data.location.latLng,
            pov: { heading, pitch: 0 },
            addressControl: false,
            linksControl: true,
            panControl: true,
            enableCloseButton: false,
            fullscreenControl: false,
          });
          panorama.addListener('pov_changed', () => {
            const pov = panorama.getPov();
            if (typeof pov?.heading === 'number') {
              onHeadingChange(((pov.heading % 360) + 360) % 360);
            }
          });
        } else {
          setSvStatus('no_coverage');
        }
      }
    );
  }, [lat, lng, useGoogleMaps]);

  const handleDemoMouseDown = (e: React.MouseEvent) => {
    setDragging(true);
    dragStartX.current = e.clientX;
    dragStartHeading.current = heading;
  };

  const handleDemoMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return;
    const deltaX = e.clientX - dragStartX.current;
    const nextHeading = (((dragStartHeading.current - deltaX * 0.45) % 360) + 360) % 360;
    onHeadingChange(Math.round(nextHeading));
  };

  const handleDemoMouseUp = () => setDragging(false);

  const compassDir = (deg: number) => {
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    return dirs[Math.round(deg / 45) % 8];
  };

  const satUrl = `/api/osm/satellite-tile?lat=${lat}&lng=${lng}&span=360&size=512`;
  const photos = recon?.photos || [];

  return (
    <div className="absolute bottom-20 right-4 z-[900] w-[360px] sm:w-[460px] h-[330px] bg-[#101417] border border-[#394652] rounded-[2px] shadow-2xl overflow-hidden flex flex-col">
      {/* Header */}
      <div className="px-3 py-2 bg-[#161b1f] border-b border-[#242c33] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-[11px] text-[#4ca674]">
          <Eye className="w-3.5 h-3.5" />
          <span>{useGoogleMaps ? 'GOOGLE STREET VIEW' : 'НАЗЕМНАЯ РАЗВЕДКА / ПАНОРАМА'}</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 px-2 py-0.5 rounded-[2px] bg-[#090b0c] border border-[#242c33] font-mono text-[10px] text-[#d49a2a] tabular-nums">
            <Compass className="w-3 h-3" />
            <span>
              {Math.round(heading)}° {compassDir(heading)}
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-[2px] hover:bg-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]"
            title="Закрыть панораму [Esc]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Mode Switcher Tabs (Demo Mode) */}
      {!useGoogleMaps && (
        <div className="px-2.5 py-1.5 bg-[#090b0c] border-b border-[#242c33] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setDemoTab('photos')}
              className={`px-2 py-1 rounded-[2px] border font-mono text-[10px] flex items-center gap-1 transition-colors tabular-nums ${
                demoTab === 'photos'
                  ? 'bg-[#122019] border-[#4ca674] text-[#4ca674] font-semibold'
                  : 'bg-[#101417] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
              }`}
            >
              <Camera className="w-3 h-3" />
              <span>Фото с земли ({photos.length})</span>
            </button>
            <button
              onClick={() => setDemoTab('satellite')}
              className={`px-2 py-1 rounded-[2px] border font-mono text-[10px] flex items-center gap-1 transition-colors ${
                demoTab === 'satellite'
                  ? 'bg-[#122019] border-[#4ca674] text-[#4ca674] font-semibold'
                  : 'bg-[#101417] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
              }`}
            >
              <Satellite className="w-3 h-3" />
              <span>Спутник 360°</span>
            </button>
          </div>
          <button
            onClick={() => setSettingsOpen(true)}
            className="px-2 py-1 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] font-mono text-[10px] text-[#7f8d99] hover:text-[#dce3e8] flex items-center gap-1"
            title="Добавить Google Maps API Key для Google Street View"
          >
            <Settings className="w-3 h-3 text-[#d49a2a]" />
            <span>Google SV</span>
          </button>
        </div>
      )}

      {/* Main Viewport */}
      <div className="relative flex-1 bg-slate-950 overflow-hidden">
        {useGoogleMaps ? (
          <>
            <div ref={containerRef} className="w-full h-full" />
            {svStatus === 'loading' && (
              <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center gap-2 font-mono text-xs text-cyan-300">
                <Loader2 className="w-6 h-6 animate-spin" />
                <span>Поиск панорамы Street View...</span>
              </div>
            )}
            {svStatus === 'no_coverage' && (
              <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center p-4 text-center space-y-2">
                <div className="font-mono text-xs text-amber-400">
                  НЕТ ПОКРЫТИЯ STREET VIEW В РАДИУСЕ 500 М
                </div>
                <p className="text-[11px] text-slate-400">
                  Включите слой покрытия панорам (SV-СЛОЙ) и выберите ближайшую автодорогу.
                </p>
              </div>
            )}
          </>
        ) : demoTab === 'photos' ? (
          <div className="relative w-full h-full bg-slate-900 flex items-center justify-center">
            {reconLoading ? (
              <div className="flex flex-col items-center gap-2 font-mono text-xs text-cyan-300">
                <Loader2 className="w-6 h-6 animate-spin" />
                <span>Поиск геопривязанных фото (Wikimedia)...</span>
              </div>
            ) : photos.length > 0 ? (
              <>
                <img
                  src={photos[photoIndex]?.url}
                  alt={photos[photoIndex]?.title}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-3 py-2">
                  <div className="font-mono text-[11px] text-white truncate">
                    {photos[photoIndex]?.title}
                  </div>
                </div>
                {photos.length > 1 && (
                  <>
                    <button
                      onClick={() =>
                        setPhotoIndex((i) => (i - 1 + photos.length) % photos.length)
                      }
                      className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/70 hover:bg-black text-white"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setPhotoIndex((i) => (i + 1) % photos.length)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-black/70 hover:bg-black text-white"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <div className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/75 font-mono text-[10px] text-slate-200">
                      {photoIndex + 1} / {photos.length}
                    </div>
                  </>
                )}
              </>
            ) : (
              <div className="p-5 text-center space-y-2">
                <div className="font-mono text-xs text-amber-400">
                  В радиусе 2 км нет открытых наземных фото
                </div>
                <p className="text-[11px] text-slate-400">
                  Переключитесь на вкладку «Спутник 360°» или добавьте Google Maps API Key для
                  полного Street View.
                </p>
                <button
                  onClick={() => setDemoTab('satellite')}
                  className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 font-mono text-[11px] text-white"
                >
                  Открыть Спутник 360°
                </button>
              </div>
            )}
          </div>
        ) : (
          <div
            onMouseDown={handleDemoMouseDown}
            onMouseMove={handleDemoMouseMove}
            onMouseUp={handleDemoMouseUp}
            onMouseLeave={handleDemoMouseUp}
            className={`relative w-full h-full overflow-hidden select-none bg-slate-900 ${
              dragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            {!imgLoaded && !imgError && (
              <div className="absolute inset-0 z-10 bg-slate-950/90 flex flex-col items-center justify-center gap-2 font-mono text-xs text-cyan-300">
                <Loader2 className="w-6 h-6 animate-spin" />
                <span>Загрузка спутникового обзора 360°...</span>
              </div>
            )}

            {imgError ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center font-mono text-xs text-amber-400">
                Не удалось загрузить спутниковый тайл для этой точки.
              </div>
            ) : (
              <img
                src={satUrl}
                alt="Окрестности точки панорамы"
                draggable={false}
                onLoad={() => setImgLoaded(true)}
                onError={() => setImgError(true)}
                className="w-full h-full object-cover transition-transform duration-75"
                style={{
                  transform: `scale(1.35) rotate(${-heading}deg)`,
                  filter: 'contrast(1.12) saturate(0.92)',
                }}
              />
            )}

            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/45 pointer-events-none" />
            <div className="absolute inset-0 scanlines opacity-25" />

            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-14 h-14 rounded-full border border-cyan-400/60 flex items-center justify-center">
                <div className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
              </div>
            </div>

            <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
              <span className="px-2 py-0.5 rounded-[2px] bg-[#090b0c]/85 border border-[#242c33] font-mono text-[10px] text-[#dce3e8] tabular-nums">
                {lat.toFixed(4)}°N, {lng.toFixed(4)}°E
              </span>
              <span className="px-2 py-0.5 rounded-[2px] bg-[#090b0c]/85 border border-[#242c33] font-mono text-[10px] text-[#4ca674] flex items-center gap-1">
                <MoveHorizontal className="w-3 h-3" />
                <span>Тяните для поворота</span>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Ground OSINT Metadata Bar */}
      {!useGoogleMaps && (
        <div className="px-3 py-1.5 bg-[#161b1f] border-t border-[#242c33] flex items-center justify-between gap-2 font-mono text-[10px] text-[#7f8d99] tabular-nums">
          <div className="flex items-center gap-1.5 truncate">
            <MapPin className="w-3 h-3 text-[#4ca674] shrink-0" />
            <span className="truncate">
              {recon
                ? `${recon.geocoded.road ? `${recon.geocoded.road}, ` : ''}${recon.geocoded.city}, ${recon.geocoded.country} (${recon.geocoded.objectType})`
                : reconLoading
                  ? 'Определение ориентиров...'
                  : `${lat.toFixed(4)}°, ${lng.toFixed(4)}°`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
