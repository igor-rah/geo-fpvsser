import { GeocodedLocation } from '../types.js';

const geocodeCache = new Map<string, GeocodedLocation>();

interface NominatimResponse {
  display_name?: string;
  class?: string;
  type?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    hamlet?: string;
    suburb?: string;
    neighbourhood?: string;
    city_district?: string;
    county?: string;
    state?: string;
    road?: string;
    pedestrian?: string;
    country?: string;
    amenity?: string;
    building?: string;
    shop?: string;
    residential?: string;
    industrial?: string;
    military?: string;
  };
}

const URBAN_CLASSES = new Set(['building', 'shop', 'amenity', 'office', 'tourism', 'leisure']);
const URBAN_TYPES = new Set([
  'residential',
  'apartments',
  'house',
  'commercial',
  'retail',
  'supermarket',
  'school',
  'hospital',
  'university',
  'mall',
  'suburb',
  'neighbourhood',
  'city',
  'town',
  'village',
]);

export async function reverseGeocode(lat: number, lng: number): Promise<GeocodedLocation> {
  const key = `${lat.toFixed(4)}_${lng.toFixed(4)}`;
  const cached = geocodeCache.get(key);
  if (cached) return cached;

  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16&addressdetails=1&accept-language=ru`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'geo-fpvsser-osint-simulator/1.0 (contact@geo-fpvsser.local)',
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`Nominatim HTTP ${res.status}`);
    }

    const data = (await res.json()) as NominatimResponse;
    const addr = data.address ?? {};

    const city =
      addr.city ||
      addr.town ||
      addr.village ||
      addr.hamlet ||
      addr.county ||
      addr.state ||
      'пригородный сектор';

    const district =
      addr.suburb ||
      addr.city_district ||
      addr.neighbourhood ||
      addr.county ||
      addr.state ||
      'окрестности';

    const road = addr.road || addr.pedestrian || '';
    const country = addr.country || 'Неустановленный регион';

    const rawClass = (data.class || '').toLowerCase();
    const rawType = (data.type || '').toLowerCase();

    let objectType = 'открытая местность';
    let isCivilianUrban = false;

    if (addr.military || rawClass === 'military' || rawType === 'military') {
      objectType = 'закрытый объект';
      isCivilianUrban = false;
    } else if (addr.shop || rawClass === 'shop' || rawType === 'retail' || rawType === 'mall') {
      objectType = 'торговый объект';
      isCivilianUrban = true;
    } else if (addr.amenity || rawClass === 'amenity') {
      objectType = 'объект городской инфраструктуры';
      isCivilianUrban = true;
    } else if (
      URBAN_CLASSES.has(rawClass) ||
      URBAN_TYPES.has(rawType) ||
      Boolean(addr.building) ||
      Boolean(addr.residential)
    ) {
      objectType = 'жилая застройка';
      isCivilianUrban = true;
    } else if (addr.industrial || rawType === 'industrial') {
      objectType = 'промзона';
      isCivilianUrban = true;
    } else if (road) {
      objectType = 'автодорога';
      isCivilianUrban = Boolean(addr.city || addr.town || addr.suburb);
    } else if (
      rawClass === 'waterway' ||
      rawType === 'water' ||
      rawType === 'sea' ||
      rawType === 'ocean' ||
      rawType === 'bay' ||
      rawType === 'strait' ||
      rawType === 'reservoir' ||
      rawType === 'riverbank' ||
      rawType === 'river' ||
      rawType === 'lake' ||
      rawType === 'canal' ||
      rawType === 'harbour' ||
      rawType === 'coastline'
    ) {
      objectType = 'акватория';
      isCivilianUrban = false;
    } else if (rawClass === 'natural' || rawClass === 'landuse') {
      objectType = 'поле / лесополоса';
      isCivilianUrban = false;
    }

    const result: GeocodedLocation = {
      displayName: data.display_name || `${city}, ${country}`,
      city,
      district,
      road,
      country,
      objectType,
      isCivilianUrban,
    };

    if (geocodeCache.size > 200) {
      const firstKey = geocodeCache.keys().next().value;
      if (firstKey) geocodeCache.delete(firstKey);
    }
    geocodeCache.set(key, result);
    return result;
  } catch (err) {
    console.warn('[nominatim] Fallback geocoding used:', (err as Error).message);
    return {
      displayName: `Сектор ${lat.toFixed(2)}°N, ${lng.toFixed(2)}°E`,
      city: 'ближайший населённый пункт',
      district: 'приграничный район',
      road: '',
      country: 'Указанный квадрат',
      objectType: 'открытая местность',
      isCivilianUrban: false,
    };
  }
}
