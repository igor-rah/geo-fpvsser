import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  Clock,
  Crosshair,
  Eye,
  Globe2,
  Loader2,
  Lock,
  Rocket,
  Shield,
  Target,
} from 'lucide-react';
import { startMission } from '../services/api';
import { useGameStore } from '../store/gameStore';
import { Faction } from '../types/game';

const DIFFICULTY_BADGE: Record<string, { label: string; cls: string }> = {
  easy: {
    label: 'СТАНДАРТ',
    cls: 'bg-[#161b1f] text-[#4ca674] border-[#4ca674]/50',
  },
  medium: {
    label: 'СЛОЖНАЯ',
    cls: 'bg-[#161b1f] text-[#d49a2a] border-[#d49a2a]/60',
  },
  hard: {
    label: 'СЕКРЕТНО',
    cls: 'bg-[#1f1212] text-[#c93b3b] border-[#c93b3b]/70',
  },
};

export const FactionSelect: React.FC = () => {
  const {
    phase,
    factions,
    selectedFaction,
    mission,
    completedTargetIds,
    selectFaction,
    setMissionBriefing,
    beginOsintPhase,
    resetToMenu,
    setErrorMessage,
  } = useGameStore();

  const [previewId, setPreviewId] = useState<string | null>(selectedFaction?.id || null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (factions.length > 0 && (!previewId || !factions.some((f) => f.id === previewId))) {
      setPreviewId(selectedFaction?.id || factions[0].id);
    }
  }, [factions, previewId, selectedFaction]);

  const activeFaction: Faction | null =
    factions.find((f) => f.id === previewId) || factions[0] || null;

  const handleDeployFaction = async (faction: Faction) => {
    selectFaction(faction);
    setLoading(true);
    setErrorMessage(null);
    try {
      const brief = await startMission(faction.id, completedTargetIds);
      setMissionBriefing(brief);
    } catch (err) {
      setErrorMessage(`Не удалось загрузить миссию: ${(err as Error).message}`);
    } finally {
      setLoading(false);
    }
  };

  // =========================================================================
  // MISSION BRIEFING TERMINAL
  // =========================================================================
  if (phase === 'briefing' && mission && selectedFaction) {
    const diff = DIFFICULTY_BADGE[mission.difficulty] || DIFFICULTY_BADGE.medium;
    return (
      <div className="flex-1 overflow-y-auto bg-[#090b0c] flex items-center justify-center p-4 md:p-6">
        <div className="w-full max-w-4xl bg-[#101417] border border-[#242c33] rounded-[2px] overflow-hidden">
          {/* Header */}
          <div className="px-5 py-3.5 bg-[#161b1f] border-b border-[#242c33] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="w-9 h-9 rounded-[2px] bg-[#090b0c] border border-[#394652] flex items-center justify-center font-mono text-base font-semibold text-[#d49a2a]">
                {selectedFaction.emblem}
              </span>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7f8d99]">
                  {selectedFaction.code} // БОЕВОЕ РАСПОРЯЖЕНИЕ // ID {mission.missionId.slice(0, 8).toUpperCase()}
                </div>
                <h2 className="c4-heading text-xl font-bold text-[#dce3e8]">
                  {mission.categoryLabel}
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-2 font-mono text-[11px]">
              <span className={`px-2 py-0.5 rounded-[2px] border ${diff.cls}`}>{diff.label}</span>
              <span className="px-2 py-0.5 rounded-[2px] bg-[#1f1212] border border-[#c93b3b]/70 text-[#c93b3b] font-semibold">
                ПРИОРИТЕТ: {mission.priority}
              </span>
            </div>
          </div>

          {/* Body */}
          <div className="p-5 space-y-4">
            <div className="p-4 rounded-[2px] bg-[#090b0c] border border-[#242c33] space-y-2">
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-[#d49a2a]">
                <Globe2 className="w-3.5 h-3.5" />
                <span>СЕКТОР ПОИСКА: {mission.regionHint}</span>
              </div>
              <p className="text-sm text-[#dce3e8] leading-relaxed">{mission.briefing}</p>
            </div>

            {/* Parameters Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-[2px] bg-[#161b1f] border border-[#242c33] flex items-center gap-3">
                <Clock className="w-4 h-4 text-[#d49a2a] shrink-0" />
                <div>
                  <div className="font-mono text-[10px] text-[#7f8d99] uppercase">ЛИМИТ ВРЕМЕНИ</div>
                  <div className="font-mono text-sm font-semibold text-[#dce3e8] tabular-nums">
                    {Math.floor(mission.timeLimitSeconds / 60)}м{' '}
                    {String(mission.timeLimitSeconds % 60).padStart(2, '0')}с
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-[2px] bg-[#161b1f] border border-[#242c33] flex items-center gap-3">
                <Eye className="w-4 h-4 text-[#4ca674] shrink-0" />
                <div>
                  <div className="font-mono text-[10px] text-[#7f8d99] uppercase">РЕСУРСЫ ISR / БК</div>
                  <div className="font-mono text-sm font-semibold text-[#dce3e8] tabular-nums">
                    {mission.isrBudget} ISR · БК {mission.ammo.fpv + mission.ammo.missile} ЕД.
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-[2px] bg-[#161b1f] border border-[#242c33] flex items-center gap-3">
                <AlertTriangle className="w-4 h-4 text-[#c93b3b] shrink-0" />
                <div>
                  <div className="font-mono text-[10px] text-[#7f8d99] uppercase">ПРОТОКОЛ BDA</div>
                  <div className="font-mono text-sm font-semibold text-[#dce3e8]">
                    OSINT-верификация
                  </div>
                </div>
              </div>
            </div>

            {/* Available Arsenal Table */}
            <div className="border border-[#242c33] rounded-[2px] overflow-hidden">
              <div className="px-3 py-2 bg-[#161b1f] border-b border-[#242c33] font-mono text-[10px] uppercase tracking-widest text-[#7f8d99]">
                ВЫДЕЛЕННЫЕ СРЕДСТВА ПОРАЖЕНИЯ
              </div>
              <table className="w-full text-left border-collapse font-mono text-xs">
                <thead>
                  <tr className="bg-[#090b0c] border-b border-[#242c33] text-[10px] text-[#4e5b66] uppercase">
                    <th className="py-2 px-3">СИСТЕМА</th>
                    <th className="py-2 px-3">ИНДЕКС</th>
                    <th className="py-2 px-3 text-right">РАДИУС</th>
                    <th className="py-2 px-3 text-right">КВО</th>
                    <th className="py-2 px-3 text-right">ПРОФИЛЬ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242c33]">
                  {mission.weapons.map((w) => (
                    <tr key={w.id} className="bg-[#101417]">
                      <td className="py-2.5 px-3 font-sans text-xs font-medium text-[#dce3e8]">
                        <div className="flex items-center gap-2">
                          {w.id === 'fpv' ? (
                            <Crosshair className="w-3.5 h-3.5 text-[#4ca674] shrink-0" />
                          ) : (
                            <Rocket className="w-3.5 h-3.5 text-[#d49a2a] shrink-0" />
                          )}
                          <span>{w.name}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-[#7f8d99]">{w.designation}</td>
                      <td className="py-2.5 px-3 text-right text-[#dce3e8] tabular-nums">
                        {w.blastRadiusMeters} м
                      </td>
                      <td className="py-2.5 px-3 text-right text-[#d49a2a] tabular-nums">
                        ±{w.cepMeters} м
                      </td>
                      <td className="py-2.5 px-3 text-right text-[#7f8d99] uppercase">
                        {w.cameraMode === 'fpv' ? 'FPV / EO' : 'SAT / BDA'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#242c33]">
              <button
                onClick={resetToMenu}
                className="px-4 py-2 rounded-[2px] bg-[#161b1f] hover:bg-[#1f262c] border border-[#242c33] hover:border-[#394652] font-mono text-xs text-[#7f8d99] hover:text-[#dce3e8] transition-colors"
              >
                ← СМЕНИТЬ ВЕДОМСТВО
              </button>
              <button
                onClick={beginOsintPhase}
                className="flex items-center gap-2 px-6 py-2.5 rounded-[2px] bg-[#d49a2a] hover:bg-[#e0a838] font-mono text-xs font-bold uppercase tracking-wider text-[#090b0c] transition-colors"
              >
                <Target className="w-4 h-4" />
                <span>ПРИСТУПИТЬ К РАЗВЕДКЕ</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2-COLUMN C4ISR COMMAND TERMINAL (FACTION REGISTRY + DOSSIER)
  // =========================================================================
  return (
    <div className="flex-1 flex flex-col bg-[#090b0c] overflow-hidden">
      {/* Terminal Sub-header Strip */}
      <div className="px-4 py-2 bg-[#101417] border-b border-[#242c33] flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
        <div className="flex items-center gap-2.5">
          <Shield className="w-3.5 h-3.5 text-[#d49a2a]" />
          <span className="c4-heading text-sm font-bold text-[#dce3e8]">
            ОПЕРАТИВНЫЙ ТЕРМИНАЛ ДОПУСКА // C4ISR-OSINT
          </span>
        </div>
        <div className="flex items-center gap-4 text-[10px] text-[#7f8d99] tabular-nums">
          <span>
            РЕЕСТР СЛУЖБ: <strong className="text-[#dce3e8]">{factions.length}</strong>
          </span>
          <span className="hidden sm:inline text-[#4ca674]">КАНАЛ: ЗАШИФРОВАН</span>
        </div>
      </div>

      {factions.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 font-mono text-xs text-[#7f8d99]">
          <Loader2 className="w-5 h-5 animate-spin text-[#d49a2a]" />
          <span>СИНХРОНИЗАЦИЯ С КОМАНДНЫМ СЕРВЕРОМ...</span>
        </div>
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          {/* LEFT COLUMN: Compact Intelligence Agencies Registry */}
          <div className="w-full lg:w-[400px] xl:w-[440px] shrink-0 bg-[#101417] border-b lg:border-b-0 lg:border-r border-[#242c33] flex flex-col overflow-hidden">
            <div className="px-3.5 py-2 bg-[#161b1f] border-b border-[#242c33] grid grid-cols-[64px_1fr_54px] gap-2 font-mono text-[10px] uppercase tracking-wider text-[#4e5b66]">
              <span>КОД</span>
              <span>РАЗВЕДСЛУЖБА / РЕГИОН</span>
              <span className="text-right">ЦЕЛИ</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#242c33]">
              {factions.map((faction) => {
                const isSelected = activeFaction?.id === faction.id;
                return (
                  <button
                    key={faction.id}
                    type="button"
                    onClick={() => setPreviewId(faction.id)}
                    className={`w-full text-left px-3.5 py-3 grid grid-cols-[64px_1fr_54px] items-center gap-2 transition-colors border-l-2 ${
                      isSelected
                        ? 'bg-[#161b1f] border-l-[#d49a2a]'
                        : 'bg-[#101417] hover:bg-[#14191d] border-l-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono text-xs font-semibold ${
                          isSelected ? 'text-[#d49a2a]' : 'text-[#7f8d99]'
                        }`}
                      >
                        {faction.code}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <div
                        className={`text-xs font-semibold truncate ${
                          isSelected ? 'text-[#dce3e8]' : 'text-[#b5c0c9]'
                        }`}
                      >
                        {faction.name}
                      </div>
                      <div className="font-mono text-[10px] text-[#7f8d99] truncate">
                        {faction.region}
                      </div>
                    </div>

                    <div className="text-right font-mono text-xs font-semibold tabular-nums text-[#dce3e8]">
                      {String(faction.missionCount).padStart(2, '0')}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="px-3.5 py-2 bg-[#090b0c] border-t border-[#242c33] font-mono text-[10px] text-[#4e5b66]">
              ВЫБЕРИТЕ ПОДРАЗДЕЛЕНИЕ ДЛЯ ПРОСМОТРА ДОСЬЕ И ТТХ ВООРУЖЕНИЯ
            </div>
          </div>

          {/* RIGHT COLUMN: Detailed Faction Dossier */}
          {activeFaction && (
            <div className="flex-1 overflow-y-auto bg-[#090b0c] p-5 lg:p-7 flex flex-col justify-between gap-6">
              <div className="max-w-3xl space-y-5">
                {/* Dossier Header */}
                <div className="pb-4 border-b border-[#242c33] flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="w-12 h-12 rounded-[2px] bg-[#101417] border border-[#394652] flex items-center justify-center font-mono text-xl font-bold text-[#d49a2a] shrink-0">
                      {activeFaction.emblem}
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#d49a2a]">
                        ДОСЬЕ // {activeFaction.code} // {activeFaction.region}
                      </div>
                      <h1 className="c4-heading text-2xl md:text-3xl font-bold text-[#dce3e8] mt-0.5 leading-tight">
                        {activeFaction.name}
                      </h1>
                    </div>
                  </div>

                  <div className="px-3 py-1.5 rounded-[2px] bg-[#101417] border border-[#242c33] font-mono text-[11px] tabular-nums">
                    <span className="text-[#7f8d99]">ЦЕЛЕЙ В БАЗЕ: </span>
                    <span className="text-[#4ca674] font-semibold">
                      {activeFaction.missionCount}
                    </span>
                  </div>
                </div>

                {/* Operational Brief */}
                <div className="p-4 rounded-[2px] bg-[#101417] border border-[#242c33] space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-[#4e5b66]">
                    ОПЕРАТИВНЫЙ МАНДАТ
                  </div>
                  <p className="text-sm text-[#dce3e8] leading-relaxed">
                    {activeFaction.description}
                  </p>
                </div>

                {/* Opponents List */}
                <div className="p-4 rounded-[2px] bg-[#101417] border border-[#242c33] space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-widest text-[#4e5b66]">
                    ПРИОРИТЕТНЫЕ ОБЪЕКТЫ И ОППОНЕНТЫ
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeFaction.opponentNames.map((opp) => (
                      <span
                        key={opp}
                        className="px-2.5 py-1 rounded-[2px] bg-[#161b1f] border border-[#242c33] font-mono text-[11px] text-[#dce3e8]"
                      >
                        {opp}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Weapons TTX Table */}
                <div className="border border-[#242c33] rounded-[2px] overflow-hidden bg-[#101417]">
                  <div className="px-4 py-2 bg-[#161b1f] border-b border-[#242c33] font-mono text-[10px] uppercase tracking-widest text-[#7f8d99]">
                    ТАБЛИЦА ТТХ ШТАТНОГО ВООРУЖЕНИЯ
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse font-mono text-xs">
                      <thead>
                        <tr className="bg-[#090b0c] border-b border-[#242c33] text-[10px] text-[#4e5b66] uppercase">
                          <th className="py-2 px-3.5">КОМПЛЕКС</th>
                          <th className="py-2 px-3">ИНДЕКС</th>
                          <th className="py-2 px-3 text-right">РАДИУС</th>
                          <th className="py-2 px-3 text-right">КВО</th>
                          <th className="py-2 px-3 text-right">ПОДЛЁТ</th>
                          <th className="py-2 px-3.5 text-right">ПРОФИЛЬ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#242c33]">
                        {activeFaction.weapons.map((w) => (
                          <tr key={w.id} className="hover:bg-[#161b1f]/60">
                            <td className="py-2.5 px-3.5">
                              <div className="font-sans text-xs font-semibold text-[#dce3e8] flex items-center gap-2">
                                {w.id === 'fpv' ? (
                                  <Crosshair className="w-3.5 h-3.5 text-[#4ca674] shrink-0" />
                                ) : (
                                  <Rocket className="w-3.5 h-3.5 text-[#d49a2a] shrink-0" />
                                )}
                                <span>{w.name}</span>
                              </div>
                              <div className="font-sans text-[11px] text-[#7f8d99] mt-0.5 leading-snug">
                                {w.description}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-[#7f8d99] whitespace-nowrap">
                              {w.designation}
                            </td>
                            <td className="py-2.5 px-3 text-right text-[#dce3e8] tabular-nums whitespace-nowrap">
                              {w.blastRadiusMeters} м
                            </td>
                            <td className="py-2.5 px-3 text-right text-[#d49a2a] tabular-nums whitespace-nowrap">
                              ±{w.cepMeters} м
                            </td>
                            <td className="py-2.5 px-3 text-right text-[#7f8d99] tabular-nums whitespace-nowrap">
                              {w.flightTimeSeconds} с
                            </td>
                            <td className="py-2.5 px-3.5 text-right text-[#4ca674] uppercase whitespace-nowrap">
                              {w.cameraMode === 'fpv' ? 'FPV / НИЗК.' : 'SAT / ВЫС.'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Bottom Authorization Bar */}
              <div className="max-w-3xl pt-4 border-t border-[#242c33] flex flex-wrap items-center justify-between gap-4">
                <div className="font-mono text-[10px] text-[#4e5b66] space-y-0.5">
                  <div>ДОПУСК: LEVEL-4 // OSINT-ГЕОЛОКАЦИЯ И ЦЕЛЕУКАЗАНИЕ</div>
                  <div>НАЖМИТЕ [?] В ЛЮБОЙ МОМЕНТ ДЛЯ СПРАВКИ ПО ГОРЯЧИМ КЛАВИШАМ</div>
                </div>

                <button
                  disabled={loading}
                  onClick={() => handleDeployFaction(activeFaction)}
                  className="px-6 py-3 rounded-[2px] bg-[#d49a2a] hover:bg-[#e0a838] disabled:opacity-50 font-mono text-xs font-bold uppercase tracking-wider text-[#090b0c] flex items-center gap-2.5 transition-colors"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>ЗАГРУЗКА ОПЕРАЦИИ...</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>АВТОРИЗОВАТЬ ДОСТУП И НАЧАТЬ</span>
                      <ChevronRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
