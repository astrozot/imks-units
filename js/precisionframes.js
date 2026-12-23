// IAU 2006 frame bias/precession and IAU 2000A nutation with the IAU 2006
// adjustments (ERFA nut06a); the Earth's rotation from the CIO.
// Far from J2000 the IAU 2006 polynomials diverge (tens of arcseconds by
// −4000, degrees by −10000): there the bias-precession follows the
// long-term model of Vondrák, Capitaine and Wallace (2011, A&A 534, A22;
// erratum 2012, A&A 541, C1), valid for ±200 millennia, joined to IAU 2006
// between 1000–1500 and 2500–3000, where the two differ by less than
// 0.06″. Formulae/series adapted from ERFA (ltpecl, ltpequ, ltp, ltpb,
// pfw06, fw2m, nut00a, nut06a, s06, eors); see
// data/precision/ERFA-LICENSE.txt.
import { NUTATION_LUNISOLAR, NUTATION_PLANETARY } from './precision-nutation.js';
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

// The arguments of the planetary terms (ERFA nut00a): l, F, D and Ω of
// MHB2000, the longitudes of Mercury to Neptune (IERS 2003; Neptune of
// MHB2000), all linear in T, then the general precession in longitude
const PLANET_ARGUMENTS = [[2.35555598,8328.6914269554],[1.627905234,8433.466158131],[5.198466741,7771.3771468121],[2.18243920,-33.757045],[4.402608842,2608.7903141574],[3.176146697,1021.3285546211],[1.753470314,628.3075849991],[6.203480913,334.0612426700],[.599546497,52.9690962641],[.874016757,21.3299104960],[5.481293872,7.4781598567],[5.321159000,3.8127774000]];
// A series of terms [multipliers…, coefficients…]: each term's nonzero
// multipliers as indices into a table of the cosines and sines of the
// multiples of the arguments (and their rates), so that a term is a
// product of a few of them rather than a sine and a cosine of its own
function compile(table, width, count) {
  const max = Array(count).fill(0), base = [], index = [], start = [0], coefficients = [];
  for (let i = 0; i < table.length; i += width) for (let j = 0; j < count; j++) max[j] = Math.max(max[j], Math.abs(table[i + j]));
  let size = 0;
  for (const m of max) { base.push(size + m); size += 2 * m + 1; }
  for (let i = 0; i < table.length; i += width) {
    for (let j = 0; j < count; j++) if (table[i + j]) index.push(base[j] + table[i + j]);
    start.push(index.length);
    coefficients.push(...table.slice(i + count, i + width));
  }
  return { max, base, index: Int32Array.from(index), start: Int32Array.from(start), coefficients: Float64Array.from(coefficients), cos: new Float64Array(size), sin: new Float64Array(size), rate: new Float64Array(size), terms: start.length - 1 };
}
const LUNISOLAR = compile(NUTATION_LUNISOLAR, 11, 5), PLANETARY = compile(NUTATION_PLANETARY, 17, 13);
// The terms' cosines, sines and rates (radians a day) at the arguments
// and their rates; the multiples by complex products
const termCos = new Float64Array(Math.max(LUNISOLAR.terms, PLANETARY.terms)), termSin = new Float64Array(termCos.length), termRate = new Float64Array(termCos.length);
function evaluate(s, args, rates) {
  const { cos, sin, rate, index, start } = s;
  for (let j = 0; j < args.length; j++) {
    const b = s.base[j], c = Math.cos(args[j]), n = Math.sin(args[j]);
    cos[b] = 1; sin[b] = 0; rate[b] = 0;
    for (let k = 1; k <= s.max[j]; k++) {
      rate[b + k] = k * rates[j]; rate[b - k] = -k * rates[j];
      const x = cos[b + k - 1], y = sin[b + k - 1];
      cos[b + k] = cos[b - k] = x * c - y * n;
      sin[b + k] = x * n + y * c; sin[b - k] = -sin[b + k];
    }
  }
  for (let i = 0; i < s.terms; i++) {
    let e = start[i], c = cos[index[e]], n = sin[index[e]], w = rate[index[e]];
    for (e++; e < start[i + 1]; e++) {
      const x = cos[index[e]], y = sin[index[e]], u = c * x - n * y;
      n = n * x + c * y; c = u; w += rate[index[e]];
    }
    termCos[i] = c; termSin[i] = n; termRate[i] = w;
  }
}
const planet = new Float64Array(13), planetRates = new Float64Array(13);
// IAU 2000A nutation with the IAU 2006 adjustments (ERFA nut06a) at T and
// the luni-solar arguments [l, l′, F, D, Ω] and their rates (radians,
// radians a day): Δψ and Δε (radians) and their derivatives to the fifth
// in days, [Δψ, Δψ′ … Δψ⁽⁵⁾, Δε, Δε′ … Δε⁽⁵⁾]. Far from J2000 the
// arguments are those given (held, see above), the rates of the series'
// coefficients in T are kept, and the planetary terms, bounded, lose their
// phase.
function nutationSeries(T, args, rates) {
  let p0 = 0, p1 = 0, p2 = 0, p3 = 0, p4 = 0, p5 = 0, e0 = 0, e1 = 0, e2 = 0, e3 = 0, e4 = 0, e5 = 0;
  // a term A sin θ + B cos θ: P, its value, and Q = θ′ (A cos θ − B sin θ),
  // its derivative; the higher ones are P and Q times −θ′², θ′⁴
  evaluate(LUNISOLAR, args, rates);
  for (let i = LUNISOLAR.terms - 1, a = LUNISOLAR.coefficients; i >= 0; i--) {
    const k = 6 * i, s = termSin[i], c = termCos[i], w = termRate[i], w2 = w * w, w4 = w2 * w2;
    let A = a[k] + a[k + 1] * T, B = a[k + 2], P = A * s + B * c, Q = w * (A * c - B * s);
    p0 += P; p1 += Q + a[k + 1] * s / 36525; p2 += w2 * P; p3 += w2 * Q; p4 += w4 * P; p5 += w4 * Q;
    A = a[k + 5]; B = a[k + 3] + a[k + 4] * T; P = A * s + B * c; Q = w * (A * c - B * s);
    e0 += P; e1 += Q + a[k + 4] * c / 36525; e2 += w2 * P; e3 += w2 * Q; e4 += w4 * P; e5 += w4 * Q;
  }
  for (let j = 0; j < 12; j++) { planet[j] = (PLANET_ARGUMENTS[j][0] + PLANET_ARGUMENTS[j][1] * T) % TAU; planetRates[j] = PLANET_ARGUMENTS[j][1] / 36525; }
  planet[12] = (.024381750 + .00000538691 * T) * T; planetRates[12] = (.024381750 + 2 * .00000538691 * T) / 36525;
  evaluate(PLANETARY, planet, planetRates);
  for (let i = PLANETARY.terms - 1, a = PLANETARY.coefficients; i >= 0; i--) {
    const k = 4 * i, s = termSin[i], c = termCos[i], w = termRate[i], w2 = w * w, w4 = w2 * w2;
    let P = a[k] * s + a[k + 1] * c, Q = w * (a[k] * c - a[k + 1] * s);
    p0 += P; p1 += Q; p2 += w2 * P; p3 += w2 * Q; p4 += w4 * P; p5 += w4 * Q;
    P = a[k + 2] * s + a[k + 3] * c; Q = w * (a[k + 2] * c - a[k + 3] * s);
    e0 += P; e1 += Q; e2 += w2 * P; e3 += w2 * Q; e4 += w4 * P; e5 += w4 * Q;
  }
  // IAU 2006 adjustments; their rates in T are the secular change of the
  // obliquity, held beyond ±20 centuries
  const j2 = -2.7774e-6 * Math.min(20, Math.max(-20, T)), fp = AS / 1e7 * (1 + 0.4697e-6 + j2), fe = AS / 1e7 * (1 + j2);
  return [p0 * fp, p1 * fp, -p2 * fp, -p3 * fp, p4 * fp, p5 * fp, e0 * fe, e1 * fe, -e2 * fe, -e3 * fe, e4 * fe, e5 * fe];
}
const fundamentalArguments = (T) => FULL_ARGUMENTS.map((c) => (fullArgument(T, c) % 1296000) * AS);
// their rates, radians a day
const fundamentalRates = (T) => FULL_ARGUMENTS.map(([, a1, a2, a3, a4]) => {
  const t = Math.min(40, Math.max(-40, T)), held = Math.abs(T) < 40 ? t * t * (3 * a3 + 4 * t * a4) : 0;
  return (a1 + 2 * a2 * T + held) * AS / 36525;
});

// IAU 2000A nutation with the IAU 2006 adjustments (ERFA nut06a): Δψ and
// Δε (radians) at T and the luni-solar arguments (radians), as above
export function nutation06(T, args) {
  const n = nutationSeries(T, Float64Array.from(args), new Float64Array(5));
  return [n[0], n[6]];
}

// The series every half day of TT (the last few hundred kept), with its
// derivatives; between, their Taylor expansion from the nearest: within
// 0.01 µas of the series (its shortest periods are 3.5 days), one
// evaluation of the series for a date alone and almost none for nearby
// ones, as in animations and searches
const STEP = .5 / 36525, nodes = new Map();
export function nutationAt(T) {
  const i = Math.round(T / STEP);
  let n = nodes.get(i);
  if (!n) {
    const Tn = i * STEP;
    n = nutationSeries(Tn, Float64Array.from(fundamentalArguments(Tn)), Float64Array.from(fundamentalRates(Tn)));
    if (nodes.size >= 256) nodes.delete(nodes.keys().next().value);
    nodes.set(i, n);
  }
  const d = (T - i * STEP) * 36525;
  const taylor = (k) => n[k] + d * (n[k + 1] + d / 2 * (n[k + 2] + d / 3 * (n[k + 3] + d / 4 * (n[k + 4] + d / 5 * n[k + 5]))));
  return [taylor(0), taylor(6)];
}

export function precisionFrame(ttJD) {
  const T = (ttJD - 2451545) / 36525;
  const mean = meanFrame(T);
  const arguments_ = fundamentalArguments(T);
  const [dpsi, deps] = nutationAt(T);
  const eps = mean.obliquity;
  // nutation after the mean frame: equal to the Fukushima–Williams form
  // R1(−ε−Δε) R3(−ψ−Δψ) R1(φ) R3(γ) when the long-term weight is zero
  const matrix = multiply(rotationX(-eps - deps), multiply(rotationZ(-dpsi), multiply(rotationX(eps), mean.matrix)));
  const apply = ([x, y, z]) => matrix.map((r) => r[0] * x + r[1] * y + r[2] * z);
  const inverse = ([x, y, z]) => [0, 1, 2].map((j) => matrix[0][j] * x + matrix[1][j] * y + matrix[2][j] * z);
  // Greenwich apparent sidereal time as the Earth rotation angle minus the
  // equation of the origins (ERFA gst06a): GMST + Δψ cos ε would leave out
  // the complementary terms of the equation of the equinoxes (2.6 mas),
  // and the polynomial GMST drifts over millennia
  const origins = equationOrigins(T, arguments_, matrix, mean.weight, mean.matrix);
  const sidereal = (ut1JD, lon = 0) => {
    const era = 2 * Math.PI * (ut1JD % 1 + .7790572732640 + .00273781191135448 * (ut1JD - 2451545));
    return (((era - origins) * 180 / Math.PI + lon) % 360 + 360) % 360;
  };
  return { T, dpsi, deps, eps, apply, inverse, sidereal, matrix, mean };
}
