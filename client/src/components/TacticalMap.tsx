import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Compass,
  Eye,
  Layers,
  Loader2,
  Radio,
  Rocket,
  Ruler,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  executeStrike,
  launchReconSortie,
  requestSigintPing,
  spendStreetViewIsr,
} from '../services/api';
import { soundEngine } from '../services/sound';
import { MapTool, useGameStore } from '../store/gameStore';
import { ISR_COSTS, ReconSortieResult } from '../types/game';
import { formatCoords } from '../utils/coordinates';
import { StreetViewModal } from './StreetViewModal';
import {
  buildApproachArrowHtml,
  buildBdaCraterMarkerHtml,
  buildHostileTargetMarkerHtml,
  buildRadarThreatMarkerHtml,
  buildReconConeHtml,
  buildReconUavLiveHtml,
  buildSigintStationMarkerHtml,
  buildTargetLockMarkerHtml,
  buildUavStartMarkerHtml,
  buildWaypointMarkerHtml,
  ReconUavIcon,
  SigintStationIcon,
  StrikePointIcon,
  WaypointIcon,
} from './TacticalIcons';

type MapLayer = 'satellite' | 'hybrid' | 'terrain';

const HOLD_DURATION_MS = 1200;

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function offsetLatLng(
  lat: number,
  lng: number,
  distanceMeters: number,
  bearingDeg: number
): [number, number] {
  const rad = (bearingDeg * Math.PI) / 180;
  const dNorth = distanceMeters * Math.cos(rad);
  const dEast = distanceMeters * Math.sin(rad);
  const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  return [lat + dNorth / 111320, lng + dEast / (111320 * cosLat)];
}

function bearingDegBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const dL = toRad(lng2 - lng1);
  const y = Math.sin(dL) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dL);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function formatDistance(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(2)} км`;
  return `${Math.round(m)} м`;
}

function buildConePolygon(
  originLat: number,
  originLng: number,
  bearingDeg: number,
  spreadDeg: number,
  rangeMeters: number
): Array<[number, number]> {
  const pts: Array<[number, number]> = [[originLat, originLng]];
  const half = spreadDeg / 2;
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const az = bearingDeg - half + (spreadDeg * i) / steps;
    pts.push(offsetLatLng(originLat, originLng, rangeMeters, az));
  }
  return pts;
}

function buildCorridorPolygon(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number,
  halfWidthMeters = 1500
): Array<[number, number]> {
  const brg = bearingDegBetween(startLat, startLng, endLat, endLng);
  const left = (brg - 90 + 360) % 360;
  const right = (brg + 90) % 360;
  return [
    offsetLatLng(startLat, startLng, halfWidthMeters, left),
    offsetLatLng(endLat, endLng, halfWidthMeters, left),
    offsetLatLng(endLat, endLng, halfWidthMeters, right),
    offsetLatLng(startLat, startLng, halfWidthMeters, right),
  ];
}

let googleScriptPromise: Promise<boolean> | null = null;
function loadGoogleMapsScript(apiKey: string): Promise<boolean> {
  if ((window as unknown as { google?: { maps?: unknown } }).google?.maps) {
    return Promise.resolve(true);
  }
  if (googleScriptPromise) return googleScriptPromise;
  googleScriptPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return googleScriptPromise;
}

interface ActiveUavFlight {
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  progress: number;
  bearingDeg: number;
  sortie: ReconSortieResult;
}

export const TacticalMap: React.FC = () => {
  const {
    mission,
    timeRemaining,
    isrBudget,
    ammo,
    reconSorties,
    sigintPings,
    radioReports,
    strikeHistory,
    selectedWeapon,
    approachAzimuthDeg,
    flightProfile,
    targetLock,
    pins,
    activeMapTool,
    sigintTriggerSeq,
    coordFormat,
    googleMapsApiKey,
    setIsrBudget,
    addReconSortie,
    addSigintPing,
    setSelectedWeapon,
    setApproachAzimuthDeg,
    setFlightProfile,
    setTargetLock,
    addPin,
    removePin,
    clearPins,
    setActiveMapTool,
    cycleCoordFormat,
    startStrikePhase,
    setErrorMessage,
  } = useGameStore();

  const [layer, setLayer] = useState<MapLayer>('hybrid');
  const [showCoverage, setShowCoverage] = useState(false);
  const [rulerPoints, setRulerPoints] = useState<Array<{ lat: number; lng: number }>>([]);
  const [reconDraftStart, setReconDraftStart] = useState<{ lat: number; lng: number } | null>(null);
  const [activeFlight, setActiveFlight] = useState<ActiveUavFlight | null>(null);
  const [sigintLoading, setSigintLoading] = useState(false);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [svPoint, setSvPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [svHeading, setSvHeading] = useState(0);
  const [launching, setLaunching] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);

  // Safety Interlock state
  const [armed, setArmed] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef(false);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const leafletMapRef = useRef<L.Map | null>(null);
  const tileLayersRef = useRef<{
    base?: L.TileLayer;
    labels?: L.TileLayer;
    coverage?: L.TileLayer;
  }>({});
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);

  // Google Maps refs
  const gmapRef = useRef<any>(null);
  const gCoverageRef = useRef<any>(null);
  const gOverlaysRef = useRef<any[]>([]);

  const toolRef = useRef<MapTool>(activeMapTool);
  toolRef.current = activeMapTool;
  const reconDraftRef = useRef(reconDraftStart);
  reconDraftRef.current = reconDraftStart;
  const activeFlightRef = useRef(activeFlight);
  activeFlightRef.current = activeFlight;
  const lastSigintSeqRef = useRef(sigintTriggerSeq);

  const activeWeaponSpec =
    mission?.weapons.find((w) => w.id === selectedWeapon) || mission?.weapons[0];

  // Reset draft states when tool changes
  useEffect(() => {
    if (activeMapTool !== 'recon') setReconDraftStart(null);
    if (activeMapTool !== 'ruler') setRulerPoints([]);
  }, [activeMapTool]);

  // Close StreetView modal on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && svPoint) {
        setSvPoint(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [svPoint]);

  // Reset safety interlock when target lock is cleared or ammo depleted or weapon changes
  useEffect(() => {
    if (!targetLock || (ammo[selectedWeapon] ?? 0) <= 0) {
      setArmed(false);
      cancelLaunchHold();
    }
  }, [targetLock, selectedWeapon, ammo]);

  // Cleanup hold tone on unmount
  useEffect(() => {
    return () => {
      if (holdRafRef.current) cancelAnimationFrame(holdRafRef.current);
      soundEngine.stopLaunchHoldTone();
    };
  }, []);

  // Try loading Google Maps SDK if key is provided
  useEffect(() => {
    if (!googleMapsApiKey) {
      setGoogleReady(false);
      return;
    }
    let cancelled = false;
    loadGoogleMapsScript(googleMapsApiKey).then((ok) => {
      if (!cancelled) setGoogleReady(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [googleMapsApiKey]);

  const startReconFlight = async (
    start: { lat: number; lng: number },
    end: { lat: number; lng: number }
  ) => {
    if (!mission) return;
    const dist = haversineMeters(start.lat, start.lng, end.lat, end.lng);
    if (dist < 50) {
      setErrorMessage('Выберите вторую точку маршрута БПЛА на расстоянии не менее 50 м.');
      return;
    }
    if (dist > 12000) {
      setErrorMessage(
        `Длина коридора ${(dist / 1000).toFixed(1)} км превышает максимум 12 км. Поставьте точки ближе.`
      );
      setReconDraftStart(null);
      return;
    }
    if (isrBudget < ISR_COSTS.reconSortie) {
      setErrorMessage(`Недостаточно очков разведки (требуется ${ISR_COSTS.reconSortie} ISR).`);
      setReconDraftStart(null);
      return;
    }

    setReconDraftStart(null);
    setErrorMessage(null);

    try {
      const { sortie, isrBudget: nextBudget } = await launchReconSortie(mission.missionId, {
        startLat: start.lat,
        startLng: start.lng,
        endLat: end.lat,
        endLng: end.lng,
      });
      setIsrBudget(nextBudget);
      soundEngine.playTargetLock();

      const bearingDeg = bearingDegBetween(start.lat, start.lng, end.lat, end.lng);
      const durationMs = sortie.status === 'JAMMED_OR_LOST' ? 4600 : 6500;
      const startTime = performance.now();

      const step = (now: number) => {
        const rawP = Math.min(1, (now - startTime) / durationMs);
        const visualP = sortie.status === 'JAMMED_OR_LOST' ? rawP * 0.68 : rawP;
        setActiveFlight({
          startLat: start.lat,
          startLng: start.lng,
          endLat: end.lat,
          endLng: end.lng,
          progress: visualP,
          bearingDeg,
          sortie,
        });
        if (rawP < 1) {
          requestAnimationFrame(step);
        } else {
          setActiveFlight(null);
          addReconSortie(sortie, nextBudget);
          setActiveMapTool('target');
        }
      };
      requestAnimationFrame(step);
    } catch (err) {
      setErrorMessage(`Ошибка вылета БПЛА: ${(err as Error).message}`);
    }
  };

  const handleMapClick = (lat: number, lng: number) => {
    const activeTool = toolRef.current;
    if (activeTool === 'target') {
      setTargetLock({ lat, lng });
    } else if (activeTool === 'pin') {
      addPin(lat, lng);
    } else if (activeTool === 'ruler') {
      soundEngine.playClick();
      setRulerPoints((prev) => (prev.length >= 2 ? [{ lat, lng }] : [...prev, { lat, lng }]));
    } else if (activeTool === 'recon') {
      if (activeFlightRef.current) {
        setErrorMessage('Дождитесь завершения текущего пролёта БПЛА-разведчика.');
        return;
      }
      const start = reconDraftRef.current;
      if (!start) {
        soundEngine.playClick();
        setReconDraftStart({ lat, lng });
      } else {
        void startReconFlight(start, { lat, lng });
      }
    } else if (activeTool === 'streetview') {
      const m = useGameStore.getState().mission;
      if (!m) return;
      if (useGameStore.getState().isrBudget < ISR_COSTS.streetView) {
        setErrorMessage(`Недостаточно очков разведки (требуется ${ISR_COSTS.streetView} ISR).`);
        return;
      }
      spendStreetViewIsr(m.missionId)
        .then(({ isrBudget: nextBudget }) => {
          setIsrBudget(nextBudget);
          soundEngine.playClick();
          setSvPoint({ lat, lng });
        })
        .catch((err) => {
          setErrorMessage((err as Error).message);
        });
    }
  };

  const handleSigintPing = useCallback(async () => {
    if (!mission || sigintLoading) return;
    if (isrBudget < ISR_COSTS.sigint) {
      setErrorMessage(`Недостаточно очков разведки (требуется ${ISR_COSTS.sigint} ISR).`);
      return;
    }
    setSigintLoading(true);
    setErrorMessage(null);
    try {
      const { ping, isrBudget: nextBudget } = await requestSigintPing(mission.missionId);
      addSigintPing(ping, nextBudget);
    } catch (err) {
      setErrorMessage(`Ошибка SIGINT-пеленгации: ${(err as Error).message}`);
    } finally {
      setSigintLoading(false);
    }
  }, [mission, sigintLoading, isrBudget, addSigintPing, setErrorMessage]);

  // Listen to hotkey [3] SIGINT trigger
  useEffect(() => {
    if (sigintTriggerSeq !== lastSigintSeqRef.current) {
      lastSigintSeqRef.current = sigintTriggerSeq;
      void handleSigintPing();
    }
  }, [sigintTriggerSeq, handleSigintPing]);

  // Initialize Leaflet Map (when not using Google Maps)
  useEffect(() => {
    if (googleReady || !mapContainerRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [38, 30],
      zoom: 3,
      minZoom: 2,
      maxZoom: 18,
      zoomControl: false,
    });

    L.control.zoom({ position: 'topright' }).addTo(map);
    const group = L.layerGroup().addTo(map);

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      setCursorCoords({ lat: e.latlng.lat, lng: e.latlng.lng });
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      handleMapClick(e.latlng.lat, e.latlng.lng);
    });

    leafletMapRef.current = map;
    overlayGroupRef.current = group;

    return () => {
      map.remove();
      leafletMapRef.current = null;
      overlayGroupRef.current = null;
      tileLayersRef.current = {};
    };
  }, [googleReady]);

  // Update Leaflet tile layers
  useEffect(() => {
    const map = leafletMapRef.current;
    if (!map || googleReady) return;

    const { base, labels, coverage } = tileLayersRef.current;
    if (base) map.removeLayer(base);
    if (labels) map.removeLayer(labels);
    if (coverage) map.removeLayer(coverage);

    let nextBase: L.TileLayer;
    let nextLabels: L.TileLayer | undefined;

    if (layer === 'terrain') {
      nextBase = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
        maxZoom: 17,
        attribution: '© OpenTopoMap / OSM',
      });
    } else {
      nextBase = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 18,
          attribution: '© Esri World Imagery',
        }
      );
      if (layer === 'hybrid') {
        nextLabels = L.tileLayer(
          'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}{r}.png',
          {
            maxZoom: 18,
            pane: 'overlayPane',
          }
        );
      }
    }

    nextBase.addTo(map);
    if (nextLabels) nextLabels.addTo(map);

    let nextCoverage: L.TileLayer | undefined;
    if (showCoverage) {
      nextCoverage = L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png',
        {
          maxZoom: 18,
          opacity: 0.75,
        }
      );
      nextCoverage.addTo(map);
    }

    tileLayersRef.current = { base: nextBase, labels: nextLabels, coverage: nextCoverage };
  }, [layer, showCoverage, googleReady]);

  // Render Leaflet overlays using NATO APP-6 SVG markers (zero emojis)
  useEffect(() => {
    const group = overlayGroupRef.current;
    if (!group || googleReady) return;
    group.clearLayers();

    // 1. SIGINT bearing cones
    for (const ping of sigintPings) {
      const cone = buildConePolygon(
        ping.originLat,
        ping.originLng,
        ping.bearingDeg,
        ping.spreadDeg,
        ping.rangeMeters
      );
      L.polygon(cone, {
        color: '#d49a2a',
        weight: 1.5,
        dashArray: '6 4',
        fillColor: '#d49a2a',
        fillOpacity: 0.12,
      }).addTo(group);

      const rayEnd = offsetLatLng(
        ping.originLat,
        ping.originLng,
        ping.rangeMeters,
        ping.bearingDeg
      );
      L.polyline([[ping.originLat, ping.originLng], rayEnd], {
        color: '#d49a2a',
        weight: 1,
        opacity: 0.65,
        dashArray: '3 5',
      }).addTo(group);

      const stationIcon = L.divIcon({
        className: 'sigint-origin-icon',
        html: buildSigintStationMarkerHtml(ping.bearingDeg),
        iconSize: [0, 0],
      });
      L.marker([ping.originLat, ping.originLng], { icon: stationIcon }).addTo(group);
    }

    // 2. Completed Recon UAV sorties
    for (const sortie of reconSorties) {
      const corridorPoly = buildCorridorPolygon(
        sortie.startLat,
        sortie.startLng,
        sortie.endLat,
        sortie.endLng,
        1500
      );
      const trackColor =
        sortie.status === 'CONTACT'
          ? '#d49a2a'
          : sortie.status === 'JAMMED_OR_LOST'
            ? '#c93b3b'
            : '#4ca674';

      L.polygon(corridorPoly, {
        color: trackColor,
        weight: 1,
        dashArray: '5 5',
        fillColor: trackColor,
        fillOpacity: sortie.status === 'CLEAR' ? 0.08 : 0.11,
      }).addTo(group);

      L.polyline(
        [
          [sortie.startLat, sortie.startLng],
          [sortie.endLat, sortie.endLng],
        ],
        {
          color: trackColor,
          weight: 2,
          dashArray: '6 4',
        }
      ).addTo(group);

      if (sortie.contactZone) {
        L.circle([sortie.contactZone.lat, sortie.contactZone.lng], {
          radius: sortie.contactZone.radiusMeters,
          color: '#d49a2a',
          weight: 2,
          fillColor: '#d49a2a',
          fillOpacity: 0.18,
          dashArray: '6 4',
        }).addTo(group);
        const icon = L.divIcon({
          className: 'uav-contact-icon',
          html: buildHostileTargetMarkerHtml('UAV CONTACT', '#d49a2a'),
          iconSize: [0, 0],
        });
        L.marker([sortie.contactZone.lat, sortie.contactZone.lng], { icon }).addTo(group);
      }

      if (sortie.radarZone) {
        L.circle([sortie.radarZone.lat, sortie.radarZone.lng], {
          radius: sortie.radarZone.radiusMeters,
          color: '#c93b3b',
          weight: 2,
          fillColor: '#c93b3b',
          fillOpacity: 0.16,
          dashArray: '4 4',
        }).addTo(group);
        const icon = L.divIcon({
          className: 'uav-radar-icon',
          html: buildRadarThreatMarkerHtml('SAM / EW'),
          iconSize: [0, 0],
        });
        L.marker([sortie.radarZone.lat, sortie.radarZone.lng], { icon }).addTo(group);
      }
    }

    // 3. Recon Draft Start marker
    if (reconDraftStart) {
      L.circleMarker([reconDraftStart.lat, reconDraftStart.lng], {
        radius: 5,
        color: '#d49a2a',
        fillColor: '#d49a2a',
        fillOpacity: 1,
      }).addTo(group);
      const startIcon = L.divIcon({
        className: 'uav-start-icon',
        html: buildUavStartMarkerHtml(),
        iconSize: [0, 0],
      });
      L.marker([reconDraftStart.lat, reconDraftStart.lng], { icon: startIcon }).addTo(group);
    }

    // 4. Active UAV Flight animation
    if (activeFlight) {
      const curLat =
        activeFlight.startLat +
        (activeFlight.endLat - activeFlight.startLat) * activeFlight.progress;
      const curLng =
        activeFlight.startLng +
        (activeFlight.endLng - activeFlight.startLng) * activeFlight.progress;

      L.polyline(
        [
          [activeFlight.startLat, activeFlight.startLng],
          [activeFlight.endLat, activeFlight.endLng],
        ],
        { color: '#d49a2a', weight: 1.5, dashArray: '4 6', opacity: 0.55 }
      ).addTo(group);

      const scannedPoly = buildCorridorPolygon(
        activeFlight.startLat,
        activeFlight.startLng,
        curLat,
        curLng,
        1500
      );
      L.polygon(scannedPoly, {
        color: '#d49a2a',
        weight: 1.5,
        fillColor: '#d49a2a',
        fillOpacity: 0.16,
      }).addTo(group);

      const uavIcon = L.divIcon({
        className: 'uav-live-icon',
        html: buildReconUavLiveHtml(activeFlight.bearingDeg),
        iconSize: [0, 0],
      });
      L.marker([curLat, curLng], { icon: uavIcon }).addTo(group);
    }

    // 5. Previous Strike Craters (BDA-01, BDA-02)
    for (const prev of strikeHistory) {
      L.circle([prev.impactLat, prev.impactLng], {
        radius: prev.weapon.blastRadiusMeters,
        color: '#c93b3b',
        weight: 1.5,
        fillColor: '#c93b3b',
        fillOpacity: 0.13,
        dashArray: '4 4',
      }).addTo(group);

      const craterIcon = L.divIcon({
        className: 'crater-marker-icon',
        html: buildBdaCraterMarkerHtml(prev.strikeIndex),
        iconSize: [0, 0],
      });
      L.marker([prev.impactLat, prev.impactLng], { icon: craterIcon }).addTo(group);
    }

    // 6. Target Lock marker + blast radius circle + approach azimuth arrow
    if (targetLock && activeWeaponSpec) {
      L.circle([targetLock.lat, targetLock.lng], {
        radius: activeWeaponSpec.blastRadiusMeters,
        color: '#c93b3b',
        weight: 2,
        fillColor: '#c93b3b',
        fillOpacity: 0.14,
        dashArray: '6 4',
      }).addTo(group);

      const approachOrigin = offsetLatLng(
        targetLock.lat,
        targetLock.lng,
        Math.max(450, activeWeaponSpec.blastRadiusMeters * 3.2),
        approachAzimuthDeg
      );
      const arrowColor = flightProfile === 'low_altitude' ? '#4ca674' : '#d49a2a';
      L.polyline([approachOrigin, [targetLock.lat, targetLock.lng]], {
        color: arrowColor,
        weight: 2,
        dashArray: '6 4',
      }).addTo(group);

      const arrowHeading = (approachAzimuthDeg + 180) % 360;
      const arrowMid: [number, number] = [
        (approachOrigin[0] + targetLock.lat) / 2,
        (approachOrigin[1] + targetLock.lng) / 2,
      ];
      const arrowIcon = L.divIcon({
        className: 'approach-arrow-icon',
        html: buildApproachArrowHtml(arrowHeading, arrowColor),
        iconSize: [0, 0],
      });
      L.marker(arrowMid, { icon: arrowIcon }).addTo(group);

      const lockIcon = L.divIcon({
        className: 'target-lock-icon',
        html: buildTargetLockMarkerHtml(),
        iconSize: [0, 0],
      });
      L.marker([targetLock.lat, targetLock.lng], { icon: lockIcon }).addTo(group);
    }

    // 7. Waypoints (WP-01, WP-02)
    for (const pin of pins) {
      const pinIcon = L.divIcon({
        className: 'recon-pin-icon',
        html: buildWaypointMarkerHtml(pin.label),
        iconSize: [0, 0],
      });
      const m = L.marker([pin.lat, pin.lng], { icon: pinIcon }).addTo(group);
      m.on('click', () => removePin(pin.id));
    }

    // 8. Ruler polyline
    if (rulerPoints.length > 0) {
      rulerPoints.forEach((pt) => {
        L.circleMarker([pt.lat, pt.lng], {
          radius: 4.5,
          color: '#d49a2a',
          fillColor: '#d49a2a',
          fillOpacity: 1,
        }).addTo(group);
      });
      if (rulerPoints.length === 2) {
        L.polyline(
          [
            [rulerPoints[0].lat, rulerPoints[0].lng],
            [rulerPoints[1].lat, rulerPoints[1].lng],
          ],
          { color: '#d49a2a', weight: 2, dashArray: '6 5' }
        ).addTo(group);
      }
    }

    // 9. Street View location & heading cone
    if (svPoint) {
      const svIcon = L.divIcon({
        className: 'sv-cone-icon',
        html: buildReconConeHtml(svHeading),
        iconSize: [0, 0],
      });
      L.marker([svPoint.lat, svPoint.lng], { icon: svIcon }).addTo(group);
    }
  }, [
    targetLock,
    activeWeaponSpec,
    approachAzimuthDeg,
    flightProfile,
    pins,
    rulerPoints,
    svPoint,
    svHeading,
    sigintPings,
    reconSorties,
    reconDraftStart,
    activeFlight,
    strikeHistory,
    googleReady,
  ]);

  // Initialize Google Maps when googleReady === true
  useEffect(() => {
    if (!googleReady || !mapContainerRef.current) return;
    const g = (window as unknown as { google?: any }).google;
    if (!g?.maps) return;

    const map = new g.maps.Map(mapContainerRef.current, {
      center: { lat: 38, lng: 30 },
      zoom: 3,
      mapTypeId: layer,
      disableDefaultUI: true,
      zoomControl: true,
      streetViewControl: false,
      tilt: 0,
    });

    const cov = new g.maps.StreetViewCoverageLayer();
    gmapRef.current = map;
    gCoverageRef.current = cov;

    map.addListener('mousemove', (e: any) => {
      if (e.latLng) {
        setCursorCoords({ lat: e.latLng.lat(), lng: e.latLng.lng() });
      }
    });

    map.addListener('click', (e: any) => {
      if (e.latLng) {
        handleMapClick(e.latLng.lat(), e.latLng.lng());
      }
    });

    return () => {
      gmapRef.current = null;
      gCoverageRef.current = null;
    };
  }, [googleReady]);

  // Sync Google Maps layer & coverage
  useEffect(() => {
    if (!googleReady || !gmapRef.current) return;
    gmapRef.current.setMapTypeId(layer);
    if (gCoverageRef.current) {
      gCoverageRef.current.setMap(showCoverage ? gmapRef.current : null);
    }
  }, [layer, showCoverage, googleReady]);

  // Sync Google Maps overlays
  useEffect(() => {
    if (!googleReady || !gmapRef.current) return;
    const g = (window as unknown as { google?: any }).google;
    if (!g?.maps) return;

    gOverlaysRef.current.forEach((ov) => ov.setMap(null));
    gOverlaysRef.current = [];

    for (const ping of sigintPings) {
      const cone = buildConePolygon(
        ping.originLat,
        ping.originLng,
        ping.bearingDeg,
        ping.spreadDeg,
        ping.rangeMeters
      ).map(([lat, lng]) => ({ lat, lng }));
      const poly = new g.maps.Polygon({
        map: gmapRef.current,
        paths: cone,
        strokeColor: '#d49a2a',
        strokeWeight: 1.5,
        fillColor: '#d49a2a',
        fillOpacity: 0.14,
      });
      gOverlaysRef.current.push(poly);
    }

    for (const sortie of reconSorties) {
      if (sortie.contactZone) {
        gOverlaysRef.current.push(
          new g.maps.Circle({
            map: gmapRef.current,
            center: { lat: sortie.contactZone.lat, lng: sortie.contactZone.lng },
            radius: sortie.contactZone.radiusMeters,
            strokeColor: '#d49a2a',
            strokeWeight: 2,
            fillColor: '#d49a2a',
            fillOpacity: 0.18,
          })
        );
      }
      if (sortie.radarZone) {
        gOverlaysRef.current.push(
          new g.maps.Circle({
            map: gmapRef.current,
            center: { lat: sortie.radarZone.lat, lng: sortie.radarZone.lng },
            radius: sortie.radarZone.radiusMeters,
            strokeColor: '#c93b3b',
            strokeWeight: 2,
            fillColor: '#c93b3b',
            fillOpacity: 0.18,
          })
        );
      }
    }

    if (targetLock && activeWeaponSpec) {
      const circle = new g.maps.Circle({
        map: gmapRef.current,
        center: targetLock,
        radius: activeWeaponSpec.blastRadiusMeters,
        strokeColor: '#c93b3b',
        strokeWeight: 2,
        fillColor: '#c93b3b',
        fillOpacity: 0.16,
      });
      const marker = new g.maps.Marker({
        map: gmapRef.current,
        position: targetLock,
        title: 'TARGET LOCK',
      });
      gOverlaysRef.current.push(circle, marker);
    }

    for (const pin of pins) {
      const m = new g.maps.Marker({
        map: gmapRef.current,
        position: { lat: pin.lat, lng: pin.lng },
        label: pin.label,
      });
      m.addListener('click', () => removePin(pin.id));
      gOverlaysRef.current.push(m);
    }

    if (rulerPoints.length === 2) {
      const line = new g.maps.Polyline({
        map: gmapRef.current,
        path: rulerPoints,
        strokeColor: '#d49a2a',
        strokeWeight: 2.5,
      });
      gOverlaysRef.current.push(line);
    }
  }, [targetLock, activeWeaponSpec, pins, rulerPoints, sigintPings, reconSorties, googleReady]);

  const handleConfirmStrike = useCallback(async () => {
    if (!mission || !targetLock || launching) return;
    if (ammo[selectedWeapon] <= 0) {
      setErrorMessage('Боекомплект для выбранного оружия исчерпан. Выберите другой тип.');
      return;
    }
    setLaunching(true);
    setArmed(false);
    setHoldProgress(0);
    setErrorMessage(null);
    soundEngine.stopLaunchHoldTone();
    soundEngine.playTargetLock();
    try {
      const timeSpentSeconds = Math.max(0, mission.timeLimitSeconds - timeRemaining);
      const strike = await executeStrike(mission.missionId, {
        lat: targetLock.lat,
        lng: targetLock.lng,
        weaponType: selectedWeapon,
        timeSpentSeconds,
        approachAzimuthDeg,
        flightProfile,
      });
      startStrikePhase(strike);
    } catch (err) {
      setErrorMessage(`Ошибка запуска удара: ${(err as Error).message}`);
    } finally {
      setLaunching(false);
    }
  }, [
    mission,
    targetLock,
    launching,
    ammo,
    selectedWeapon,
    timeRemaining,
    approachAzimuthDeg,
    flightProfile,
    startStrikePhase,
    setErrorMessage,
  ]);

  const cancelLaunchHold = useCallback(() => {
    if (holdRafRef.current) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    holdStartRef.current = null;
    holdTriggeredRef.current = false;
    setHoldProgress(0);
    soundEngine.stopLaunchHoldTone();
  }, []);

  const beginLaunchHold = () => {
    if (!armed || !targetLock || launching || (ammo[selectedWeapon] ?? 0) <= 0) return;
    cancelLaunchHold();
    holdStartRef.current = performance.now();
    holdTriggeredRef.current = false;
    soundEngine.startLaunchHoldTone(HOLD_DURATION_MS / 1000);

    const tick = (now: number) => {
      if (holdStartRef.current === null) return;
      const elapsed = now - holdStartRef.current;
      const ratio = Math.min(1, elapsed / HOLD_DURATION_MS);
      setHoldProgress(ratio);

      if (ratio >= 1) {
        holdRafRef.current = null;
        holdStartRef.current = null;
        if (!holdTriggeredRef.current) {
          holdTriggeredRef.current = true;
          void handleConfirmStrike();
        }
        return;
      }
      holdRafRef.current = requestAnimationFrame(tick);
    };

    holdRafRef.current = requestAnimationFrame(tick);
  };

  const handleToggleArm = () => {
    if (!targetLock || (ammo[selectedWeapon] ?? 0) <= 0 || launching) return;
    const next = !armed;
    setArmed(next);
    soundEngine.playArmToggle(next);
    if (!next) cancelLaunchHold();
  };

  const rulerDist =
    rulerPoints.length === 2
      ? haversineMeters(
          rulerPoints[0].lat,
          rulerPoints[0].lng,
          rulerPoints[1].lat,
          rulerPoints[1].lng
        )
      : null;

  const latestReport = radioReports[0] || null;
  const canArm = Boolean(targetLock && (ammo[selectedWeapon] ?? 0) > 0 && !launching);

  return (
    <div className="relative flex-1 h-full bg-[#090b0c] overflow-hidden flex flex-col">
      {/* Map Canvas */}
      <div
        ref={mapContainerRef}
        className={`flex-1 w-full h-full ${
          activeMapTool === 'target' || activeMapTool === 'ruler' || activeMapTool === 'recon'
            ? 'cursor-crosshair'
            : ''
        }`}
      />

      {/* LEFT VERTICAL TACTICAL TOOLBAR */}
      <div className="absolute top-3 left-3 z-[800] flex flex-col gap-1 bg-[#101417]/95 border border-[#242c33] rounded-[2px] p-1 w-[138px]">
        <div className="px-1.5 py-1 border-b border-[#242c33] font-mono text-[9px] uppercase tracking-[0.14em] text-[#4e5b66]">
          ИНСТРУМЕНТЫ
        </div>

        <button
          onClick={() => setActiveMapTool('target')}
          className={`w-full px-2 py-1.5 rounded-[2px] border font-mono text-[11px] font-medium flex items-center justify-between gap-1.5 transition-colors ${
            activeMapTool === 'target'
              ? 'bg-[#2a1414] border-[#c93b3b] text-[#dce3e8]'
              : 'bg-[#161b1f] hover:border-[#394652] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
          }`}
          title="Поставить точку удара (Target Lock) [1]"
        >
          <span className="flex items-center gap-1.5">
            <StrikePointIcon
              size={14}
              className={activeMapTool === 'target' ? 'text-[#c93b3b]' : 'text-[#7f8d99]'}
            />
            <span>Цель</span>
          </span>
          <span className="text-[9px] text-[#4e5b66] tabular-nums">[1]</span>
        </button>

        <button
          onClick={() => setActiveMapTool('recon')}
          disabled={Boolean(activeFlight) || isrBudget < ISR_COSTS.reconSortie}
          className={`w-full px-2 py-1.5 rounded-[2px] border font-mono text-[11px] font-medium flex items-center justify-between gap-1.5 transition-colors disabled:opacity-40 ${
            activeMapTool === 'recon'
              ? 'bg-[#1f1a10] border-[#d49a2a] text-[#dce3e8]'
              : 'bg-[#161b1f] hover:border-[#394652] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
          }`}
          title={`Вылет БПЛА-разведчика (-${ISR_COSTS.reconSortie} ISR) [2]`}
        >
          <span className="flex items-center gap-1.5">
            <ReconUavIcon
              size={14}
              className={activeMapTool === 'recon' ? 'text-[#d49a2a]' : 'text-[#7f8d99]'}
            />
            <span>БПЛА</span>
            <span className="text-[9px] text-[#d49a2a] tabular-nums">-{ISR_COSTS.reconSortie}</span>
          </span>
          <span className="text-[9px] text-[#4e5b66] tabular-nums">[2]</span>
        </button>

        <button
          onClick={() => void handleSigintPing()}
          disabled={sigintLoading || isrBudget < ISR_COSTS.sigint}
          className="w-full px-2 py-1.5 rounded-[2px] border bg-[#161b1f] hover:border-[#d49a2a] border-[#242c33] font-mono text-[11px] font-medium text-[#dce3e8] flex items-center justify-between gap-1.5 transition-colors disabled:opacity-40"
          title={`Радиоперехват SIGINT — сектор пеленга (-${ISR_COSTS.sigint} ISR) [3]`}
        >
          <span className="flex items-center gap-1.5">
            {sigintLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#d49a2a]" />
            ) : (
              <SigintStationIcon size={14} className="text-[#d49a2a]" />
            )}
            <span>SIGINT</span>
            <span className="text-[9px] text-[#d49a2a] tabular-nums">-{ISR_COSTS.sigint}</span>
          </span>
          <span className="text-[9px] text-[#4e5b66] tabular-nums">[3]</span>
        </button>

        <button
          onClick={() => setActiveMapTool('streetview')}
          disabled={isrBudget < ISR_COSTS.streetView}
          className={`w-full px-2 py-1.5 rounded-[2px] border font-mono text-[11px] font-medium flex items-center justify-between gap-1.5 transition-colors disabled:opacity-40 ${
            activeMapTool === 'streetview'
              ? 'bg-[#122019] border-[#4ca674] text-[#dce3e8]'
              : 'bg-[#161b1f] hover:border-[#394652] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
          }`}
          title={`Открыть панораму на точке (-${ISR_COSTS.streetView} ISR) [4]`}
        >
          <span className="flex items-center gap-1.5">
            <Eye
              className={`w-3.5 h-3.5 ${
                activeMapTool === 'streetview' ? 'text-[#4ca674]' : 'text-[#7f8d99]'
              }`}
            />
            <span className="truncate">Панор.</span>
            <span className="text-[9px] text-[#4ca674] tabular-nums">-{ISR_COSTS.streetView}</span>
          </span>
          <span className="text-[9px] text-[#4e5b66] tabular-nums">[4]</span>
        </button>

        <button
          onClick={() => setActiveMapTool('pin')}
          className={`w-full px-2 py-1.5 rounded-[2px] border font-mono text-[11px] font-medium flex items-center justify-between gap-1.5 transition-colors ${
            activeMapTool === 'pin'
              ? 'bg-[#1f1a10] border-[#d49a2a] text-[#dce3e8]'
              : 'bg-[#161b1f] hover:border-[#394652] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
          }`}
          title="Поставить временную метку WP [5]"
        >
          <span className="flex items-center gap-1.5">
            <WaypointIcon
              size={14}
              className={activeMapTool === 'pin' ? 'text-[#d49a2a]' : 'text-[#7f8d99]'}
            />
            <span>Метка</span>
          </span>
          <span className="text-[9px] text-[#4e5b66] tabular-nums">[5]</span>
        </button>

        <button
          onClick={() => setActiveMapTool('ruler')}
          className={`w-full px-2 py-1.5 rounded-[2px] border font-mono text-[11px] font-medium flex items-center justify-between gap-1.5 transition-colors ${
            activeMapTool === 'ruler'
              ? 'bg-[#1f1a10] border-[#d49a2a] text-[#dce3e8]'
              : 'bg-[#161b1f] hover:border-[#394652] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
          }`}
          title="Измерить дистанцию между двумя точками [6]"
        >
          <span className="flex items-center gap-1.5">
            <Ruler
              className={`w-3.5 h-3.5 ${
                activeMapTool === 'ruler' ? 'text-[#d49a2a]' : 'text-[#7f8d99]'
              }`}
            />
            <span>Линейка</span>
          </span>
          <span className="text-[9px] text-[#4e5b66] tabular-nums">[6]</span>
        </button>

        {pins.length > 0 && (
          <button
            onClick={clearPins}
            className="w-full px-2 py-1 rounded-[2px] border border-[#242c33] bg-[#090b0c] hover:border-[#c93b3b] text-[#7f8d99] hover:text-[#c93b3b] font-mono text-[10px] flex items-center justify-center gap-1 transition-colors"
            title="Удалить все временные метки"
          >
            <Trash2 className="w-3 h-3" />
            <span>ОЧИСТИТЬ WP ({pins.length})</span>
          </button>
        )}

        {/* Map Layer Controls inside vertical dock */}
        <div className="pt-1 mt-0.5 border-t border-[#242c33] space-y-1">
          <div className="px-1 flex items-center justify-between font-mono text-[9px] text-[#4e5b66]">
            <span className="flex items-center gap-1">
              <Layers className="w-2.5 h-2.5" />
              СЛОЙ
            </span>
            <button
              onClick={() => setShowCoverage((v) => !v)}
              className={`px-1 py-0.5 rounded-[2px] border text-[9px] transition-colors ${
                showCoverage
                  ? 'bg-[#122019] border-[#4ca674] text-[#4ca674]'
                  : 'bg-[#090b0c] border-[#242c33] text-[#7f8d99]'
              }`}
              title="Покрытие панорам / дорожной сети"
            >
              SV
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(['satellite', 'hybrid', 'terrain'] as MapLayer[]).map((l) => (
              <button
                key={l}
                onClick={() => setLayer(l)}
                className={`py-1 rounded-[2px] border font-mono text-[9px] uppercase transition-colors ${
                  layer === l
                    ? 'bg-[#242c33] border-[#394652] text-[#dce3e8] font-semibold'
                    : 'bg-[#090b0c] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
                }`}
              >
                {l === 'satellite' ? 'SAT' : l === 'hybrid' ? 'HYB' : 'TER'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* TOP STATUS STRIP: Clickable Coordinate Format Switcher (DD / DMS / MGRS) + Context Prompts */}
      <div className="absolute top-3 left-[152px] right-12 z-[800] flex flex-wrap items-center gap-2 pointer-events-none">
        <button
          type="button"
          onClick={cycleCoordFormat}
          className="pointer-events-auto px-2.5 py-1 rounded-[2px] bg-[#101417]/95 border border-[#242c33] hover:border-[#394652] font-mono text-[11px] text-[#dce3e8] flex items-center gap-2 transition-colors tabular-nums"
          title="Нажмите для переключения формата координат (DD / DMS / MGRS)"
        >
          <span className="px-1 py-0.5 rounded-[2px] bg-[#161b1f] border border-[#242c33] text-[9px] font-semibold text-[#d49a2a]">
            {coordFormat}
          </span>
          <span>
            {cursorCoords
              ? formatCoords(cursorCoords.lat, cursorCoords.lng, coordFormat)
              : 'НАВЕДИТЕ КУРСОР НА КАРТУ'}
          </span>
        </button>

        {activeMapTool === 'recon' && !activeFlight && (
          <div className="px-2.5 py-1 rounded-[2px] bg-[#101417]/95 border border-[#d49a2a] font-mono text-[11px] text-[#dce3e8] flex items-center gap-1.5">
            <ReconUavIcon size={13} className="text-[#d49a2a]" />
            <span>
              {reconDraftStart
                ? 'УКАЖИТЕ 2-Ю ТОЧКУ КОРИДОРА БПЛА (≤12 КМ)'
                : `УКАЖИТЕ 1-Ю ТОЧКУ МАРШРУТА БПЛА (-${ISR_COSTS.reconSortie} ISR)`}
            </span>
          </div>
        )}

        {activeFlight && (
          <div className="px-2.5 py-1 rounded-[2px] bg-[#101417]/95 border border-[#d49a2a] font-mono text-[11px] font-semibold text-[#d49a2a] flex items-center gap-1.5 tabular-nums">
            <ReconUavIcon size={13} className="text-[#d49a2a]" />
            <span>
              БПЛА В СЕКТОРЕ // СКАНИРОВАНИЕ {Math.round(activeFlight.progress * 100)}%
            </span>
          </div>
        )}

        {activeMapTool === 'streetview' && (
          <div className="px-2.5 py-1 rounded-[2px] bg-[#101417]/95 border border-[#4ca674] font-mono text-[11px] text-[#dce3e8] flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-[#4ca674]" />
            <span>КЛИКНИТЕ ПО ТОЧКЕ ДЛЯ ПАНОРАМЫ (-{ISR_COSTS.streetView} ISR)</span>
          </div>
        )}

        {rulerDist !== null && (
          <div className="px-2.5 py-1 rounded-[2px] bg-[#101417]/95 border border-[#d49a2a] font-mono text-[11px] font-semibold text-[#d49a2a] flex items-center gap-1.5 tabular-nums">
            <Ruler className="w-3.5 h-3.5" />
            <span>ДИСТАНЦИЯ: {formatDistance(rulerDist)}</span>
          </div>
        )}
      </div>

      {/* Bottom-Left Tactical Radio Report Feed */}
      {latestReport && (
        <div className="pointer-events-none absolute bottom-20 left-[152px] z-[800] max-w-md bg-[#101417]/95 border border-[#242c33] rounded-[2px] p-2.5 space-y-1">
          <div className="flex items-center justify-between gap-3 font-mono text-[10px]">
            <span
              className={`flex items-center gap-1.5 font-semibold ${
                latestReport.status === 'JAMMED_OR_LOST'
                  ? 'text-[#c93b3b]'
                  : latestReport.status === 'CONTACT' || latestReport.source === 'SIGINT'
                    ? 'text-[#d49a2a]'
                    : 'text-[#4ca674]'
              }`}
            >
              <Radio className="w-3 h-3" />
              РАДИОДОКЛАД // {latestReport.source}
            </span>
            <span className="text-[#4e5b66] tabular-nums">{latestReport.time}</span>
          </div>
          <p className="font-mono text-[11px] text-[#dce3e8] leading-snug">{latestReport.text}</p>
        </div>
      )}

      {/* Embedded Street View / Demo Panorama */}
      {svPoint && (
        <StreetViewModal
          lat={svPoint.lat}
          lng={svPoint.lng}
          heading={svHeading}
          onHeadingChange={setSvHeading}
          onClose={() => setSvPoint(null)}
          useGoogleMaps={googleReady}
        />
      )}

      {/* BOTTOM STRIKE CONTROL DOCK + SAFETY INTERLOCK */}
      <div className="z-[800] bg-[#101417] border-t border-[#242c33] px-3 py-2 flex flex-wrap items-center justify-between gap-2.5">
        {/* Weapon selector with Ammo */}
        <div className="flex items-center gap-1.5">
          {mission?.weapons.map((w) => {
            const active = selectedWeapon === w.id;
            const count = ammo[w.id] ?? 0;
            const depleted = count <= 0;
            return (
              <button
                key={w.id}
                disabled={depleted}
                onClick={() => setSelectedWeapon(w.id)}
                className={`px-2.5 py-1.5 rounded-[2px] border text-left transition-colors flex items-center gap-2 disabled:opacity-35 ${
                  active && !depleted
                    ? 'bg-[#161b1f] border-[#d49a2a] text-[#dce3e8]'
                    : 'bg-[#090b0c] border-[#242c33] text-[#7f8d99] hover:border-[#394652]'
                }`}
              >
                {w.id === 'fpv' ? (
                  <StrikePointIcon size={15} className="text-[#4ca674] shrink-0" />
                ) : (
                  <Rocket className="w-4 h-4 text-[#d49a2a] shrink-0" />
                )}
                <div className="leading-tight">
                  <div className="font-mono text-[11px] font-semibold flex items-center gap-1.5 tabular-nums">
                    <span>{w.id === 'fpv' ? 'FPV-ДРОН' : 'РАКЕТА'}</span>
                    <span
                      className={`px-1 rounded-[2px] text-[9px] border ${
                        depleted
                          ? 'bg-[#1f1212] border-[#c93b3b]/60 text-[#c93b3b]'
                          : 'bg-[#101417] border-[#242c33] text-[#4ca674]'
                      }`}
                    >
                      ×{count}
                    </span>
                  </div>
                  <div className="font-mono text-[9px] text-[#7f8d99] tabular-nums">
                    R={w.blastRadiusMeters}м · КВО ±{w.cepMeters}м
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Approach Azimuth & Flight Profile selector */}
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-[2px] bg-[#090b0c] border border-[#242c33]">
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#7f8d99]">
            <Compass
              className="w-3.5 h-3.5 text-[#d49a2a] shrink-0"
              style={{ transform: `rotate(${approachAzimuthDeg}deg)` }}
            />
            <span className="hidden lg:inline">КУРС:</span>
            <input
              type="range"
              min={0}
              max={355}
              step={5}
              value={approachAzimuthDeg}
              onChange={(e) => setApproachAzimuthDeg(Number(e.target.value))}
              className="w-16 accent-[#d49a2a] cursor-pointer"
              title="Азимут захода на цель (0°=С, 90°=В, 180°=Ю, 270°=З)"
            />
            <span className="w-8 text-right font-semibold text-[#d49a2a] tabular-nums">
              {String(approachAzimuthDeg).padStart(3, '0')}°
            </span>
          </div>

          <div className="w-px h-4 bg-[#242c33]" />

          <div className="flex items-center gap-1">
            <button
              onClick={() => setFlightProfile('low_altitude')}
              className={`px-2 py-1 rounded-[2px] border font-mono text-[10px] font-semibold transition-colors ${
                flightProfile === 'low_altitude'
                  ? 'bg-[#122019] border-[#4ca674] text-[#4ca674]'
                  : 'bg-[#101417] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
              }`}
              title="Низковысотный профиль: снижает риск перехвата ПВО"
            >
              НИЗКИЙ
            </button>
            <button
              onClick={() => setFlightProfile('high_dive')}
              className={`px-2 py-1 rounded-[2px] border font-mono text-[10px] font-semibold transition-colors ${
                flightProfile === 'high_dive'
                  ? 'bg-[#1f1a10] border-[#d49a2a] text-[#d49a2a]'
                  : 'bg-[#101417] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
              }`}
              title="Высотное пикирование: крутой угол захода, выше риск ПВО"
            >
              ПИКИРОВАНИЕ
            </button>
          </div>
        </div>

        {/* Target Lock Readout + TWO-STAGE SAFETY INTERLOCK */}
        <div className="flex items-center gap-2 ml-auto">
          <div className="hidden xl:block text-right font-mono leading-tight mr-1">
            <div className="text-[9px] uppercase tracking-wider text-[#4e5b66]">
              TARGET LOCK ({coordFormat})
            </div>
            <div className="text-[11px] font-semibold text-[#dce3e8] tabular-nums">
              {targetLock
                ? formatCoords(targetLock.lat, targetLock.lng, coordFormat)
                : 'НЕ ЗАДАНО'}
            </div>
          </div>

          {/* Stage 1: SAFE / ARM Toggle */}
          <button
            type="button"
            disabled={!canArm}
            onClick={handleToggleArm}
            className={`px-2.5 py-2 rounded-[2px] border font-mono text-[11px] font-bold tracking-wider flex items-center gap-1.5 transition-colors disabled:opacity-35 ${
              armed
                ? 'bg-[#2a1212] border-[#c93b3b] text-[#c93b3b]'
                : 'bg-[#161b1f] border-[#242c33] hover:border-[#394652] text-[#7f8d99]'
            }`}
            title="Предохранитель пуска: переключите в ARM для разблокировки пуска"
          >
            {armed ? (
              <ShieldAlert className="w-3.5 h-3.5 text-[#c93b3b]" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-[#4ca674]" />
            )}
            <span>{armed ? 'ARM' : 'SAFE'}</span>
          </button>

          {/* Stage 2: Hold-to-Launch (1.2s) with smooth fill bar */}
          <button
            type="button"
            disabled={!armed || !canArm}
            onPointerDown={beginLaunchHold}
            onPointerUp={cancelLaunchHold}
            onPointerLeave={cancelLaunchHold}
            onPointerCancel={cancelLaunchHold}
            className={`relative overflow-hidden px-3.5 py-2 rounded-[2px] border font-mono text-[11px] font-bold uppercase tracking-wider select-none transition-colors min-w-[215px] ${
              launching
                ? 'bg-[#c93b3b] border-[#c93b3b] text-[#dce3e8]'
                : armed && canArm
                  ? 'bg-[#2a1212] border-[#c93b3b] text-[#dce3e8] cursor-pointer'
                  : 'bg-[#090b0c] border-[#242c33] text-[#4e5b66] cursor-not-allowed'
            }`}
          >
            {/* Smooth Hold Fill Bar */}
            <span
              className="pointer-events-none absolute inset-y-0 left-0 bg-[#c93b3b] transition-none"
              style={{ width: `${Math.round(holdProgress * 100)}%` }}
            />
            <span className="relative z-10 flex items-center justify-center gap-2 tabular-nums">
              {launching ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>ПУСК ВЫПОЛНЯЕТСЯ...</span>
                </>
              ) : holdProgress > 0 ? (
                <span>
                  ПОДТВЕРЖДЕНИЕ... {((1 - holdProgress) * (HOLD_DURATION_MS / 1000)).toFixed(1)}с
                </span>
              ) : armed ? (
                <span>
                  {strikeHistory.length > 0
                    ? 'УДЕРЖИВАЙТЕ: ПОВТОРНЫЙ (1.2с)'
                    : 'УДЕРЖИВАЙТЕ ДЛЯ ПУСКА (1.2с)'}
                </span>
              ) : (
                <span>ПРЕДОХРАНИТЕЛЬ: SAFE</span>
              )}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
