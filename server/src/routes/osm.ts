import { Router } from 'express';
import { fetchSatelliteSnapshot } from '../services/intelImage.js';
import { reverseGeocode } from '../services/nominatim.js';
import { fetchOsmBuildings, fetchOsmSceneContext } from '../services/overpass.js';

export const osmRouter = Router();

osmRouter.get('/scene-context', async (req, res) => {
  const lat = Number.parseFloat(String(req.query.lat ?? ''));
  const lng = Number.parseFloat(String(req.query.lng ?? ''));
  const radius = Number.parseFloat(String(req.query.radius ?? '420'));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: 'Valid lat and lng query parameters are required' });
    return;
  }

  const context = await fetchOsmSceneContext(
    lat,
    lng,
    Number.isFinite(radius) ? radius : 420
  );
  res.json(context);
});

osmRouter.get('/buildings', async (req, res) => {
  const lat = Number.parseFloat(String(req.query.lat ?? ''));
  const lng = Number.parseFloat(String(req.query.lng ?? ''));
  const radius = Number.parseFloat(String(req.query.radius ?? '380'));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: 'Valid lat and lng query parameters are required' });
    return;
  }

  const result = await fetchOsmBuildings(
    lat,
    lng,
    Number.isFinite(radius) ? radius : 380
  );
  res.json(result);
});

osmRouter.get('/satellite-tile', async (req, res) => {
  const lat = Number.parseFloat(String(req.query.lat ?? ''));
  const lng = Number.parseFloat(String(req.query.lng ?? ''));
  const span = Number.parseFloat(String(req.query.span ?? '800'));
  const size = Number.parseInt(String(req.query.size ?? '768'), 10);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: 'Valid lat and lng query parameters are required' });
    return;
  }

  const clampedSpan = Math.max(200, Math.min(2000, Number.isFinite(span) ? span : 800));
  const clampedSize = Math.max(256, Math.min(1024, Number.isFinite(size) ? size : 768));
  const { buffer, contentType } = await fetchSatelliteSnapshot(
    lat,
    lng,
    clampedSpan,
    clampedSize
  );

  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'public, max-age=1800');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.send(buffer);
});

interface WikiGeoPhoto {
  title: string;
  url: string;
  distMeters: number;
}

/**
 * Fetches free ground-level reconnaissance data for Demo/Fallback Street View:
 * reverse-geocoded street/landmark info + nearby geotagged photos from Wikimedia Commons.
 */
osmRouter.get('/ground-recon', async (req, res) => {
  const lat = Number.parseFloat(String(req.query.lat ?? ''));
  const lng = Number.parseFloat(String(req.query.lng ?? ''));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: 'Valid lat and lng query parameters are required' });
    return;
  }

  const [geocoded, photos] = await Promise.all([
    reverseGeocode(lat, lng),
    fetchNearbyWikiPhotos(lat, lng),
  ]);

  res.json({ geocoded, photos });
});

async function fetchNearbyWikiPhotos(lat: number, lng: number): Promise<WikiGeoPhoto[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=geosearch` +
      `&ggscoord=${lat}|${lng}&ggsradius=2000&ggslimit=6&ggsnamespace=6` +
      `&prop=imageinfo|coordinates&iiprop=url&iiurlwidth=640&format=json`;

    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'geo-fpvsser-osint-simulator/1.0',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return [];

    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{ thumburl?: string; url?: string }>;
          }
        >;
      };
    };

    const pages = Object.values(data.query?.pages || {});
    const photos: WikiGeoPhoto[] = [];
    for (const p of pages) {
      const thumb = p.imageinfo?.[0]?.thumburl || p.imageinfo?.[0]?.url;
      if (!thumb || !/\.(jpg|jpeg|png|webp)/i.test(thumb)) continue;
      photos.push({
        title: (p.title || 'Фото местности').replace(/^File:/i, '').replace(/\.[^.]+$/, ''),
        url: thumb,
        distMeters: 0,
      });
      if (photos.length >= 4) break;
    }
    return photos;
  } catch {
    return [];
  }
}
