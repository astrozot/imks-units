// Ray-traced refraction (js/refraction.js) and the forecast's profiles
// (js/weather.js refractionSource): the standard atmosphere against the
// usual formula, dispersion, an inferior mirage over a warm sea, a duct
// under an inversion, the air columns, and profiles toward sea and land.
// Run with: node tests/refraction.mjs
import assert from 'node:assert/strict';
const R = await import(new URL('../js/refraction.js', import.meta.url));
const { refractionSource } = await import(new URL('../js/weather.js', import.meta.url));
const { scatteringMedium, sourceTransmission, columnTransmission } = await import(new URL('../js/scattering.js', import.meta.url));
const D = Math.PI / 180;
// Sæmundsson (true altitude, degrees → arcmin) for 10 °C and 1010 hPa.
const saemundsson = a => 1.02 / Math.tan((a + 10.3 / (a + 5.11)) * D);

// Sea level, standard air: within 0.5' of the formula from the horizon up.
const sea = R.traceRefraction(R.standardProfile({ temperature: 10, pressure: 1010 }, 0), 0);
for (const a of [0, 0.5, 1, 2, 5, 10, 30, 60]) {
  const r = (R.apparentElevation(sea, a * D) - a * D) / D * 60;
  assert.ok(Math.abs(r - saemundsson(a)) < 0.5, `refraction at ${a}°: ${r.toFixed(2)}' vs ${saemundsson(a).toFixed(2)}'`);
}
// The horizon: ~34' at apparent altitude 0; k near 0.17 in a standard lapse.
const horizon = (0 - R.trueElevation(sea, 0)) / D * 60;
assert.ok(horizon > 33 && horizon < 36, `horizon refraction ${horizon.toFixed(1)}'`);
assert.ok(sea.k > 0.12 && sea.k < 0.2, `standard k ${sea.k}`);
// Dispersion: blue lifted 15–35" more than red at the horizon (the green rim).
const rb = (R.apparentElevation(sea, 0, 2) - R.apparentElevation(sea, 0, 0)) / D * 3600;
assert.ok(rb > 15 && rb < 35, `red–blue at the horizon ${rb.toFixed(1)}"`);

// From 530 m: refraction scales with the air's density (pressure/temperature),
// and the sea horizon dips less than geometrically (√(1−k)).
const high = R.traceRefraction(R.standardProfile({ temperature: 10 }, 530), 530);
const r530 = (R.apparentElevation(high, 2 * D) - 2 * D) / D * 60, scale = 954.6 / 1013.25 * 283.15 / 283.15;
assert.ok(Math.abs(r530 - saemundsson(2) * scale) < 0.5, `refraction at 2° from 530 m: ${r530.toFixed(2)}'`);
const dip = Math.acos(6371000 / 6371530) / D;
assert.ok(-high.horizon / D < dip && -high.horizon / D > 0.85 * dip, `apparent dip ${(-high.horizon / D).toFixed(3)}° vs geometric ${dip.toFixed(3)}°`);

// Inferior mirage: a sea 4 K warmer than the air at 2 m (log layer). The
// direct image ends above the horizon; below it, true elevations rise again
// (the inverted image) down to the horizon, which is lowered (k < 0).
const base = R.standardProfile({ temperature: 10, pressure: 1013 }, 0);
const warm = { key: 'test:warm', seaPressure: 1013, temperature: z => base.temperature(z) + (z < 2 ? 4 * (1 - Math.log1p(z / 1e-3) / Math.log1p(2 / 1e-3)) : 0) };
const mirage = R.traceRefraction(warm, 10), d = mirage.direct[1], fold = d.e[d.e.length - 1];
assert.ok(fold > mirage.horizon + 0.03 * D, `the direct image ends ${(fold / D).toFixed(3)}° above the horizon ${(mirage.horizon / D).toFixed(3)}°`);
const below = R.trueElevation(mirage, (fold + mirage.horizon) / 2);
assert.ok(below > d.a[d.a.length - 1], 'an inverted image below the fold');
assert.ok(mirage.k < 0, `k over a warm sea ${mirage.k}`);
const normal = R.traceRefraction(base, 10);
assert.ok(mirage.horizon < normal.horizon, 'a warm sea lowers the horizon');

// A duct: 3 K warmer between 15 and 25 m traps rays leaving an eye at 10 m
// just below eye level.
const duct = R.traceRefraction({ key: 'test:duct', seaPressure: 1013, temperature: z => base.temperature(z) + (z < 15 ? 0 : z < 25 ? 0.3 * (z - 15) : 3) }, 10);
assert.ok([...duct.kind].includes(2), 'a strong inversion traps rays');

// Air columns along the rays: as the straight rays well above the horizon,
// more (the bent ray dips lower) near it.
const m = scatteringMedium(null, 0);
for (const e of [5, 20, 60]) {
  const a = columnTransmission(m, R.rayColumns(sea, e * D)), b = sourceTransmission(m, 0, Math.sin(e * D), false);
  // Optical depths, so the tolerance does not depend on the coefficients.
  assert.ok(Math.abs(Math.log(a[1]) / Math.log(b[1]) - 1) < 0.02, `transmission at ${e}°: ${a[1]} vs ${b[1]}`);
}
assert.ok(columnTransmission(m, R.rayColumns(sea, 0.2 * D))[1] < sourceTransmission(m, 0, Math.sin(0.2 * D), false)[1], 'the bent ray near the horizon crosses more air');

// Forecast profiles: a sea point (warm skin) and a land point, one hour.
const t0 = 1796914800, series = v => [v, v];
const surface = { place: [43.96, 10.26], time: [t0, t0 + 3600], points: Array.from({ length: 8 }, (_, i) => i >= 4 && i <= 6
  ? { az: i * 45, elevation: 0, skin: series(17), t2: series(14), t80: series(13), t120: series(12.6), t180: series(12.1), msl: series(1015) }
  : { az: i * 45, elevation: 300, skin: series(8), t2: series(9), t80: series(8.5), t120: series(8.2), t180: series(7.8), msl: series(1015) }) };
const source = refractionSource(surface, null), sector = az => Math.round(az / (360 / R.REFRACTION_SECTORS)) % R.REFRACTION_SECTORS;
const seaward = source.profile(t0 * 1000, sector(225)), landward = source.profile(t0 * 1000, sector(45));
assert.equal(seaward.nodes[0].z, 0); assert.ok(Math.abs(seaward.temperature(0) - 290.15) < 0.01, 'the sea surface temperature');
assert.ok(seaward.temperature(0.5) < seaward.temperature(0.01) && seaward.temperature(0.5) > 287.15, 'a log layer to 2 m');
assert.ok(landward.nodes[0].z > 250, 'over land the profile starts above the ground');
assert.equal(source.profile((t0 + 7200) * 1000, sector(225)), null, 'no profile outside the forecast hours');
// With the source set: low objects use their direction's table; k too.
R.setWeatherRefraction(source, t0 * 1000);
const toSea = R.refractionAt(0.2, 530, null, 225), toLand = R.refractionAt(0.2, 530, null, 45);
assert.ok(Number.isFinite(toSea) && Number.isFinite(toLand) && toSea !== toLand, `refraction by direction ${toSea} ${toLand}`);
assert.ok(R.refractionCoefficient(530, null, 225) < R.refractionCoefficient(530, null, 45), 'a warm sea bends the rays less than the land');
R.setWeatherRefraction(null);
assert.equal(R.refractionAt(0.2, 530, null, 225), R.refractionAt(0.2, 530, null, 45), 'without the forecast, one table');

console.log(`Refraction: standard air within 0.5' of Sæmundsson (horizon ${horizon.toFixed(1)}', k ${sea.k.toFixed(3)}, red–blue ${rb.toFixed(1)}"), mirage, duct, air columns, forecast profiles by direction passed`);
