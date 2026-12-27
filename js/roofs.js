// Pitched roofs on building outlines: every wall's slope rises inward from the
// eaves, all as steeply, and they meet where their feet are equally far (the
// straight skeleton of the outline). A wall marked as a gable has no slope and
// goes up to the roof instead. The outline is shrunk step by step: a wall
// vanishes when its neighbours meet, and a corner that points inward cuts the
// outline in two (or joins a courtyard to it).

const EPS = 1e-3;
// rings: outlines [x, y, …], the outer one clockwise (y north), courtyards the
// other way; gables: per ring, per wall, whether it is one. → { pieces, reach }
// or null where it does not work out: pieces of slopes and gables [ring, wall,
// lower side a, b and upper side a, b as x, y, then how far inward (m) the
// lower and the upper side are], reach the farthest inward of all.
export function shrinkOutline(rings, gables = []) {
  const walls = [], loops = []; let area = 0;
  rings.forEach((ring, r) => {
    const n = ring.length / 2, loop = [];
    for (let i = 0; i < n; i++) {
      const ax = ring[2 * i], ay = ring[2 * i + 1], bx = ring[2 * ((i + 1) % n)], by = ring[2 * ((i + 1) % n) + 1], L = Math.hypot(bx - ax, by - ay);
      area -= (ax * by - bx * ay) / 2;
      if (L < EPS) continue;
      const u = [(bx - ax) / L, (by - ay) / L], w = { r, i, u, n: [u[1], -u[0]], c: ax * u[1] - ay * u[0], speed: gables[r]?.[i] ? 0 : 1 };
      walls.push(w); loop.push({ w, a: [ax, ay], b: [bx, by], t: 0 });
    }
    loops.push(loop);
  });
  if (!(area > 0) || loops.some(l => l.length < 3)) return null;
  // Walls in one line move together.
  for (const loop of loops) for (let turn = 0; turn < 2; turn++) loop.forEach((s, i) => { const next = loop[(i + 1) % loop.length]; if (s.w.u[0] * next.w.u[0] + s.w.u[1] * next.w.u[1] > .97) s.w.speed = next.w.speed = Math.max(s.w.speed, next.w.speed); });
  // The corner between two walls: where it is at 0, and its speed.
  const corner = (v, w) => {
    const d = v.n[0] * w.n[1] - v.n[1] * w.n[0];
    if (Math.abs(d) < 1e-4) return null;
    const at = (p, q) => [(p * w.n[1] - q * v.n[1]) / d, (v.n[0] * q - w.n[0] * p) / d];
    return { at: at(v.c, w.c), by: at(v.speed, w.speed) };
  };
  const place = (k, t) => [k.at[0] + k.by[0] * t, k.at[1] + k.by[1] * t], pieces = []; let now = 0, covered = 0;
  // A wall's slope up to now, from where it was last cut.
  const close = (s, a, b) => {
    if (now - s.t > EPS) {
      pieces.push([s.w.r, s.w.i, ...s.a, ...s.b, ...a, ...b, s.t, now]);
      if (s.w.speed) covered += (Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) + Math.hypot(b[0] - a[0], b[1] - a[1])) / 2 * (now - s.t);
    }
    s.a = a; s.b = b; s.t = now;
  };
  // Corners of a loop, each at the start of its wall; walls that have come to
  // lie on each other are taken out first. null: the loop is gone.
  const settle = loop => {
    for (let i = 0; loop.length > 2 && i < loop.length;) {
      const n = loop.length, s = loop[i], next = loop[(i + 1) % n], k = corner(s.w, next.w);
      if (k) { i++; continue; }
      if (Math.abs(s.w.c + s.w.speed * now - (s.w.u[0] * next.w.u[0] + s.w.u[1] * next.w.u[1]) * (next.w.c + next.w.speed * now)) > .05) return false;
      // The shorter goes; where both run the same way, they become one.
      const same = s.w.u[0] * next.w.u[0] + s.w.u[1] * next.w.u[1] > 0, long = q => Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]);
      if (same) { s.b = next.b; loop.splice((i + 1) % n, 1); } else loop.splice(long(s) < long(next) ? i : (i + 1) % n, 1);
      i = 0;
    }
    if (loop.length < 3) return null;
    loop.forEach((s, i) => { s.corner = corner(loop[(i + loop.length - 1) % loop.length].w, s.w); });
    let size = 0; loop.forEach((s, i) => { const p = place(s.corner, now), q = place(loop[(i + 1) % loop.length].corner, now); s.a = p; s.b = q; size -= (p[0] * q[1] - q[0] * p[1]) / 2; });
    return loop.length > 2 && Math.abs(size) > .02 ? loop : null;
  };
  for (let k = 0; k < loops.length; k++) if (!settle(loops[k])) return null;
  for (let steps = 6 * walls.length + 10; loops.length; steps--) {
    if (!steps) return null;
    let first = Infinity, event = null;
    for (const loop of loops) loop.forEach((s, i) => {
      const next = loop[(i + 1) % loop.length], p = place(s.corner, now), q = place(next.corner, now), u = s.w.u;
      // This wall shrinks to nothing.
      const L = (q[0] - p[0]) * u[0] + (q[1] - p[1]) * u[1], faster = (next.corner.by[0] - s.corner.by[0]) * u[0] + (next.corner.by[1] - s.corner.by[1]) * u[1];
      if (faster < -1e-9) { const t = Math.max(0, -L / faster); if (t < first) { first = t; event = { loop, i }; } }
      // Its first corner, if it points inward, meets another wall.
      const before = loop[(i + loop.length - 1) % loop.length];
      if (before.w.u[0] * u[1] - before.w.u[1] * u[0] <= 1e-6) return;
      for (const other of loops) other.forEach((o, j) => {
        if (o === s || o === before) return;
        const away = o.w.n[0] * p[0] + o.w.n[1] * p[1] - o.w.c - o.w.speed * now, closing = o.w.speed - o.w.n[0] * s.corner.by[0] - o.w.n[1] * s.corner.by[1];
        if (away < -EPS || closing < 1e-9) return;
        const t = Math.max(0, away / closing);
        if (t >= first - 1e-9) return;
        const at = place(s.corner, now + t), a = place(o.corner, now + t), b = place(other[(j + 1) % other.length].corner, now + t), along = v => (v[0] - at[0]) * o.w.u[0] + (v[1] - at[1]) * o.w.u[1];
        if (along(a) <= EPS && along(b) >= -EPS) { first = t; event = { loop, i, other, j }; }
      });
    });
    if (!event) return null;
    now += first;
    const { loop, i, other, j } = event, touched = other && other !== loop ? [loop, other] : [loop];
    for (const l of touched) l.map((s, k) => [s, place(s.corner, now), place(l[(k + 1) % l.length].corner, now)]).forEach(v => close(...v));
    let made;
    if (!other) made = [loop.toSpliced(i, 1)];
    else if (other === loop) {
      // From this corner on to the wall it met, and from there back to it.
      const n = loop.length, round = Array.from({ length: n }, (_, k) => loop[(i + k) % n]), cut = (j - i + n) % n, o = round[cut];
      made = [[...round.slice(0, cut), { ...o }], [{ ...o }, ...round.slice(cut + 1)]];
    } else {
      const n = loop.length, m = other.length, o = other[j];
      made = [[...Array.from({ length: n }, (_, k) => loop[(i + k) % n]), { ...o }, ...Array.from({ length: m - 1 }, (_, k) => other[(j + 1 + k) % m]), { ...o }]];
    }
    for (const l of touched) loops.splice(loops.indexOf(l), 1);
    for (const l of made) { if (l.length < 3) continue; const s = settle(l); if (s === false) return null; if (s) loops.push(s); }
  }
  return Math.abs(covered - area) < .02 * area + .1 ? { pieces, reach: now } : null;
}
