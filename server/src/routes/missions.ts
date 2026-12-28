import crypto from 'node:crypto';
import { Router } from 'express';
import {
  applyCepScatter,
  calculateMissionDebriefMetrics,
  classifyStrikeOutcome,
  evaluateAirDefenseAndEw,
  evaluateReconSortie,
  generateSigintPing,
  haversineDistanceMeters,
} from '../services/geo.js';
import { fetchSatelliteSnapshot } from '../services/intelImage.js';
import {
  createMissionSession,
  getFactionById,
  getMissionSession,
} from '../services/missionStore.js';
import { generateOsintFeed } from '../services/newsGenerator.js';
import { reverseGeocode } from '../services/nominatim.js';
import { FlightProfile, ISR_COSTS, StrikeRecord, WeaponType } from '../types.js';

export const missionsRouter = Router();

missionsRouter.post('/start', (req, res) => {
  try {
    const { factionId, excludeTargetIds } = req.body as {
      factionId?: string;
      excludeTargetIds?: string[];
    };

    if (!factionId) {
      res.status(400).json({ error: 'factionId is required' });
      return;
    }

    const { publicBrief } = createMissionSession(
      factionId,
      Array.isArray(excludeTargetIds) ? excludeTargetIds : []
    );

    res.json({ mission: publicBrief });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

missionsRouter.get('/:id/intel-image', async (req, res) => {
  const session = getMissionSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Mission not found' });
    return;
  }

  const centerLat = session.target.lat + session.intelOffsetLat;
  const centerLng = session.target.lng + session.intelOffsetLng;

  const { buffer, contentType } = await fetchSatelliteSnapshot(
    centerLat,
    centerLng,
    session.target.intelZoomSpanMeters,
    768
  );

  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'private, max-age=1800');
  res.send(buffer);
});

missionsRouter.post('/:id/street-view', (req, res) => {
  const session = getMissionSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Mission not found' });
    return;
  }
  if (session.isrBudget < ISR_COSTS.streetView) {
    res.status(400).json({
      error: `Недостаточно очков разведки (требуется ${ISR_COSTS.streetView} ISR)`,
    });
    return;
  }

  session.isrBudget -= ISR_COSTS.streetView;
  res.json({ isrBudget: session.isrBudget });
});

missionsRouter.post('/:id/unlock-sar', (req, res) => {
  const session = getMissionSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Mission not found' });
    return;
  }

  if (!session.sarUnlocked) {
    if (session.isrBudget < ISR_COSTS.sar) {
      res.status(400).json({
        error: `Недостаточно очков разведки (требуется ${ISR_COSTS.sar} ISR)`,
      });
      return;
    }
    session.isrBudget -= ISR_COSTS.sar;
    session.sarUnlocked = true;
  }

  res.json({
    sarUnlocked: true,
    sarImageUrl: `/api/missions/${session.missionId}/sar-image`,
    isrBudget: session.isrBudget,
  });
});

missionsRouter.get('/:id/sar-image', async (req, res) => {
  const session = getMissionSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Mission not found' });
    return;
  }
  if (!session.sarUnlocked) {
    res.status(403).json({ error: 'SAR imagery has not been unlocked for this mission' });
    return;
  }

  const centerLat = session.target.lat + session.intelOffsetLat;
  const centerLng = session.target.lng + session.intelOffsetLng;

  const { buffer, contentType } = await fetchSatelliteSnapshot(
    centerLat,
    centerLng,
    session.target.intelZoomSpanMeters,
    768
  );

  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'private, max-age=1800');
  res.send(buffer);
});

missionsRouter.post('/:id/recon-sortie', (req, res) => {
  const session = getMissionSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Mission not found' });
    return;
  }

  const { startLat, startLng, endLat, endLng } = req.body as {
    startLat?: number;
    startLng?: number;
    endLat?: number;
    endLng?: number;
  };

  if (
    typeof startLat !== 'number' ||
    typeof startLng !== 'number' ||
    typeof endLat !== 'number' ||
    typeof endLng !== 'number' ||
    !Number.isFinite(startLat) ||
    !Number.isFinite(startLng) ||
    !Number.isFinite(endLat) ||
    !Number.isFinite(endLng)
  ) {
    res.status(400).json({ error: 'Valid startLat, startLng, endLat, endLng are required' });
    return;
  }

  const corridorMeters = haversineDistanceMeters(startLat, startLng, endLat, endLng);
  if (corridorMeters < 50) {
    res.status(400).json({ error: 'Длина коридора БПЛА должна быть не менее 50 м' });
    return;
  }
  if (corridorMeters > 12000) {
    res.status(400).json({
      error: `Длина коридора БПЛА (${(corridorMeters / 1000).toFixed(1)} км) превышает лимит 12 км`,
    });
    return;
  }

  if (session.isrBudget < ISR_COSTS.reconSortie) {
    res.status(400).json({
      error: `Недостаточно очков разведки (требуется ${ISR_COSTS.reconSortie} ISR)`,
    });
    return;
  }

  session.isrBudget -= ISR_COSTS.reconSortie;

  const sortie = evaluateReconSortie({
    id: `uav_${crypto.randomBytes(4).toString('hex')}`,
    startLat,
    startLng,
    endLat,
    endLng,
    target: session.target,
  });

  session.reconSorties.push(sortie);

  // Never leak exact target coordinates
  res.json({
    sortie,
    isrBudget: session.isrBudget,
  });
});

missionsRouter.post('/:id/sigint-ping', (req, res) => {
  const session = getMissionSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Mission not found' });
    return;
  }

  if (session.isrBudget < ISR_COSTS.sigint) {
    res.status(400).json({
      error: `Недостаточно очков разведки (требуется ${ISR_COSTS.sigint} ISR)`,
    });
    return;
  }

  session.isrBudget -= ISR_COSTS.sigint;

  const { ping, originAzimuthDeg } = generateSigintPing({
    id: `sig_${crypto.randomBytes(4).toString('hex')}`,
    target: session.target,
    previousOriginAzimuths: session.sigintOriginAzimuths,
  });

  session.sigintOriginAzimuths.push(originAzimuthDeg);
  session.sigintPings.push(ping);

  res.json({
    ping,
    isrBudget: session.isrBudget,
  });
});

missionsRouter.post('/:id/strike', async (req, res) => {
  const session = getMissionSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Mission not found' });
    return;
  }

  if (session.timedOut || session.debriefed) {
    res.status(400).json({ error: 'Mission has already ended' });
    return;
  }

  const {
    lat,
    lng,
    weaponType,
    timeSpentSeconds,
    approachAzimuthDeg,
    flightProfile,
  } = req.body as {
    lat?: number;
    lng?: number;
    weaponType?: WeaponType;
    timeSpentSeconds?: number;
    approachAzimuthDeg?: number;
    flightProfile?: FlightProfile;
  };

  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    res.status(400).json({ error: 'Valid lat and lng are required' });
    return;
  }

  const faction = getFactionById(session.factionId);
  const weapon =
    faction?.weapons.find((w) => w.id === weaponType) || faction?.weapons[0];

  if (!weapon) {
    res.status(400).json({ error: 'Invalid weaponType' });
    return;
  }

  if (session.ammo[weapon.id] <= 0) {
    res.status(400).json({
      error: `Боекомплект для выбранного типа вооружения (${weapon.name}) исчерпан`,
    });
    return;
  }

  const normalizedAzimuth =
    typeof approachAzimuthDeg === 'number' && Number.isFinite(approachAzimuthDeg)
      ? ((Math.round(approachAzimuthDeg) % 360) + 360) % 360
      : 225;
  const normalizedProfile: FlightProfile =
    flightProfile === 'high_dive' ? 'high_dive' : 'low_altitude';

  const aimDistToTargetMeters = haversineDistanceMeters(
    lat,
    lng,
    session.target.lat,
    session.target.lng
  );

  const adEw = evaluateAirDefenseAndEw({
    aimDistToTargetMeters,
    target: session.target,
    weapon,
    flightProfile: normalizedProfile,
  });

  const { impactLat, impactLng, cepOffsetMeters } = applyCepScatter(
    lat,
    lng,
    adEw.effectiveCepMeters
  );

  const distanceToTargetMeters = Math.round(
    haversineDistanceMeters(
      impactLat,
      impactLng,
      session.target.lat,
      session.target.lng
    )
  );

  const geocoded = await reverseGeocode(impactLat, impactLng);
  const outcome = adEw.intercepted
    ? 'INTERCEPTED'
    : classifyStrikeOutcome(
        distanceToTargetMeters,
        session.target,
        weapon,
        geocoded
      );

  const strikeIndex = session.strikes.length + 1;
  const posts = await generateOsintFeed({
    outcome,
    geocoded,
    target: session.target,
    weapon,
    missionId: `${session.missionId}-s${strikeIndex}`,
  });

  session.ammo[weapon.id] -= 1;

  const strikeRecord: StrikeRecord = {
    strikeIndex,
    weaponType: weapon.id,
    aimedLat: lat,
    aimedLng: lng,
    impactLat,
    impactLng,
    distanceToTargetMeters,
    cepOffsetMeters,
    approachAzimuthDeg: normalizedAzimuth,
    flightProfile: normalizedProfile,
    ewJammingIntensity: adEw.ewJammingIntensity,
    airDefenseTracers: adEw.airDefenseTracers,
    outcome,
    geocoded,
    posts,
    timestamp: Date.now(),
    timeSpentSeconds:
      typeof timeSpentSeconds === 'number' && Number.isFinite(timeSpentSeconds)
        ? Math.max(0, Math.round(timeSpentSeconds))
        : 0,
  };

  session.strikes.push(strikeRecord);
  session.strike = strikeRecord;

  // Fog of War: do NOT return outcome, distanceToTargetMeters, or true target coordinates here!
  res.json({
    strike: {
      missionId: session.missionId,
      strikeIndex,
      weapon,
      aimedLat: lat,
      aimedLng: lng,
      impactLat,
      impactLng,
      cepOffsetMeters,
      approachAzimuthDeg: normalizedAzimuth,
      flightProfile: normalizedProfile,
      ewJammingIntensity: adEw.ewJammingIntensity,
      airDefenseTracers: adEw.airDefenseTracers,
      airburstIntercept: adEw.intercepted,
      ammo: { ...session.ammo },
      impactLocationLabel: `${geocoded.city}, ${geocoded.country}`,
      posts,
    },
  });
});

function buildDebriefPayload(session: NonNullable<ReturnType<typeof getMissionSession>>) {
  const faction = getFactionById(session.factionId);
  const weapons = faction?.weapons || [];

  const metrics = calculateMissionDebriefMetrics({
    strikes: session.strikes,
    target: session.target,
    weapons,
    timedOut: session.timedOut && session.strikes.length === 0,
  });

  const mappedStrikes = session.strikes.map((s) => {
    const w = weapons.find((wp) => wp.id === s.weaponType) || weapons[0];
    return {
      strikeIndex: s.strikeIndex,
      weaponName: w?.name || s.weaponType,
      weaponType: s.weaponType,
      blastRadiusMeters: w?.blastRadiusMeters || 65,
      aimedLat: s.aimedLat,
      aimedLng: s.aimedLng,
      impactLat: s.impactLat,
      impactLng: s.impactLng,
      cepOffsetMeters: s.cepOffsetMeters,
      approachAzimuthDeg: s.approachAzimuthDeg,
      flightProfile: s.flightProfile,
      distanceToTargetMeters: s.distanceToTargetMeters,
      outcome: s.outcome,
      geocoded: s.geocoded,
      timeSpentSeconds: s.timeSpentSeconds,
    };
  });

  const primaryEntry = metrics.primaryStrike
    ? mappedStrikes.find((m) => m.strikeIndex === metrics.primaryStrike!.strikeIndex) ||
      mappedStrikes[mappedStrikes.length - 1]
    : undefined;

  return {
    missionId: session.missionId,
    timedOut: session.timedOut && session.strikes.length === 0,
    target: {
      id: session.target.id,
      name: session.target.name,
      categoryLabel: session.target.categoryLabel,
      country: session.target.country,
      lat: session.target.lat,
      lng: session.target.lng,
      targetRadiusMeters: session.target.targetRadiusMeters,
    },
    strike: primaryEntry,
    strikes: mappedStrikes,
    metrics: {
      score: metrics.score,
      targetStatus: metrics.targetStatus,
      targetStatusLabel: metrics.targetStatusLabel,
      collateralDamageIndex: metrics.collateralDamageIndex,
      collateralLabel: metrics.collateralLabel,
      rating: metrics.rating,
    },
  };
}

missionsRouter.post('/:id/timeout', (req, res) => {
  const session = getMissionSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Mission not found' });
    return;
  }

  session.timedOut = true;
  session.debriefed = true;

  res.json({ debrief: buildDebriefPayload(session) });
});

missionsRouter.post('/:id/debrief', (req, res) => {
  const session = getMissionSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Mission not found' });
    return;
  }
  if (session.strikes.length === 0 && !session.timedOut) {
    res.status(400).json({ error: 'Strike has not been executed yet' });
    return;
  }

  session.debriefed = true;
  res.json({ debrief: buildDebriefPayload(session) });
});
