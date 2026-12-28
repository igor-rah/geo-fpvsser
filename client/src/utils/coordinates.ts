export type CoordFormat = 'DD' | 'DMS' | 'MGRS';

function toDmsPart(val: number, posHem: string, negHem: string): string {
  const hem = val >= 0 ? posHem : negHem;
  const abs = Math.abs(val);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = Math.floor((minFloat - min) * 60);
  return `${String(deg).padStart(2, '0')}°${String(min).padStart(2, '0')}'${String(sec).padStart(2, '0')}"${hem}`;
}

export function formatDD(lat: number, lng: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}°${ns} ${Math.abs(lng).toFixed(5)}°${ew}`;
}

export function formatDMS(lat: number, lng: number): string {
  return `${toDmsPart(lat, 'N', 'S')} ${toDmsPart(lng, 'E', 'W')}`;
}

/**
 * Converts WGS84 lat/lng to standard MGRS (4-digit / 10m precision: e.g. "32U LV 9842 7711").
 * Valid for latitudes -80° to +84°.
 */
export function formatMGRS(lat: number, lng: number): string {
  if (lat < -80 || lat > 84) {
    return `UPS ${formatDD(lat, lng)}`;
  }

  // WGS84 ellipsoid constants
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const e2 = 2 * f - f * f;
  const ePrime2 = e2 / (1 - e2);
  const k0 = 0.9996;

  // UTM zone number (with Norway & Svalbard exceptions)
  let zone = Math.floor((lng + 180) / 6) + 1;
  if (lat >= 56 && lat < 64 && lng >= 3 && lng < 12) zone = 32;
  if (lat >= 72 && lat < 84) {
    if (lng >= 0 && lng < 9) zone = 31;
    else if (lng >= 9 && lng < 21) zone = 33;
    else if (lng >= 21 && lng < 33) zone = 35;
    else if (lng >= 33 && lng < 42) zone = 37;
  }

  // Latitude band letter (C..X, excluding I and O)
  const bands = 'CDEFGHJKLMNPQRSTUVWX';
  const bandIdx = Math.min(bands.length - 1, Math.max(0, Math.floor((lat + 80) / 8)));
  const band = bands[bandIdx];

  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const lngOriginRad = (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180;

  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const tanLat = Math.tan(latRad);

  const N = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  const T = tanLat * tanLat;
  const C = ePrime2 * cosLat * cosLat;
  const A = cosLat * (lngRad - lngOriginRad);

  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * latRad -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) * Math.sin(2 * latRad) +
      ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * latRad) -
      ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * latRad));

  const easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * Math.pow(A, 3)) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ePrime2) * Math.pow(A, 5)) / 120) +
    500000.0;

  let northing =
    k0 *
    (M +
      N *
        tanLat *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ePrime2) * Math.pow(A, 6)) / 720));

  if (lat < 0) {
    northing += 10000000.0;
  }

  // 100km grid square letters
  const setE = (zone - 1) % 3;
  const colLetters = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'][setE];
  const colIdx = Math.max(0, Math.min(7, Math.floor(easting / 100000) - 1));
  const colLetter = colLetters[colIdx] || 'A';

  const rowLetters = zone % 2 === 1 ? 'ABCDEFGHJKLMNPQRSTUV' : 'FGHJKLMNPQRSTUVABCDE';
  const rowIdx = Math.floor(northing / 100000) % 20;
  const rowLetter = rowLetters[rowIdx] || 'A';

  // 4-digit (10m) easting & northing within 100km square
  const e4 = String(Math.floor((easting % 100000) / 10)).padStart(4, '0');
  const n4 = String(Math.floor((northing % 100000) / 10)).padStart(4, '0');

  return `${String(zone).padStart(2, '0')}${band} ${colLetter}${rowLetter} ${e4} ${n4}`;
}

export function formatCoords(lat: number, lng: number, format: CoordFormat): string {
  if (format === 'DMS') return formatDMS(lat, lng);
  if (format === 'MGRS') return formatMGRS(lat, lng);
  return formatDD(lat, lng);
}
