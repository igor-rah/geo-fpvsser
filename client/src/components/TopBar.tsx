import React from 'react';
import {
  Crosshair,
  HelpCircle,
  LogOut,
  Radar,
  Radio,
  Rocket,
  Settings,
  Smartphone,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useGameStore } from '../store/gameStore';

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const PHASE_LABELS: Record<string, string> = {
  faction_select: 'ДОПУСК // ВЫБОР ВЕДОМСТВА',
  briefing: 'БРИФИНГ ОПЕРАЦИИ',
  osint: 'ФАЗА 1 // OSINT-РАЗВЕДКА',
  strike: 'ФАЗА 2 // НАНЕСЕНИЕ УДАРА',
  fog_of_war: 'ФАЗА 3 // ТУМАН ВОЙНЫ (BDA)',
  debrief: 'РАЗБОР ОПЕРАЦИИ',
};

export const TopBar: React.FC = () => {
  const {
    phase,
    selectedFaction,
    timeRemaining,
    isrBudget,
    ammo,
    totalScore,
    missionsCompleted,
    soundMuted,
    unreadCount,
    phoneOpen,
    hotkeysOpen,
    googleMapsApiKey,
    toggleMute,
    setSettingsOpen,
    toggleHotkeys,
    togglePhone,
    resetToMenu,
  } = useGameStore();

  const isUrgent = phase === 'osint' && timeRemaining <= 30;
  const totalAmmo = ammo.fpv + ammo.missile;

  return (
    <header className="h-11 shrink-0 bg-[#101417] border-b border-[#242c33] px-3 flex items-center justify-between gap-2 z-40">
      {/* Left: Brand & Faction */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={resetToMenu}
          className="flex items-center gap-2 hover:opacity-85 transition-opacity"
          title="В главное меню"
        >
          <span className="w-7 h-7 rounded-[2px] bg-[#090b0c] border border-[#394652] flex items-center justify-center font-mono text-sm font-semibold text-[#d49a2a]">
            {selectedFaction?.emblem || '⌖'}
          </span>
          <div className="text-left leading-tight">
            <div className="c4-heading text-sm font-bold text-[#dce3e8]">GEO-FPVSSER</div>
            <div className="font-mono text-[9px] text-[#7f8d99] truncate max-w-[160px] uppercase">
              {selectedFaction ? selectedFaction.shortName : 'C4ISR TERMINAL'}
            </div>
          </div>
        </button>

        <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] bg-[#090b0c] border border-[#242c33] font-mono text-[10px] tracking-wider text-[#7f8d99]">
          <Radio className="w-3 h-3 text-[#4ca674]" />
          <span>{PHASE_LABELS[phase] || phase}</span>
        </div>
      </div>

      {/* Center: Live Telemetry (OSINT Phase) */}
      {phase === 'osint' && (
        <div className="flex items-center gap-1.5 tabular-nums">
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border font-mono text-xs font-semibold ${
              isUrgent
                ? 'bg-[#2a1212] border-[#c93b3b] text-[#c93b3b] animate-pulse'
                : 'bg-[#090b0c] border-[#242c33] text-[#d49a2a]'
            }`}
          >
            <Timer className="w-3.5 h-3.5" />
            <span>{formatTime(timeRemaining)}</span>
          </div>

          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border font-mono text-xs font-semibold ${
              isrBudget < 20
                ? 'bg-[#2a1212] border-[#c93b3b]/70 text-[#c93b3b]'
                : 'bg-[#090b0c] border-[#242c33] text-[#dce3e8]'
            }`}
            title="Бюджет разведки (ISR): Панорама 15 · SAR 20 · SIGINT 25 · БПЛА 35"
          >
            <Radar className="w-3.5 h-3.5 text-[#d49a2a]" />
            <span>ISR: {isrBudget}</span>
          </div>

          <div
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] bg-[#090b0c] border border-[#242c33] font-mono text-xs text-[#4ca674]"
            title={`Боекомплект: FPV ×${ammo.fpv}, Ракета ×${ammo.missile}`}
          >
            <Rocket className="w-3.5 h-3.5" />
            <span>БК: {totalAmmo}</span>
          </div>
        </div>
      )}

      {/* Right: Score, Mode, Hotkeys, Audio, Settings, Phone */}
      <div className="flex items-center gap-1.5">
        {missionsCompleted > 0 && (
          <div className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded-[2px] bg-[#090b0c] border border-[#242c33] font-mono text-[11px] text-[#4ca674] tabular-nums">
            <Crosshair className="w-3 h-3" />
            <span>{totalScore} PTS</span>
          </div>
        )}

        <button
          onClick={() => setSettingsOpen(true)}
          className="hidden lg:flex items-center gap-1.5 px-2 py-1 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] font-mono text-[10px] text-[#7f8d99] transition-colors"
          title="Настройки карт и API"
        >
          <span
            className={`w-1.5 h-1.5 ${googleMapsApiKey ? 'bg-[#4ca674]' : 'bg-[#d49a2a]'}`}
          />
          <span>{googleMapsApiKey ? 'GOOGLE MAPS' : 'OSM / ESRI'}</span>
        </button>

        <button
          onClick={toggleHotkeys}
          className={`p-1.5 rounded-[2px] border transition-colors ${
            hotkeysOpen
              ? 'bg-[#1f1a10] border-[#d49a2a] text-[#d49a2a]'
              : 'bg-[#161b1f] hover:border-[#394652] border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8]'
          }`}
          title="Справка по горячим клавишам [?]"
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={toggleMute}
          className="p-1.5 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8] transition-colors"
          title={soundMuted ? 'Включить звук [M]' : 'Выключить звук [M]'}
        >
          {soundMuted ? (
            <VolumeX className="w-3.5 h-3.5 text-[#c93b3b]" />
          ) : (
            <Volume2 className="w-3.5 h-3.5" />
          )}
        </button>

        <button
          onClick={() => setSettingsOpen(true)}
          className="p-1.5 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] text-[#7f8d99] hover:text-[#dce3e8] transition-colors"
          title="Настройки"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        {phase !== 'faction_select' && (
          <button
            onClick={() => togglePhone()}
            className={`relative flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border font-mono text-[11px] font-medium transition-colors ${
              phoneOpen
                ? 'bg-[#122019] border-[#4ca674] text-[#4ca674]'
                : 'bg-[#161b1f] hover:border-[#394652] border-[#242c33] text-[#dce3e8]'
            }`}
            title="Открыть телефон с OSINT-пабликами [P]"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">ТЕЛЕФОН</span>
            <span className="hidden md:inline text-[9px] text-[#4e5b66]">[P]</span>
            {unreadCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] px-1 rounded-[2px] bg-[#c93b3b] text-[#dce3e8] font-mono text-[9px] font-bold flex items-center justify-center tabular-nums">
                {unreadCount}
              </span>
            )}
          </button>
        )}

        {phase !== 'faction_select' && (
          <button
            onClick={resetToMenu}
            className="p-1.5 rounded-[2px] bg-[#161b1f] hover:bg-[#2a1212] border border-[#242c33] hover:border-[#c93b3b] text-[#7f8d99] hover:text-[#c93b3b] transition-colors"
            title="Выйти в терминал выбора"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </header>
  );
};
