import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Crosshair,
  Loader2,
  MapPin,
  RotateCcw,
  ShieldAlert,
  Target,
} from 'lucide-react';
import { startMission } from '../services/api';
import { useGameStore } from '../store/gameStore';
import { formatCoords } from '../utils/coordinates';
import { buildBdaCraterMarkerHtml, buildHostileTargetMarkerHtml } from './TacticalIcons';

function formatDist(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(2)} км`;
  return `${Math.round(m)} м`;
}

export const DebriefScreen: React.FC = () => {
  const {
    debriefData,
    selectedFaction,
    completedTargetIds,
    coordFormat,
    setMissionBriefing,
    resetToMenu,
    setErrorMessage,
  } = useGameStore();

  const mapRef = useRef<HTMLDivElement>(null);
  const [loadingNext, setLoadingNext] = useState(false);

  useEffect(() => {
    if (!debriefData || !mapRef.current) return;

    const { target, strikes } = debriefData;
    const map = L.map(mapRef.current, {
      center: [target.lat, target.lng],
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 18, attribution: '© Esri World Imagery' }
    ).addTo(map);

    L.tileLayer(
      'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}{r}.png',
      { maxZoom: 18 }
    ).addTo(map);

    // True Target marker & radius
    L.circle([target.lat, target.lng], {
      radius: target.targetRadiusMeters,
      color: '#4ca674',
      weight: 2,
      fillColor: '#4ca674',
      fillOpacity: 0.18,
    }).addTo(map);

    const targetIcon = L.divIcon({
      className: 'debrief-target-icon',
      html: buildHostileTargetMarkerHtml('ИСТИННАЯ ЦЕЛЬ', '#4ca674'),
      iconSize: [0, 0],
    });
    L.marker([target.lat, target.lng], { icon: targetIcon }).addTo(map);

    const boundCoords: Array<[number, number]> = [[target.lat, target.lng]];

    for (const st of strikes) {
      L.circle([st.impactLat, st.impactLng], {
        radius: st.blastRadiusMeters,
        color: '#c93b3b',
        weight: 2,
        fillColor: '#c93b3b',
        fillOpacity: 0.2,
        dashArray: '5 4',
      }).addTo(map);

      const impactIcon = L.divIcon({
        className: 'debrief-impact-icon',
        html: buildBdaCraterMarkerHtml(
          st.strikeIndex,
          strikes.length > 1
            ? `BDA-${String(st.strikeIndex).padStart(2, '0')}`
            : 'BDA-01 // УДАР'
        ),
        iconSize: [0, 0],
      });
      L.marker([st.impactLat, st.impactLng], { icon: impactIcon }).addTo(map);

      L.polyline(
        [
          [st.impactLat, st.impactLng],
          [target.lat, target.lng],
        ],
        {
          color: '#d49a2a',
          weight: 2,
          dashArray: '8 6',
        }
      ).addTo(map);

      boundCoords.push([st.impactLat, st.impactLng]);
    }

    if (boundCoords.length > 1) {
      map.fitBounds(L.latLngBounds(boundCoords), { padding: [70, 70], maxZoom: 15 });
    }

    return () => {
      map.remove();
    };
  }, [debriefData]);

  if (!debriefData || !selectedFaction) return null;

  const { target, strike, strikes, metrics, timedOut } = debriefData;

  const handleNextMission = async () => {
    setLoadingNext(true);
    try {
      const next = await startMission(selectedFaction.id, completedTargetIds);
      setMissionBriefing(next);
    } catch (err) {
      setErrorMessage(`Не удалось загрузить следующую миссию: ${(err as Error).message}`);
    } finally {
      setLoadingNext(false);
    }
  };

  const statusColor =
    metrics.targetStatus === 'DESTROYED'
      ? 'text-[#4ca674] border-[#4ca674]/60 bg-[#122019]'
      : metrics.targetStatus === 'DAMAGED'
        ? 'text-[#d49a2a] border-[#d49a2a]/60 bg-[#1f1a10]'
        : 'text-[#c93b3b] border-[#c93b3b]/60 bg-[#2a1212]';

  const collateralBarColor =
    metrics.collateralDamageIndex >= 60
      ? 'bg-[#c93b3b]'
      : metrics.collateralDamageIndex >= 25
        ? 'bg-[#d49a2a]'
        : 'bg-[#4ca674]';

  return (
    <div className="flex-1 flex flex-col lg:flex-row overflow-hidden bg-[#090b0c]">
      {/* Left: Summary & Metrics */}
      <div className="w-full lg:w-[440px] shrink-0 bg-[#101417] border-b lg:border-b-0 lg:border-r border-[#242c33] overflow-y-auto p-5 space-y-4">
        {/* Rating Header */}
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#242c33]">
          <div>
            <div className="font-mono text-[10px] text-[#7f8d99] uppercase tracking-[0.14em]">
              ОТЧЁТ ОБЪЕКТИВНОГО КОНТРОЛЯ (BDA)
            </div>
            <h2 className="c4-heading text-xl font-bold text-[#dce3e8] mt-0.5">{target.name}</h2>
            <div className="font-mono text-[11px] text-[#7f8d99]">
              {target.categoryLabel} · {target.country}
            </div>
          </div>
          <div className="w-14 h-14 rounded-[2px] bg-[#090b0c] border border-[#d49a2a] flex flex-col items-center justify-center shrink-0">
            <span className="c4-heading text-2xl font-bold text-[#d49a2a] leading-none">
              {metrics.rating}
            </span>
            <span className="font-mono text-[9px] text-[#7f8d99] mt-0.5">РАНГ</span>
          </div>
        </div>

        {/* Target Status Banner */}
        <div className={`p-3 rounded-[2px] border flex items-center justify-between ${statusColor}`}>
          <div className="flex items-center gap-2 font-mono text-xs font-semibold">
            {metrics.targetStatus === 'DESTROYED' ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : metrics.targetStatus === 'DAMAGED' ? (
              <AlertTriangle className="w-4 h-4" />
            ) : (
              <ShieldAlert className="w-4 h-4" />
            )}
            <span>СТАТУС ЦЕЛИ: {metrics.targetStatusLabel.toUpperCase()}</span>
          </div>
          <div className="font-mono text-sm font-bold flex items-center gap-1 tabular-nums">
            <Award className="w-4 h-4" />+{metrics.score}
          </div>
        </div>

        {/* Accuracy & Telemetry Grid */}
        {strike ? (
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-[2px] bg-[#161b1f] border border-[#242c33]">
              <div className="font-mono text-[10px] text-[#7f8d99] flex items-center gap-1">
                <Crosshair className="w-3 h-3 text-[#d49a2a]" />
                ОТКЛОНЕНИЕ
              </div>
              <div className="font-mono text-lg font-bold text-[#dce3e8] mt-1 tabular-nums">
                {formatDist(strike.distanceToTargetMeters)}
              </div>
              <div className="font-mono text-[10px] text-[#4e5b66] tabular-nums">
                КВО разброс: ±{strike.cepOffsetMeters} м
              </div>
            </div>

            <div className="p-3 rounded-[2px] bg-[#161b1f] border border-[#242c33]">
              <div className="font-mono text-[10px] text-[#7f8d99] flex items-center gap-1">
                <Target className="w-3 h-3 text-[#4ca674]" />
                ВООРУЖЕНИЕ
              </div>
              <div className="font-mono text-xs font-semibold text-[#dce3e8] mt-1.5 leading-snug">
                {strike.weaponName}
              </div>
              <div className="font-mono text-[10px] text-[#4e5b66] mt-0.5 tabular-nums">
                Ударов: {strikes.length} · R={strike.blastRadiusMeters} м
              </div>
            </div>
          </div>
        ) : (
          <div className="p-3 rounded-[2px] bg-[#2a1212] border border-[#c93b3b]/60 font-mono text-xs text-[#dce3e8]">
            Время на выполнение разведки и целеуказания истекло (00:00). Цель сменила позицию до
            нанесения удара.
          </div>
        )}

        {/* Multi-strike log if Re-attack was used */}
        {strikes.length > 1 && (
          <div className="p-3 rounded-[2px] bg-[#161b1f] border border-[#242c33] space-y-1.5 font-mono text-[11px] tabular-nums">
            <div className="text-[10px] text-[#7f8d99] uppercase">
              ЖУРНАЛ УДАРОВ ({strikes.length})
            </div>
            {strikes.map((st) => (
              <div key={st.strikeIndex} className="flex items-center justify-between text-[#dce3e8]">
                <span>
                  BDA-{String(st.strikeIndex).padStart(2, '0')} {st.weaponType.toUpperCase()} (
                  {st.approachAzimuthDeg}°)
                </span>
                <span className="text-[#d49a2a]">
                  {st.outcome} · {formatDist(st.distanceToTargetMeters)}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Collateral Damage Index */}
        <div className="p-3 rounded-[2px] bg-[#161b1f] border border-[#242c33] space-y-2">
          <div className="flex items-center justify-between font-mono text-xs tabular-nums">
            <span className="text-[#7f8d99]">СОПУТСТВУЮЩИЙ УЩЕРБ</span>
            <span className="font-semibold text-[#dce3e8]">
              {metrics.collateralDamageIndex} / 100
            </span>
          </div>
          <div className="w-full h-1.5 rounded-none bg-[#090b0c] overflow-hidden">
            <div
              className={`h-full transition-all ${collateralBarColor}`}
              style={{ width: `${Math.min(100, metrics.collateralDamageIndex)}%` }}
            />
          </div>
          <div className="font-mono text-[11px] text-[#7f8d99]">{metrics.collateralLabel}</div>
        </div>

        {/* Coordinates Comparison */}
        <div className="p-3 rounded-[2px] bg-[#090b0c] border border-[#242c33] font-mono text-[11px] space-y-2 tabular-nums">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[#4ca674] flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" /> Истинная цель:
            </span>
            <span className="text-[#dce3e8]">
              {formatCoords(target.lat, target.lng, coordFormat)}
            </span>
          </div>
          {strike && (
            <>
              <div className="flex items-start justify-between gap-2">
                <span className="text-[#c93b3b] flex items-center gap-1">
                  <Crosshair className="w-3.5 h-3.5" /> Точка падения:
                </span>
                <span className="text-[#dce3e8]">
                  {formatCoords(strike.impactLat, strike.impactLng, coordFormat)}
                </span>
              </div>
              <div className="pt-1.5 border-t border-[#242c33] text-[10px] text-[#7f8d99]">
                Геолокация удара: {strike.geocoded.displayName} ({strike.geocoded.objectType})
              </div>
            </>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <button
            disabled={loadingNext}
            onClick={handleNextMission}
            className="flex-1 py-2.5 px-4 rounded-[2px] bg-[#d49a2a] hover:bg-[#e0a838] font-mono text-xs font-bold text-[#090b0c] flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            {loadingNext ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Target className="w-4 h-4" />
            )}
            <span>СЛЕДУЮЩАЯ МИССИЯ</span>
          </button>

          <button
            onClick={resetToMenu}
            className="py-2.5 px-4 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] font-mono text-xs text-[#7f8d99] hover:text-[#dce3e8] flex items-center justify-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>В ТЕРМИНАЛ</span>
          </button>
        </div>
      </div>

      {/* Right: Reveal Map */}
      <div className="relative flex-1 min-h-[340px]">
        <div ref={mapRef} className="w-full h-full" />
        <div className="pointer-events-none absolute top-3 left-3 z-[800] px-3 py-1.5 rounded-[2px] bg-[#090b0c]/90 border border-[#242c33] font-mono text-[11px] text-[#dce3e8] tabular-nums">
          {timedOut || !strike
            ? 'КАРТА ОБЪЕКТИВНОГО КОНТРОЛЯ // ВРЕМЯ ВЫШЛО (ЦЕЛЬ ПЕРЕДИСЛОЦИРОВАНА)'
            : `КАРТА ОБЪЕКТИВНОГО КОНТРОЛЯ // ОТКЛОНЕНИЕ: ${formatDist(strike.distanceToTargetMeters)}`}
        </div>
      </div>
    </div>
  );
};
