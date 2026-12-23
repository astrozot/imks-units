// The constellation figures join the moving stars; labels keep near their
// objects after zooming in and out.
// node tests/constellation-motion.mjs
import assert from 'node:assert/strict';
import { skyFrame, createSkyAnimator, placeLabels, findObject } from '../js/coelum.js';
import { CONSTELLATIONS } from '../js/skydata.js';
import { CHART_STARS } from '../js/stardata.js';

const R = Math.PI / 180, place = [45.46, 9.19, 120];
const vec = (a, d) => [Math.cos(d * R) * Math.cos(a * R), Math.cos(d * R) * Math.sin(a * R), Math.sin(d * R)];
const apart = (a, b) => { const n = Math.hypot(...a), m = Math.hypot(...b); return 2 * Math.asin(Math.min(1, Math.hypot(...a.map((x, i) => x / n - b[i] / m)) / 2)) / R; };
const date = (year) => { const d = new Date(Date.UTC(2000, 0, 1, 12)); d.setUTCFullYear(year); return d / 1000; };

// Every vertex of the published figures is one of the chart's stars.
let worst = 0, vertices = 0;
const j2000 = skyFrame(date(2000), place), stars = new Set(j2000.stars);
CONSTELLATIONS.forEach(([name, , , lines], c) => lines.forEach((line, l) => line.forEach(([ra, dec], i) => {
  const p = j2000.constellations[c].lines[l][i];
  assert.ok(stars.has(p), `${name}: a vertex is a star of the frame`);
  const q = CHART_STARS[p.chartIndex];
  worst = Math.max(worst, apart(vec(q[1], q[2]), vec(ra, dec)) * 3600); vertices++;
})));
assert.ok(worst < 12, `vertices within 12″ of their stars: ${worst}`);

// At J2000 the names are where they were; far from it they follow the figure.
j2000.constellations.forEach((c, i) => assert.ok(apart(c.catalogVector, vec(CONSTELLATIONS[i][1], CONSTELLATIONS[i][2])) < 1e-3, `${c.name} label at J2000`));
const moved = {};
for (const year of [-13000, 16999]) {
  const frame = skyFrame(date(year), place);
  const arcturus = findObject(frame, 'Arcturus'), bootes = frame.constellations.find((c) => c.name.startsWith('Boötes') || c.name.startsWith('Bootes'));
  assert.ok(bootes.lines.flat().includes(arcturus), 'Arcturus is a vertex of Boötes');
  const [, ra, dec] = CHART_STARS[arcturus.chartIndex];
  moved[year] = apart(arcturus.catalogVector, vec(ra, dec));
  assert.ok(moved[year] > 5, `Arcturus has moved ${moved[year]}°`);
  for (const c of frame.constellations) assert.ok(Number.isFinite(c.ra) && Number.isFinite(c.alt) && c.lines.flat().every((p) => Number.isFinite(p.alt)), c.name);
}

// During playback the subdivided lines still end on the stars.
const at = createSkyAnimator(date(-3000), place), frame = at(date(-3000) + 3600);
let gap = 0;
for (const c of frame.constellations) c.lines.forEach((line, l) => {
  for (let i = 1; i < line.length; i++) gap = Math.max(gap, apart(c.curves[l][(i - 1) * 13].equatorialVector, line[i - 1].equatorialVector), apart(c.curves[l][i * 13 - 1].equatorialVector, line[i].equatorialVector));
});
assert.ok(gap * 3600 < 0.1, `lines end on the stars in playback: ${gap * 3600}″`);

// A label pushed away while zoomed returns once a nearer place is free.
const options = (symbols, history, leaders) => ({ W: 800, H: 600, size: 14, symbols, history, draw() {}, leader: (l, x, y) => leaders.push(Math.hypot(x - l.x, y - l.y)) });
const label = (r = 4) => [{ name: 'Test planet', x: 400, y: 300, r, priority: 1, important: true, color: '#fff' }];
const history = new Map(), crowd = [{ x: 400, y: 300, radius: 60 }];
let leaders = []; placeLabels(label(), options(crowd, history, leaders));
assert.ok(leaders[0] > 40, 'Crowded: far, with a leader');
leaders = []; placeLabels(label(), options([], history, leaders));
assert.deepEqual(leaders, [], 'Free again: beside its object, no leader');
// (a large disc: at most a short line from its edge, none from its centre)
leaders = []; placeLabels([{ ...label(390)[0] }], options([], new Map(), leaders));
assert.ok(leaders.every((d) => d < 25), `No line across a large disc: ${leaders}`);
// A label at a near place stays there.
const calm = new Map([['Test planet', 3]]); placeLabels(label(), options([], calm, []));
assert.equal(calm.get('Test planet'), 3);
console.log(`Constellation figures: ${vertices} vertices on stars (max ${worst.toFixed(1)}″), Arcturus ${moved[-13000].toFixed(1)}° at −13000, playback gap ${(gap * 3600).toFixed(4)}″; labels return after zooming`);
