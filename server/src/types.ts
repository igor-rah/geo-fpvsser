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
  weapons: WeaponSpec[];
}

export type TargetCategory =
  | 'airbase'
  | 'radar'
  | 'ammo_depot'
  | 'naval_base'
  | 'command_center'
  | 'proving_ground';

export type Difficulty = 'easy' | 'medium' | 'hard';

export type AirDefenseLevel = 'none' | 'low' | 'medium' | 'high';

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

export interface TargetLocation {
  id: string;
  ownerFaction: string;
  name: string;
  category: TargetCategory;
  categoryLabel: string;
  country: string;
  regionHint: string;
  lat: number;
  lng: number;
  targetRadiusMeters: number;
  difficulty: Difficulty;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  timeLimitSeconds: number;
  streetViewTokens?: number;
  airDefenseLevel: AirDefenseLevel;
  ewJammingRadiusMeters: number;
  cloudCover: number;
  intelZoomSpanMeters: number;
  briefing: string;
  clues: string[];
}

export type StrikeOutcome =
  | 'HIT'
  | 'NEAR_MISS'
  | 'MISS_CIVILIAN'
  | 'MISS_EMPTY'
  | 'INTERCEPTED';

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

export interface GeocodedLocation {
  displayName: string;
  city: string;
  district: string;
  road: string;
  country: string;
  objectType: string;
  isCivilianUrban: boolean;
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
}

export interface PublicMissionBrief {
  missionId: string;
  factionId: string;
  category: TargetCategory;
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

export interface StrikeRecord {
  strikeIndex: number;
  weaponType: WeaponType;
  aimedLat: number;
  aimedLng: number;
  impactLat: number;
  impactLng: number;
  distanceToTargetMeters: number;
  cepOffsetMeters: number;
  approachAzimuthDeg: number;
  flightProfile: FlightProfile;
  ewJammingIntensity: number;
  airDefenseTracers: boolean;
  outcome: StrikeOutcome;
  geocoded: GeocodedLocation;
  posts: NewsPost[];
  timestamp: number;
  timeSpentSeconds: number;
}

export interface MissionSession {
  missionId: string;
  factionId: string;
  target: TargetLocation;
  createdAt: number;
  intelOffsetLat: number;
  intelOffsetLng: number;
  intelNorthAzimuthDeg: number;
  intelCapturedAt: string;
  isrBudget: number;
  ammo: AmmoState;
  sarUnlocked: boolean;
  reconSorties: ReconSortieResult[];
  sigintPings: SigintPingResult[];
  sigintOriginAzimuths: number[];
  strikes: StrikeRecord[];
  strike?: StrikeRecord;
  timedOut: boolean;
  debriefed: boolean;
}

export interface OsmBuilding {
  id: number;
  polygon: Array<[number, number]>; // [xMeters, zMeters] relative to impact point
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
