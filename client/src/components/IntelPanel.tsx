import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Cloud,
  Compass,
  Contrast,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  Radar,
  RotateCcw,
  Ruler,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { unlockSarImage } from '../services/api';
import { IntelFilterMode, useGameStore } from '../store/gameStore';
import { ISR_COSTS } from '../types/game';

export const IntelPanel: React.FC = () => {
  const {
    mission,
    isrBudget,
    sarUnlocked,
    sarImageUrl,
    operatorNotes,
    intelFilter,
    cycleIntelFilter,
    unlockSarSuccess,
    setOperatorNotes,
    setErrorMessage,
  } = useGameStore();

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  const [sarActive, setSarActive] = useState(false);
  const [sarLoading, setSarLoading] = useState(false);
  const [rulerActive, setRulerActive] = useState(false);
  const [rulerPts, setRulerPts] = useState<Array<{ x: number; y: number }>>([]);
  const [cluesOpen, setCluesOpen] = useState(true);
  const [collapsed, setCollapsed] = useState(false);

  const imgBoxRef = useRef<HTMLDivElement>(null);

  const cloudPuffs = useMemo(() => {
    if (!mission || mission.cloudCover <= 0) return [];
    let seed = mission.missionId
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0) * 17, 1337);
    const nextRand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const count = Math.max(5, Math.round(mission.cloudCover * 26));
    const puffs = [];
    for (let i = 0; i < count; i++) {
      puffs.push({
        cx: 12 + nextRand() * 76,
        cy: 12 + nextRand() * 76,
        rx: 12 + nextRand() * 18,
        ry: 8 + nextRand() * 13,
        opacity: Math.min(0.92, 0.55 + mission.cloudCover * 0.8 + nextRand() * 0.15),
      });
    }
    return puffs;
  }, [mission?.missionId, mission?.cloudCover]);

  if (!mission) return null;

  const filterCss: Record<IntelFilterMode, string> = {
    normal: 'contrast(1.06) saturate(0.92)',
    contrast: 'contrast(1.65) brightness(1.08) saturate(0.8)',
    invert: 'invert(1) contrast(1.3) grayscale(0.6)',
    night: 'grayscale(1) sepia(1) hue-rotate(85deg) saturate(2.2) contrast(1.3)',
  };

  const sarFilterCss =
    'grayscale(1) contrast(2.05) brightness(0.92) sepia(0.3) hue-rotate(145deg) saturate(1.7)';

  const handleRequestSar = async () => {
    if (sarUnlocked) {
      setSarActive((v) => !v);
      return;
    }
    if (isrBudget < ISR_COSTS.sar) {
      setErrorMessage(`Недостаточно очков разведки (требуется ${ISR_COSTS.sar} ISR).`);
      return;
    }
    setSarLoading(true);
    setErrorMessage(null);
    try {
      const res = await unlockSarImage(mission.missionId);
      unlockSarSuccess(res.sarImageUrl, res.isrBudget);
      setSarActive(true);
    } catch (err) {
      setErrorMessage(`Ошибка заказа SAR: ${(err as Error).message}`);
    } finally {
      setSarLoading(false);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (rulerActive) {
      const rect = imgBoxRef.current?.getBoundingClientRect();
      if (!rect) return;
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      setRulerPts((prev) => (prev.length >= 2 ? [{ x: nx, y: ny }] : [...prev, { x: nx, y: ny }]));
      return;
    }
    setDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return;
    setPan({
      x: dragStart.current.panX + (e.clientX - dragStart.current.x),
      y: dragStart.current.panY + (e.clientY - dragStart.current.y),
    });
  };

  const handleMouseUp = () => setDragging(false);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.2 : -0.2;
    setZoom((z) => Math.max(1, Math.min(4.5, Math.round((z + delta) * 10) / 10)));
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRulerPts([]);
  };

  let measuredMeters: number | null = null;
  if (rulerPts.length === 2) {
    const dx = rulerPts[1].x - rulerPts[0].x;
    const dy = rulerPts[1].y - rulerPts[0].y;
    const frac = Math.sqrt(dx * dx + dy * dy);
    measuredMeters = Math.round((frac * mission.intelScaleMeters) / zoom);
  }

  const scaleBarMeters = Math.round((mission.intelScaleMeters * 0.2) / zoom);

  if (collapsed) {
    return (
      <div className="w-10 shrink-0 bg-[#101417] border-r border-[#242c33] flex flex-col items-center py-3 gap-3">
        <button
          onClick={() => setCollapsed(false)}
          className="p-1.5 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]"
          title="Развернуть панель разведснимка"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
        <div
          className="font-mono text-[10px] tracking-[0.16em] text-[#4e5b66]"
          style={{ writingMode: 'vertical-rl' }}
        >
          TARGET INTEL
        </div>
      </div>
    );
  }

  return (
    <aside className="w-full md:w-[385px] lg:w-[420px] shrink-0 bg-[#101417] border-r border-[#242c33] flex flex-col h-full overflow-hidden">
      {/* Panel Header */}
      <div className="px-3.5 py-2 bg-[#161b1f] border-b border-[#242c33] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold text-[#dce3e8] tracking-wider">
            <span className="w-1.5 h-1.5 bg-[#c93b3b]" />
            <span className="truncate">TARGET INTEL // СПУТНИК</span>
          </div>
          <div className="font-mono text-[10px] text-[#d49a2a] truncate">
            {mission.regionHint} · {mission.categoryLabel}
          </div>
        </div>
        <button
          onClick={() => setCollapsed(true)}
          className="p-1 rounded-[2px] bg-[#101417] hover:border-[#394652] border border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]"
          title="Свернуть панель"
        >
          <Minimize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Satellite Image Viewport with technical corner brackets */}
      <div className="p-3 border-b border-[#242c33] space-y-2">
        <div
          ref={imgBoxRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onWheel={handleWheel}
          className={`c4-brackets relative aspect-square w-full rounded-[2px] overflow-hidden bg-[#090b0c] border border-[#242c33] select-none ${
            rulerActive ? 'cursor-crosshair' : dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <img
            src={sarActive && sarImageUrl ? sarImageUrl : mission.intelImageUrl}
            alt="Спутниковый разведснимок цели"
            draggable={false}
            className="w-full h-full object-cover transition-transform duration-75"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              filter: sarActive ? sarFilterCss : filterCss[intelFilter],
            }}
          />

          {/* Procedural Cloud Cover Overlay (removed in SAR mode) */}
          {!sarActive && mission.cloudCover > 0 && cloudPuffs.length > 0 && (
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full transition-transform duration-75"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
            >
              <defs>
                <filter id="intel-cloud-blur" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="4.5" />
                </filter>
              </defs>
              <g filter="url(#intel-cloud-blur)">
                {cloudPuffs.map((p, idx) => (
                  <ellipse
                    key={idx}
                    cx={p.cx}
                    cy={p.cy}
                    rx={p.rx}
                    ry={p.ry}
                    fill="#dce3e8"
                    fillOpacity={p.opacity}
                  />
                ))}
              </g>
            </svg>
          )}

          {/* Tactical grid & scanlines overlay */}
          <div className="absolute inset-0 scanlines opacity-35" />
          <div
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'linear-gradient(rgba(127,141,153,0.35) 1px, transparent 1px), linear-gradient(90deg, rgba(127,141,153,0.35) 1px, transparent 1px)',
              backgroundSize: '25% 25%',
            }}
          />

          {/* Ruler SVG overlay */}
          {rulerPts.length > 0 && (
            <svg className="pointer-events-none absolute inset-0 w-full h-full">
              {rulerPts.map((pt, idx) => (
                <circle
                  key={idx}
                  cx={`${pt.x * 100}%`}
                  cy={`${pt.y * 100}%`}
                  r="4"
                  fill="#d49a2a"
                  stroke="#090b0c"
                  strokeWidth="1.5"
                />
              ))}
              {rulerPts.length === 2 && (
                <line
                  x1={`${rulerPts[0].x * 100}%`}
                  y1={`${rulerPts[0].y * 100}%`}
                  x2={`${rulerPts[1].x * 100}%`}
                  y2={`${rulerPts[1].y * 100}%`}
                  stroke="#d49a2a"
                  strokeWidth="2"
                  strokeDasharray="5 3"
                />
              )}
            </svg>
          )}

          {/* Top-left HUD metadata */}
          <div className="pointer-events-none absolute top-3 left-3 px-2 py-1 rounded-[2px] bg-[#090b0c]/85 border border-[#242c33] font-mono text-[10px] text-[#dce3e8] space-y-0.5 tabular-nums">
            <div className={sarActive ? 'text-[#4ca674] font-semibold' : ''}>
              {sarActive ? 'SAT-SAR // ALL-WEATHER' : 'SAT-EO // NO COORDS'}
            </div>
            <div className="text-[#7f8d99] flex items-center gap-2">
              <span>{mission.intelCapturedAt}</span>
              {!sarActive && mission.cloudCover > 0 && (
                <span className="inline-flex items-center gap-1 text-[#d49a2a]">
                  <Cloud className="w-3 h-3" />
                  {Math.round(mission.cloudCover * 100)}%
                </span>
              )}
            </div>
          </div>

          {/* Top-right North Azimuth */}
          <div className="pointer-events-none absolute top-3 right-3 px-2 py-1 rounded-[2px] bg-[#090b0c]/85 border border-[#242c33] font-mono text-[10px] text-[#dce3e8] flex items-center gap-1 tabular-nums">
            <Compass
              className="w-3 h-3 text-[#d49a2a]"
              style={{ transform: `rotate(${mission.intelNorthAzimuthDeg}deg)` }}
            />
            <span>
              N {mission.intelNorthAzimuthDeg >= 0 ? `+${mission.intelNorthAzimuthDeg}` : mission.intelNorthAzimuthDeg}°
            </span>
          </div>

          {/* Bottom-left Scale Bar */}
          <div className="pointer-events-none absolute bottom-3 left-3 px-2 py-1 rounded-[2px] bg-[#090b0c]/85 border border-[#242c33] font-mono text-[10px] text-[#dce3e8] tabular-nums">
            <div className="flex items-center gap-2">
              <div className="w-16 h-1.5 border-x border-b border-[#4ca674]" />
              <span>~{scaleBarMeters} м</span>
            </div>
          </div>

          {/* Bottom-right Zoom & Ruler readout */}
          <div className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-1.5 tabular-nums">
            {measuredMeters !== null && (
              <span className="px-2 py-1 rounded-[2px] bg-[#1f1a10]/95 border border-[#d49a2a] font-mono text-[10px] font-semibold text-[#d49a2a] inline-flex items-center gap-1">
                <Ruler className="w-3 h-3" />
                {measuredMeters} м
              </span>
            )}
            <span className="px-2 py-1 rounded-[2px] bg-[#090b0c]/85 border border-[#242c33] font-mono text-[10px] text-[#7f8d99]">
              {zoom.toFixed(1)}x
            </span>
          </div>
        </div>

        {/* Image Toolbar */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setZoom((z) => Math.min(4.5, Math.round((z + 0.4) * 10) / 10))}
              className="p-1.5 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]"
              title="Приблизить"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.4) * 10) / 10))}
              className="p-1.5 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]"
              title="Отдалить"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={resetView}
              className="p-1.5 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]"
              title="Сбросить масштаб и линейку"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => {
                setRulerActive((v) => !v);
                setRulerPts([]);
              }}
              className={`px-2 py-1.5 rounded-[2px] border font-mono text-[10px] flex items-center gap-1 transition-colors ${
                rulerActive
                  ? 'bg-[#1f1a10] border-[#d49a2a] text-[#d49a2a]'
                  : 'bg-[#161b1f] hover:border-[#394652] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
              }`}
              title="Измерительная линейка на снимке"
            >
              <Ruler className="w-3.5 h-3.5" />
              <span>ЛИНЕЙКА</span>
            </button>

            <button
              onClick={cycleIntelFilter}
              disabled={sarActive}
              className="px-2 py-1.5 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] font-mono text-[10px] text-[#dce3e8] flex items-center gap-1 disabled:opacity-40"
              title="Цикл спектральных фильтров [Space]"
            >
              <Contrast className="w-3.5 h-3.5 text-[#d49a2a]" />
              <span className="uppercase">{intelFilter}</span>
              <span className="text-[9px] text-[#4e5b66]">[SPC]</span>
            </button>
          </div>
        </div>

        {/* SAR Unlock / Toggle Bar */}
        {(mission.cloudCover > 0 || sarUnlocked) && (
          <button
            onClick={handleRequestSar}
            disabled={sarLoading || (!sarUnlocked && isrBudget < ISR_COSTS.sar)}
            className={`w-full py-1.5 px-3 rounded-[2px] border font-mono text-[11px] font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-40 ${
              sarActive
                ? 'bg-[#122019] border-[#4ca674] text-[#4ca674]'
                : sarUnlocked
                  ? 'bg-[#161b1f] hover:border-[#4ca674] border-[#242c33] text-[#dce3e8]'
                  : 'bg-[#1f1a10] hover:border-[#d49a2a] border-[#d49a2a]/60 text-[#d49a2a]'
            }`}
          >
            {sarLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : sarActive ? (
              <Cloud className="w-3.5 h-3.5" />
            ) : (
              <Radar className="w-3.5 h-3.5" />
            )}
            <span>
              {sarUnlocked
                ? sarActive
                  ? 'ПЕРЕКЛЮЧИТЬ НА ОПТИКУ (EO)'
                  : 'ВКЛЮЧИТЬ РЕЖИМ SAR (БЕЗ ОБЛАКОВ)'
                : `ЗАКАЗАТЬ SAR (-${ISR_COSTS.sar} ISR) — СКВОЗЬ ОБЛАКА`}
            </span>
          </button>
        )}
      </div>

      {/* Scrollable Intel Clues & Notes */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        <div className="rounded-[2px] bg-[#161b1f] border border-[#242c33] overflow-hidden">
          <button
            onClick={() => setCluesOpen((v) => !v)}
            className="w-full px-3 py-2 flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-wider text-[#dce3e8] hover:bg-[#1c2329]"
          >
            <span>РАЗВЕДПРИЗНАКИ И БРИФИНГ</span>
            {cluesOpen ? <ChevronUp className="w-3.5 h-3.5 text-[#7f8d99]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#7f8d99]" />}
          </button>
          {cluesOpen && (
            <div className="px-3 pb-3 space-y-2 text-xs text-[#dce3e8] border-t border-[#242c33] pt-2">
              <p className="text-[#7f8d99] leading-relaxed">{mission.briefing}</p>
              <ul className="space-y-1">
                {mission.clues.map((clue, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-[11px] text-[#dce3e8]">
                    <span className="text-[#d49a2a] font-mono">▸</span>
                    <span>{clue}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-[#7f8d99]">
            <FileText className="w-3.5 h-3.5" />
            <span>ЗАМЕТКИ ОПЕРАТОРА</span>
          </label>
          <textarea
            value={operatorNotes}
            onChange={(e) => setOperatorNotes(e.target.value)}
            rows={3}
            placeholder="Ориентиры, азимут ВПП, ближайшие дороги..."
            className="w-full p-2.5 rounded-[2px] bg-[#090b0c] border border-[#242c33] focus:border-[#394652] focus:outline-none font-mono text-xs text-[#dce3e8] placeholder:text-[#4e5b66] resize-none"
          />
        </div>
      </div>
    </aside>
  );
};
