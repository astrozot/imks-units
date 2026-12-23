// The refraction across a photo on real skies: stars measured in two openly
// licensed photos down to 2° above the horizon (work/plate-solving/
// refraction-photos.json). The predicted refraction (platesolve.js,
// standard air at the place's height) must remove the misfit at the
// horizon, and its strength fitted from the stars must agree with it.
// Run with node tests/platesolve-refraction.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { atmosphereScale } from '../js/platesolve.js';
import { fitRefraction, rms } from '../work/plate-solving/refraction-fit.mjs';

const { photos } = JSON.parse(fs.readFileSync(new URL('../work/plate-solving/refraction-photos.json', import.meta.url), 'utf8'));
assert.equal(photos.length, 2);
for (const photo of photos) {
  const [none, predicted, free] = [0, null, 'free'].map(scale => fitRefraction(photo, scale)), expected = atmosphereScale(photo.place[2]);
  const low = f => rms(f.residuals.filter((_, i) => f.altitude[i] < 6));
  assert.ok(Math.min(...none.altitude) < 3 && none.altitude.filter(a => a < 6).length > 30, `${photo.title}: stars near the horizon`);
  assert.ok(low(none) > 2 && low(predicted) < 0.6 && low(predicted) < 0.25 * low(none), `${photo.title}: below 6°, ${low(none).toFixed(2)} px without refraction, ${low(predicted).toFixed(2)} px with it`);
  assert.ok(rms(predicted.residuals) < 0.65 * rms(none.residuals), `${photo.title}: all stars`);
  // Within 6%: the real air is not the standard one (3 °C are 1%)
  assert.ok(free.sigma < 0.02 && Math.abs(free.scale / expected - 1) < 0.06, `${photo.title}: strength ${free.scale.toFixed(3)} ± ${free.sigma.toFixed(3)}, predicted ${expected.toFixed(3)}`);
  console.log(`${photo.title}: below 6°, ${low(none).toFixed(2)} → ${low(predicted).toFixed(2)} px rms; strength ${free.scale.toFixed(3)} ± ${free.sigma.toFixed(3)}, predicted ${expected.toFixed(3)}`);
}
