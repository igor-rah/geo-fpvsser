import { create } from 'zustand';
import {
  AmmoState,
  DebriefResponse,
  Faction,
  FlightProfile,
  GamePhase,
  MapPin,
  NewsPost,
  PublicMissionBrief,
  ReconSortieResult,
  SigintPingResult,
  StrikeResponse,
  WeaponType,
} from '../types/game';
import { soundEngine } from '../services/sound';
import { CoordFormat } from '../utils/coordinates';

export type MapTool = 'target' | 'recon' | 'streetview' | 'pin' | 'ruler';
export type IntelFilterMode = 'normal' | 'contrast' | 'invert' | 'night';

const GOOGLE_KEY_STORAGE = 'geo_fpvsser_gmaps_key';

function loadInitialGoogleKey(): string {
  const envKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';
  if (envKey.trim()) return envKey.trim();
  try {
    return localStorage.getItem(GOOGLE_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

interface PushToast {
  id: string;
  channelName: string;
  preview: string;
}

export interface RadioReport {
  id: string;
  source: 'UAV' | 'SIGINT' | 'SAR';
  status?: 'CONTACT' | 'JAMMED_OR_LOST' | 'CLEAR' | 'INFO';
  text: string;
  time: string;
}

function nowTimeStr(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
}

interface GameState {
  phase: GamePhase;
  factions: Faction[];
  selectedFaction: Faction | null;
  mission: PublicMissionBrief | null;
  completedTargetIds: string[];
  totalScore: number;
  missionsCompleted: number;

  // OSINT phase state
  timeRemaining: number;
  isrBudget: number;
  ammo: AmmoState;
  sarUnlocked: boolean;
  sarImageUrl: string | null;
  reconSorties: ReconSortieResult[];
  sigintPings: SigintPingResult[];
  radioReports: RadioReport[];
  selectedWeapon: WeaponType;
  approachAzimuthDeg: number;
  flightProfile: FlightProfile;
  targetLock: { lat: number; lng: number } | null;
  pins: MapPin[];
  operatorNotes: string;

  // Strike & Fog of War state
  strikeData: StrikeResponse | null;
  strikeHistory: StrikeResponse[];
  capturedStrikeSnapshot: string | null;
  bdaAerialSnapshot: string | null;
  eyewitnessGroundSnapshot: string | null;
  deliveredPosts: NewsPost[];
  unreadCount: number;
  phoneOpen: boolean;
  pushToast: PushToast | null;

  // Debrief state
  debriefData: DebriefResponse | null;

  // Settings / UI
  soundMuted: boolean;
  settingsOpen: boolean;
  hotkeysOpen: boolean;
  activeMapTool: MapTool;
  sigintTriggerSeq: number;
  intelFilter: IntelFilterMode;
  coordFormat: CoordFormat;
  googleMapsApiKey: string;
  errorMessage: string | null;

  // Actions
  setFactions: (factions: Faction[]) => void;
  selectFaction: (faction: Faction) => void;
  setMissionBriefing: (mission: PublicMissionBrief) => void;
  beginOsintPhase: () => void;
  tickTimer: () => void;
  setIsrBudget: (budget: number) => void;
  unlockSarSuccess: (sarImageUrl: string, isrBudget: number) => void;
  addReconSortie: (sortie: ReconSortieResult, isrBudget: number) => void;
  addSigintPing: (ping: SigintPingResult, isrBudget: number) => void;
  setSelectedWeapon: (weapon: WeaponType) => void;
  setApproachAzimuthDeg: (deg: number) => void;
  setFlightProfile: (profile: FlightProfile) => void;
  setTargetLock: (coords: { lat: number; lng: number } | null) => void;
  addPin: (lat: number, lng: number) => void;
  removePin: (id: string) => void;
  clearPins: () => void;
  setOperatorNotes: (notes: string) => void;

  startStrikePhase: (strike: StrikeResponse) => void;
  setCapturedStrikeSnapshot: (dataUrl: string) => void;
  setStrikeSnapshots: (aerial: string | null, ground: string | null) => void;
  enterFogOfWar: () => void;
  returnForReattack: () => void;
  deliverPost: (post: NewsPost) => void;
  togglePhone: (force?: boolean) => void;
  clearPushToast: () => void;

  setDebrief: (debrief: DebriefResponse) => void;
  resetToMenu: () => void;
  toggleMute: () => void;
  setSettingsOpen: (open: boolean) => void;
  setHotkeysOpen: (open: boolean) => void;
  toggleHotkeys: () => void;
  setActiveMapTool: (tool: MapTool) => void;
  triggerSigintHotkey: () => void;
  setIntelFilter: (filter: IntelFilterMode) => void;
  cycleIntelFilter: () => void;
  cycleCoordFormat: () => void;
  setGoogleMapsApiKey: (key: string) => void;
  setErrorMessage: (msg: string | null) => void;
}

export const useGameStore = create<GameState>((set, get) => ({
  phase: 'faction_select',
  factions: [],
  selectedFaction: null,
  mission: null,
  completedTargetIds: [],
  totalScore: 0,
  missionsCompleted: 0,

  timeRemaining: 300,
  isrBudget: 100,
  ammo: { fpv: 1, missile: 1 },
  sarUnlocked: false,
  sarImageUrl: null,
  reconSorties: [],
  sigintPings: [],
  radioReports: [],
  selectedWeapon: 'fpv',
  approachAzimuthDeg: 225,
  flightProfile: 'low_altitude',
  targetLock: null,
  pins: [],
  operatorNotes: '',

  strikeData: null,
  strikeHistory: [],
  capturedStrikeSnapshot: null,
  bdaAerialSnapshot: null,
  eyewitnessGroundSnapshot: null,
  deliveredPosts: [],
  unreadCount: 0,
  phoneOpen: false,
  pushToast: null,

  debriefData: null,

  soundMuted: false,
  settingsOpen: false,
  hotkeysOpen: false,
  activeMapTool: 'target',
  sigintTriggerSeq: 0,
  intelFilter: 'normal',
  coordFormat: 'DD',
  googleMapsApiKey: loadInitialGoogleKey(),
  errorMessage: null,

  setFactions: (factions) => set({ factions }),

  selectFaction: (faction) => {
    soundEngine.playClick();
    set({ selectedFaction: faction });
  },

  setMissionBriefing: (mission) =>
    set({
      mission,
      phase: 'briefing',
      timeRemaining: mission.timeLimitSeconds,
      isrBudget: mission.isrBudget,
      ammo: { ...mission.ammo },
      sarUnlocked: false,
      sarImageUrl: null,
      reconSorties: [],
      sigintPings: [],
      radioReports: [],
      selectedWeapon: mission.weapons[0]?.id || 'fpv',
      approachAzimuthDeg: 225,
      flightProfile: 'low_altitude',
      targetLock: null,
      pins: [],
      operatorNotes: '',
      strikeData: null,
      strikeHistory: [],
      capturedStrikeSnapshot: null,
      bdaAerialSnapshot: null,
      eyewitnessGroundSnapshot: null,
      deliveredPosts: [],
      unreadCount: 0,
      phoneOpen: false,
      pushToast: null,
      debriefData: null,
      errorMessage: null,
    }),

  beginOsintPhase: () => {
    soundEngine.playTargetLock();
    set({ phase: 'osint' });
  },

  tickTimer: () => {
    const { phase, timeRemaining } = get();
    if (phase !== 'osint') return;
    if (timeRemaining <= 0) return;
    const next = timeRemaining - 1;
    if (next <= 15 && next > 0) {
      soundEngine.playTick(true);
    }
    set({ timeRemaining: next });
  },

  setIsrBudget: (budget) => set({ isrBudget: budget }),

  unlockSarSuccess: (sarImageUrl, isrBudget) => {
    soundEngine.playTargetLock();
    set((s) => {
      const report: RadioReport = {
        id: `sar_${Date.now()}`,
        source: 'SAR',
        status: 'INFO',
        text: 'Радиолокационный снимок SAR получен. Облачный покров полностью устранён.',
        time: nowTimeStr(),
      };
      return {
        sarUnlocked: true,
        sarImageUrl,
        isrBudget,
        radioReports: [report, ...s.radioReports].slice(0, 8),
      };
    });
  },

  addReconSortie: (sortie, isrBudget) => {
    soundEngine.playPhoneNotification();
    set((s) => {
      const report: RadioReport = {
        id: sortie.id,
        source: 'UAV',
        status: sortie.status,
        text: sortie.report,
        time: nowTimeStr(),
      };
      return {
        isrBudget,
        reconSorties: [...s.reconSorties, sortie],
        radioReports: [report, ...s.radioReports].slice(0, 8),
      };
    });
  },

  addSigintPing: (ping, isrBudget) => {
    soundEngine.playTargetLock();
    set((s) => {
      const report: RadioReport = {
        id: ping.id,
        source: 'SIGINT',
        status: 'INFO',
        text: ping.report,
        time: nowTimeStr(),
      };
      return {
        isrBudget,
        sigintPings: [...s.sigintPings, ping],
        radioReports: [report, ...s.radioReports].slice(0, 8),
      };
    });
  },

  setSelectedWeapon: (weapon) => {
    soundEngine.playClick();
    set({ selectedWeapon: weapon });
  },

  setApproachAzimuthDeg: (deg) => {
    set({ approachAzimuthDeg: ((Math.round(deg) % 360) + 360) % 360 });
  },

  setFlightProfile: (profile) => {
    soundEngine.playClick();
    set({ flightProfile: profile });
  },

  setTargetLock: (coords) => {
    if (coords) soundEngine.playTargetLock();
    set({ targetLock: coords });
  },

  addPin: (lat, lng) => {
    soundEngine.playClick();
    const { pins } = get();
    const idx = pins.length + 1;
    set({
      pins: [
        ...pins,
        {
          id: `pin_${Date.now()}_${idx}`,
          lat,
          lng,
          label: `WP-${String(idx).padStart(2, '0')}`,
        },
      ],
    });
  },

  removePin: (id) =>
    set((s) => ({ pins: s.pins.filter((p) => p.id !== id) })),

  clearPins: () => set({ pins: [] }),

  setOperatorNotes: (notes) => set({ operatorNotes: notes }),

  startStrikePhase: (strike) =>
    set((s) => ({
      strikeData: strike,
      strikeHistory: [...s.strikeHistory, strike],
      ammo: { ...strike.ammo },
      phase: 'strike',
      capturedStrikeSnapshot: null,
      bdaAerialSnapshot: null,
      eyewitnessGroundSnapshot: null,
    })),

  setCapturedStrikeSnapshot: (dataUrl) =>
    set({ capturedStrikeSnapshot: dataUrl, bdaAerialSnapshot: dataUrl }),

  setStrikeSnapshots: (aerial, ground) =>
    set({
      capturedStrikeSnapshot: aerial,
      bdaAerialSnapshot: aerial,
      eyewitnessGroundSnapshot: ground,
    }),

  enterFogOfWar: () =>
    set({
      phase: 'fog_of_war',
    }),

  returnForReattack: () => {
    soundEngine.stopContinuous();
    soundEngine.playTargetLock();
    set((s) => {
      const nextWeapon: WeaponType =
        s.ammo[s.selectedWeapon] > 0
          ? s.selectedWeapon
          : s.ammo.fpv > 0
            ? 'fpv'
            : 'missile';
      return {
        phase: 'osint',
        phoneOpen: false,
        selectedWeapon: nextWeapon,
      };
    });
  },

  deliverPost: (post) => {
    const { deliveredPosts, phoneOpen } = get();
    if (deliveredPosts.some((p) => p.id === post.id)) return;
    soundEngine.playPhoneNotification();
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const enriched: NewsPost = {
      ...post,
      deliveredAt: `${hh}:${mm}`,
    };
    set({
      deliveredPosts: [enriched, ...deliveredPosts],
      unreadCount: phoneOpen ? 0 : get().unreadCount + 1,
      pushToast: phoneOpen
        ? null
        : {
            id: post.id,
            channelName: post.channelName,
            preview: post.text.slice(0, 84) + (post.text.length > 84 ? '…' : ''),
          },
    });
  },

  togglePhone: (force) => {
    soundEngine.playClick();
    set((s) => {
      const nextOpen = typeof force === 'boolean' ? force : !s.phoneOpen;
      return {
        phoneOpen: nextOpen,
        unreadCount: nextOpen ? 0 : s.unreadCount,
        pushToast: nextOpen ? null : s.pushToast,
      };
    });
  },

  clearPushToast: () => set({ pushToast: null }),

  setDebrief: (debrief) => {
    soundEngine.stopContinuous();
    soundEngine.playTargetLock();
    set((s) => ({
      debriefData: debrief,
      phase: 'debrief',
      phoneOpen: false,
      completedTargetIds: s.completedTargetIds.includes(debrief.target.id)
        ? s.completedTargetIds
        : [...s.completedTargetIds, debrief.target.id],
      totalScore: s.totalScore + debrief.metrics.score,
      missionsCompleted: s.missionsCompleted + 1,
    }));
  },

  resetToMenu: () => {
    soundEngine.stopContinuous();
    soundEngine.playClick();
    set({
      phase: 'faction_select',
      mission: null,
      strikeData: null,
      strikeHistory: [],
      reconSorties: [],
      sigintPings: [],
      radioReports: [],
      sarUnlocked: false,
      sarImageUrl: null,
      capturedStrikeSnapshot: null,
      bdaAerialSnapshot: null,
      eyewitnessGroundSnapshot: null,
      debriefData: null,
      deliveredPosts: [],
      unreadCount: 0,
      phoneOpen: false,
      pushToast: null,
      targetLock: null,
      pins: [],
    });
  },

  toggleMute: () => {
    const next = !get().soundMuted;
    soundEngine.setMuted(next);
    set({ soundMuted: next });
  },

  setSettingsOpen: (open) => {
    soundEngine.playClick();
    set({ settingsOpen: open });
  },

  setHotkeysOpen: (open) => {
    soundEngine.playClick();
    set({ hotkeysOpen: open });
  },

  toggleHotkeys: () => {
    soundEngine.playClick();
    set((s) => ({ hotkeysOpen: !s.hotkeysOpen }));
  },

  setActiveMapTool: (tool) => {
    soundEngine.playClick();
    set({ activeMapTool: tool });
  },

  triggerSigintHotkey: () => {
    set((s) => ({ sigintTriggerSeq: s.sigintTriggerSeq + 1 }));
  },

  setIntelFilter: (filter) => {
    soundEngine.playClick();
    set({ intelFilter: filter });
  },

  cycleIntelFilter: () => {
    soundEngine.playClick();
    const order: IntelFilterMode[] = ['normal', 'contrast', 'invert', 'night'];
    set((s) => ({
      intelFilter: order[(order.indexOf(s.intelFilter) + 1) % order.length],
    }));
  },

  cycleCoordFormat: () => {
    soundEngine.playClick();
    const order: CoordFormat[] = ['DD', 'DMS', 'MGRS'];
    set((s) => ({
      coordFormat: order[(order.indexOf(s.coordFormat) + 1) % order.length],
    }));
  },

  setGoogleMapsApiKey: (key) => {
    const trimmed = key.trim();
    try {
      if (trimmed) localStorage.setItem(GOOGLE_KEY_STORAGE, trimmed);
      else localStorage.removeItem(GOOGLE_KEY_STORAGE);
    } catch {
      // ignore storage errors
    }
    set({ googleMapsApiKey: trimmed });
  },

  setErrorMessage: (msg) => set({ errorMessage: msg }),
}));
