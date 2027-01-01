// What carries each street lamp: a mast, the wall of a house, a cable across the
// street, or, in pedestrian streets, a low lantern. Where the houses stand is known
// from their outlines, so the room for it is measured where the lamp is; the
// shares come from 5400 lamps that OpenStreetMap describes in five cities
// (tools/lamp-mounts.py), with fewer cables than there, as half of them are Bologna's.
export const MAST = 0, WALL = 1, HUNG = 2, LANTERN = 3, GLOBE = 4, COLUMN = 5, MASTS_HUNG = 6;
// By the candela of nightlights.js LAMPS, which tells the kind of street also on
// surfaces kept from before. half: of the roadway, m; off: of a mast from the middle,
// where there is room; high: of its lamp; hung: of the lamps between houses, the
// share on cables (the others are on the walls); beside: with a house on one side
// only, the share on its wall.
const STREETS = {
  300: { half: 5, off: 6, high: 9, hung: .9, beside: 0, large: true }, 240: { half: 4, off: 5.5, high: 9, hung: .9, beside: 0, large: true },
  180: { half: 3.5, off: 5, high: 8, hung: .65, beside: .1 }, 120: { half: 2.75, off: 4, high: 6.5, hung: .4, beside: .35 },
  70: { half: 1.75, off: 3, high: 5, hung: .55, beside: .35 }, 80: { half: 2.5, off: 3.5, high: 3.9, hung: .08, beside: .75, walk: true },
};
// Room between houses (m) under which no mast stands, and over which no cable hangs;
// how far a house may be for its wall to light the street; how far to look for them.
const NARROW = 16, WIDEST = 22, BESIDE = 8, LOOK = 25, CELL = 16, ALONG = [0, 3, -3, 6, -6], SLIDES = [0, 4, -4, 8, -8, 12, -12], CORNERS = 4096;
const grid = () => { const cells = new Map(); return { add(s) { const [x, y, u, v] = s, n = Math.max(1, Math.ceil(Math.hypot(u - x, v - y) / (CELL / 2))); let last = null; for (let i = 0; i <= n; i++) { const k = Math.floor((x + (u - x) * i / n) / CELL) * 65536 + Math.floor((y + (v - y) * i / n) / CELL); if (k !== last) { if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s); last = k; } } }, near(x, y) { const out = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const c = cells.get((Math.floor(x / CELL) + i) * 65536 + Math.floor(y / CELL) + j); if (c) out.push(...c); } return out; } }; };

// (east, north, candela, the azimuth toward the street, a random number of the
// street) → { x, y, high, toward, kind, reach, candela }, or null where there is no
// place for one. reach: m from the wall to the lamp, half a cable, or the arm of a mast.
// `aside`: m from a lamp as nightlights.js places it to the middle of its street.
export function lampFitter({ buildings, streets }, within, aside) {
  const walls = grid(), roads = grid();
  for (let k = 0; buildings && k < buildings.length;) {
    const n = buildings[k] % CORNERS, high = buildings[k + 1], under = buildings[k + 2], c = k + 3; k = c + 2 * n;
    if (under > 3) continue;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, s = [buildings[c + 2 * i], buildings[c + 2 * i + 1], buildings[c + 2 * j], buildings[c + 2 * j + 1], high]; if (Math.max(Math.abs(s[0]), Math.abs(s[1])) < within) walls.add(s); }
  }
  for (let k = 0; streets && k < streets.length;) {
    const n = Math.abs(streets[k]), line = streets[k] > 0, half = streets[k + 1] / 2, c = k + 4; k = c + 2 * n;
    if (line && half >= 1.2) for (let i = 0; i + 1 < n; i++) { const s = [streets[c + 2 * i], streets[c + 2 * i + 1], streets[c + 2 * i + 2], streets[c + 2 * i + 3], half]; if (Math.max(Math.abs(s[0]), Math.abs(s[1])) < within) roads.add(s); }
  }
  // The first wall from (x, y) toward (u, v): metres and how high its house is.
  const wallFrom = (x, y, u, v) => {
    let d = Infinity, high = 0;
    for (const at of [0, CELL]) for (const s of walls.near(x + u * at, y + v * at)) {
      const a = s[2] - s[0], b = s[3] - s[1], across = u * b - v * a; if (Math.abs(across) < 1e-9) continue;
      const r = ((s[0] - x) * b - (s[1] - y) * a) / across, t = ((s[0] - x) * v - (s[1] - y) * u) / across;
      if (r > 0 && r < d && r < LOOK && t >= 0 && t <= 1) { d = r; high = s[4]; }
    }
    return { d, high };
  };
  // No mast stands on a roadway, its own or one it crosses.
  const clear = (x, y) => roads.near(x, y).every(([a, b, c, d, half]) => { const u = c - a, v = d - b, t = Math.max(0, Math.min(1, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1))); return Math.hypot(a + t * u - x, b + t * v - y) > half + .25; });
  return (x, y, candela, toward, street) => {
    const S = STREETS[candela] ?? STREETS[120], u = Math.sin(toward), v = Math.cos(toward), mx = x + u * aside(candela), my = y + v * aside(candela), dim = high => candela * Math.min(1, (high / 8) ** 2), other = street * 7.13 % 1;
    const onWall = (cx, cy, wall, side) => {
      const reach = S.half > 3 ? 1.3 : .9, high = Math.min(S.walk ? 4.6 : 5.6, wall.high - .7); if (high < 3 || wall.d < reach + .3) return null;
      return { x: cx - u * side * (wall.d - reach), y: cy - v * side * (wall.d - reach), high, toward: side > 0 ? toward : toward + Math.PI, kind: WALL, reach, candela: dim(high) };
    };
    const room = s => { const cx = mx + v * s, cy = my - u * s; return { cx, cy, own: wallFrom(cx, cy, -u, -v), far: wallFrom(cx, cy, u, v) }; };
    const hang = ({ cx, cy, own, far }) => { const off = (far.d - own.d) / 2, high = Math.min(7, own.high - .9, far.high - .9); return high < 4 || own.d + far.d < 2.5 ? null : { x: cx + u * off, y: cy + v * off, high, toward, kind: HUNG, reach: (own.d + far.d) / 2, candela: dim(high) }; };
    // Between houses; where a side street opens, a little farther on.
    let here = null;
    for (const s of S.large ? [0] : ALONG) {
      const r = room(s), wide = r.own.d + r.far.d; here ??= r;
      if (wide >= NARROW) continue;
      const found = street < S.hung && hang(r) || onWall(r.cx, r.cy, r.own, 1) || onWall(r.cx, r.cy, r.far, -1) || hang(r); if (found) return found;
    }
    const { own, far } = here, wide = own.d + far.d;
    if (!S.walk && wide < WIDEST && street < S.hung * .6) { const found = hang(here); if (found) return found; }
    if (other < S.beside) { const found = own.d < BESIDE && onWall(here.cx, here.cy, own, 1) || far.d < BESIDE && onWall(here.cx, here.cy, far, -1); if (found) return found; }
    for (const s of SLIDES) for (const side of [1, -1]) {
      const r = s ? room(s) : here, wall = side > 0 ? r.own : r.far, arm = S.walk ? 0 : 1.5, off = Math.min(S.off, wall.d - .4);
      if (off < S.half + .3) continue;
      // `off` is of its foot; the lamp hangs nearer to the middle.
      const fx = r.cx - u * side * off, fy = r.cy - v * side * off; if (!clear(fx, fy)) continue;
      const kind = !S.walk ? MAST : wide < 2 * LOOK || own.d < LOOK || far.d < LOOK ? (other < .7 ? LANTERN : GLOBE) : other < .4 ? LANTERN : other < .7 ? GLOBE : COLUMN;
      return { x: fx + u * side * arm, y: fy + v * side * arm, high: S.high, toward: side > 0 ? toward : toward + Math.PI, kind, reach: arm, candela: S.walk ? dim(5.5) : dim(S.high) };
    }
    return onWall(here.cx, here.cy, own, 1) || onWall(here.cx, here.cy, far, -1);
  };
}

// How they look, for the lines of terrainrender.js poleVertex: points [across, up,
// half their width, how bright], each joined to the one before unless its width is
// negative. across: in `reach`, away from the street; up: m from the lamp, or, from 100
// on, m + 100 over the ground.
const arc = Array.from({ length: 7 }, (_, k) => { const a = k / 6 * Math.PI / 2, t = .55 + .45 * k / 6; return [Math.cos(a), -1.3 * (1 - Math.sin(a)), .065 - .0375 * k / 6 - .01, .03 + .1 * t * t]; });
const shade = [[0, .05, .17, .13], [0, 0, .17, .3]], cable = [[1, .75, -.008, .03], [.5, .56, .008, .05], [0, .48, .008, .08], [-.5, .56, .008, .05], [-1, .75, .008, .03]], pendant = [[0, .48, -.015, .1], [0, .2, .02, .1], [0, .19, .06, .12], ...shade];
const SHAPES = [
  [[1, 100, .065, .03], [1, 102, .058, .035], ...arc],
  [[1, -.25, .05, .05], [1, .45, .03, .06], [1, .28, -.022, .08], [.6, .42, .018, .1], [.2, .4, .018, .12], [0, .3, .02, .13], [0, .29, -.04, .13], [0, .14, .07, .14], ...shade],
  [...cable, ...pendant],
  [[0, 100, .13, .03], [0, 100.5, .12, .03], [0, 100.6, .05, .03], [0, 100.95, .05, .03], [0, 101, .075, .035], [0, 101.08, .04, .035], [0, -.75, .035, .08], [0, -.68, .08, .1], [0, -.6, .045, .1], [0, -.36, .08, .12], [0, -.35, .09, .7], [0, .12, .17, .9], [0, .13, .22, .1], [0, .2, .2, .05], [0, .34, .06, .03], [0, .48, .012, .03]],
  [[0, 100, .09, .03], [0, 100.35, .08, .03], [0, 100.4, .045, .03], [0, -.3, .04, .1], [0, -.24, .08, .12], [0, -.2, .1, .8], [0, -.12, .18, .85], [0, 0, .22, .9], [0, .12, .18, .85], [0, .2, .08, .8], [0, .22, .01, .8]],
  [[0, 100, .08, .03], [0, -.46, .08, .1], [0, -.45, .07, .8], [0, .14, .07, .9], [0, .15, .11, .1], [0, .21, .11, .05]],
  // A cable where the houses are not shown: between two masts.
  [[1, 100, .065, .03], [1, .9, .045, .05], [-1, 100, -.065, .03], [-1, .9, .045, .05], ...cable, ...pendant],
];
export const SHAPE_POINTS = Math.max(...SHAPES.map(s => s.length)), SHAPE_KINDS = SHAPES.length;
export const fixtureShapes = () => Float32Array.from(SHAPES.flatMap(s => Array.from({ length: SHAPE_POINTS }, (_, k) => s[k] ?? [0, 0, -1, 0])).flat());
