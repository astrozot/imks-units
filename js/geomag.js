// Magnetic declination (variation) from the World Magnetic Model 2025
// (NOAA NCEI and the British Geological Survey; public domain), valid
// 2025.0–2030.0; later dates extrapolate its secular variation and slowly
// lose accuracy. Typical error of the model: under 0.5° away from the poles
// and from local magnetic anomalies. Pure functions (no DOM).
//
// Declination: the angle from true north to magnetic north, positive east.
// A compass reading plus the declination is a true bearing; a true bearing
// minus it is the magnetic one.

export const WMM_EPOCH = 2025.0, WMM_VALID_UNTIL = 2030.0;
// n, m, g, h, ġ, ḣ (nT, nT/year), from WMM2025.COF.
const COF = [
  1,0,-29351.8,0.0,12.0,0.0,
  1,1,-1410.8,4545.4,9.7,-21.5,
  2,0,-2556.6,0.0,-11.6,0.0,
  2,1,2951.1,-3133.6,-5.2,-27.7,
  2,2,1649.3,-815.1,-8.0,-12.1,
  3,0,1361.0,0.0,-1.3,0.0,
  3,1,-2404.1,-56.6,-4.2,4.0,
  3,2,1243.8,237.5,0.4,-0.3,
  3,3,453.6,-549.5,-15.6,-4.1,
  4,0,895.0,0.0,-1.6,0.0,
  4,1,799.5,278.6,-2.4,-1.1,
  4,2,55.7,-133.9,-6.0,4.1,
  4,3,-281.1,212.0,5.6,1.6,
  4,4,12.1,-375.6,-7.0,-4.4,
  5,0,-233.2,0.0,0.6,0.0,
  5,1,368.9,45.4,1.4,-0.5,
  5,2,187.2,220.2,0.0,2.2,
  5,3,-138.7,-122.9,0.6,0.4,
  5,4,-142.0,43.0,2.2,1.7,
  5,5,20.9,106.1,0.9,1.9,
  6,0,64.4,0.0,-0.2,0.0,
  6,1,63.8,-18.4,-0.4,0.3,
  6,2,76.9,16.8,0.9,-1.6,
  6,3,-115.7,48.8,1.2,-0.4,
  6,4,-40.9,-59.8,-0.9,0.9,
  6,5,14.9,10.9,0.3,0.7,
  6,6,-60.7,72.7,0.9,0.9,
  7,0,79.5,0.0,-0.0,0.0,
  7,1,-77.0,-48.9,-0.1,0.6,
  7,2,-8.8,-14.4,-0.1,0.5,
  7,3,59.3,-1.0,0.5,-0.8,
  7,4,15.8,23.4,-0.1,0.0,
  7,5,2.5,-7.4,-0.8,-1.0,
  7,6,-11.1,-25.1,-0.8,0.6,
  7,7,14.2,-2.3,0.8,-0.2,
  8,0,23.2,0.0,-0.1,0.0,
  8,1,10.8,7.1,0.2,-0.2,
  8,2,-17.5,-12.6,0.0,0.5,
  8,3,2.0,11.4,0.5,-0.4,
  8,4,-21.7,-9.7,-0.1,0.4,
  8,5,16.9,12.7,0.3,-0.5,
  8,6,15.0,0.7,0.2,-0.6,
  8,7,-16.8,-5.2,-0.0,0.3,
  8,8,0.9,3.9,0.2,0.2,
  9,0,4.6,0.0,-0.0,0.0,
  9,1,7.8,-24.8,-0.1,-0.3,
  9,2,3.0,12.2,0.1,0.3,
  9,3,-0.2,8.3,0.3,-0.3,
  9,4,-2.5,-3.3,-0.3,0.3,
  9,5,-13.1,-5.2,0.0,0.2,
  9,6,2.4,7.2,0.3,-0.1,
  9,7,8.6,-0.6,-0.1,-0.2,
  9,8,-8.7,0.8,0.1,0.4,
  9,9,-12.9,10.0,-0.1,0.1,
  10,0,-1.3,0.0,0.1,0.0,
  10,1,-6.4,3.3,0.0,0.0,
  10,2,0.2,0.0,0.1,-0.0,
  10,3,2.0,2.4,0.1,-0.2,
  10,4,-1.0,5.3,-0.0,0.1,
  10,5,-0.6,-9.1,-0.3,-0.1,
  10,6,-0.9,0.4,0.0,0.1,
  10,7,1.5,-4.2,-0.1,0.0,
  10,8,0.9,-3.8,-0.1,-0.1,
  10,9,-2.7,0.9,-0.0,0.2,
  10,10,-3.9,-9.1,-0.0,-0.0,
  11,0,2.9,0.0,0.0,0.0,
  11,1,-1.5,0.0,-0.0,-0.0,
  11,2,-2.5,2.9,0.0,0.1,
  11,3,2.4,-0.6,0.0,-0.0,
  11,4,-0.6,0.2,0.0,0.1,
  11,5,-0.1,0.5,-0.1,-0.0,
  11,6,-0.6,-0.3,0.0,-0.0,
  11,7,-0.1,-1.2,-0.0,0.1,
  11,8,1.1,-1.7,-0.1,-0.0,
  11,9,-1.0,-2.9,-0.1,0.0,
  11,10,-0.2,-1.8,-0.1,0.0,
  11,11,2.6,-2.3,-0.1,0.0,
  12,0,-2.0,0.0,0.0,0.0,
  12,1,-0.2,-1.3,0.0,-0.0,
  12,2,0.3,0.7,-0.0,0.0,
  12,3,1.2,1.0,-0.0,-0.1,
  12,4,-1.3,-1.4,-0.0,0.1,
  12,5,0.6,-0.0,-0.0,-0.0,
  12,6,0.6,0.6,0.1,-0.0,
  12,7,0.5,-0.1,-0.0,-0.0,
  12,8,-0.1,0.8,0.0,0.0,
  12,9,-0.4,0.1,0.0,-0.0,
  12,10,-0.2,-1.0,-0.1,-0.0,
  12,11,-1.3,0.1,-0.0,0.0,
  12,12,-0.7,0.2,-0.1,-0.1
];
const MAX = 12, RAD = Math.PI / 180;
const A = 6378.137, B = 6356.7523142, RE = 6371.2;
const A2 = A * A, B2 = B * B, C2 = A2 - B2, A4 = A2 * A2, B4 = B2 * B2, C4 = A4 - B4;

// Schmidt-normalised coefficients and the Legendre recursion's constants,
// once (the structure of NOAA's reference C program).
const grid = () => Array.from({ length: MAX + 1 }, () => new Float64Array(MAX + 1));
const c = grid(), cd = grid(), k = grid(), snorm = grid(), fn = new Float64Array(MAX + 1), fm = new Float64Array(MAX + 1);
for (let i = 0; i < COF.length; i += 6) {
  const [n, m, g, h, gd, hd] = COF.slice(i, i + 6);
  c[m][n] = g; cd[m][n] = gd;
  if (m) { c[n][m - 1] = h; cd[n][m - 1] = hd; }
}
snorm[0][0] = 1;
for (let n = 1; n <= MAX; n++) {
  snorm[0][n] = snorm[0][n - 1] * (2 * n - 1) / n;
  let j = 2;
  for (let m = 0; m <= n; m++) {
    k[m][n] = ((n - 1) ** 2 - m * m) / ((2 * n - 1) * (2 * n - 3));
    if (m > 0) {
      snorm[m][n] = snorm[m - 1][n] * Math.sqrt((n - m + 1) * j / (n + m));
      j = 1;
      c[n][m - 1] *= snorm[m][n]; cd[n][m - 1] *= snorm[m][n];
    }
    c[m][n] *= snorm[m][n]; cd[m][n] *= snorm[m][n];
  }
  fn[n] = n + 1; fm[n] = n;
}
k[1][1] = 0;

// A date as a decimal year.
export const decimalYear = (date = new Date()) => {
  const y = date.getUTCFullYear(), start = Date.UTC(y, 0, 1), end = Date.UTC(y + 1, 0, 1);
  return y + (+date - start) / (end - start);
};

// The field at geodetic latitude and longitude (degrees), height above the
// ellipsoid (km) and a decimal year: north, east and down components (nT),
// declination and inclination (degrees).
export function magneticField(lat, lon, height = 0, year = decimalYear()) {
  const dt = year - WMM_EPOCH, rlat = lat * RAD, rlon = lon * RAD;
  const srlat = Math.sin(rlat), crlat = Math.cos(rlat), srlat2 = srlat * srlat, crlat2 = crlat * crlat;
  // Geodetic to spherical coordinates.
  const q = Math.sqrt(A2 - C2 * srlat2), q1 = height * q, q2 = ((q1 + A2) / (q1 + B2)) ** 2;
  const ct = srlat / Math.sqrt(q2 * crlat2 + srlat2), st = Math.sqrt(1 - ct * ct);
  const r = Math.sqrt(height * height + 2 * q1 + (A4 - C4 * srlat2) / (q * q));
  const d = Math.sqrt(A2 * crlat2 + B2 * srlat2), ca = (height + d) / r, sa = C2 * crlat * srlat / (r * d);
  const sp = new Float64Array(MAX + 1), cp = new Float64Array(MAX + 1);
  sp[1] = Math.sin(rlon); cp[0] = 1; cp[1] = Math.cos(rlon);
  for (let m = 2; m <= MAX; m++) { sp[m] = sp[1] * cp[m - 1] + cp[1] * sp[m - 1]; cp[m] = cp[1] * cp[m - 1] - sp[1] * sp[m - 1]; }
  const p = grid(), dp = grid(), pp = new Float64Array(MAX + 1);
  p[0][0] = 1; pp[0] = 1;
  const aor = RE / r;
  let ar = aor * aor, br = 0, bt = 0, bp = 0, bpp = 0;
  for (let n = 1; n <= MAX; n++) {
    ar *= aor;
    for (let m = 0; m <= n; m++) {
      if (n === m) { p[m][n] = st * p[m - 1][n - 1]; dp[m][n] = st * dp[m - 1][n - 1] + ct * p[m - 1][n - 1]; }
      else if (n === 1 && m === 0) { p[m][n] = ct * p[m][n - 1]; dp[m][n] = ct * dp[m][n - 1] - st * p[m][n - 1]; }
      else {
        const p2 = m > n - 2 ? 0 : p[m][n - 2], dp2 = m > n - 2 ? 0 : dp[m][n - 2];
        p[m][n] = ct * p[m][n - 1] - k[m][n] * p2;
        dp[m][n] = ct * dp[m][n - 1] - st * p[m][n - 1] - k[m][n] * dp2;
      }
      const g = c[m][n] + dt * cd[m][n], h = m ? c[n][m - 1] + dt * cd[n][m - 1] : 0;
      const par = ar * p[m][n];
      const t1 = g * cp[m] + h * sp[m], t2 = g * sp[m] - h * cp[m];
      bt -= ar * t1 * dp[m][n];
      bp += fm[m] * t2 * par;
      br += fn[n] * t1 * par;
      // At the geographic poles the east component needs its own sum.
      if (st === 0 && m === 1) {
        pp[n] = n === 1 ? pp[n - 1] : ct * pp[n - 1] - k[m][n] * pp[n - 2];
        bpp += fm[m] * t2 * ar * pp[n];
      }
    }
  }
  bp = st === 0 ? bpp : bp / st;
  // Spherical to geodetic components.
  const x = -bt * ca - br * sa, y = bp, z = bt * sa - br * ca;
  return { x, y, z, declination: Math.atan2(y, x) / RAD, inclination: Math.atan2(z, Math.hypot(x, y)) / RAD };
}

// Declination (degrees east of true north) at a place and time; height in
// metres (default sea level).
export const declination = (lat, lon, { height = 0, date = new Date() } = {}) =>
  magneticField(lat, lon, height / 1000, decimalYear(date)).declination;

// "3.8° E" (variation as charts give it).
export const formatVariation = d => `${Math.abs(d).toFixed(1)}° ${d < 0 ? 'W' : 'E'}`;
