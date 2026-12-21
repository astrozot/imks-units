// Terra's saved routes (route-store.js): stored records checked on the way
// in, the simplified lines drawn on the map of everything kept, a trip's
// lines, and the one-line summary of a route.
import assert from 'node:assert/strict';
import { validRoute, overviewLines, tripLines, summaryText } from '../terra/route-store.js';
import { fixesKey } from '../terra/position-log.js';
import { formatDuration } from '../terra/route-profile.js';

// Records: a planned route needs two points, a track one line of two points.
{
  assert.equal(validRoute(null), null);
  assert.equal(validRoute({ id: 'x', points: [[10, 45], [10.1, 45]] }), null, 'numeric ids only');
  assert.equal(validRoute({ id: 1, points: [[10, 45]] }), null, 'one point is not a route');
  const plan = validRoute({ id: 1, name: 'Up and back', mode: 'boat', points: [[10, 45], [10.1, 45, 1], ['x'], [10.2, 45.1]], loop: true });
  assert.equal(plan.mode, 'hike', 'unknown modes fall back to hiking');
  assert.deepEqual(plan.points, [[10, 45], [10.1, 45, 1], [10.2, 45.1]], 'bad points dropped, straight legs kept');
  assert.equal(plan.loop, true); assert.equal(plan.track, null); assert.deepEqual(plan.lines, []);
  const track = validRoute({ id: 2, name: 7, mode: 'bike', track: { segments: [[[10, 45, 300, 1], [10.1, 45, 320, 2]]] }, loop: true, points: [[1, 2], [3, 4]] });
  assert.equal(track.name, '', 'names are text');
  assert.equal(track.loop, false, 'a track is no loop'); assert.deepEqual(track.points, []);
  assert.equal(validRoute({ id: 3, track: { segments: [[[10, 45]]] } }), null, 'a track needs a line');
}

// Lines for the map: simplified within a few metres, within a point budget.
{
  const wiggle = Array.from({ length: 2001 }, (_, i) => [10 + i * 1e-4, 45 + (i % 2) * 2e-6, 500, i]);
  const [line] = overviewLines([wiggle]);
  assert.deepEqual(line[0], [10, 45]); assert.deepEqual(line.at(-1), [10.2, 45]);
  assert.ok(line.length === 2, 'sub-metre wiggles go');
  assert.ok(line.every(p => p.length === 2), 'positions only');
  const zigzag = Array.from({ length: 4000 }, (_, i) => [10 + i * 1e-4, 45 + (i % 2) * 1e-3]);
  const lines = overviewLines([zigzag, zigzag.map(([x, y]) => [x, y + .01])], { maxPoints: 500 });
  assert.equal(lines.length, 2);
  assert.ok(lines.reduce((n, s) => n + s.length, 0) <= 500, 'within the budget');
  assert.deepEqual(overviewLines([[[10, 45]], 'x']), [], 'nothing to draw');
}

// A trip: its kept track when built from exactly these fixes, else straight lines broken at pauses.
{
  const T = Date.UTC(2026, 6, 4, 6);
  const fixes = [[T, 10, 45, 5, T, 0], [T + 6e5, 10.01, 45, 5, T, 0], [T + 9e6, 10.02, 45.01, 5, T, 1], [T + 9.6e6, 10.03, 45.01, 5, T, 0]];
  assert.deepEqual(tripLines(fixes), [[[10, 45], [10.01, 45]], [[10.02, 45.01], [10.03, 45.01]]]);
  const kept = { key: fixesKey(fixes), track: { segments: [[[10, 45], [10.005, 45.002], [10.01, 45]]] } };
  assert.deepEqual(tripLines(fixes, kept, fixesKey(fixes)), [[[10, 45], [10.005, 45.002], [10.01, 45]]], 'along the trails');
  assert.equal(tripLines(fixes, kept, fixesKey(fixes.slice(0, 3))).length, 2, 'not for other fixes');
}

// One line of figures.
{
  const km = m => `${(m / 1000).toFixed(1)} km`;
  assert.equal(summaryText({ mode: 'hike', summary: { length: 12345, up: 845.6, down: 800, seconds: 15000 } }, { km, duration: formatDuration }), `Hike · 12.3 km · ↑ ${(846).toLocaleString()} m · 4 h 10`);
  assert.equal(summaryText({ mode: 'car', summary: { length: 5000, up: 0, seconds: null } }, { km, duration: formatDuration }), 'Car · 5.0 km');
  assert.equal(summaryText({ mode: 'bike' }, { km, duration: formatDuration }), 'Bike');
}
console.log('terra-saved-routes: ok');
