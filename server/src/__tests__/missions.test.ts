import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';

vi.mock('../services/nominatim.js', () => ({
  reverseGeocode: vi.fn().mockResolvedValue({
    displayName: 'Test Sector, Country',
    city: 'Тестград',
    district: 'Промзона',
    road: 'Шоссе 1',
    country: 'Тестландия',
    objectType: 'промышленная зона',
    isCivilianUrban: false,
  }),
}));

import { missionsRouter } from '../routes/missions.js';
import { getMissionSession } from '../services/missionStore.js';
import { offsetCoordinates } from '../services/geo.js';

interface MockResponse {
  statusCode: number;
  body: unknown;
}

async function invokeMissionRoute(
  method: 'GET' | 'POST',
  url: string,
  body: Record<string, unknown> = {}
): Promise<MockResponse> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const result: MockResponse = { statusCode: 200, body: undefined };

    const req = {
      method,
      url,
      originalUrl: url,
      path: url,
      body,
      params: {},
      query: {},
      headers: {},
    } as unknown as Request;

    const res = {
      status(code: number) {
        result.statusCode = code;
        return this;
      },
      setHeader() {
        return this;
      },
      json(payload: unknown) {
        result.body = payload;
        if (!settled) {
          settled = true;
          resolve(result);
        }
        return this;
      },
      send(payload: unknown) {
        result.body = payload;
        if (!settled) {
          settled = true;
          resolve(result);
        }
        return this;
      },
    } as unknown as Response;

    missionsRouter(req, res, (err?: unknown) => {
      if (!settled) {
        settled = true;
        if (err) reject(err);
        else resolve({ statusCode: 404, body: { error: 'Not found' } });
      }
    });
  });
}

describe('missionsRouter Sprint 2 ISR & Re-attack endpoints', () => {
  it('enforces ISR budget across recon-sortie, sigint-ping, and unlock-sar without leaking target coords', async () => {
    const startRes = await invokeMissionRoute('POST', '/start', {
      factionId: 'nato_recon',
    });
    expect(startRes.statusCode).toBe(200);
    const { mission } = startRes.body as {
      mission: {
        missionId: string;
        isrBudget: number;
        ammo: { fpv: number; missile: number };
        lat?: number;
        lng?: number;
      };
    };
    expect(mission.isrBudget).toBe(100);
    expect(mission.ammo).toEqual({ fpv: 1, missile: 1 });
    expect(mission.lat).toBeUndefined();
    expect(mission.lng).toBeUndefined();

    const session = getMissionSession(mission.missionId)!;
    expect(session).toBeDefined();

    // 1. Recon sortie rejects corridors > 12 km
    const tooFarEnd = offsetCoordinates(session.target.lat, session.target.lng, 15000, 90);
    const tooLongRes = await invokeMissionRoute(
      'POST',
      `/${mission.missionId}/recon-sortie`,
      {
        startLat: session.target.lat,
        startLng: session.target.lng,
        endLat: tooFarEnd.lat,
        endLng: tooFarEnd.lng,
      }
    );
    expect(tooLongRes.statusCode).toBe(400);

    // 2. Valid recon sortie deducts 35 ISR -> 65 remaining
    const startPt = offsetCoordinates(session.target.lat, session.target.lng, 2500, 270);
    const endPt = offsetCoordinates(session.target.lat, session.target.lng, 2500, 90);
    const reconRes = await invokeMissionRoute(
      'POST',
      `/${mission.missionId}/recon-sortie`,
      {
        startLat: startPt.lat,
        startLng: startPt.lng,
        endLat: endPt.lat,
        endLng: endPt.lng,
      }
    );
    expect(reconRes.statusCode).toBe(200);
    const reconBody = reconRes.body as {
      isrBudget: number;
      sortie: { status: string; contactZone?: { lat: number; lng: number } };
    };
    expect(reconBody.isrBudget).toBe(65);
    expect(['CONTACT', 'JAMMED_OR_LOST', 'CLEAR']).toContain(reconBody.sortie.status);
    if (reconBody.sortie.contactZone) {
      expect(reconBody.sortie.contactZone.lat).not.toBe(session.target.lat);
      expect(reconBody.sortie.contactZone.lng).not.toBe(session.target.lng);
    }

    // 3. SIGINT ping deducts 25 ISR -> 40 remaining
    const sig1 = await invokeMissionRoute('POST', `/${mission.missionId}/sigint-ping`);
    expect(sig1.statusCode).toBe(200);
    expect((sig1.body as { isrBudget: number }).isrBudget).toBe(40);

    // 4. Unlock SAR deducts 20 ISR -> 20 remaining
    const sarRes = await invokeMissionRoute('POST', `/${mission.missionId}/unlock-sar`);
    expect(sarRes.statusCode).toBe(200);
    expect((sarRes.body as { isrBudget: number; sarUnlocked: boolean }).isrBudget).toBe(20);
    expect((sarRes.body as { sarUnlocked: boolean }).sarUnlocked).toBe(true);

    // 5. Another SIGINT ping (25 ISR) fails due to insufficient budget (20 < 25)
    const sigFail = await invokeMissionRoute('POST', `/${mission.missionId}/sigint-ping`);
    expect(sigFail.statusCode).toBe(400);
  });

  it('supports Re-attack (2 strikes), decrements ammo, and withholds outcome until debrief', async () => {
    const startRes = await invokeMissionRoute('POST', '/start', {
      factionId: 'eastern_stratcom',
    });
    const { mission } = startRes.body as { mission: { missionId: string } };
    const session = getMissionSession(mission.missionId)!;

    // Strike 1: missile
    const strike1 = await invokeMissionRoute('POST', `/${mission.missionId}/strike`, {
      lat: session.target.lat + 0.01,
      lng: session.target.lng + 0.01,
      weaponType: 'missile',
      timeSpentSeconds: 60,
      approachAzimuthDeg: 90,
      flightProfile: 'low_altitude',
    });
    expect(strike1.statusCode).toBe(200);
    const s1Body = strike1.body as {
      strike: {
        strikeIndex: number;
        ammo: { fpv: number; missile: number };
        outcome?: string;
        distanceToTargetMeters?: number;
      };
    };
    expect(s1Body.strike.strikeIndex).toBe(1);
    expect(s1Body.strike.ammo).toEqual({ fpv: 1, missile: 0 });
    // Fog of War check: outcome & distanceToTargetMeters must NOT be leaked
    expect(s1Body.strike.outcome).toBeUndefined();
    expect(s1Body.strike.distanceToTargetMeters).toBeUndefined();

    // Trying to fire missile again fails because missile ammo is 0
    const repeatMissile = await invokeMissionRoute('POST', `/${mission.missionId}/strike`, {
      lat: session.target.lat,
      lng: session.target.lng,
      weaponType: 'missile',
      timeSpentSeconds: 80,
    });
    expect(repeatMissile.statusCode).toBe(400);

    // Strike 2 (Re-attack): FPV
    const strike2 = await invokeMissionRoute('POST', `/${mission.missionId}/strike`, {
      lat: session.target.lat,
      lng: session.target.lng,
      weaponType: 'fpv',
      timeSpentSeconds: 110,
      approachAzimuthDeg: 270,
      flightProfile: 'low_altitude',
    });
    expect(strike2.statusCode).toBe(200);
    const s2Body = strike2.body as {
      strike: { strikeIndex: number; ammo: { fpv: number; missile: number } };
    };
    expect(s2Body.strike.strikeIndex).toBe(2);
    expect(s2Body.strike.ammo).toEqual({ fpv: 0, missile: 0 });

    // Debrief returns both strikes and reveals true target
    const debriefRes = await invokeMissionRoute('POST', `/${mission.missionId}/debrief`);
    expect(debriefRes.statusCode).toBe(200);
    const dBody = debriefRes.body as {
      debrief: { target: { lat: number; lng: number }; strikes: unknown[] };
    };
    expect(dBody.debrief.strikes.length).toBe(2);
    expect(dBody.debrief.target.lat).toBe(session.target.lat);
  });

  it('handles mission timeout with 0 score and RELOCATED status', async () => {
    const startRes = await invokeMissionRoute('POST', '/start', {
      factionId: 'nordic_watch',
    });
    const { mission } = startRes.body as { mission: { missionId: string } };

    const timeoutRes = await invokeMissionRoute('POST', `/${mission.missionId}/timeout`);
    expect(timeoutRes.statusCode).toBe(200);
    const { debrief } = timeoutRes.body as {
      debrief: {
        timedOut: boolean;
        metrics: { score: number; targetStatus: string; rating: string };
      };
    };
    expect(debrief.timedOut).toBe(true);
    expect(debrief.metrics.score).toBe(0);
    expect(debrief.metrics.targetStatus).toBe('RELOCATED');
    expect(debrief.metrics.rating).toBe('F');
  });
});
