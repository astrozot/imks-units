// IAU 2006 frame bias/precession and 77-term nutation: IAU 2000B within
// DE440's interval, full IERS arguments and CIO rotation outside it. The
// shared sky frame explicitly selects full arguments and CIO at all dates.
// Far from J2000 the IAU 2006 polynomials diverge (tens of arcseconds by
// −4000, degrees by −10000): there the bias-precession follows the
// long-term model of Vondrák, Capitaine and Wallace (2011, A&A 534, A22;
// erratum 2012, A&A 541, C1), valid for ±200 millennia, joined to IAU 2006
// between 1000–1500 and 2500–3000, where the two differ by less than
// 0.06″. Formulae/series adapted from ERFA (ltpecl, ltpequ, ltp, ltpb,
// pfw06, fw2m, nut00b, s06, eors); see data/precision/ERFA-LICENSE.txt.
import { NUTATION_2000B as TERMS } from './precision-nutation.js';
import { equationOrigins } from './precision-cio.js';
const AS = Math.PI / (180 * 3600), TAU = 2 * Math.PI;
export const rotateX = (a, [x, y, z]) => [x, Math.cos(a) * y + Math.sin(a) * z, -Math.sin(a) * y + Math.cos(a) * z];
export const rotateZ = (a, [x, y, z]) => [Math.cos(a) * x + Math.sin(a) * y, -Math.sin(a) * x + Math.cos(a) * y, z];
const poly = (t, c) => c.reduceRight((sum, a) => sum * t + a, 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const multiply = (A, B) => A.map((row) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
const rotationX = (a) => [[1, 0, 0], [0, Math.cos(a), Math.sin(a)], [0, -Math.sin(a), Math.cos(a)]];
const rotationZ = (a) => [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0], [0, 0, 1]];

// Long-term precession (Vondrák et al. 2011): polynomial and periodic
// terms [period (centuries), cos and sin coefficients (″)] for the ecliptic
// pole P_A, Q_A and the equator pole X, Y, both in the J2000 mean equator.
const ECLIPTIC_POLY = [[5851.607687, -0.1189000, -0.00028913, 0.000000101], [-1600.886300, 1.1689818, -0.00000020, -0.000000437]];
const ECLIPTIC_PERIODIC = [
  [708.15, -5486.751211, -684.661560, 667.666730, -5523.863691], [2309.00, -17.127623, 2446.283880, -2354.886252, -549.747450],
  [1620.00, -617.517403, 399.671049, -428.152441, -310.998056], [492.20, 413.442940, -356.652376, 376.202861, 421.535876],
  [1183.00, 78.614193, -186.387003, 184.778874, -36.776172], [622.00, -180.732815, -316.800070, 335.321713, -145.278396],
  [882.00, -87.676083, 198.296701, -185.138669, -34.744450], [547.00, 46.140315, 101.135679, -120.972830, 22.885731],
];
const EQUATOR_POLY = [[5453.282155, 0.4252841, -0.00037173, -0.000000152], [-73750.930350, -0.7675452, -0.00018725, 0.000000231]];
const EQUATOR_PERIODIC = [
  [256.75, -819.940624, 75004.344875, 81491.287984, 1558.515853], [708.15, -8444.676815, 624.033993, 787.163481, 7774.939698],
  [274.20, 2600.009459, 1251.136893, 1251.296102, -2219.534038], [241.45, 2755.175630, -1102.212834, -1257.950837, -2523.969396],
  [2309.00, -167.659835, -2660.664980, -2966.799730, 247.850422], [492.20, 871.855056, 699.291817, 639.744522, -846.485643],
  [396.10, 44.769698, 153.167220, 131.600209, -1393.124055], [288.90, -512.313065, -950.865637, -445.040117, 368.526116],
  [231.10, -819.415595, 499.754645, 584.522874, 749.045012], [1610.00, -538.071099, -145.188210, -89.756563, 444.704518],
  [620.00, -189.793622, 558.116553, 524.429630, 235.934465], [157.87, -402.922932, -23.923029, -13.549067, 374.049623],
  [220.30, 179.516345, -165.405086, -210.157124, -171.330180], [1200.00, -9.814756, 9.344131, -44.919798, -22.899655],
];
const series = (T, polynomial, periodic) => {
  let a = 0, b = 0;
  for (const [period, ca, cb, sa, sb] of periodic) {
    const w = TAU * T / period, c = Math.cos(w), s = Math.sin(w);
    a += c * ca + s * sa; b += c * cb + s * sb;
  }
  return [(a + poly(T, polynomial[0])) * AS, (b + poly(T, polynomial[1])) * AS];
};
// The ecliptic and equator poles of the date, J2000 mean equator, T in TT
// centuries from J2000
export function eclipticPole(T) {
  const [p, q] = series(T, ECLIPTIC_POLY, ECLIPTIC_PERIODIC), e0 = 84381.406 * AS;
  const w = Math.sqrt(Math.max(0, 1 - p * p - q * q));
  return [p, -q * Math.cos(e0) - w * Math.sin(e0), -q * Math.sin(e0) + w * Math.cos(e0)];
}
export function equatorPole(T) {
  const [x, y] = series(T, EQUATOR_POLY, EQUATOR_PERIODIC);
  return [x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))];
}
// GCRS to the mean equator and equinox of the date (bias included), rows,
// and the mean obliquity (radians)
export function longTermPrecession(T) {
  const pole = equatorPole(T), ecliptic = eclipticPole(T), equinox = normalize(cross(pole, ecliptic)), middle = cross(pole, equinox);
  const dx = -0.016617 * AS, de = -0.0068192 * AS, dr = -0.0146 * AS;
  const matrix = [equinox, middle, pole].map(([a, b, c]) => [a - b * dr + c * dx, a * dr + b + c * de, -a * dx - b * de + c]);
  return { matrix, obliquity: Math.acos(pole[0] * ecliptic[0] + pole[1] * ecliptic[1] + pole[2] * ecliptic[2]) };
}

// The weight of the long-term model: 0 for 1500–2500, 1 before 1000 and
// after 3000, smooth between
export function longTermWeight(T) {
  const x = Math.min(1, Math.max(0, (Math.abs(T) - 5) / 5));
  return x * x * (3 - 2 * x);
}

// The mean frame of the date: GCRS to the mean equator and equinox (rows),
// the mean obliquity (radians), the IAU 2006 Fukushima–Williams angles
// and the weight of the long-term model
export function meanFrame(T) {
  const gamma = poly(T, [-.052928,10.556378,.4932044,-.00031238,-.000002788,.000000026]) * AS;
  const phi = poly(T, [84381.412819,-46.811016,.0511268,.00053289,-.00000044,-.0000000176]) * AS;
  const psi = poly(T, [-.041775,5038.481484,1.5584175,-.00018522,-.000026452,-.0000000148]) * AS;
  const eps = poly(T, [84381.406,-46.836769,-.0001831,.0020034,-.000000576,-.0000000434]) * AS;
  const weight = longTermWeight(T);
  // R1(−ε) R3(−ψ) R1(φ) R3(γ) (ERFA fw2m), with rotationX(a) = R1(a)
  let matrix = multiply(rotationX(-eps), multiply(rotationZ(-psi), multiply(rotationX(phi), rotationZ(gamma))));
  let obliquity = eps;
  if (weight > 0) {
    // the two differ by less than 0.06″ where they are blended: the
    // interpolated matrix stays orthogonal to 1e-13
    const long = longTermPrecession(T);
    matrix = matrix.map((row, i) => row.map((x, j) => x + weight * (long.matrix[i][j] - x)));
    obliquity += weight * (long.obliquity - eps);
  }
  return { matrix, obliquity, gamma, phi, psi, eps, weight };
}

// The complete IERS 2003 fundamental arguments (ERFA fa[l,lp,f,d,om]03).
// Their cubic and quartic terms are fitted near the present and diverge
// far from it: they are held at their values of −2000 and 6000 beyond.
const FULL_ARGUMENTS = [[485868.249036,1717915923.2178,31.8792,.051635,-.00024470],[1287104.793048,129596581.0481,-.5532,.000136,-.00001149],[335779.526232,1739527262.8478,-12.7512,-.001037,.00000417],[1072260.703692,1602961601.2090,-6.3706,.006593,-.00003169],[450160.398036,-6962890.5431,7.4722,.007702,-.00005939]];
const fullArgument = (T, [a0, a1, a2, a3, a4]) => {
  const t = Math.min(40, Math.max(-40, T));
  return a0 + T * (a1 + T * a2) + t ** 3 * (a3 + t * a4);
};

export function precisionFrame(ttJD, full = ttJD < 2287184.5 || ttJD > 2688976.5) {
  const T = (ttJD - 2451545) / 36525;
  const mean = meanFrame(T);
  // Joining the long-term model needs the CIO-based Earth rotation
  if (mean.weight > 0) full = true;
  // IAU 2000B linearises its fundamental arguments for modern dates.
  // That drifts by tenths of an arcsecond in historical apparent places.
  // Outside DE440's interval retain the same bounded 77-term series but
  // evaluate the complete IERS 2003 arguments.
  const arguments_ = (full ? FULL_ARGUMENTS.map((c) => fullArgument(T, c)) :
    [[485868.249036,1717915923.2178],[1287104.79305,129596581.0481],[335779.526232,1739527262.8478],[1072260.70369,1602961601.2090],[450160.398036,-6962890.5431]].map((c) => poly(T, c)))
    .map((x) => (x % 1296000) * AS);
  let dp = 0, de = 0;
  for (let i = TERMS.length - 11; i >= 0; i -= 11) {
    let a = 0;
    for (let j = 0; j < 5; j++) a += TERMS[i + j] * arguments_[j];
    dp += (TERMS[i + 5] + TERMS[i + 6] * T) * Math.sin(a) + TERMS[i + 7] * Math.cos(a);
    de += (TERMS[i + 8] + TERMS[i + 9] * T) * Math.cos(a) + TERMS[i + 10] * Math.sin(a);
  }
  // IAU 2006 adjustments of the IAU 2000 nutation; their rates in T are
  // the secular change of the obliquity, held beyond ±20 centuries
  const j2 = -2.7774e-6 * Math.min(20, Math.max(-20, T));
  const dpsi = (dp / 1e7 - 0.000135) * AS * (1 + 0.4697e-6 + j2), deps = (de / 1e7 + 0.000388) * AS * (1 + j2);
  const eps = mean.obliquity;
  // nutation after the mean frame: equal to the Fukushima–Williams form
  // R1(−ε−Δε) R3(−ψ−Δψ) R1(φ) R3(γ) when the long-term weight is zero
  const matrix = multiply(rotationX(-eps - deps), multiply(rotationZ(-dpsi), multiply(rotationX(eps), mean.matrix)));
  const apply = ([x, y, z]) => matrix.map((r) => r[0] * x + r[1] * y + r[2] * z);
  const inverse = ([x, y, z]) => [0, 1, 2].map((j) => matrix[0][j] * x + matrix[1][j] * y + matrix[2][j] * z);
  let origins = null;
  if (full) origins = equationOrigins(T, arguments_, matrix, mean.weight, mean.matrix);
  const sidereal = (ut1JD, lon = 0) => {
    if (origins !== null) {
      // The polynomial GMST + dpsi*cos(eps) approximation accumulates a
      // significant rotation error over millennia. Use ERA minus the
      // equation of the origins for the historical path.
      const era = 2 * Math.PI * (ut1JD % 1 + .7790572732640 + .00273781191135448 * (ut1JD - 2451545));
      return (((era - origins) * 180 / Math.PI + lon) % 360 + 360) % 360;
    }
    const era = 2 * Math.PI * (0.7790572732640 + 1.00273781191135448 * (ut1JD - 2451545));
    const gmst = era + poly(T, [.014506,4612.156534,1.3915817,-.00000044,-.000029956,-.0000000368]) * AS;
    return ((gmst + dpsi * Math.cos(eps) + lon * Math.PI / 180) * 180 / Math.PI % 360 + 360) % 360;
  };
  return { T, dpsi, deps, eps, apply, inverse, sidereal, matrix, mean };
}
