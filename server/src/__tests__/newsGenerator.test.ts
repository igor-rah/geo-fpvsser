import { describe, expect, it } from 'vitest';
import { generateOsintFeed } from '../services/newsGenerator.js';
import { GeocodedLocation, TargetLocation, WeaponSpec } from '../types.js';

const target: TargetLocation = {
  id: 'ramstein_ab',
  ownerFaction: 'nato_recon',
  name: 'Авиабаза Рамштайн',
  category: 'airbase',
  categoryLabel: 'Аэродром стратегической авиации',
  country: 'Германия',
  regionHint: 'Западная Европа',
  lat: 49.4369,
  lng: 7.6003,
  targetRadiusMeters: 160,
  difficulty: 'easy',
  priority: 'CRITICAL',
  timeLimitSeconds: 300,
  airDefenseLevel: 'medium',
  ewJammingRadiusMeters: 250,
  cloudCover: 0,
  intelZoomSpanMeters: 950,
  briefing: 'Briefing',
  clues: ['Clue'],
};

const fpvWeapon: WeaponSpec = {
  id: 'fpv',
  name: 'FPV-Ударный',
  designation: 'FPV-1',
  description: 'Precision',
  blastRadiusMeters: 65,
  cepMeters: 6,
  flightTimeSeconds: 11,
  cameraMode: 'fpv',
};

const civilianGeo: GeocodedLocation = {
  displayName: 'Hauptstraße, Kaiserslautern, Germany',
  city: 'Кайзерслаутерн',
  district: 'Центр',
  road: 'Hauptstraße',
  country: 'Германия',
  objectType: 'жилая застройка',
  isCivilianUrban: true,
};

describe('newsGenerator service', () => {
  it('generates military and civilian OSINT posts for HIT with staggered delays', async () => {
    const posts = await generateOsintFeed({
      outcome: 'HIT',
      geocoded: civilianGeo,
      target,
      weapon: fpvWeapon,
      missionId: 'msn_hit_1',
    });

    expect(posts.length).toBeGreaterThanOrEqual(3);
    expect(posts.some((p) => p.channelCategory === 'military')).toBe(true);
    expect(posts.some((p) => p.channelCategory === 'civilian')).toBe(true);
    expect(posts.some((p) => p.hasPhoto)).toBe(true);
    // Delays should be positive and staggered
    const delays = posts.map((p) => p.delaySeconds);
    expect(delays[0]).toBeLessThan(delays[delays.length - 1]);
  });

  it('generates urgent civilian panic posts referencing real street on MISS_CIVILIAN', async () => {
    const posts = await generateOsintFeed({
      outcome: 'MISS_CIVILIAN',
      geocoded: civilianGeo,
      target,
      weapon: fpvWeapon,
      missionId: 'msn_civ_2',
    });

    const civPosts = posts.filter((p) => p.channelCategory === 'civilian');
    expect(civPosts.length).toBeGreaterThanOrEqual(2);
    expect(civPosts[0].text).toContain('Hauptstraße');
    expect(civPosts[0].text).toContain('Кайзерслаутерн');
  });

  it('generates contradictory posts on NEAR_MISS', async () => {
    const posts = await generateOsintFeed({
      outcome: 'NEAR_MISS',
      geocoded: civilianGeo,
      target,
      weapon: fpvWeapon,
      missionId: 'msn_near_3',
    });

    expect(posts.length).toBeGreaterThanOrEqual(3);
    const milPost = posts.find((p) => p.channelCategory === 'military');
    expect(milPost?.text).toContain('Противоречивые');
  });

  it('generates empty-field miss report on MISS_EMPTY', async () => {
    const posts = await generateOsintFeed({
      outcome: 'MISS_EMPTY',
      geocoded: { ...civilianGeo, isCivilianUrban: false, objectType: 'поле / лесополоса' },
      target,
      weapon: fpvWeapon,
      missionId: 'msn_empty_4',
    });

    expect(posts.length).toBeGreaterThanOrEqual(2);
    expect(posts[0].text).toContain('промах');
  });

  it('generates water impact posts with water plume instead of field when objectType is акватория', async () => {
    const posts = await generateOsintFeed({
      outcome: 'MISS_EMPTY',
      geocoded: {
        displayName: 'Севастопольская бухта, Чёрное море',
        city: 'Севастополь',
        district: 'Северная бухта',
        road: '',
        country: 'Акватория',
        objectType: 'акватория',
        isCivilianUrban: false,
      },
      target,
      weapon: fpvWeapon,
      missionId: 'msn_water_5',
    });

    expect(posts.length).toBeGreaterThanOrEqual(2);
    expect(posts[0].text).toContain('акватори');
    expect(posts[0].text).toContain('столб воды');
    const civPost = posts.find((p) => p.channelCategory === 'civilian');
    expect(civPost).toBeDefined();
    expect(civPost?.text).toContain('столб воды');
    expect(civPost?.text).not.toContain('в поле');
    expect(civPost?.hasPhoto).toBe(true);
    expect(civPost?.photoStyle).toBe('phone_civilian');
  });

  it('generates air-defense interception posts on INTERCEPTED outcome', async () => {
    const posts = await generateOsintFeed({
      outcome: 'INTERCEPTED',
      geocoded: civilianGeo,
      target,
      weapon: fpvWeapon,
      missionId: 'msn_int_6',
    });

    expect(posts.length).toBeGreaterThanOrEqual(3);
    const civPost = posts.find((p) => p.channelCategory === 'civilian');
    const milPost = posts.find((p) => p.channelCategory === 'military');
    expect(civPost?.text).toContain('ПВО');
    expect(milPost?.text).toContain('ПЕРЕХВАТ ПВО');
    expect(posts.some((p) => p.channelCategory === 'intel')).toBe(true);
  });
});
