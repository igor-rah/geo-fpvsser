export type WeaponType = 'fpv' | 'missile';

export interface WeaponSpec {
  id: WeaponType;
  name: string;
  designation: string;
  description: string;
  blastRadiusMeters: number;
  cepMeters: number;
  flightTimeSeconds: number;
  cameraMode: 'fpv' | 'satellite';
}

export interface Faction {
  id: string;
  name: string;
  shortName: string;
  code: string;
  region: string;
  description: string;
  hudAccent: string;
  hudSecondary: string;
  emblem: string;
  opponents: string[];
  opponentNames: string[];
  missionCount: number;
  weapons: WeaponSpec[];
}

export type Difficulty = 'easy' | 'medium' | 'hard';

export type FlightProfile = 'low_altitude' | 'high_dive';

export interface AmmoState {
  fpv: number;
  missile: number;
}

export const ISR_COSTS = {
  streetView: 15,
  sar: 20,
  sigint: 25,
  reconSortie: 35,
} as const;

export interface ReconSortieResult {
  id: string;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  status: 'CONTACT' | 'JAMMED_OR_LOST' | 'CLEAR';
  report: string;
  contactZone?: {
    lat: number;
    lng: number;
    radiusMeters: number;
  };
  radarZone?: {
    lat: number;
    lng: number;
    radiusMeters: number;
  };
  timestamp: number;
}

export interface SigintPingResult {
  id: string;
  originLat: number;
  originLng: number;
  bearingDeg: number;
  spreadDeg: number;
  rangeMeters: number;
  signalStrength: number;
  report: string;
  timestamp: number;
}

export interface PublicMissionBrief {
  missionId: string;
  factionId: string;
  category: string;
  categoryLabel: string;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  difficulty: Difficulty;
  regionHint: string;
  timeLimitSeconds: number;
  isrBudget: number;
  ammo: AmmoState;
  cloudCover: number;
  briefing: string;
  clues: string[];
  intelImageUrl: string;
  intelScaleMeters: number;
  intelNorthAzimuthDeg: number;
  intelCapturedAt: string;
  weapons: WeaponSpec[];
}

export type ChannelCategory = 'military' | 'civilian' | 'intel';

export interface NewsPost {
  id: string;
  channelId: string;
  channelName: string;
  channelHandle: string;
  channelCategory: ChannelCategory;
  avatarColor: string;
  avatarText: string;
  text: string;
  delaySeconds: number;
  views: string;
  reactions: Array<{ emoji: string; count: number }>;
  hasPhoto: boolean;
  photoStyle?: 'phone_civilian' | 'satellite_bda' | 'osint_drone';
  photoWatermark?: string;
  photoCaption?: string;
  deliveredAt?: string;
  photoDataUrl?: string;
}

export interface StrikeResponse {
  missionId: string;
  strikeIndex: number;
  weapon: WeaponSpec;
  aimedLat: number;
  aimedLng: number;
  impactLat: number;
  impactLng: number;
  cepOffsetMeters: number;
  approachAzimuthDeg: number;
  flightProfile: FlightProfile;
  ewJammingIntensity: number;
  airDefenseTracers: boolean;
  airburstIntercept: boolean;
  ammo: AmmoState;
  impactLocationLabel: string;
  posts: NewsPost[];
}

export type StrikeOutcome =
  | 'HIT'
  | 'NEAR_MISS'
  | 'MISS_CIVILIAN'
  | 'MISS_EMPTY'
  | 'INTERCEPTED';

export interface DebriefStrikeEntry {
  strikeIndex: number;
  weaponName: string;
  weaponType: WeaponType;
  blastRadiusMeters: number;
  aimedLat: number;
  aimedLng: number;
  impactLat: number;
  impactLng: number;
  cepOffsetMeters: number;
  approachAzimuthDeg: number;
  flightProfile: FlightProfile;
  distanceToTargetMeters: number;
  outcome: StrikeOutcome;
  geocoded: {
    displayName: string;
    city: string;
    district: string;
    road: string;
    country: string;
    objectType: string;
    isCivilianUrban: boolean;
  };
  timeSpentSeconds: number;
}

export interface DebriefResponse {
  missionId: string;
  timedOut?: boolean;
  target: {
    id: string;
    name: string;
    categoryLabel: string;
    country: string;
    lat: number;
    lng: number;
    targetRadiusMeters: number;
  };
  strike?: DebriefStrikeEntry;
  strikes: DebriefStrikeEntry[];
  metrics: {
    score: number;
    targetStatus: 'DESTROYED' | 'DAMAGED' | 'INTACT' | 'RELOCATED';
    targetStatusLabel: string;
    collateralDamageIndex: number;
    collateralLabel: string;
    rating: 'S' | 'A' | 'B' | 'C' | 'F';
  };
}

export interface OsmBuilding {
  id: number;
  polygon: Array<[number, number]>;
  height: number;
  levels: number;
  type: string;
  roofShape?: string;
}

export interface OsmPolygon {
  id: number;
  polygon: Array<[number, number]>;
  kind: string;
}

export interface OsmRoad {
  id: number;
  points: Array<[number, number]>;
  highway: string;
  width: number;
}

export type SpecialStructureKind = 'storage_tank' | 'tower' | 'radar' | 'pier';

export interface OsmSpecialStructure {
  id: number;
  kind: SpecialStructureKind;
  x: number;
  z: number;
  radius: number;
  height: number;
  polygon?: Array<[number, number]>;
}

export type DominantBiome =
  | 'water'
  | 'urban'
  | 'airfield'
  | 'industrial'
  | 'forest'
  | 'desert'
  | 'rural';

export interface OsmSceneContext {
  buildings: OsmBuilding[];
  waterPolygons: OsmPolygon[];
  forestPolygons: OsmPolygon[];
  aerowayPolygons: OsmPolygon[];
  roads: OsmRoad[];
  specialStructures: OsmSpecialStructure[];
  dominantBiome: DominantBiome;
  source: 'overpass' | 'fallback';
}

export interface MapPin {
  id: string;
  lat: number;
  lng: number;
  label: string;
}

export type GamePhase = 'faction_select' | 'briefing' | 'osint' | 'strike' | 'fog_of_war' | 'debrief';
