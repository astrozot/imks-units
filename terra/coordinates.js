// Latitude first, as in Google Maps. Coordinate entry works without a geocoder.
export function parseCoordinates(text) {
  const query = String(text).trim();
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
