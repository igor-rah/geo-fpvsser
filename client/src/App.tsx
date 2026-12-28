import React, { useEffect, useRef } from 'react';
import { AlertCircle, Keyboard, X } from 'lucide-react';
import { DebriefScreen } from './components/DebriefScreen';
import { FactionSelect } from './components/FactionSelect';
import { IntelPanel } from './components/IntelPanel';
import { PhoneDrawer } from './components/PhoneDrawer';
import { SettingsModal } from './components/SettingsModal';
import { StrikeScene3D } from './components/StrikeScene3D';
import { TacticalMap } from './components/TacticalMap';
import { TopBar } from './components/TopBar';
import { fetchFactions, requestMissionTimeout } from './services/api';
import { useGameStore } from './store/gameStore';

const HOTKEY_ROWS = [
  { key: '1', desc: 'Инструмент карты: Цель (Target Lock)' },
  { key: '2', desc: 'Инструмент карты: Вылет БПЛА-разведчика' },
  { key: '3', desc: 'Запрос SIGINT-пеленгации' },
  { key: '4', desc: 'Инструмент карты: Наземная панорама' },
  { key: '5', desc: 'Инструмент карты: Временная метка (WP)' },
  { key: '6', desc: 'Инструмент карты: Линейка дистанции' },
  { key: 'Space', desc: 'Цикл спектральных фильтров разведснимка' },
  { key: 'P', desc: 'Открыть / скрыть OSINT-телефон' },
  { key: 'M', desc: 'Включить / выключить звук' },
  { key: '?', desc: 'Показать / скрыть справку клавиш' },
  { key: 'Esc', desc: 'Закрыть модалки / сбросить инструмент' },
];

export const App: React.FC = () => {
  const {
    phase,
    mission,
    timeRemaining,
    strikeData,
    errorMessage,
    hotkeysOpen,
    setFactions,
    tickTimer,
    deliverPost,
    setDebrief,
    togglePhone,
    toggleMute,
    toggleHotkeys,
    setHotkeysOpen,
    setSettingsOpen,
    setActiveMapTool,
    triggerSigintHotkey,
    cycleIntelFilter,
    setErrorMessage,
  } = useGameStore();

  const timeoutTriggeredRef = useRef<string | null>(null);

  // Load factions on startup
  useEffect(() => {
    fetchFactions()
      .then(setFactions)
      .catch((err) => {
        setErrorMessage(
          `Сервер недоступен (${(err as Error).message}). Убедитесь, что запущен backend на порту 3001.`
        );
      });
  }, [setFactions, setErrorMessage]);

  // Mission countdown timer during OSINT phase
  useEffect(() => {
    if (phase !== 'osint') return;
    const id = setInterval(() => tickTimer(), 1000);
    return () => clearInterval(id);
  }, [phase, tickTimer]);

  // Auto-fail / relocate target when countdown reaches 00:00 in Phase 1 (OSINT)
  useEffect(() => {
    if (phase !== 'osint' || !mission || timeRemaining > 0) return;
    if (timeoutTriggeredRef.current === mission.missionId) return;
    timeoutTriggeredRef.current = mission.missionId;

    setErrorMessage('Время вышло — цель передислоцирована!');
    requestMissionTimeout(mission.missionId)
      .then((debrief) => {
        setDebrief(debrief);
      })
      .catch((err) => {
        setErrorMessage(`Время вышло, ошибка получения разбора: ${(err as Error).message}`);
      });
  }, [phase, mission, timeRemaining, setDebrief, setErrorMessage]);

  // Schedule staggered OSINT & civilian channel posts after strike detonation
  useEffect(() => {
    if (!strikeData || (phase !== 'strike' && phase !== 'fog_of_war')) return;

    const flightOffsetSec = strikeData.weapon.id === 'fpv' ? 7.5 : 6.2;
    const timers: ReturnType<typeof setTimeout>[] = [];

    for (const post of strikeData.posts) {
      const totalDelayMs = (flightOffsetSec + post.delaySeconds) * 1000;
      const t = setTimeout(() => {
        deliverPost(post);
      }, totalDelayMs);
      timers.push(t);
    }

    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, [strikeData?.missionId, strikeData?.strikeIndex]);

  // Global C4ISR Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || targetEl?.isContentEditable) {
        return;
      }

      const state = useGameStore.getState();

      // ? (or Shift+/) -> toggle hotkeys help modal
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        toggleHotkeys();
        return;
      }

      // Escape -> close modals & reset map tool to target
      if (e.key === 'Escape') {
        if (state.hotkeysOpen) setHotkeysOpen(false);
        if (state.settingsOpen) setSettingsOpen(false);
        if (state.phoneOpen) togglePhone(false);
        if (state.phase === 'osint' && state.activeMapTool !== 'target') {
          setActiveMapTool('target');
        }
        return;
      }

      // M / Ь -> Mute audio
      if (e.key === 'm' || e.key === 'M' || e.key === 'ь' || e.key === 'Ь') {
        e.preventDefault();
        toggleMute();
        return;
      }

      // P / З -> Toggle OSINT phone
      if (e.key === 'p' || e.key === 'P' || e.key === 'з' || e.key === 'З') {
        if (state.phase !== 'faction_select') {
          e.preventDefault();
          togglePhone();
        }
        return;
      }

      // OSINT Phase shortcuts: 1-6 & Space
      if (state.phase === 'osint') {
        if (e.code === 'Space') {
          e.preventDefault();
          cycleIntelFilter();
          return;
        }
        if (e.key === '1') {
          setActiveMapTool('target');
        } else if (e.key === '2') {
          setActiveMapTool('recon');
        } else if (e.key === '3') {
          triggerSigintHotkey();
        } else if (e.key === '4') {
          setActiveMapTool('streetview');
        } else if (e.key === '5') {
          setActiveMapTool('pin');
        } else if (e.key === '6') {
          setActiveMapTool('ruler');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    togglePhone,
    toggleMute,
    toggleHotkeys,
    setHotkeysOpen,
    setSettingsOpen,
    setActiveMapTool,
    triggerSigintHotkey,
    cycleIntelFilter,
  ]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090b0c] text-[#dce3e8] overflow-hidden">
      <TopBar />

      {/* Error Toast */}
      {errorMessage && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[1300] max-w-lg w-[calc(100%-32px)] bg-[#2a1212] border border-[#c93b3b] text-[#dce3e8] px-4 py-2.5 rounded-[2px] flex items-center justify-between gap-3 font-mono text-xs">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#c93b3b] shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            onClick={() => setErrorMessage(null)}
            className="p-1 text-[#7f8d99] hover:text-[#dce3e8]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Area by Phase */}
      <main className="flex-1 flex overflow-hidden relative">
        {(phase === 'faction_select' || phase === 'briefing') && <FactionSelect />}

        {phase === 'osint' && (
          <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
            <IntelPanel />
            <TacticalMap />
          </div>
        )}

        {(phase === 'strike' || phase === 'fog_of_war') && <StrikeScene3D />}

        {phase === 'debrief' && <DebriefScreen />}
      </main>

      {/* Always-available Slide-out OSINT Phone */}
      <PhoneDrawer />

      {/* Settings Modal */}
      <SettingsModal />

      {/* Compact Hotkeys Help Modal (?) */}
      {hotkeysOpen && (
        <div
          onClick={() => setHotkeysOpen(false)}
          className="fixed inset-0 z-[1250] bg-black/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#101417] border border-[#394652] rounded-[2px] overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-[#161b1f] border-b border-[#242c33] flex items-center justify-between">
              <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[#dce3e8]">
                <Keyboard className="w-4 h-4 text-[#d49a2a]" />
                <span>ГОРЯЧИЕ КЛАВИШИ ТЕРМИНАЛА</span>
              </div>
              <button
                onClick={() => setHotkeysOpen(false)}
                className="p-1 text-[#7f8d99] hover:text-[#dce3e8]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 divide-y divide-[#242c33] font-mono text-xs">
              {HOTKEY_ROWS.map((row) => (
                <div key={row.key} className="py-1.5 flex items-center justify-between gap-4">
                  <span className="text-[#7f8d99]">{row.desc}</span>
                  <kbd className="px-2 py-0.5 rounded-[2px] bg-[#090b0c] border border-[#394652] text-[#d49a2a] font-semibold shrink-0">
                    {row.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
