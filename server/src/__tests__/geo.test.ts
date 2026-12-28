import { describe, expect, it } from 'vitest';
import {
  applyCepScatter,
  bearingBetweenDegrees,
  calculateDebriefMetrics,
  calculateMissionDebriefMetrics,
  classifyStrikeOutcome,
  computeBoundingBox,
  evaluateAirDefenseAndEw,
  evaluateReconSortie,
  generateSigintPing,
  haversineDistanceMeters,
  offsetCoordinates,
  pointToSegmentDistanceMeters,
} from '../services/geo.js';
import { GeocodedLocation, StrikeRecord, TargetLocation, WeaponSpec } from '../types.js';

const mockTarget: TargetLocation = {
  id: 'test_airbase',
  ownerFaction: 'nato_recon',
  name: 'Test Airbase',
  category: 'airbase',
  categoryLabel: 'Авиабаза',
  country: 'Германия',
  regionHint: 'Европа',
  lat: 49.4369,
  lng: 7.6003,
  targetRadiusMeters: 150,
  difficulty: 'easy',
  priority: 'CRITICAL',
  timeLimitSeconds: 300,
  airDefenseLevel: 'high',
  ewJammingRadiusMeters: 500,
  cloudCover: 0.3,
  intelZoomSpanMeters: 950,
  briefing: 'Test briefing',
  clues: ['Clue 1'],
};

const fpvWeapon: WeaponSpec = {
  id: 'fpv',
  name: 'FPV Drone',
  designation: 'FPV-1',
  description: 'High precision',
  blastRadiusMeters: 65,
  cepMeters: 6,
  flightTimeSeconds: 10,
  cameraMode: 'fpv',
};

const missileWeapon: WeaponSpec = {
  id: 'missile',
  name: 'Cruise Missile',
  designation: 'CM-1',
  description: 'Large blast',
  blastRadiusMeters: 210,
  cepMeters: 22,
  flightTimeSeconds: 10,
  cameraMode: 'satellite',
};

const urbanGeo: GeocodedLocation = {
  displayName: 'ул. Ленина, Москва, Россия',
  city: 'Москва',
  district: 'Центральный',
  road: 'ул. Ленина',
  country: 'Россия',
  objectType: 'жилая застройка',
  isCivilianUrban: true,
};

const emptyGeo: GeocodedLocation = {
  displayName: 'Степь, область',
  city: 'окрестности',
  district: 'степной район',
  road: '',
  country: 'Казахстан',
  objectType: 'открытая местность',
  isCivilianUrban: false,
};

describe('geo service', () => {
  it('computes accurate Haversine distance', () => {
    // 1 degree of latitude is ~111.19 km
    const dist = haversineDistanceMeters(50.0, 10.0, 51.0, 10.0);
    expect(dist).toBeGreaterThan(110500);
    expect(dist).toBeLessThan(112000);
    expect(haversineDistanceMeters(49.4369, 7.6003, 49.4369, 7.6003)).toBe(0);
  });

  it('applies bounded CEP scatter around aimed coordinates', () => {
    const res = applyCepScatter(49.4369, 7.6003, 10, () => 0.5);
    expect(res.cepOffsetMeters).toBeGreaterThan(0);
    expect(res.cepOffsetMeters).toBeLessThanOrEqual(25);
    const actualDist = haversineDistanceMeters(
      49.4369,
      7.6003,
      res.impactLat,
      res.impactLng
    );
    expect(Math.abs(actualDist - res.cepOffsetMeters)).toBeLessThan(2);
  });

  it('classifies HIT, NEAR_MISS, MISS_CIVILIAN, and MISS_EMPTY accurately', () => {
    // Effective hit radius for fpv = 150 + 65 = 215m
    expect(classifyStrikeOutcome(120, mockTarget, fpvWeapon, emptyGeo)).toBe('HIT');
    expect(classifyStrikeOutcome(320, mockTarget, fpvWeapon, emptyGeo)).toBe('NEAR_MISS');
    expect(classifyStrikeOutcome(2500, mockTarget, fpvWeapon, urbanGeo)).toBe('MISS_CIVILIAN');
    expect(classifyStrikeOutcome(2500, mockTarget, fpvWeapon, emptyGeo)).toBe('MISS_EMPTY');
  });

  it('computes bounding box centered on coordinates', () => {
    const bbox = computeBoundingBox(50.0, 10.0, 1000);
    expect(bbox.maxLat).toBeGreaterThan(50.0);
    expect(bbox.minLat).toBeLessThan(50.0);
    const heightM = haversineDistanceMeters(bbox.minLat, 10.0, bbox.maxLat, 10.0);
    expect(heightM).toBeGreaterThan(980);
    expect(heightM).toBeLessThan(1020);
  });

  it('calculates debrief score, rating, and collateral damage index', () => {
    const hitFpv = calculateDebriefMetrics({
      outcome: 'HIT',
      distanceToTargetMeters: 20,
      target: mockTarget,
      weapon: fpvWeapon,
      timeSpentSeconds: 45,
    });
    expect(hitFpv.targetStatus).toBe('DESTROYED');
    expect(hitFpv.rating).toBe('S');
    expect(hitFpv.collateralDamageIndex).toBeLessThan(15);

    const civMiss = calculateDebriefMetrics({
      outcome: 'MISS_CIVILIAN',
      distanceToTargetMeters: 4200,
      target: mockTarget,
      weapon: missileWeapon,
      timeSpentSeconds: 180,
    });
    expect(civMiss.targetStatus).toBe('INTACT');
    expect(civMiss.score).toBe(0);
    expect(civMiss.rating).toBe('F');
    expect(civMiss.collateralDamageIndex).toBeGreaterThan(80);
  });

  it('evaluates recon-sortie CONTACT, JAMMED_OR_LOST, and CLEAR without leaking exact coords', () => {
    // Segment passing 600m north of target
    const start = offsetCoordinates(mockTarget.lat, mockTarget.lng, 3000, 285);
    const end = offsetCoordinates(mockTarget.lat, mockTarget.lng, 3000, 75);
    const minDist = pointToSegmentDistanceMeters(
      mockTarget.lat,
      mockTarget.lng,
      start.lat,
      start.lng,
      end.lat,
      end.lng
    );
    expect(minDist).toBeLessThan(1500);

    // High RNG -> avoids AD loss, yields CONTACT with randomized offset (150-400m)
    const contact = evaluateReconSortie({
      id: 'uav_1',
      startLat: start.lat,
      startLng: start.lng,
      endLat: end.lat,
      endLng: end.lng,
      target: mockTarget,
      rng: () => 0.8,
    });
    expect(contact.status).toBe('CONTACT');
    expect(contact.contactZone).toBeDefined();
    const offsetDist = haversineDistanceMeters(
      mockTarget.lat,
      mockTarget.lng,
      contact.contactZone!.lat,
      contact.contactZone!.lng
    );
    expect(offsetDist).toBeGreaterThanOrEqual(145);
    expect(offsetDist).toBeLessThanOrEqual(405);
    expect(contact.contactZone!.radiusMeters).toBeGreaterThanOrEqual(450);
    expect(contact.contactZone!.radiusMeters).toBeLessThanOrEqual(700);

    // Low RNG -> triggers SAM / EW JAMMED_OR_LOST and returns radarZone
    const jammed = evaluateReconSortie({
      id: 'uav_2',
      startLat: start.lat,
      startLng: start.lng,
      endLat: end.lat,
      endLng: end.lng,
      target: mockTarget,
      rng: () => 0.1,
    });
    expect(jammed.status).toBe('JAMMED_OR_LOST');
    expect(jammed.radarZone).toBeDefined();

    // Corridor far away (10 km north) -> CLEAR
    const farStart = offsetCoordinates(mockTarget.lat, mockTarget.lng, 10000, 350);
    const farEnd = offsetCoordinates(mockTarget.lat, mockTarget.lng, 10000, 10);
    const clear = evaluateReconSortie({
      id: 'uav_3',
      startLat: farStart.lat,
      startLng: farStart.lng,
      endLat: farEnd.lat,
      endLng: farEnd.lng,
      target: mockTarget,
      rng: () => 0.5,
    });
    expect(clear.status).toBe('CLEAR');
    expect(clear.contactZone).toBeUndefined();
    expect(clear.radarZone).toBeUndefined();
  });

  it('generates SIGINT bearing cones from 15-40 km and separates subsequent directions for triangulation', () => {
    const first = generateSigintPing({
      id: 'sig_1',
      target: mockTarget,
      previousOriginAzimuths: [],
      rng: () => 0.4,
    });
    const dist1 = haversineDistanceMeters(
      first.ping.originLat,
      first.ping.originLng,
      mockTarget.lat,
      mockTarget.lng
    );
    expect(dist1).toBeGreaterThanOrEqual(14900);
    expect(dist1).toBeLessThanOrEqual(40100);
    expect(first.ping.spreadDeg).toBeGreaterThanOrEqual(8);
    expect(first.ping.spreadDeg).toBeLessThanOrEqual(14);

    // True bearing from origin to target must lie within cone
    const trueBrg = bearingBetweenDegrees(
      first.ping.originLat,
      first.ping.originLng,
      mockTarget.lat,
      mockTarget.lng
    );
    const diff = Math.abs(((trueBrg - first.ping.bearingDeg + 540) % 360) - 180);
    expect(diff).toBeLessThanOrEqual(first.ping.spreadDeg / 2);

    // Second ping should originate from a significantly different azimuth
    const second = generateSigintPing({
      id: 'sig_2',
      target: mockTarget,
      previousOriginAzimuths: [first.originAzimuthDeg],
      rng: () => 0.5,
    });
    const azDiff = Math.abs(
      ((second.originAzimuthDeg - first.originAzimuthDeg + 540) % 360) - 180
    );
    expect(azDiff).toBeGreaterThanOrEqual(70);
  });

  it('evaluates EW jamming CEP increase and Air Defense INTERCEPTED outcome', () => {
    // FPV inside EW jamming radius -> CEP increases significantly
    const ewFpv = evaluateAirDefenseAndEw({
      aimDistToTargetMeters: 120,
      target: mockTarget,
      weapon: fpvWeapon,
      flightProfile: 'low_altitude',
      rng: () => 0.99,
    });
    expect(ewFpv.ewJammingIntensity).toBeGreaterThan(0.5);
    expect(ewFpv.effectiveCepMeters).toBeGreaterThan(fpvWeapon.cepMeters * 2);
    expect(ewFpv.intercepted).toBe(false);

    // Missile on high_dive against high airDefenseLevel with low rng -> INTERCEPTED
    const interceptedMissile = evaluateAirDefenseAndEw({
      aimDistToTargetMeters: 100,
      target: mockTarget,
      weapon: missileWeapon,
      flightProfile: 'high_dive',
      rng: () => 0.1,
    });
    expect(interceptedMissile.airDefenseTracers).toBe(true);
    expect(interceptedMissile.intercepted).toBe(true);

    // Same rng=0.35: intercepted on high_dive (55%), passes through on low_altitude (20%)
    const highDiveCheck = evaluateAirDefenseAndEw({
      aimDistToTargetMeters: 100,
      target: mockTarget,
      weapon: missileWeapon,
      flightProfile: 'high_dive',
      rng: () => 0.35,
    });
    const lowAltCheck = evaluateAirDefenseAndEw({
      aimDistToTargetMeters: 100,
      target: mockTarget,
      weapon: missileWeapon,
      flightProfile: 'low_altitude',
      rng: () => 0.35,
    });
    expect(highDiveCheck.intercepted).toBe(true);
    expect(lowAltCheck.intercepted).toBe(false);
  });

  it('aggregates Re-attack strikes and handles timeout in mission debrief metrics', () => {
    const strike1: StrikeRecord = {
      strikeIndex: 1,
      weaponType: 'missile',
      aimedLat: mockTarget.lat,
      aimedLng: mockTarget.lng,
      impactLat: mockTarget.lat,
      impactLng: mockTarget.lng,
      distanceToTargetMeters: 100,
      cepOffsetMeters: 20,
      approachAzimuthDeg: 180,
      flightProfile: 'high_dive',
      ewJammingIntensity: 0.5,
      airDefenseTracers: true,
      outcome: 'INTERCEPTED',
      geocoded: emptyGeo,
      posts: [],
      timestamp: Date.now(),
      timeSpentSeconds: 90,
    };

    const strike2: StrikeRecord = {
      ...strike1,
      strikeIndex: 2,
      weaponType: 'fpv',
      distanceToTargetMeters: 45,
      flightProfile: 'low_altitude',
      outcome: 'HIT',
      timeSpentSeconds: 140,
    };

    const reattackMetrics = calculateMissionDebriefMetrics({
      strikes: [strike1, strike2],
      target: mockTarget,
      weapons: [fpvWeapon, missileWeapon],
      timedOut: false,
    });
    expect(reattackMetrics.targetStatus).toBe('DESTROYED');
    expect(reattackMetrics.primaryStrike?.strikeIndex).toBe(2);
    expect(reattackMetrics.score).toBeGreaterThan(1000);

    const timeoutMetrics = calculateMissionDebriefMetrics({
      strikes: [],
      target: mockTarget,
      weapons: [fpvWeapon, missileWeapon],
      timedOut: true,
    });
    expect(timeoutMetrics.targetStatus).toBe('RELOCATED');
    expect(timeoutMetrics.score).toBe(0);
    expect(timeoutMetrics.rating).toBe('F');
  });
});
