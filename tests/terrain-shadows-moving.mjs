// Which ground a view shows (terrainrender.js viewWedge, wedgeSpan), for the
// shadows of a moving light. node tests/terrain-shadows-moving.mjs
import assert from 'node:assert/strict';
import { viewWedge, wedgeSpan } from '../js/terrainrender.js';
import { lookAt } from '../js/coelum.js';
const R = Math.PI / 180, radius = (W, fov) => W / (2 * Math.tan(fov * R / 4));
const wide = viewWedge({ W: 1200, H: 400, radius: radius(1200, 70), rotation: lookAt(90, 0) });
assert.ok(Math.abs(wide.az - 90 * R) < 1e-9); assert.ok(wide.half > 35 * R && wide.half < 42 * R, `${wide.half / R}`);
const camera = viewWedge({ W: 800, H: 20, radius: 800 / Math.tan(30 * R), rotation: lookAt(200, 0), gnomonic: true });
assert.ok(Math.abs(camera.half - 30 * R) < .01, `${camera.half / R}`);
assert.equal(viewWedge({ W: 800, H: 600, radius: 500, rotation: lookAt(0, -80) }), null, 'the ground underfoot is all round');
// Every point in the wedge is in its strip's span, and the span is not wasteful.
for (const az of [0, 37, 90, 180, 260, 315]) for (const half of [3, 40, 80]) for (const eye of [[0, 0], [60, -35]]) {
  const wedge = { az: az * R, half: half * R }, E = 1000; let inside = 0, kept = 0;
  for (let y0 = -E; y0 < E; y0 += 125) {
    const span = wedgeSpan(wedge, eye, E, y0, y0 + 125); if (span) kept += span[1] - span[0];
    for (let y = y0 + 5; y < y0 + 125; y += 10) for (let x = -E + 5; x < E; x += 10) {
      const d = Math.atan2(x - eye[0], y - eye[1]) - wedge.az;
      if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > wedge.half) continue;
      inside++; assert.ok(span && x >= span[0] - 1e-6 && x <= span[1] + 1e-6, `${az} ${half}: ${x}, ${y}`);
    }
  }
  assert.ok(kept * 125 < inside * 100 + .35 * 4 * E * E, `${az} ${half}: too much`);
}
console.log('passed');
