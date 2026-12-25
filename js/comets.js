// Comets, shared by iMKS and Coelum: the Minor Planet Center's file of their
// orbits, fetched once a day and kept in Cache Storage (imks-data-comets,
// left alone by the apps' updates), so the sky works offline with the last
// one; and those bright at a date.
import { magnitude, orbitRange } from "./astro.js";

const URL_MPC = "https://www.minorplanetcenter.net/iau/MPCORB/CometEls.txt";
const CACHE = "imks-data-comets", DAY = 86400e3, HOURS2 = 7200e3;

// Total magnitudes M1 + 5 log Δ + K log r, by designation, [M1, K], where the
// MPC's are magnitudes too faint: H1 and K1 of the BAA Comet Section
// (J. Shanklin, "Comet Prospects for 2027", 12 November 2026,
// https://people.ast.cam.ac.uk/~jds/preds27.pdf).
const MAGNITUDES = { "2P": [11.5, 15], "7P": [10.7, 10], "10P": [6.8, 16.6], "104P": [9.6, 9.9] };

// Drawn without asking: within reach of binoculars, and not lost in the
// Sun's glare. Those to FAINTEST are on the chart's list (search, Tonight).
const BRIGHT = 8.5, FAINTEST = 11;
const isBright = (mag, elongation) => mag <= BRIGHT && (elongation >= 15 || mag <= 0);

const jdOf = (y, m, d) => Date.UTC(y, m - 1, 1) / DAY + 2440587.5 + d - 1;

// The file (fixed columns): { name, designations, kind, M1, K, orbits }
function parseComets(text) {
  const list = [];
  for (const line of text.split("\n")) {
    if (line.length < 103) continue;
    const col = (a, b) => line.slice(a - 1, b).trim(), number = (a, b) => (col(a, b) ? Number(col(a, b)) : NaN);
    const name = col(103, 158), q = number(31, 39), tp = jdOf(number(15, 18), number(20, 21), number(23, 29));
    const ep = col(82, 89), epoch = ep ? jdOf(+ep.slice(0, 4), +ep.slice(4, 6), +ep.slice(6, 8)) : tp;
    const orbit = [epoch, q, number(42, 49), number(72, 79), number(62, 69), number(52, 59), tp];
    if (!name || !(q > 0) || !orbit.every(Number.isFinite)) continue;
    // "1P/Halley": 1P, Halley; "C/2023 A3 (Tsuchinshan-ATLAS)": C/2023 A3,
    // Tsuchinshan-ATLAS
    const m = /^([^/(]+\/[^(]*?)\s*(?:\((.*)\))?$/.exec(name), designations = [name];
    let short = null;
    if (m) {
      const [, des, paren] = m, p = /^(\d+[PDI])\/(.+)$/.exec(des);
      designations.push(des);
      if (paren) designations.push(paren);
      if (p) { designations.push(p[1], p[2]); short = p[1]; }
    }
    const [M1, K] = MAGNITUDES[short] || [number(92, 95), 2.5 * number(97, 100)];
    list.push({ name, designations, kind: "comet", M1, K, orbits: [orbit] });
  }
  return list;
}

// Those that can be followed by eye: not the lost ones (3D/Biela), nor the
// pieces of a comet that is listed itself (96P-B)
function followed(list) {
  const names = new Set(list.flatMap((c) => c.designations));
  return list.filter((c) => {
    if (/^(\d+D|D\/)/.test(c.name) || !Number.isFinite(c.M1) || !Number.isFinite(c.K)) return false;
    const piece = /^(\d+[PI]|[CPI]\/\d{4} [A-Z]+\d+)-[A-Z]+\d*(?=[/ ]|$)/.exec(c.name);
    return !piece || !names.has(piece[1]);
  });
}

// Which of them reach FAINTEST around the time t (s). For playback: most can
// never be that bright, and the rest are looked at every other day.
function cometFinder(list) {
  // the Earth, near 1 au from the Sun, is never nearer than |r − 1|
  const best = ({ M1, K, orbits: [[, q]] }) => {
    let mag = Infinity;
    for (let r = q; r < q + 12; r += 0.02 * r) mag = Math.min(mag, M1 + 5 * Math.log10(Math.max(0.03, Math.abs(r - 1) - 0.02)) + K * Math.log10(r));
    return mag;
  };
  const able = followed(list).filter((c) => best(c) <= FAINTEST + 0.5), STEP = 2 * 86400;
  let bucket = null, found = [];
  return (t) => {
    const k = Math.round(t / STEP);
    if (k !== bucket) {
      bucket = k;
      found = able.filter((c) => {
        try { return orbitRange(c, k * STEP) !== 2 && magnitude(c, k * STEP) <= FAINTEST + 0.5; } catch { return false; }
      });
    }
    return found;
  };
}

let list = [], fetched = null, loading = null, tried = false;
const status = { busy: false, error: null }, listeners = new Set();
const notify = () => { for (const fn of listeners) fn(list); };
const onComets = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const cometList = () => list;
const cometStatus = () => ({ count: list.length, fetched, ...status });

async function readCache() {
  try {
    const r = await (await caches.open(CACHE)).match(URL_MPC);
    return r ? { text: await r.text(), at: Number(r.headers.get("x-fetched")) || 0 } : null;
  } catch { return null; }
}
async function fetchFile() {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(URL_MPC, { signal: ctl.signal, cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text(), comets = parseComets(text);
    if (!comets.length) throw new Error("no orbits");
    return { text, comets };
  } catch (e) {
    throw new Error(`Could not reach the Minor Planet Center (${e.name === "AbortError" ? "timed out" : e.message})`);
  } finally { clearTimeout(timer); }
}

// Reads the file kept, then fetches it if a day old (or two hours, when
// asked), once a session unless asked. Resolves to the list.
function loadComets({ force = false } = {}) {
  if (loading) return loading;
  loading = (async () => {
    if (!list.length) {
      const kept = await readCache();
      if (kept) { list = parseComets(kept.text); fetched = kept.at; notify(); }
    }
    const old = !list.length || Date.now() - fetched > (force ? HOURS2 : DAY);
    if (old && (force || !tried) && (typeof navigator === "undefined" || navigator.onLine !== false)) {
      tried = true; status.busy = true; notify();
      try {
        const { text, comets } = await fetchFile();
        list = comets; fetched = Date.now(); status.error = null;
        try { await (await caches.open(CACHE)).put(URL_MPC, new Response(text, { headers: { "content-type": "text/plain", "x-fetched": String(fetched) } })); } catch { /* kept for this session */ }
      } catch (e) { status.error = e.message; }
      status.busy = false; notify();
    }
    return list;
  })().finally(() => { loading = null; });
  return loading;
}

export { BRIGHT, FAINTEST, isBright, parseComets, followed, cometFinder, loadComets, onComets, cometList, cometStatus };
