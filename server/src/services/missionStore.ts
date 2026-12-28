import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Faction, MissionSession, PublicMissionBrief, TargetLocation } from '../types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const factionsPath = path.resolve(__dirname, '../data/factions.json');
const targetsPath = path.resolve(__dirname, '../data/targets.json');

export const FACTIONS: Faction[] = JSON.parse(fs.readFileSync(factionsPath, 'utf-8'));
export const TARGETS: TargetLocation[] = JSON.parse(fs.readFileSync(targetsPath, 'utf-8'));

const sessions = new Map<string, MissionSession>();

export function getFactionById(factionId: string): Faction | undefined {
  return FACTIONS.find((f) => f.id === factionId);
}

export function getMissionSession(missionId: string): MissionSession | undefined {
  return sessions.get(missionId);
}

/**
 * Starts a new mission for a chosen faction, selecting an opponent's target
 * while avoiding recently played target IDs if provided.
 */
export function createMissionSession(
  factionId: string,
  excludeTargetIds: string[] = []
): { session: MissionSession; publicBrief: PublicMissionBrief } {
  const faction = getFactionById(factionId);
  if (!faction) {
    throw new Error(`Unknown faction: ${factionId}`);
  }

  let pool = TARGETS.filter((t) => faction.opponents.includes(t.ownerFaction));
  if (pool.length === 0) {
    pool = TARGETS.filter((t) => t.ownerFaction !== factionId);
  }

  const freshPool = pool.filter((t) => !excludeTargetIds.includes(t.id));
  const candidates = freshPool.length > 0 ? freshPool : pool;
  const target = candidates[Math.floor(Math.random() * candidates.length)];

  const missionId = `msn_${crypto.randomBytes(6).toString('hex')}`;

  // Slight random offset so target is not dead-center in the intel image (up to +-18% of span)
  const maxOffsetMeters = target.intelZoomSpanMeters * 0.16;
  const offsetNorth = (Math.random() * 2 - 1) * maxOffsetMeters;
  const offsetEast = (Math.random() * 2 - 1) * maxOffsetMeters;
  const cosLat = Math.max(0.05, Math.cos((target.lat * Math.PI) / 180));
  const intelOffsetLat = offsetNorth / 111320;
  const intelOffsetLng = offsetEast / (111320 * cosLat);

  const intelNorthAzimuthDeg = Math.round((Math.random() * 14 - 7) * 10) / 10;
  const hoursAgo = 1 + Math.floor(Math.random() * 5);
  const capturedDate = new Date(Date.now() - hoursAgo * 3600 * 1000);
  const intelCapturedAt = capturedDate.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

  const session: MissionSession = {
    missionId,
    factionId,
    target,
    createdAt: Date.now(),
    intelOffsetLat,
    intelOffsetLng,
    intelNorthAzimuthDeg,
    intelCapturedAt,
    isrBudget: 100,
    ammo: { fpv: 1, missile: 1 },
    sarUnlocked: false,
    reconSorties: [],
    sigintPings: [],
    sigintOriginAzimuths: [],
    strikes: [],
    timedOut: false,
    debriefed: false,
  };

  sessions.set(missionId, session);

  // Keep memory bounded
  if (sessions.size > 300) {
    const oldestKey = sessions.keys().next().value;
    if (oldestKey) sessions.delete(oldestKey);
  }

  const publicBrief: PublicMissionBrief = {
    missionId,
    factionId,
    category: target.category,
    categoryLabel: target.categoryLabel,
    priority: target.priority,
    difficulty: target.difficulty,
    regionHint: target.regionHint,
    timeLimitSeconds: target.timeLimitSeconds,
    isrBudget: session.isrBudget,
    ammo: { ...session.ammo },
    cloudCover: target.cloudCover,
    briefing: target.briefing,
    clues: target.clues,
    intelImageUrl: `/api/missions/${missionId}/intel-image`,
    intelScaleMeters: target.intelZoomSpanMeters,
    intelNorthAzimuthDeg,
    intelCapturedAt,
    weapons: faction.weapons,
  };

  return { session, publicBrief };
}
