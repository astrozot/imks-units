// Apparent solar position (NOAA / Meeus low-precision formulae, ~0.01°),
// enough to light a landscape. Azimuth from north through east, degrees.
const RAD = Math.PI / 180;
export function sunPosition(date, lat, lon) {
  const jd = date.getTime() / 86400000 + 2440587.5, T = (jd - 2451545) / 36525;
  const L0 = (280.46646 + T * (36000.76983 + T * .0003032)) % 360, M = 357.52911 + T * (35999.05029 - .0001537 * T);
  const e = .016708634 - T * (.000042037 + .0000001267 * T);
  const C = Math.sin(M * RAD) * (1.914602 - T * (.004817 + .000014 * T)) + Math.sin(2 * M * RAD) * (.019993 - .000101 * T) + Math.sin(3 * M * RAD) * .000289;
  const omega = 125.04 - 1934.136 * T, lambda = L0 + C - .00569 - .00478 * Math.sin(omega * RAD);
  const epsilon = 23 + (26 + (21.448 - T * (46.815 + T * (.00059 - T * .001813))) / 60) / 60 + .00256 * Math.cos(omega * RAD);
  const dec = Math.asin(Math.sin(epsilon * RAD) * Math.sin(lambda * RAD));
  const ra = Math.atan2(Math.cos(epsilon * RAD) * Math.sin(lambda * RAD), Math.cos(lambda * RAD));
  const gmst = (280.46061837 + 360.98564736629 * (jd - 2451545) + T * T * .000387933) % 360;
  const H = (gmst + lon) * RAD - ra, phi = lat * RAD;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(H));
  // Standard refraction near the horizon (Sæmundsson), so sunsets look right.
  const h = alt / RAD, refraction = h > -1 ? 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * RAD) / 60 : 0;
  return { az: (az / RAD + 360) % 360, alt: h + refraction };
}
// The time today (local clock) at which the Sun is highest, to the minute.
export function solarNoon(date, lat, lon) {
  const day = new Date(date); day.setHours(12, 0, 0, 0);
  let best = day, high = -90;
  for (let minutes = -6 * 60; minutes <= 6 * 60; minutes += 10) {
    const t = new Date(day.getTime() + minutes * 60000 - (lon / 15 - -day.getTimezoneOffset() / 60) * 3600000), { alt } = sunPosition(t, lat, lon);
    if (alt > high) { high = alt; best = t; }
  }
  return best;
}
