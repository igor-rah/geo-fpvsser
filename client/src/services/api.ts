import {
  DebriefResponse,
  Faction,
  FlightProfile,
  OsmBuilding,
  OsmSceneContext,
  PublicMissionBrief,
  ReconSortieResult,
  SigintPingResult,
  StrikeResponse,
  WeaponType,
} from '../types/game';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function fetchFactions(): Promise<Faction[]> {
  const data = await apiJson<{ factions: Faction[] }>('/api/factions');
  return data.factions;
}

export async function startMission(
  factionId: string,
  excludeTargetIds: string[] = []
): Promise<PublicMissionBrief> {
  const data = await apiJson<{ mission: PublicMissionBrief }>('/api/missions/start', {
    method: 'POST',
    body: JSON.stringify({ factionId, excludeTargetIds }),
  });
  return data.mission;
}

export async function spendStreetViewIsr(missionId: string): Promise<{ isrBudget: number }> {
  return apiJson<{ isrBudget: number }>(
    `/api/missions/${encodeURIComponent(missionId)}/street-view`,
    { method: 'POST' }
  );
}

export async function unlockSarImage(
  missionId: string
): Promise<{ sarUnlocked: boolean; sarImageUrl: string; isrBudget: number }> {
  return apiJson<{ sarUnlocked: boolean; sarImageUrl: string; isrBudget: number }>(
    `/api/missions/${encodeURIComponent(missionId)}/unlock-sar`,
    { method: 'POST' }
  );
}

export async function launchReconSortie(
  missionId: string,
  payload: {
    startLat: number;
    startLng: number;
    endLat: number;
    endLng: number;
  }
): Promise<{ sortie: ReconSortieResult; isrBudget: number }> {
  return apiJson<{ sortie: ReconSortieResult; isrBudget: number }>(
    `/api/missions/${encodeURIComponent(missionId)}/recon-sortie`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function requestSigintPing(
  missionId: string
): Promise<{ ping: SigintPingResult; isrBudget: number }> {
  return apiJson<{ ping: SigintPingResult; isrBudget: number }>(
    `/api/missions/${encodeURIComponent(missionId)}/sigint-ping`,
    { method: 'POST' }
  );
}

export async function executeStrike(
  missionId: string,
  payload: {
    lat: number;
    lng: number;
    weaponType: WeaponType;
    timeSpentSeconds: number;
    approachAzimuthDeg: number;
    flightProfile: FlightProfile;
  }
): Promise<StrikeResponse> {
  const data = await apiJson<{ strike: StrikeResponse }>(
    `/api/missions/${encodeURIComponent(missionId)}/strike`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return data.strike;
}

export async function requestMissionTimeout(missionId: string): Promise<DebriefResponse> {
  const data = await apiJson<{ debrief: DebriefResponse }>(
    `/api/missions/${encodeURIComponent(missionId)}/timeout`,
    { method: 'POST' }
  );
  return data.debrief;
}

export async function requestDebrief(missionId: string): Promise<DebriefResponse> {
  const data = await apiJson<{ debrief: DebriefResponse }>(
    `/api/missions/${encodeURIComponent(missionId)}/debrief`,
    { method: 'POST' }
  );
  return data.debrief;
}

export async function fetchOsmBuildings(
  lat: number,
  lng: number,
  radius = 380
): Promise<{ buildings: OsmBuilding[]; source: 'overpass' | 'fallback' }> {
  return apiJson<{ buildings: OsmBuilding[]; source: 'overpass' | 'fallback' }>(
    `/api/osm/buildings?lat=${lat}&lng=${lng}&radius=${radius}`
  );
}

export async function fetchOsmSceneContext(
  lat: number,
  lng: number,
  radius = 420
): Promise<OsmSceneContext> {
  return apiJson<OsmSceneContext>(
    `/api/osm/scene-context?lat=${lat}&lng=${lng}&radius=${radius}`
  );
}

export interface GroundReconResponse {
  geocoded: {
    displayName: string;
    city: string;
    district: string;
    road: string;
    country: string;
    objectType: string;
    isCivilianUrban: boolean;
  };
  photos: Array<{
    title: string;
    url: string;
    distMeters: number;
  }>;
}

export async function fetchGroundRecon(lat: number, lng: number): Promise<GroundReconResponse> {
  return apiJson<GroundReconResponse>(`/api/osm/ground-recon?lat=${lat}&lng=${lng}`);
}
