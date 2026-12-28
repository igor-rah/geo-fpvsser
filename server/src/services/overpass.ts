import {
  DominantBiome,
  GeocodedLocation,
  OsmBuilding,
  OsmPolygon,
  OsmRoad,
  OsmSceneContext,
  OsmSpecialStructure,
} from '../types.js';
import { reverseGeocode } from './nominatim.js';

const sceneContextCache = new Map<string, { data: OsmSceneContext; timestamp: number }>();
const CACHE_TTL_MS = 1000 * 60 * 30;

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

function pointInPolygon(px: number, pz: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect =
      zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function polygonAreaAbs(poly: Array<[number, number]>): number {
  let area = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    area += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  }
  return Math.abs(area) * 0.5;
}

/**
 * Buffers an open polyline (such as a runway or taxiway centerline) into a closed polygon strip.
 */
function bufferPolyline(points: Array<[number, number]>, halfWidth: number): Array<[number, number]> {
  if (points.length < 2) return points;
  const left: Array<[number, number]> = [];
  const right: Array<[number, number]> = [];

  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    left.push([
      Math.round((points[i][0] + nx * halfWidth) * 10) / 10,
      Math.round((points[i][1] + nz * halfWidth) * 10) / 10,
    ]);
    right.push([
      Math.round((points[i][0] - nx * halfWidth) * 10) / 10,
      Math.round((points[i][1] - nz * halfWidth) * 10) / 10,
    ]);
  }
  return [...left, ...right.reverse()];
}

function isClosedWay(pts: Array<[number, number]>): boolean {
  if (pts.length < 4) return false;
  const first = pts[0];
  const last = pts[pts.length - 1];
  return Math.hypot(first[0] - last[0], first[1] - last[1]) < 1.5;
}

function estimateRoadWidth(highway: string): number {
  switch (highway) {
    case 'motorway':
    case 'trunk':
      return 16;
    case 'primary':
      return 12;
    case 'secondary':
    case 'tertiary':
      return 9;
    case 'residential':
    case 'unclassified':
      return 7;
    default:
      return 5;
  }
}

function inferDominantBiome(
  buildings: OsmBuilding[],
  waterPolygons: OsmPolygon[],
  forestPolygons: OsmPolygon[],
  aerowayPolygons: OsmPolygon[],
  specialStructures: OsmSpecialStructure[],
  desertPolygonsCount: number,
  geocoded: GeocodedLocation
): DominantBiome {
  const originInWater = waterPolygons.some((w) => pointInPolygon(0, 0, w.polygon));
  const totalWaterArea = waterPolygons.reduce((acc, w) => acc + polygonAreaAbs(w.polygon), 0);
  const displayLower = `${geocoded.displayName} ${geocoded.objectType}`.toLowerCase();

  if (
    originInWater ||
    geocoded.objectType === 'акватория' ||
    /(sea|ocean|bay|strait|gulf|залив|море|океан|пролив|водохранилище|акватория)/.test(
      displayLower
    )
  ) {
    if (buildings.length < 4 || originInWater || geocoded.objectType === 'акватория') {
      return 'water';
    }
  }

  if (
    aerowayPolygons.length > 0 ||
    buildings.some((b) => b.type === 'hangar') ||
    /(airport|airfield|airbase|аэропорт|аэродром|авиабаза)/.test(displayLower)
  ) {
    return 'airfield';
  }

  const industrialBuildings = buildings.filter((b) =>
    ['industrial', 'warehouse', 'factory', 'bunker', 'military', 'hangar'].includes(b.type)
  ).length;
  if (
    geocoded.objectType === 'промзона' ||
    specialStructures.some((s) => s.kind === 'storage_tank') ||
    (buildings.length > 0 && industrialBuildings / buildings.length >= 0.45)
  ) {
    return 'industrial';
  }

  if (buildings.length >= 10 || geocoded.isCivilianUrban) {
    return 'urban';
  }

  const originInForest = forestPolygons.some((f) => pointInPolygon(0, 0, f.polygon));
  const totalForestArea = forestPolygons.reduce((acc, f) => acc + polygonAreaAbs(f.polygon), 0);
  if (originInForest || totalForestArea > 35000) {
    return 'forest';
  }

  if (
    desertPolygonsCount > 0 ||
    /(desert|sahara|пустын|бархан|степь)/.test(displayLower)
  ) {
    return 'desert';
  }

  if (totalWaterArea > 120000 && buildings.length === 0) {
    return 'water';
  }

  return 'rural';
}

/**
 * Fetches rich OSM scene context in a single Overpass query (with caching and fallback),
 * combined with Nominatim reverse geocoding to infer dominantBiome.
 */
export async function fetchOsmSceneContext(
  lat: number,
  lng: number,
  radiusMeters = 420
): Promise<OsmSceneContext> {
  const clampedRadius = Math.max(150, Math.min(600, Math.round(radiusMeters)));
  const key = `${lat.toFixed(4)}_${lng.toFixed(4)}_${clampedRadius}`;
  const cached = sceneContextCache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const query = `[out:json][timeout:10];
(
  way["building"](around:${clampedRadius},${lat},${lng});
  way["natural"~"^(water|bay|wood|sand|desert)$"](around:${clampedRadius},${lat},${lng});
  way["waterway"~"^(riverbank|dock)$"](around:${clampedRadius},${lat},${lng});
  way["landuse"~"^(reservoir|forest|orchard)$"](around:${clampedRadius},${lat},${lng});
  way["aeroway"~"^(runway|taxiway|apron|helipad|hangar)$"](around:${clampedRadius},${lat},${lng});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service)$"](around:${clampedRadius},${lat},${lng});
  way["man_made"~"^(storage_tank|tower|mast|radar|pier)$"](around:${clampedRadius},${lat},${lng});
  node["man_made"~"^(storage_tank|tower|mast|radar)$"](around:${clampedRadius},${lat},${lng});
);
out body;>;out skel qt;`;

  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  const geocodedPromise = reverseGeocode(lat, lng);

  for (const endpoint of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'geo-fpvsser-osint-simulator/1.0',
        },
        body: `data=${encodeURIComponent(query)}`,
      });
      clearTimeout(timer);

      if (!res.ok) continue;

      const data = (await res.json()) as OverpassResponse;
      const elements = data.elements || [];

      const nodes = new Map<number, { lat: number; lon: number }>();
      for (const el of elements) {
        if (el.type === 'node' && el.lat !== undefined && el.lon !== undefined) {
          nodes.set(el.id, { lat: el.lat, lon: el.lon });
        }
      }

      const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
      const toLocal = (nLat: number, nLon: number): [number, number] => [
        Math.round((nLon - lng) * 111320 * cosLat * 10) / 10,
        Math.round(-(nLat - lat) * 111320 * 10) / 10,
      ];

      const buildings: OsmBuilding[] = [];
      const waterPolygons: OsmPolygon[] = [];
      const forestPolygons: OsmPolygon[] = [];
      const aerowayPolygons: OsmPolygon[] = [];
      const roads: OsmRoad[] = [];
      const specialStructures: OsmSpecialStructure[] = [];
      let desertPolygonsCount = 0;

      for (const el of elements) {
        const tags = el.tags || {};

        // Node-based special structures (masts, towers, radars, tanks)
        if (el.type === 'node' && el.lat !== undefined && el.lon !== undefined && tags.man_made) {
          const [x, z] = toLocal(el.lat, el.lon);
          const mm = tags.man_made;
          if (mm === 'storage_tank') {
            specialStructures.push({
              id: el.id,
              kind: 'storage_tank',
              x,
              z,
              radius: 9,
              height: 11,
            });
          } else if (mm === 'radar' || tags['radar:type']) {
            specialStructures.push({
              id: el.id,
              kind: 'radar',
              x,
              z,
              radius: 5,
              height: 18,
            });
          } else if (mm === 'tower' || mm === 'mast') {
            const parsedH = Number.parseFloat((tags.height || '').replace(/[^\d.]/g, ''));
            specialStructures.push({
              id: el.id,
              kind: 'tower',
              x,
              z,
              radius: 2.5,
              height: Number.isFinite(parsedH) && parsedH > 5 ? Math.min(parsedH, 85) : 28,
            });
          }
          continue;
        }

        if (el.type !== 'way' || !el.nodes || el.nodes.length < 2) continue;

        const pts: Array<[number, number]> = [];
        for (const nodeId of el.nodes) {
          const n = nodes.get(nodeId);
          if (!n) continue;
          pts.push(toLocal(n.lat, n.lon));
        }
        if (pts.length < 2) continue;

        // Special structures (way-based)
        if (tags.man_made) {
          const mm = tags.man_made;
          const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
          const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
          if (mm === 'storage_tank' && pts.length >= 3) {
            const maxR = pts.reduce((m, p) => Math.max(m, Math.hypot(p[0] - cx, p[1] - cz)), 4);
            const parsedH = Number.parseFloat((tags.height || '').replace(/[^\d.]/g, ''));
            specialStructures.push({
              id: el.id,
              kind: 'storage_tank',
              x: Math.round(cx * 10) / 10,
              z: Math.round(cz * 10) / 10,
              radius: Math.min(35, Math.max(4, Math.round(maxR * 10) / 10)),
              height: Number.isFinite(parsedH) && parsedH > 3 ? Math.min(parsedH, 30) : 12,
              polygon: pts,
            });
            continue;
          } else if (mm === 'pier') {
            const pierPoly = isClosedWay(pts) ? pts : bufferPolyline(pts, 4.5);
            specialStructures.push({
              id: el.id,
              kind: 'pier',
              x: Math.round(cx * 10) / 10,
              z: Math.round(cz * 10) / 10,
              radius: 6,
              height: 2.4,
              polygon: pierPoly,
            });
            continue;
          } else if (mm === 'radar' || mm === 'tower' || mm === 'mast') {
            const parsedH = Number.parseFloat((tags.height || '').replace(/[^\d.]/g, ''));
            specialStructures.push({
              id: el.id,
              kind: mm === 'radar' ? 'radar' : 'tower',
              x: Math.round(cx * 10) / 10,
              z: Math.round(cz * 10) / 10,
              radius: mm === 'radar' ? 5.5 : 3,
              height: Number.isFinite(parsedH) && parsedH > 5 ? Math.min(parsedH, 85) : 26,
            });
            continue;
          }
        }

        // Buildings (including aeroway=hangar)
        if ((tags.building || tags.aeroway === 'hangar') && pts.length >= 3) {
          if (buildings.length < 180) {
            const bType =
              tags.aeroway === 'hangar'
                ? 'hangar'
                : tags.military === 'bunker'
                  ? 'bunker'
                  : tags.military
                    ? 'military'
                    : tags.building || 'yes';
            const parsedLevels = Number.parseFloat(tags['building:levels'] || '');
            const parsedHeight = Number.parseFloat((tags.height || '').replace(/[^\d.]/g, ''));
            const defaultLevels =
              bType === 'apartments'
                ? 5
                : bType === 'house'
                  ? 2
                  : bType === 'hangar' || bType === 'warehouse' || bType === 'industrial'
                    ? 2
                    : bType === 'bunker'
                      ? 1
                      : 2;
            const levels =
              Number.isFinite(parsedLevels) && parsedLevels > 0
                ? Math.min(parsedLevels, 28)
                : defaultLevels;
            const height =
              Number.isFinite(parsedHeight) && parsedHeight > 2
                ? Math.min(parsedHeight, 95)
                : bType === 'hangar'
                  ? 11
                  : bType === 'bunker'
                    ? 4.5
                    : Math.max(4.5, levels * 3.4);

            buildings.push({
              id: el.id,
              polygon: pts,
              height: Math.round(height * 10) / 10,
              levels,
              type: bType,
              roofShape: tags['roof:shape'] || (bType === 'hangar' ? 'round' : undefined),
            });
          }
          continue;
        }

        // Water polygons
        if (
          (tags.natural === 'water' ||
            tags.natural === 'bay' ||
            tags.waterway === 'riverbank' ||
            tags.waterway === 'dock' ||
            tags.landuse === 'reservoir') &&
          pts.length >= 3
        ) {
          waterPolygons.push({
            id: el.id,
            polygon: pts,
            kind: tags.natural || tags.waterway || tags.landuse || 'water',
          });
          continue;
        }

        // Forest polygons
        if (
          (tags.landuse === 'forest' ||
            tags.natural === 'wood' ||
            tags.landuse === 'orchard') &&
          pts.length >= 3
        ) {
          forestPolygons.push({
            id: el.id,
            polygon: pts,
            kind: tags.landuse || tags.natural || 'forest',
          });
          continue;
        }

        // Desert/sand polygons
        if (tags.natural === 'sand' || tags.natural === 'desert') {
          desertPolygonsCount++;
          continue;
        }

        // Aeroway polygons (runways, taxiways, aprons, helipads)
        if (
          tags.aeroway === 'runway' ||
          tags.aeroway === 'taxiway' ||
          tags.aeroway === 'apron' ||
          tags.aeroway === 'helipad'
        ) {
          const halfW =
            tags.aeroway === 'runway'
              ? 24
              : tags.aeroway === 'taxiway'
                ? 11
                : tags.aeroway === 'helipad'
                  ? 10
                  : 14;
          const aeroPoly = isClosedWay(pts) ? pts : bufferPolyline(pts, halfW);
          if (aeroPoly.length >= 3) {
            aerowayPolygons.push({
              id: el.id,
              polygon: aeroPoly,
              kind: tags.aeroway,
            });
          }
          continue;
        }

        // Roads
        if (tags.highway && roads.length < 220) {
          roads.push({
            id: el.id,
            points: pts,
            highway: tags.highway,
            width: estimateRoadWidth(tags.highway),
          });
        }
      }

      const geocoded = await geocodedPromise;
      const dominantBiome = inferDominantBiome(
        buildings,
        waterPolygons,
        forestPolygons,
        aerowayPolygons,
        specialStructures,
        desertPolygonsCount,
        geocoded
      );

      const context: OsmSceneContext = {
        buildings,
        waterPolygons,
        forestPolygons,
        aerowayPolygons,
        roads,
        specialStructures,
        dominantBiome,
        source: 'overpass',
      };

      if (sceneContextCache.size > 80) {
        const oldest = sceneContextCache.keys().next().value;
        if (oldest) sceneContextCache.delete(oldest);
      }
      sceneContextCache.set(key, { data: context, timestamp: Date.now() });
      return context;
    } catch {
      // Try next endpoint
    }
  }

  const geocoded = await geocodedPromise;
  const fallbackBiome = inferDominantBiome([], [], [], [], [], 0, geocoded);
  return {
    buildings: [],
    waterPolygons: [],
    forestPolygons: [],
    aerowayPolygons: [],
    roads: [],
    specialStructures: [],
    dominantBiome: fallbackBiome,
    source: 'fallback',
  };
}

/**
 * Backwards-compatible helper for /api/osm/buildings.
 */
export async function fetchOsmBuildings(
  lat: number,
  lng: number,
  radiusMeters = 380
): Promise<{ buildings: OsmBuilding[]; source: 'overpass' | 'fallback' }> {
  const ctx = await fetchOsmSceneContext(lat, lng, radiusMeters);
  return { buildings: ctx.buildings, source: ctx.source };
}
