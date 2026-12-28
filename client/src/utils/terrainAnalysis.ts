import { OsmPolygon, OsmRoad } from '../types/game';

export type TerrainCellType = 'water' | 'forest' | 'grass' | 'paved' | 'barren';

export interface TerrainGrid {
  gridSize: number;
  spanMeters: number;
  cells: TerrainCellType[];
  cellColors: Array<[number, number, number]>;
  centerType: TerrainCellType;
  waterRatio: number;
  forestRatio: number;
  vegetationRatio: number;
  getCellAt: (x: number, z: number) => TerrainCellType;
  getColorAt: (x: number, z: number) => [number, number, number];
}

export function pointInPolygon(px: number, pz: number, poly: Array<[number, number]>): boolean {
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

export function distToSegment(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number
): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

export function isNearAnyRoad(px: number, pz: number, roads: OsmRoad[], padding = 4): boolean {
  for (const road of roads) {
    const thresh = road.width * 0.5 + padding;
    const pts = road.points;
    for (let i = 0; i < pts.length - 1; i++) {
      if (distToSegment(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= thresh) {
        return true;
      }
    }
  }
  return false;
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d > 1e-5) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h, s, v };
}

/**
 * Pixel-level terrain segmentation of a satellite tile into a gridSize x gridSize map
 * classifying each cell as water | forest | grass | paved | barren using RGB/HSV + local variance
 * and optional OSM waterPolygons & forestPolygons. Also captures per-cell average RGB colors.
 */
export function analyzeSatelliteTexture(
  img: HTMLImageElement,
  gridSize = 64,
  waterPolygons: OsmPolygon[] = [],
  spanMeters = 800,
  forestPolygons: OsmPolygon[] = []
): TerrainGrid {
  const sub = 4; // 4x4 subpixels per cell to compute local canopy/surface variance
  const canvasSize = gridSize * sub;
  const canvas = document.createElement('canvas');
  canvas.width = canvasSize;
  canvas.height = canvasSize;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const total = gridSize * gridSize;
  const cells: TerrainCellType[] = new Array(total).fill('barren');
  const cellColors: Array<[number, number, number]> = new Array(total);
  for (let i = 0; i < total; i++) {
    cellColors[i] = [96, 104, 92];
  }

  let waterCount = 0;
  let forestCount = 0;

  if (ctx) {
    try {
      ctx.drawImage(img, 0, 0, canvasSize, canvasSize);
      const imageData = ctx.getImageData(0, 0, canvasSize, canvasSize).data;

      for (let gz = 0; gz < gridSize; gz++) {
        for (let gx = 0; gx < gridSize; gx++) {
          const cellIdx = gz * gridSize + gx;
          // World coordinate of cell center: X in [-span/2, span/2], Z in [-span/2, span/2]
          const wx = ((gx + 0.5) / gridSize - 0.5) * spanMeters;
          const wz = ((gz + 0.5) / gridSize - 0.5) * spanMeters;

          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let sumLuma = 0;
          let sumLumaSq = 0;
          const count = sub * sub;

          for (let sy = 0; sy < sub; sy++) {
            const py = gz * sub + sy;
            for (let sx = 0; sx < sub; sx++) {
              const px = gx * sub + sx;
              const idx = (py * canvasSize + px) * 4;
              const r = imageData[idx];
              const g = imageData[idx + 1];
              const b = imageData[idx + 2];
              const luma = 0.299 * r + 0.587 * g + 0.114 * b;
              sumR += r;
              sumG += g;
              sumB += b;
              sumLuma += luma;
              sumLumaSq += luma * luma;
            }
          }

          const avgR = sumR / count;
          const avgG = sumG / count;
          const avgB = sumB / count;
          cellColors[cellIdx] = [Math.round(avgR), Math.round(avgG), Math.round(avgB)];

          if (waterPolygons.some((w) => pointInPolygon(wx, wz, w.polygon))) {
            cells[cellIdx] = 'water';
            waterCount++;
            continue;
          }

          const meanLuma = sumLuma / count;
          const variance = Math.max(0, sumLumaSq / count - meanLuma * meanLuma);
          const stdDev = Math.sqrt(variance);
          const { h, s, v } = rgbToHsv(avgR, avgG, avgB);

          let cellType: TerrainCellType = 'barren';

          // 1. Water: smooth blue/teal/cyan or very dark smooth deep ocean
          const isBlueTealWater =
            stdDev < 15 &&
            ((h >= 165 && h <= 258 && s >= 0.13 && v < 0.72) ||
              (avgB > avgR + 9 && avgB >= avgG - 5 && v < 0.66));
          const isDeepDarkWater = stdDev < 9 && v < 0.21 && avgB >= avgR - 3;

          // 2. Green / olive-autumn vegetation hue band
          const isGreenHue =
            h >= 45 &&
            h <= 168 &&
            s >= 0.14 &&
            v >= 0.1 &&
            v <= 0.72 &&
            avgG >= avgB + 4;

          // 3. Paved: low saturation grey/concrete/asphalt/runway (not green)
          const isPaved =
            !isGreenHue &&
            s < 0.17 &&
            v >= 0.24 &&
            v <= 0.9 &&
            stdDev < 22;

          if (isBlueTealWater || isDeepDarkWater) {
            cellType = 'water';
            waterCount++;
          } else if (isPaved) {
            cellType = 'paved';
          } else if (forestPolygons.some((f) => pointInPolygon(wx, wz, f.polygon))) {
            // Explicit OSM forest polygon (excluding water & paved)
            cellType = 'forest';
            forestCount++;
          } else if (isGreenHue) {
            // Strict forest vs grass separation:
            // Forest requires high canopy texture variance (grain/micro-shadows) or dark conifers.
            // Smooth or bright green fields/lawns/airfield grass are classified as 'grass' (no trees).
            const isForest =
              (stdDev >= 12.5 && v <= 0.52) || (v <= 0.34 && stdDev >= 9);
            if (isForest) {
              cellType = 'forest';
              forestCount++;
            } else {
              cellType = 'grass';
            }
          } else {
            // Barren: sand, desert, dry soil, rock
            cellType = 'barren';
          }

          cells[cellIdx] = cellType;
        }
      }
    } catch {
      // Cross-origin tainted canvas fallback: check OSM waterPolygons & forestPolygons only
      for (let gz = 0; gz < gridSize; gz++) {
        for (let gx = 0; gx < gridSize; gx++) {
          const cellIdx = gz * gridSize + gx;
          const wx = ((gx + 0.5) / gridSize - 0.5) * spanMeters;
          const wz = ((gz + 0.5) / gridSize - 0.5) * spanMeters;
          if (waterPolygons.some((w) => pointInPolygon(wx, wz, w.polygon))) {
            cells[cellIdx] = 'water';
            waterCount++;
          } else if (forestPolygons.some((f) => pointInPolygon(wx, wz, f.polygon))) {
            cells[cellIdx] = 'forest';
            forestCount++;
          }
        }
      }
    }
  }

  // Majority vote in central 3x3 cells around (0, 0)
  const mid = Math.floor(gridSize / 2);
  const centerCounts: Record<TerrainCellType, number> = {
    water: 0,
    forest: 0,
    grass: 0,
    paved: 0,
    barren: 0,
  };
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const idx = (mid + dz) * gridSize + (mid + dx);
      if (idx >= 0 && idx < cells.length) {
        centerCounts[cells[idx]]++;
      }
    }
  }
  const centerType = (Object.entries(centerCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ||
    'barren') as TerrainCellType;

  const forestRatio = forestCount / total;
  return {
    gridSize,
    spanMeters,
    cells,
    cellColors,
    centerType,
    waterRatio: waterCount / total,
    forestRatio,
    vegetationRatio: forestRatio,
    getCellAt: (x: number, z: number) => {
      const gx = Math.floor((x / spanMeters + 0.5) * gridSize);
      const gz = Math.floor((z / spanMeters + 0.5) * gridSize);
      if (gx < 0 || gx >= gridSize || gz < 0 || gz >= gridSize) return 'barren';
      return cells[gz * gridSize + gx];
    },
    getColorAt: (x: number, z: number) => {
      const gx = Math.max(
        0,
        Math.min(gridSize - 1, Math.floor((x / spanMeters + 0.5) * gridSize))
      );
      const gz = Math.max(
        0,
        Math.min(gridSize - 1, Math.floor((z / spanMeters + 0.5) * gridSize))
      );
      return cellColors[gz * gridSize + gx];
    },
  };
}
