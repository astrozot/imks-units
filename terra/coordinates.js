// Plus Codes (Open Location Code, https://github.com/google/open-location-code):
// base-20 digit pairs, latitude first, in steps of 20°, 1°, 1/20°, 1/400° and
// 1/8000°; each digit after the tenth picks one of 5 rows × 4 columns.
const PLUS_DIGITS = '23456789CFGHJMPQRVWX';
const PLUS_CODE = /^([2-9CFGHJMPQRVWX]{4}|[2-9CFGHJMPQRVWX]{8})\+([2-9CFGHJMPQRVWX]{2,7})?(?:(?:\s*,\s*|\s+)(\S.*))?$/i;
// The centre of a code's cell in degrees from the south-west corner of the
// world, or of its 1° square when the first four digits are left out.
function plusCell(digits, short = false) {
  let lat = 0, lon = 0, height = short ? 1 / 20 : 20, width = height;
  const d = [...digits.toUpperCase()].map(c => PLUS_DIGITS.indexOf(c)), pairs = short ? 6 : 10;
  for (let i = 0; i < Math.min(d.length, pairs); i += 2) {
    if (i) { height /= 20; width /= 20; }
    lat += d[i] * height; lon += d[i + 1] * width;
  }
  for (const v of d.slice(pairs)) {
    height /= 5; width /= 4;
    lat += Math.floor(v / 4) * height; lon += v % 4 * width;
  }
  return [lat + height / 2, lon + width / 2];
}
const plusPoint = (lat, lon) => [+lat.toFixed(8), +lon.toFixed(8)];
function parsePlusCode(query) {
  const [, area, rest = ''] = query.match(PLUS_CODE) || [];
  if (area?.length !== 8) return null;
  const [lat, lon] = plusCell(area + rest);
  return lat < 180 && lon < 360 ? plusPoint(lat - 90, lon - 180) : null;
}
// A short code and its place, as Google Maps shows them ("F57R+MQ Milan,
// Italy"): the place, and near(lat, lon), the code's point closest to it.
export function parseShortPlusCode(text) {
  const [, area, rest = '', place] = String(text).trim().match(PLUS_CODE) || [];
  if (area?.length !== 4 || !place) return null;
  const [lat, lon] = plusCell(area + rest, true);
  return { place, near: (atLat, atLon) => {
    let north = Math.round(atLat - lat) + lat;
    if (north > 90) north--; else if (north < -90) north++;
    const east = Math.round(atLon - lon) + lon;
    return plusPoint(north, east >= 180 ? east - 360 : east < -180 ? east + 360 : east);
  } };
}

// Latitude first, as in Google Maps. Coordinate entry works without a geocoder.
export function parseCoordinates(text) {
  const query = String(text).trim(), plus = parsePlusCode(query);
  if (plus) return plus;
  const decimal = query.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:\s*,\s*|\s+)([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/);
  let lat, lon;
  if (decimal) { lat = Number(decimal[1]); lon = Number(decimal[2]); }
  else {
    // Accept straight quotes and the typographic prime symbols used for DMS.
    const dms = query.match(/^(\d{1,2})\s*°\s*(\d{1,2})\s*['′’]\s*(\d{1,2}(?:\.\d+)?)\s*["″”]\s*([NS])\s*,?\s*(\d{1,3})\s*°\s*(\d{1,2})\s*['′’]\s*(\d{1,2}(?:\.\d+)?)\s*["″”]\s*([EW])$/i);
    if (!dms) return null;
    const [, a, m, s, ns, b, n, t, ew] = dms;
    if (+m >= 60 || +s >= 60 || +n >= 60 || +t >= 60) return null;
    lat = (+a + +m / 60 + +s / 3600) * (/s/i.test(ns) ? -1 : 1);
    lon = (+b + +n / 60 + +t / 3600) * (/w/i.test(ew) ? -1 : 1);
  }
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

export function formatCoordinates([lat, lon]) {
  const angle = (value, positive, negative) => {
    // Round before splitting so 59.95 seconds carries into minutes/degrees.
    const ticks = Math.round(Math.abs(value) * 36000);
    const degrees = Math.floor(ticks / 36000), minutes = Math.floor(ticks % 36000 / 600);
    const seconds = (ticks % 600 / 10).toFixed(1).padStart(4, '0');
    return `${degrees}°${String(minutes).padStart(2, '0')}'${seconds}"${value < 0 ? negative : positive}`;
  };
  return `${angle(lat, 'N', 'S')} ${angle(lon, 'E', 'W')}`;
}
