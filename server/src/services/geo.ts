import {
  FlightProfile,
  GeocodedLocation,
  ReconSortieResult,
  SigintPingResult,
  StrikeOutcome,
  StrikeRecord,
  TargetCategory,
  TargetLocation,
  WeaponSpec,
} from '../types.js';

const EARTH_RADIUS_METERS = 6371000;

/**
 * Computes great-circle distance in meters between two WGS84 coordinates.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Offsets a WGS84 coordinate by distanceMeters along compass bearingDeg (0 = North, 90 = East).
 */
export function offsetCoordinates(
  lat: number,
  lng: number,
  distanceMeters: number,
  bearingDeg: number
): { lat: number; lng: number } {
  const rad = (bearingDeg * Math.PI) / 180;
  const dNorth = distanceMeters * Math.cos(rad);
  const dEast = distanceMeters * Math.sin(rad);
  const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  return {
    lat: lat + dNorth / 111320,
    lng: lng + dEast / (111320 * cosLat),
  };
}

/**
 * Computes compass bearing in degrees [0, 360) from (lat1, lng1) to (lat2, lng2).
 */
export function bearingBetweenDegrees(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Computes minimum distance in meters from point P(pLat, pLng) to segment A->B.
 * Uses a local equirectangular tangent plane centered at the segment midpoint.
 */
export function pointToSegmentDistanceMeters(
  pLat: number,
  pLng: number,
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): number {
  const refLat = (aLat + bLat) / 2;
  const cosLat = Math.max(0.05, Math.cos((refLat * Math.PI) / 180));
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * cosLat;

  const ax = (aLng - aLng) * mPerDegLng;
  const ay = (aLat - aLat) * mPerDegLat;
  const bx = (bLng - aLng) * mPerDegLng;
  const by = (bLat - aLat) * mPerDegLat;
  const px = (pLng - aLng) * mPerDegLng;
  const py = (pLat - aLat) * mPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return haversineDistanceMeters(pLat, pLng, aLat, aLng);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projLat = aLat + t * (bLat - aLat);
  const projLng = aLng + t * (bLng - aLng);
  return haversineDistanceMeters(pLat, pLng, projLat, projLng);
}

const CONTACT_REPORTS: Record<TargetCategory, string> = {
  airbase:
    'КОНТАКТ: В полосе сканирования БПЛА зафиксированы тепловые сигнатуры авиационной техники, ВПП и вспомогательных машин на стоянке.',
  radar:
    'КОНТАКТ: Обнаружены мощные радиоизлучающие конструкции и крупногабаритные сооружения РЛС с характерной тепловой сигнатурой генераторов.',
  ammo_depot:
    'КОНТАКТ: Выявлена группа обвалованных укрытий, периметр охраны и движение грузового транспорта в зоне складирования.',
  naval_base:
    'КОНТАКТ: ИК-сенсор зафиксировал тепловые сигнатуры энергетических установок надводных кораблей у причальной стенки.',
  command_center:
    'КОНТАКТ: Вскрыт защищённый узел связи, антенные поля и скопление штабного транспорта в закрытом периметре.',
  proving_ground:
    'КОНТАКТ: Зафиксированы инженерные площадки, измерительные посты и тепловые следы спецтехники на полигоне.',
};

/**
 * Evaluates a recon UAV sortie corridor against the true target without leaking exact coordinates.
 */
export function evaluateReconSortie(params: {
  id: string;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  target: TargetLocation;
  rng?: () => number;
}): ReconSortieResult {
  const { id, startLat, startLng, endLat, endLng, target, rng = Math.random } = params;
  const minDist = pointToSegmentDistanceMeters(
    target.lat,
    target.lng,
    startLat,
    startLng,
    endLat,
    endLng
  );

  // Air defense / EW threat if UAV passes near a medium/high air defense target
  if (
    minDist <= 3500 &&
    (target.airDefenseLevel === 'high' || target.airDefenseLevel === 'medium')
  ) {
    const threatProb = target.airDefenseLevel === 'high' ? 0.45 : 0.28;
    if (rng() < threatProb) {
      const offsetDist = 250 + rng() * 350; // 250..600m offset
      const offsetBearing = rng() * 360;
      const center = offsetCoordinates(target.lat, target.lng, offsetDist, offsetBearing);
      const radiusMeters = Math.round(600 + rng() * 300); // 600..900m
      return {
        id,
        startLat,
        startLng,
        endLat,
        endLng,
        status: 'JAMMED_OR_LOST',
        report:
          'ТРЕВОГА ПВО/РЭБ: БПЛА-разведчик попал под облучение РЛС ЗРК и мощную помеху — связь потеряна! Успел передать примерный сектор работы радара ПВО.',
        radarZone: {
          lat: center.lat,
          lng: center.lng,
          radiusMeters,
        },
        timestamp: Date.now(),
      };
    }
  }

  // Scan corridor detection (<= 1.5 km from flight track)
  if (minDist <= 1500) {
    const offsetDist = 150 + rng() * 250; // 150..400m random offset
    const offsetBearing = rng() * 360;
    const center = offsetCoordinates(target.lat, target.lng, offsetDist, offsetBearing);
    const radiusMeters = Math.round(450 + rng() * 250); // 450..700m
    return {
      id,
      startLat,
      startLng,
      endLat,
      endLng,
      status: 'CONTACT',
      report: CONTACT_REPORTS[target.category] || CONTACT_REPORTS.airbase,
      contactZone: {
        lat: center.lat,
        lng: center.lng,
        radiusMeters,
      },
      timestamp: Date.now(),
    };
  }

  return {
    id,
    startLat,
    startLng,
    endLat,
    endLng,
    status: 'CLEAR',
    report: 'Сектор чист, военной активности и характерных тепловых сигнатур не выявлено.',
    timestamp: Date.now(),
  };
}

/**
 * Generates a SIGINT bearing cone from a virtual intercept station 15-40 km away.
 * Ensures subsequent pings originate from well-separated directions for triangulation.
 */
export function generateSigintPing(params: {
  id: string;
  target: TargetLocation;
  previousOriginAzimuths: number[];
  rng?: () => number;
}): { ping: SigintPingResult; originAzimuthDeg: number } {
  const { id, target, previousOriginAzimuths, rng = Math.random } = params;

  let originAzimuthDeg = rng() * 360;
  if (previousOriginAzimuths.length > 0) {
    // Pick an azimuth well separated (75..150 deg) from the last station for clean triangulation
    const lastAz = previousOriginAzimuths[previousOriginAzimuths.length - 1];
    const delta = 75 + rng() * 75;
    const dir = previousOriginAzimuths.length % 2 === 1 ? 1 : -1;
    originAzimuthDeg = (lastAz + dir * delta + 360) % 360;
  }

  const distMeters = 15000 + rng() * 25000; // 15..40 km
  const origin = offsetCoordinates(target.lat, target.lng, distMeters, originAzimuthDeg);

  const trueBearing = bearingBetweenDegrees(
    origin.lat,
    origin.lng,
    target.lat,
    target.lng
  );
  const spreadDeg = Math.round((8 + rng() * 6) * 10) / 10; // 8..14 deg
  // Add jitter so target is inside the cone but not dead-center on the bisector
  const jitter = (rng() * 2 - 1) * (spreadDeg * 0.34);
  const bearingDeg = Math.round(((trueBearing + jitter + 360) % 360) * 10) / 10;
  const signalStrength = Math.round(62 + (1 - (distMeters - 15000) / 25000) * 32);

  const ping: SigintPingResult = {
    id,
    originLat: origin.lat,
    originLng: origin.lng,
    bearingDeg,
    spreadDeg,
    rangeMeters: 55000,
    signalStrength,
    report: `SIGINT-ПЕРЕХВАТ: Станция РТР зафиксировала радиообмен / излучение на пеленге ${bearingDeg.toFixed(1)}° (±${(spreadDeg / 2).toFixed(1)}°). Уровень сигнала ${signalStrength}%.`,
    timestamp: Date.now(),
  };

  return { ping, originAzimuthDeg };
}

/**
 * Evaluates EW jamming impact on CEP and Air Defense interception chance.
 */
export function evaluateAirDefenseAndEw(params: {
  aimDistToTargetMeters: number;
  target: TargetLocation;
  weapon: WeaponSpec;
  flightProfile: FlightProfile;
  rng?: () => number;
}): {
  effectiveCepMeters: number;
  ewJammingIntensity: number;
  airDefenseTracers: boolean;
  intercepted: boolean;
} {
  const {
    aimDistToTargetMeters,
    target,
    weapon,
    flightProfile,
    rng = Math.random,
  } = params;

  // EW Jamming check
  let ewJammingIntensity = 0;
  let effectiveCepMeters = weapon.cepMeters;

  if (
    target.ewJammingRadiusMeters > 0 &&
    aimDistToTargetMeters <= target.ewJammingRadiusMeters
  ) {
    const proximity = 1 - aimDistToTargetMeters / Math.max(1, target.ewJammingRadiusMeters);
    ewJammingIntensity = Math.round((0.45 + proximity * 0.55) * 100) / 100;
    if (weapon.id === 'fpv') {
      // FPV analog/control link is heavily degraded by EW; low altitude helps slightly
      const profileFactor = flightProfile === 'low_altitude' ? 0.85 : 1.15;
      effectiveCepMeters = Math.round(
        (weapon.cepMeters * 2.6 + 18 * ewJammingIntensity) * profileFactor
      );
    } else {
      effectiveCepMeters = Math.round(weapon.cepMeters * (1 + 0.25 * ewJammingIntensity));
    }
  }

  // Air Defense engagement check (within 3.5 km of defended target)
  const inAdEnvelope =
    target.airDefenseLevel !== 'none' && aimDistToTargetMeters <= 3500;
  const airDefenseTracers =
    inAdEnvelope &&
    (target.airDefenseLevel === 'high' ||
      target.airDefenseLevel === 'medium' ||
      (target.airDefenseLevel === 'low' && flightProfile === 'high_dive'));

  let interceptProb = 0;
  if (inAdEnvelope) {
    if (weapon.id === 'missile') {
      if (flightProfile === 'high_dive') {
        interceptProb =
          target.airDefenseLevel === 'high'
            ? 0.55
            : target.airDefenseLevel === 'medium'
              ? 0.35
              : 0.15;
      } else {
        interceptProb =
          target.airDefenseLevel === 'high'
            ? 0.2
            : target.airDefenseLevel === 'medium'
              ? 0.1
              : 0.03;
      }
    } else {
      // FPV drone
      if (flightProfile === 'high_dive') {
        interceptProb =
          target.airDefenseLevel === 'high'
            ? 0.25
            : target.airDefenseLevel === 'medium'
              ? 0.12
              : 0.04;
      } else {
        interceptProb =
          target.airDefenseLevel === 'high'
            ? 0.08
            : target.airDefenseLevel === 'medium'
              ? 0.03
              : 0;
      }
    }
  }

  const intercepted = interceptProb > 0 && rng() < interceptProb;

  return {
    effectiveCepMeters,
    ewJammingIntensity,
    airDefenseTracers,
    intercepted,
  };
}

/**
 * Applies circular error probable (CEP) scatter around aimed coordinates.
 * By definition, 50% of impacts fall within cepMeters (Rayleigh distribution).
 */
export function applyCepScatter(
  lat: number,
  lng: number,
  cepMeters: number,
  rng: () => number = Math.random
): { impactLat: number; impactLng: number; cepOffsetMeters: number } {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  // Rayleigh scale parameter sigma = CEP / sqrt(2 * ln(2))
  const sigma = cepMeters / Math.sqrt(2 * Math.LN2);
  const radius = Math.min(sigma * Math.sqrt(-2 * Math.log(u1)), cepMeters * 2.5);
  const angle = 2 * Math.PI * u2;

  const dNorth = radius * Math.cos(angle);
  const dEast = radius * Math.sin(angle);

  const dLat = dNorth / 111320;
  const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  const dLng = dEast / (111320 * cosLat);

  return {
    impactLat: lat + dLat,
    impactLng: lng + dLng,
    cepOffsetMeters: Math.round(radius * 10) / 10,
  };
}

/**
 * Classifies strike outcome based on distance from actual impact point to target,
 * weapon blast radius, target radius, and whether the impact zone is civilian urban.
 */
export function classifyStrikeOutcome(
  distanceToTargetMeters: number,
  target: TargetLocation,
  weapon: WeaponSpec,
  geocoded: GeocodedLocation
): StrikeOutcome {
  const effectiveHitRadius = target.targetRadiusMeters + weapon.blastRadiusMeters;
  const nearMissRadius = effectiveHitRadius + Math.max(250, weapon.blastRadiusMeters * 2.2);

  if (distanceToTargetMeters <= effectiveHitRadius) {
    return 'HIT';
  }
  if (distanceToTargetMeters <= nearMissRadius) {
    return 'NEAR_MISS';
  }
  if (geocoded.isCivilianUrban) {
    return 'MISS_CIVILIAN';
  }
  return 'MISS_EMPTY';
}

/**
 * Converts a center coordinate and span in meters into a WGS84 bounding box.
 */
export function computeBoundingBox(
  centerLat: number,
  centerLng: number,
  spanMeters: number
): { minLat: number; maxLat: number; minLng: number; maxLng: number } {
  const half = spanMeters / 2;
  const dLat = half / 111320;
  const cosLat = Math.max(0.05, Math.cos((centerLat * Math.PI) / 180));
  const dLng = half / (111320 * cosLat);
  return {
    minLat: centerLat - dLat,
    maxLat: centerLat + dLat,
    minLng: centerLng - dLng,
    maxLng: centerLng + dLng,
  };
}

/**
 * Calculates final mission score, target status, and collateral damage index.
 */
export function calculateDebriefMetrics(params: {
  outcome: StrikeOutcome;
  distanceToTargetMeters: number;
  target: TargetLocation;
  weapon: WeaponSpec;
  timeSpentSeconds: number;
}): {
  score: number;
  targetStatus: 'DESTROYED' | 'DAMAGED' | 'INTACT';
  targetStatusLabel: string;
  collateralDamageIndex: number;
  collateralLabel: string;
  rating: 'S' | 'A' | 'B' | 'C' | 'F';
} {
  const { outcome, distanceToTargetMeters, target, weapon, timeSpentSeconds } = params;

  let targetStatus: 'DESTROYED' | 'DAMAGED' | 'INTACT' = 'INTACT';
  let targetStatusLabel = 'Не пострадала';
  let baseScore = 0;
  let collateralDamageIndex = 0;
  let collateralLabel = 'Минимальный (пустынная зона)';

  if (outcome === 'HIT') {
    targetStatus = 'DESTROYED';
    targetStatusLabel = 'Уничтожена';
    const accuracyBonus = Math.max(
      0,
      Math.round(400 * (1 - distanceToTargetMeters / (target.targetRadiusMeters + weapon.blastRadiusMeters + 1)))
    );
    const precisionWeaponBonus = weapon.id === 'fpv' ? 200 : 50;
    const timeBonus = Math.max(
      0,
      Math.round(250 * (1 - Math.min(timeSpentSeconds, target.timeLimitSeconds) / target.timeLimitSeconds))
    );
    baseScore = 1000 + accuracyBonus + precisionWeaponBonus + timeBonus;
    collateralDamageIndex = weapon.id === 'fpv' ? 4 : 18;
    collateralLabel = weapon.id === 'fpv' ? 'Низкий (точечный удар)' : 'Умеренный (радиус БЧ)';
  } else if (outcome === 'NEAR_MISS') {
    targetStatus = 'DAMAGED';
    targetStatusLabel = 'Частично повреждена';
    baseScore = 520 + Math.max(0, Math.round(150 * (1 - timeSpentSeconds / target.timeLimitSeconds)));
    collateralDamageIndex = weapon.id === 'fpv' ? 22 : 41;
    collateralLabel = 'Повышенный (край периметра)';
  } else if (outcome === 'MISS_CIVILIAN') {
    targetStatus = 'INTACT';
    targetStatusLabel = 'Не пострадала';
    baseScore = 0;
    collateralDamageIndex = weapon.id === 'fpv' ? 68 : 94;
    collateralLabel = 'КРИТИЧЕСКИЙ (гражданская застройка)';
  } else if (outcome === 'INTERCEPTED') {
    targetStatus = 'INTACT';
    targetStatusLabel = 'Не пострадала (перехват ПВО)';
    baseScore = 150;
    collateralDamageIndex = 12;
    collateralLabel = 'Низкий (падение обломков после перехвата ПВО)';
  } else {
    targetStatus = 'INTACT';
    targetStatusLabel = 'Не пострадала';
    baseScore = 100;
    collateralDamageIndex = 5;
    collateralLabel = 'Низкий (незаселённая местность)';
  }

  let rating: 'S' | 'A' | 'B' | 'C' | 'F' = 'F';
  if (baseScore >= 1450) rating = 'S';
  else if (baseScore >= 1100) rating = 'A';
  else if (baseScore >= 600) rating = 'B';
  else if (baseScore >= 200) rating = 'C';

  return {
    score: baseScore,
    targetStatus,
    targetStatusLabel,
    collateralDamageIndex,
    collateralLabel,
    rating,
  };
}

const OUTCOME_PRIORITY: Record<StrikeOutcome, number> = {
  HIT: 4,
  NEAR_MISS: 3,
  INTERCEPTED: 2,
  MISS_EMPTY: 1,
  MISS_CIVILIAN: 0,
};

/**
 * Aggregates final mission metrics across one or more strikes (supports Re-attack and Timeout).
 */
export function calculateMissionDebriefMetrics(params: {
  strikes: StrikeRecord[];
  target: TargetLocation;
  weapons: WeaponSpec[];
  timedOut: boolean;
}): {
  score: number;
  targetStatus: 'DESTROYED' | 'DAMAGED' | 'INTACT' | 'RELOCATED';
  targetStatusLabel: string;
  collateralDamageIndex: number;
  collateralLabel: string;
  rating: 'S' | 'A' | 'B' | 'C' | 'F';
  primaryStrike?: StrikeRecord;
} {
  const { strikes, target, weapons, timedOut } = params;

  if (timedOut || strikes.length === 0) {
    return {
      score: 0,
      targetStatus: 'RELOCATED',
      targetStatusLabel: 'Передислоцирована (время вышло)',
      collateralDamageIndex: 0,
      collateralLabel: 'Отсутствует (удар не нанесён)',
      rating: 'F',
    };
  }

  // Pick the best strike for target status, but take max collateral across all strikes
  let bestStrike = strikes[0];
  let maxCollateral = 0;
  let worstCollateralLabel = 'Низкий';

  for (const s of strikes) {
    if (OUTCOME_PRIORITY[s.outcome] > OUTCOME_PRIORITY[bestStrike.outcome]) {
      bestStrike = s;
    } else if (
      OUTCOME_PRIORITY[s.outcome] === OUTCOME_PRIORITY[bestStrike.outcome] &&
      s.distanceToTargetMeters < bestStrike.distanceToTargetMeters
    ) {
      bestStrike = s;
    }
    const w = weapons.find((wp) => wp.id === s.weaponType) || weapons[0];
    const m = calculateDebriefMetrics({
      outcome: s.outcome,
      distanceToTargetMeters: s.distanceToTargetMeters,
      target,
      weapon: w,
      timeSpentSeconds: s.timeSpentSeconds,
    });
    if (m.collateralDamageIndex >= maxCollateral) {
      maxCollateral = m.collateralDamageIndex;
      worstCollateralLabel = m.collateralLabel;
    }
  }

  const bestWeapon =
    weapons.find((wp) => wp.id === bestStrike.weaponType) || weapons[0];
  const bestMetrics = calculateDebriefMetrics({
    outcome: bestStrike.outcome,
    distanceToTargetMeters: bestStrike.distanceToTargetMeters,
    target,
    weapon: bestWeapon,
    timeSpentSeconds: bestStrike.timeSpentSeconds,
  });

  // Penalize score slightly if a civilian strike occurred during an earlier attempt
  const hadCivilianMiss = strikes.some((s) => s.outcome === 'MISS_CIVILIAN');
  const adjustedScore = hadCivilianMiss
    ? Math.max(0, Math.round(bestMetrics.score * 0.4))
    : bestMetrics.score;

  let rating: 'S' | 'A' | 'B' | 'C' | 'F' = 'F';
  if (adjustedScore >= 1450 && !hadCivilianMiss) rating = 'S';
  else if (adjustedScore >= 1100) rating = 'A';
  else if (adjustedScore >= 600) rating = 'B';
  else if (adjustedScore >= 200) rating = 'C';

  return {
    score: adjustedScore,
    targetStatus: bestMetrics.targetStatus,
    targetStatusLabel: bestMetrics.targetStatusLabel,
    collateralDamageIndex: maxCollateral,
    collateralLabel: worstCollateralLabel,
    rating,
    primaryStrike: bestStrike,
  };
}
