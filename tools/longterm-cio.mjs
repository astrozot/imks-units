// Writes js/precision-cio-longterm.js, the CIO locator s far from J2000:
//
//   node tools/longterm-cio.mjs
//
// The IAU 2006 series for s (ERFA s06) is a polynomial fitted near the
// present, consistent with the IAU 2006 precession; by −2000 it is off by
// 140″, and the sidereal time with it. Far from J2000 the app follows the
// long-term precession of Vondrák et al. (2011), so s is integrated here
// along its pole, from the kinematic definition of the CIO,
//   ds/dt = −(X dY/dt − Y dX/dt) / (1 + Z),
// starting from the IAU 2006 value at J2000 (94 µas), plus the secular
// part due to nutation (3808.65 µas a century, the linear term of s06,
// which the precession alone does not give). Nutation's periodic part is
// added at run time. The table holds s every STEP centuries over the
// years −14000 to 19000, for cubic interpolation.

import fs from "node:fs";
import { longTermPrecession } from "../js/precisionframes.js";

const AS = Math.PI / 180 / 3600, FROM = -160, TO = 170, STEP = 0.25, H = 0.005;
const pole = (T) => longTermPrecession(T).matrix[2];
const rate = (T) => {
  const d = 1e-4, a = pole(T - d), b = pole(T + d), [x, y, z] = pole(T);
  return -(x * (b[1] - a[1]) - y * (b[0] - a[0])) / (2 * d) / (1 + z);
};
// Simpson's rule on steps of H centuries, from J2000 outwards
function integrate(direction) {
  const out = new Map([[0, 0]]);
  let s = 0, T = 0;
  const end = direction > 0 ? TO : FROM;
  while (Math.abs(T) < Math.abs(end) - 1e-9) {
    const h = direction * H;
    s += h / 6 * (rate(T) + 4 * rate(T + h / 2) + rate(T + h));
    T = Math.round((T + h) / H) * H;
    const k = Math.round(T / STEP);
    if (Math.abs(T - k * STEP) < 1e-9) out.set(k, s);
  }
  return out;
}
const values = new Map([...integrate(-1), ...integrate(1)]);
const S0 = 94e-6, SECULAR = 3808.65e-6;
const table = [];
for (let k = Math.round(FROM / STEP); k <= Math.round(TO / STEP); k++) table.push(values.get(k) / AS + S0 + SECULAR * k * STEP);

// check the cubic interpolation half-way, against a direct integration
const interpolate = (T) => {
  const x = (T - FROM) / STEP, i = Math.min(table.length - 3, Math.max(1, Math.floor(x))), u = x - i;
  const [a, b, c, d] = table.slice(i - 1, i + 3);
  return b + u * (c - a) / 2 + u * u * (a - 2.5 * b + 2 * c - d / 2) + u ** 3 * (1.5 * (b - c) + (d - a) / 2);
};
let worst = 0;
for (const T of [-155.125, -100.125, -40.125, -10.125, -0.125, 9.875, 50.125, 120.125, 165.125]) {
  let s = 0, t = 0;
  const n = Math.round(Math.abs(T) / (H / 4)), h = T / n;
  for (let i = 0; i < n; i++, t += h) s += h / 6 * (rate(t) + 4 * rate(t + h / 2) + rate(t + h));
  worst = Math.max(worst, Math.abs(interpolate(T) - (s / AS + S0 + SECULAR * T)));
}
console.log(`${table.length} values; interpolation within ${(worst * 1e6).toFixed(1)} µas`);

fs.writeFileSync(new URL("../js/precision-cio-longterm.js", import.meta.url), `// The CIO locator s (″) along the long-term precession of Vondrák et al.
// (2011), without nutation's periodic part, every ${STEP} centuries of TT
// from ${FROM} to ${TO} centuries from J2000. Written by tools/longterm-cio.mjs:
// cubic interpolation within ${Math.max(1, Math.ceil(worst * 1e6))} µas of the integral.
export const CIO_FROM = ${FROM}, CIO_STEP = ${STEP};
export const CIO_S = [${table.map((x) => x.toFixed(6).replace(/\.?0+$/, "")).join(",")}];
`);
