import { computeBoundingBox } from './geo.js';

interface CachedImage {
  buffer: Buffer;
  contentType: string;
  timestamp: number;
}

const imageCache = new Map<string, CachedImage>();
const CACHE_TTL_MS = 1000 * 60 * 30;

/**
 * Fetches a high-resolution Esri World Imagery satellite snapshot for a given
 * center coordinate and ground span (in meters). Proxied server-side so that
 * target coordinates are never exposed to the client.
 */
export async function fetchSatelliteSnapshot(
  centerLat: number,
  centerLng: number,
  spanMeters: number,
  sizePx = 768
): Promise<{ buffer: Buffer; contentType: string }> {
  const key = `${centerLat.toFixed(5)}_${centerLng.toFixed(5)}_${Math.round(spanMeters)}_${sizePx}`;
  const cached = imageCache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return { buffer: cached.buffer, contentType: cached.contentType };
  }

  const bbox = computeBoundingBox(centerLat, centerLng, spanMeters);
  const url =
    `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export` +
    `?bbox=${bbox.minLng},${bbox.minLat},${bbox.maxLng},${bbox.maxLat}` +
    `&bboxSR=4326&imageSR=4326&size=${sizePx},${sizePx}&format=png&f=image`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'geo-fpvsser-osint-simulator/1.0',
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`Esri imagery HTTP ${res.status}`);
    }

    const contentType = res.headers.get('content-type') || 'image/png';
    if (!contentType.startsWith('image/')) {
      throw new Error(`Unexpected content-type: ${contentType}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (imageCache.size > 80) {
      const oldestKey = imageCache.keys().next().value;
      if (oldestKey) imageCache.delete(oldestKey);
    }
    imageCache.set(key, { buffer, contentType, timestamp: Date.now() });
    return { buffer, contentType };
  } catch (err) {
    console.warn('[intelImage] Falling back to procedural satellite SVG:', (err as Error).message);
    const svg = generateFallbackSatelliteSvg(centerLat, centerLng, sizePx);
    return {
      buffer: Buffer.from(svg, 'utf-8'),
      contentType: 'image/svg+xml',
    };
  }
}

function generateFallbackSatelliteSvg(lat: number, lng: number, size: number): string {
  const seed = Math.abs(Math.sin(lat * 12.9898 + lng * 78.233) * 43758.5453);
  const hue = Math.floor((seed % 1) * 40) + 85;
  const rects: string[] = [];
  for (let i = 0; i < 18; i++) {
    const s = Math.abs(Math.sin(seed + i * 3.17) * 10000) % 1;
    const s2 = Math.abs(Math.cos(seed + i * 5.41) * 10000) % 1;
    const x = Math.floor(s * (size - 160)) + 40;
    const y = Math.floor(s2 * (size - 160)) + 40;
    const w = 30 + Math.floor(((s * 7) % 1) * 90);
    const h = 18 + Math.floor(((s2 * 5) % 1) * 60);
    rects.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#3b453d" stroke="#566659" stroke-width="2" opacity="0.88" />`
    );
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <radialGradient id="bg" cx="50%" cy="50%" r="70%">
      <stop offset="0%" stop-color="hsl(${hue}, 18%, 22%)" />
      <stop offset="100%" stop-color="hsl(${hue}, 15%, 12%)" />
    </radialGradient>
  </defs>
  <rect width="${size}" height="${size}" fill="url(#bg)" />
  <path d="M 0 ${size * 0.62} L ${size} ${size * 0.34}" stroke="#4a514c" stroke-width="28" opacity="0.7" />
  <path d="M ${size * 0.25} 0 L ${size * 0.72} ${size}" stroke="#3e4640" stroke-width="14" opacity="0.6" />
  ${rects.join('\n  ')}
  <text x="20" y="${size - 20}" fill="#94a3b8" font-family="monospace" font-size="14">SAR FALLBACK IMAGERY // OFFLINE MODE</text>
</svg>`;
}
