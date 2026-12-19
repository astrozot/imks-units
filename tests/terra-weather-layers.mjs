// Terra's snow and thunderstorm layers: the tint around the snow line,
// forecast steps, the line in words, the satellite days, storm levels, the
// risk in words and the live lightning window.
import assert from 'node:assert/strict';
import { snowRamp, forecastSteps, lineText, satelliteDates, ahead, stormLevel, stormLevels, hailFlags, gridShape, riskAt, windAt, windText, windFeatures, compassName, windField, fieldAt, cloudBands, cloudRamp, cloudText, liveWindow, lightningTiles } from '../terra/weather-layers.js';

// Transparent below the transition, the full tint above it; never a zero-width ramp.
assert.deepEqual(snowRamp({ line: 1800, width: 200 }).slice(3), [1700, 'rgba(185, 214, 242, 0)', 1900, 'rgba(185, 214, 242, 1)']);
const thin = snowRamp({ line: 1800, width: 0 });
assert.ok(thin[5] > thin[3]);

// Every three hours from the current three to the forecast's end.
const now = Date.UTC(2026, 11, 19, 16, 20), hour = 3600;
const forecasts = [{ time: Array.from({ length: 48 }, (_, i) => Date.UTC(2026, 11, 19) / 1000 + i * hour) }];
const steps = forecastSteps(forecasts, now);
assert.equal(steps[0], Date.UTC(2026, 11, 19, 15));
assert.equal(steps.at(-1), Date.UTC(2026, 11, 20, 21));
assert.ok(steps.every((t, i) => !i || t - steps[i - 1] === 3 * hour * 1000));
assert.deepEqual(forecastSteps(null, now), []);

// In words, rounded to 50 m.
assert.equal(lineText({ line: 1837, snowy: 20 }, 49), 'Snow above about 1,850 m');
assert.equal(lineText({ line: 3500, snowy: 0 }, 49), 'No snow on the ground');
assert.equal(lineText({ line: 200, snowy: 49 }, 49), 'Snow down to the valleys');
assert.equal(lineText(null), 'No snow forecast here');

// Six days, oldest first (drawn first, so the newest ends on top).
assert.deepEqual(satelliteDates(Date.UTC(2026, 11, 2, 9)), ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);

// Hourly steps over three days at most.
const hourly = forecastSteps(forecasts, now, { step: hour * 1000, span: 24 * hour * 1000 });
assert.equal(hourly[0], Date.UTC(2026, 11, 19, 16));
assert.equal(hourly.at(-1), Date.UTC(2026, 11, 20, 16));
assert.equal(ahead(hourly[0] + 1800e3, hourly[0], 3600e3), 'now');
assert.equal(ahead(hourly[5], hourly[0], 3600e3), 'in 5 h');

// Storm levels: the model's storm or a high lightning index; instability with rain likely.
assert.equal(stormLevel({}), 0);
assert.equal(stormLevel({ code: 95, cape: 0, lightning: 0 }), 2, "the model's storm alone");
assert.equal(stormLevel({ code: 95, lightning: 2.5 }), 3);
assert.equal(stormLevel({ code: 99, cape: 600 }), 3);
assert.equal(stormLevel({ lightning: 12 }), 3);
assert.equal(stormLevel({ lightning: 3 }), 2);
assert.equal(stormLevel({ lightning: 1.6 }), 1);
assert.equal(stormLevel({ lightning: .9, code: 61 }), 0, 'a low index in steady rain');
assert.equal(stormLevel({ cape: 2000, precipitationProbability: 10 }), 0, 'instability without rain');
assert.equal(stormLevel({ cape: 900, precipitationProbability: 40 }), 1, 'as the route warnings');
assert.equal(stormLevel({ cape: 1600, precipitation: .3 }), 2);

// A 3×2 grid, west to east then south to north; a storm at one hour holds an hour either side.
const base = Date.UTC(2026, 11, 19) / 1000, time = Array.from({ length: 6 }, (_, i) => base + i * hour);
const place = (lat, lon, storm) => ({ place: [lat, lon], time, code: time.map((_, i) => storm && i === 3 ? 95 : 3), lightning: time.map((_, i) => storm && i === 3 ? 4 : 0) });
const grid = [place(46, 9, false), place(46, 9.1, false), place(46, 9.2, true), place(46.1, 9, false), place(46.1, 9.1, false), place(46.1, 9.2, false)];
const shape = gridShape(grid);
assert.deepEqual([shape.nx, shape.ny, shape.west, shape.east, shape.south, shape.north], [3, 2, 9, 9.2, 46, 46.1]);
assert.ok(Math.abs(shape.dLon - .1) < 1e-9 && Math.abs(shape.dLat - .1) < 1e-9);
assert.deepEqual(stormLevels(grid, (base + 2 * hour) * 1000), [0, 0, 3, 0, 0, 0]);
assert.deepEqual(stormLevels(grid, (base + 4 * hour) * 1000), [0, 0, 3, 0, 0, 0]);
assert.deepEqual(stormLevels(grid, (base + 5 * hour) * 1000), [0, 0, 0, 0, 0, 0]);
assert.deepEqual(stormLevels(grid, (base + 9 * hour) * 1000), [0, 0, 0, 0, 0, 0], 'outside the forecast');
// In words: at the nearest place, else within 25 km.
const levels = stormLevels(grid, (base + 3 * hour) * 1000);
assert.equal(riskAt(grid, levels, [46, 9.2]).text, 'Thunderstorms expected here');
assert.equal(riskAt(grid, levels, [46.1, 9.1]).text, 'Thunderstorms expected nearby');
assert.equal(riskAt(grid, levels, [46.1, 8.5]).text, 'No thunderstorms expected');
// Hail: the model's storm with hail, or a likely storm in very unstable air.
assert.deepEqual(hailFlags(grid, (base + 3 * hour) * 1000), [false, false, false, false, false, false]);
const hailGrid = grid.map((f, i) => ({ ...f, code: f.code.map((c, k) => i === 2 && k === 3 ? 96 : c), cape: time.map((_, k) => i === 0 && k === 3 ? 2500 : 0), precipitation: time.map(() => 1) }));
const hail = hailFlags(hailGrid, (base + 4 * hour) * 1000);
assert.deepEqual(hail, [true, false, true, false, false, false]);
assert.equal(riskAt(hailGrid, stormLevels(hailGrid, (base + 4 * hour) * 1000), [46, 9.2], hail).text, 'Thunderstorms expected here, with hail');
assert.equal(riskAt(grid, levels, [46, 9.2], [false, false, false]).text, 'Thunderstorms expected here');

// Live lightning: about ten minutes late, in five-minute steps; the last hour merged in one request.
const w = liveWindow(Date.UTC(2026, 11, 19, 18, 52, 30));
assert.equal(new Date(w.to).toISOString(), '2026-12-19T18:40:00.000Z');
assert.equal(w.to - w.from, 3600e3);
assert.equal(w.to - w.recent, 900e3);
assert.ok(lightningTiles(w.from, w.to).endsWith('&bbox={bbox-epsg-3857}&time=2026-12-19T17:40:00Z%2F2026-12-19T18:40:00Z'));

// Wind: the ground wind, then the pressure levels above the place's ground, as vectors.
const t0 = base * 1000, one = v => [v, v];
const windPlace = { place: [46, 9], elevation: 1000, time: [base, base + hour], wind: one(10), windDirection: one(180), gusts: one(40),
  wind900: one(99), windDirection900: one(90), height900: one(900), // below the ground: left out
  wind800: one(40), windDirection800: one(270), height800: one(2000),
  wind700: one(60), windDirection700: one(270), height700: one(3000) };
assert.deepEqual(windAt(windPlace, t0, 0), { speed: 10, direction: 180, gusts: 40, ground: true });
const w2500 = windAt(windPlace, t0, 2500);
assert.ok(Math.abs(w2500.speed - 50) < 1e-9 && Math.abs(w2500.direction - 270) < 1e-9 && !w2500.ground);
const low = windAt(windPlace, t0, 1500); // between the ground's southerly 10 and the westerly 40 at 2,000 m
assert.ok(low.direction > 180 && low.direction < 270, `veers from south to west: ${low.direction}`);
assert.equal(windAt(windPlace, t0, 3500), null, 'above the top level');
assert.equal(windAt(windPlace, t0, 600), null, 'deep in the mountain');
assert.equal(windAt(windPlace, t0, 900).ground, true, 'just below the ground: the ground wind');
assert.equal(windAt(windPlace, t0 + 5 * 3600e3, 0), null);
assert.deepEqual([0, 20, 46, 180, 225, 350].map(compassName), ['north', 'north', 'north-east', 'south', 'south-west', 'north']);
assert.equal(windText([windPlace], t0, [46, 9], 2500), '2,500 m: 50 km/h from the west');
assert.equal(windText([windPlace], t0, [46, 9], 0), 'Ground: 10 km/h from the south, gusts 40');
assert.equal(windText([windPlace], t0, [46, 9], 500), '500 m: below the ground here');
assert.deepEqual(windFeatures([windPlace], t0, 2500).features[0], { type: 'Feature', geometry: { type: 'Point', coordinates: [9, 46] }, properties: { speed: 50, direction: 270 } });

// The animation's field: east and north components where the wind blows to, bilinear between places.
const westerly = (lat, lon, speed) => ({ ...windPlace, place: [lat, lon], wind: one(speed), windDirection: one(270) });
const field = windField([westerly(46, 9, 10), westerly(46, 9.1, 30), westerly(46.1, 9, 10), westerly(46.1, 9.1, 30)], t0, 0);
const mid = fieldAt(field, 9.05, 46.05);
assert.ok(Math.abs(mid[0] - 20) < 1e-4 && Math.abs(mid[1]) < 1e-4, `blows east at 20 km/h: ${mid}`);
assert.ok(Math.abs(fieldAt(field, 9, 46)[0] - 10) < 1e-4);
assert.equal(fieldAt(field, 8.9, 46.05), null, 'outside the grid');
const holed = windField([westerly(46, 9, 10), { ...westerly(46, 9.1, 30), wind: [null, null] }, westerly(46.1, 9, 10), westerly(46.1, 9.1, 30)], t0, 0);
assert.equal(fieldAt(holed, 9.05, 46.05), null, 'next to a place without wind');

// Low cloud: layers below 5,000 m with 30 % cover, merged across small gaps.
const deck = cloudBands([{ base: 1100, top: 2350, cover: .95 }, { base: 2500, top: 4800, cover: .6 }, { base: 6200, top: 9000, cover: 1 }, { base: 300, top: 600, cover: .2 }]);
assert.deepEqual(deck, [{ base: 1100, top: 4800, cover: .95 }]);
assert.deepEqual(cloudBands([{ base: 500, top: 1500, cover: .8 }, { base: 2200, top: 3000, cover: .5 }]).length, 2);
assert.deepEqual(cloudBands([]), []);
// The tint: clear below the base and above the top, grey inside, inputs always rising.
const ramp = cloudRamp([{ base: 1000, top: 2000, cover: 1 }, { base: 3000, top: 3050, cover: .5 }]);
const zs = ramp.slice(3).filter((_, i) => i % 2 === 0), colours = ramp.slice(3).filter((_, i) => i % 2 === 1);
assert.ok(zs.every((z, i) => !i || z > zs[i - 1]), `rising: ${zs}`);
const alphaAt = z => { const k = zs.findIndex(v => v >= z); return Number(colours[k].match(/([\d.]+)\)$/)[1]); };
assert.equal(alphaAt(500), 0); assert.equal(alphaAt(1500), .6); assert.equal(alphaAt(2600), 0); assert.ok(alphaAt(3025) > 0); assert.equal(alphaAt(5000), 0);
// In words.
assert.equal(cloudText(null), 'No cloud forecast here');
assert.equal(cloudText([]), 'No cloud on the mountains');
assert.equal(cloudText([{ base: 1100, top: 2350, cover: .9 }]), 'Cloud 1,100–2,350 m, clear above');
assert.equal(cloudText([{ base: 20, top: 900, cover: .5 }]), 'Patchy cloud up to 900 m, clear above');
assert.equal(cloudText([{ base: 550, top: 2350, cover: .9 }, { base: 3500, top: 6000, cover: 1 }]), 'Cloud 550–2,350 m and above 3,500 m');
assert.equal(cloudText([{ base: 0, top: 6000, cover: 1 }]), 'Cloud at every height');

console.log('Terra weather layers: snow tint, forecast steps, line in words, satellite days, storm levels, risk in words, live window, wind profile, wind field and low cloud passed.');
