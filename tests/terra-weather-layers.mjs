// Terra's snow and thunderstorm layers: the tint around the snow line,
// forecast steps, the line in words, the satellite days, storm levels, the
// risk in words and the live lightning window.
import assert from 'node:assert/strict';
import { snowRamp, forecastSteps, lineText, satelliteDates, ahead, stormLevel, stormLevels, hailFlags, gridShape, riskAt, windAt, windText, windFeatures, flowAt, compassName, when, chanceColor, chanceText, rainText, windField, fieldAt, cloudBands, cloudText, liveWindow, lightningTiles, fogLevel, fogLevels, fogText, snowCoverOf, snowColor, lightningPixels, LIGHTNING_COLORS, crossLattice, crossFeatures, lightningImage, failText, gridServes } from '../terra/weather-layers.js';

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

// Live lightning: 15 minutes late, in five-minute steps; the last hour in two lists of times that miss and repeat none, short enough for the server.
const w = liveWindow(Date.UTC(2026, 11, 19, 18, 52, 30));
assert.equal(new Date(w.to).toISOString(), '2026-12-19T18:35:00.000Z');
assert.equal(w.to - w.from, 3600e3);
assert.equal(w.to - w.recent, 900e3);
assert.ok(lightningTiles(w.recent, w.to).endsWith('&bbox={bbox-epsg-3857}&time=2026-12-19T18:25:00Z,2026-12-19T18:30:00Z,2026-12-19T18:35:00Z'));
{
  const lists = [[w.from, w.recent], [w.recent, w.to]].map(([a, b]) => lightningTiles(a, b).split('&time=')[1].split(',').map(Date.parse));
  assert.deepEqual(lists.map(l => l.length), [9, 3]); assert.deepEqual(lists.flat(), Array.from({ length: 12 }, (_, i) => w.from + (i + 1) * 300e3));
}

// A weekday is enough for the next days; a week ahead the date is needed.
const dated = days => /\b31\b/.test(when(Date.UTC(2026, 11, 31, 12), Date.UTC(2026, 11, 31 - days, 12)));
assert.deepEqual([dated(3), dated(7)], [false, true]);

// Rain and its chance: nothing under 5 %, deeper with more, and no colour for bytes that are no percentage.
assert.deepEqual([NaN, 0, 5, 101, 255].map(chanceColor), Array(5).fill([0, 0, 0, 0]));
assert.ok(chanceColor(100)[3] > chanceColor(50)[3] && chanceColor(50)[3] > chanceColor(10)[3] && chanceColor(10)[3] > 0);
assert.deepEqual([chanceText(null), chanceText(59.6), rainText(.05), rainText(3.14), rainText(12.4)], ['No rain forecast here', 'Chance of rain here: 60 %', 'No rain here', 'Rain or snow here: 3.1 mm/h', 'Rain or snow here: 12 mm/h']);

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

// The animation's field: east and north components where the wind blows to, bilinear between places.
const westerly = (lat, lon, speed) => ({ ...windPlace, place: [lat, lon], wind: one(speed), windDirection: one(270) });
const field = windField([westerly(46, 9, 10), westerly(46, 9.1, 30), westerly(46.1, 9, 10), westerly(46.1, 9.1, 30)], t0, 0);
import { trails, pace } from '../terra/wind-flow.js';
const mid = fieldAt(field, 9.05, 46.05);
assert.ok(Math.abs(mid[0] - 20) < 1e-4 && Math.abs(mid[1]) < 1e-4, `blows east at 20 km/h: ${mid}`);
assert.ok(Math.abs(fieldAt(field, 9, 46)[0] - 10) < 1e-4);
assert.equal(fieldAt(field, 8.9, 46.05), null, 'outside the grid');
// Arrows fill the view at any zoom, a constant distance apart, and stay put when it pans.
const arrows = windFeatures(field, [8.9, 45.9, 9.2, 46.2], 12).features, places = arrows.map(f => f.geometry.coordinates);
assert.ok(arrows.length > 4 && arrows.every(f => f.properties.direction === 270 && f.properties.speed >= 10 && f.properties.speed <= 30));
const step12 = 360 * 76 / (512 * 2 ** 12);
assert.ok(Math.abs([...new Set(places.map(p => p[0]))].sort((a, b) => a - b).reduce((d, x, i, a) => i ? Math.min(d, x - a[i - 1]) : d, 1) - step12) < 1e-4);
const panned = new Set(windFeatures(field, [9.03, 45.9, 9.3, 46.2], 12).features.map(f => f.geometry.coordinates.join()));
assert.ok(places.filter(p => p[0] > 9.03 + step12).every(p => panned.has(p.join())));
assert.ok(windFeatures(field, [8.9, 45.9, 9.2, 46.2], 18).features.length <= 900);
// Terra's own: every other row half a cell aside, one in nine with its speed, the same ones after panning.
{
  const own = { cell: 42, max: 4000, stagger: true, labels: true }, of = west => windFeatures(field, [west, 45.9, west + .3, 46.2], 12, own).features.filter(f => f.properties.label).map(f => f.geometry.coordinates), all = windFeatures(field, [8.9, 45.9, 9.2, 46.2], 12, own).features, first = of(8.9), moved = new Set(of(8.97).map(String));
  assert.ok(Math.abs(first.length / all.length - 1 / 9) < .04, `${first.length} of ${all.length}`);
  assert.ok(first.filter(p => p[0] > 8.98).every(p => moved.has(String(p))));
}
assert.deepEqual(windFeatures(field, [20, 45.9, 21, 46.2], 12).features, [], 'a view beside the grid');
// The moving wind: around a vortex the way turns a little at a time, and a turn closes; with the nearest point only it had corners.
{
  const n = 9, flow = Float32Array.from({ length: n * n * 3 }, (_, k) => { const i = Math.floor(k / 3), x = i % n - 4, y = Math.floor(i / n) - 4; return [-y, x, Math.hypot(x, y)][k % 3]; });
  let x = 5.5, y = 4, before = null, most = 0; const dt = .05;
  for (let i = 0; i < Math.round(2 * Math.PI / dt); i++) { const v = flowAt(flow, n, n, x, y), m = flowAt(flow, n, n, x + v[0] * dt / 2, y + v[1] * dt / 2), way = Math.atan2(m[1], m[0]); if (before !== null) most = Math.max(most, Math.abs(Math.atan2(Math.sin(way - before), Math.cos(way - before)))); before = way; x += m[0] * dt; y += m[1] * dt; }
  assert.ok(most < .06, `turns by ${most}`); assert.ok(Math.hypot(x - 5.5, y - 4) < .05, 'the turn closes');
  flow.fill(NaN, 0, 3); assert.equal(flowAt(flow, n, n, .2, .2), null); assert.ok(flowAt(flow, n, n, .8, .8).every(Number.isFinite)); assert.equal(flowAt(flow, n, n, 8.1, 3), null); assert.deepEqual(flowAt(flow, n, n, 8, 8), [-4, 4, Math.fround(Math.hypot(4, 4))]);
}
const holed = windField([westerly(46, 9, 10), { ...westerly(46, 9.1, 30), wind: [null, null] }, westerly(46.1, 9, 10), westerly(46.1, 9.1, 30)], t0, 0);
assert.equal(fieldAt(holed, 9.05, 46.05), null, 'next to a place without wind');
// The trails of the wind in motion: whole from the start, each link a step long, and as dense everywhere after a move.
{
  let seed = 1; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, W = 800, H = 600, N = 6000;
  const all = trails((out, x, y) => { if (!(x >= 0 && y >= 0 && x <= W && y <= H)) return false; out[0] = 60; out[1] = 0; out[2] = 40; return true; }, random), at = (k, p) => (all.row(k) * all.count + p) * 4;
  const spread = () => { const n = new Float64Array(4); for (let p = 0; p < N; p++) { const o = at(0, p), x = all.nodes[o], y = all.nodes[o + 1]; if (x < W && y < H) n[(x >= W / 2) + 2 * (y >= H / 2)]++; } return n; };
  const long = () => { let n = 0; for (let p = 0; p < N; p++) n += all.nodes[at(0, p)] - all.nodes[at(20, p)] > 40; return n; };
  all.fit(N, W, H); assert.ok(long() > N * .7, 'whole trails at once'); assert.ok(spread().every(n => n > N * .2));
  for (let s = 0; s < 200; s++) { all.step(); for (let p = 0; p < N; p += 97) { const a = at(0, p), b = at(1, p), d = all.nodes[a] - all.nodes[b]; if (all.nodes[a + 3]) assert.ok(d > -1e-3 && d < 3.001); } }
  assert.ok(spread().every(n => n > N * .15), 'they do not run out');
  // Zoomed out to a quarter in the middle; moved half a screen; zoomed in.
  for (const m of [[.5, 0, 0, .5, W / 4, H / 4], [1, 0, 0, 1, W / 2, 0], [2, 0, 0, 2, -W / 2, -H / 2]]) { const held = all.nodes[at(0, 0)]; all.fit(N, W, H, m); assert.ok(Number.isFinite(held) && all.count === N && all.nodes.every(Number.isFinite)); assert.ok(spread().every(n => n > N * .2), `even after ${m}: ${spread()}`); assert.ok(long() > N * .4); }
  assert.ok(pace(5) > 10 && pace(60) > 2 * pace(20) && pace(60) < 80);
}

// Low cloud: layers below 5,000 m with 30 % cover, merged across small gaps.
const deck = cloudBands([{ base: 1100, top: 2350, cover: .95 }, { base: 2500, top: 4800, cover: .6 }, { base: 6200, top: 9000, cover: 1 }, { base: 300, top: 600, cover: .2 }]);
assert.deepEqual(deck, [{ base: 1100, top: 4800, cover: .95 }]);
assert.deepEqual(cloudBands([{ base: 500, top: 1500, cover: .8 }, { base: 2200, top: 3000, cover: .5 }]).length, 2);
assert.deepEqual(cloudBands([]), []);
// In words.
assert.equal(cloudText(null), 'No cloud forecast here');
assert.equal(cloudText([]), 'No cloud on the mountains');
assert.equal(cloudText([{ base: 1100, top: 2350, cover: .9 }]), 'Cloud 1,100–2,350 m, clear above');
assert.equal(cloudText([{ base: 20, top: 900, cover: .5 }]), 'Patchy cloud up to 900 m, clear above');
assert.equal(cloudText([{ base: 550, top: 2350, cover: .9 }, { base: 3500, top: 6000, cover: 1 }]), 'Cloud 550–2,350 m and above 3,500 m');
assert.equal(cloudText([{ base: 0, top: 6000, cover: 1 }]), 'Cloud at every height');

// Fog: visibility first, then low overcast; the nearest place in words.
assert.equal(fogLevel({ visibility: 400, cloudLow: 100 }), 3);
assert.equal(fogLevel({ visibility: 3000, cloudLow: 10 }), 2);
assert.equal(fogLevel({ visibility: 20000, cloudLow: 95 }), 1);
assert.equal(fogLevel({ visibility: 20000, cloudLow: 50 }), 0);
assert.equal(fogLevel({}), 0);
const fogT = Date.UTC(2026, 11, 19, 6) / 1000;
const foggy = [{ place: [45.5, 9.2], time: [fogT], visibility: [300], cloudLow: [100] }, { place: [46, 9.2], time: [fogT], visibility: [24000], cloudLow: [20] }];
assert.deepEqual(fogLevels(foggy, fogT * 1000), [3, 0]);
assert.deepEqual(fogLevels(foggy, fogT * 1000 + 3600e3), [0, 0], 'outside the forecast');
assert.equal(fogText(foggy, [3, 0], [45.52, 9.21]), 'Fog here (visibility under 1 km)');
assert.equal(fogText(foggy, [3, 0], [45.98, 9.2]), 'No fog here');

// Snow from space: NASA's palette back to cover, then one rising ramp.
assert.equal(snowCoverOf(240, 240, 128, 255), 1);
assert.equal(snowCoverOf(240, 133, 133, 255), 99);
assert.equal(snowCoverOf(255, 0, 0, 255), 100);
assert.equal(snowCoverOf(240, 187, 130, 255), 50);
assert.equal(snowCoverOf(200, 200, 200, 255), 0, 'not a snow colour');
assert.equal(snowCoverOf(255, 0, 0, 0), 0, 'transparent');
assert.deepEqual(snowColor(0), [0, 0, 0, 0]);
const blues = [1, 30, 60, 99, 100].map(snowColor);
assert.ok(blues.every((c, i) => !i || (c[2] <= blues[i - 1][2] && c[3] >= blues[i - 1][3])), 'deeper and more opaque with more snow');
assert.ok(blues[4][3] - blues[3][3] < 5, 'no jump at full cover');

// Lightning: flash pixels in our colour, deeper with more flashes, widened by one pixel.
{
  const w = 5, h = 5, data = new Uint8ClampedArray(w * h * 4), set = (x, y, rgba) => data.set(rgba, (y * w + x) * 4);
  set(1, 1, [255, 255, 204, 255]); set(3, 3, [128, 0, 38, 255]);
  lightningPixels(data, w, h, LIGHTNING_COLORS.hour);
  const at = (x, y) => [...data.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];
  assert.deepEqual(at(1, 1), [...LIGHTNING_COLORS.hour[0], 255], 'one flash: the light colour');
  assert.deepEqual(at(3, 3), [...LIGHTNING_COLORS.hour[1], 255], 'many: the deep colour');
  assert.equal(at(0, 0)[3], 200, 'widened');
  assert.equal(at(4, 0)[3], 0, 'far from any flash');
}

// Lightning over the rain: crosses on a lattice fixed to the map, one a cell with a flash.
{
  const l = crossLattice([10.8, 46.6, 10.9, 46.65], 12.6), moved = crossLattice([10.81, 46.605, 10.91, 46.655], 12.2);
  assert.equal(moved.size, l.size, 'one cell size for the whole zoom');
  assert.ok(Math.abs(moved.minx / l.size - Math.round(moved.minx / l.size)) < 1e-9 && Math.abs(l.minx / l.size - Math.round(l.minx / l.size)) < 1e-9, 'cells snapped to the map: a pan keeps the crosses in place');
  assert.ok(Math.abs(l.size / (2 * Math.PI * 6378137 / (512 * 4096)) - 11) < 1e-9, 'eleven screen pixels a cell at zoom 12');
  assert.ok(l.maxx >= 1213430 && l.minx <= 1202262, 'covers the view');
  const tilted = crossLattice([0, 30, 40, 60], 12);
  assert.ok(tilted.cols <= 150 && tilted.rows <= 150, 'a wide (tilted) view: bigger cells, not a huge picture');
  const url = lightningImage(0, 3600e3, l, 3);
  assert.ok(url.includes(`width=${l.cols * 3}&height=${l.rows * 3}`) && url.includes(`bbox=${l.minx.toFixed(1)},`), url);
  // 2×2 cells, 3 pixels each: a flash pixel of the last hour in the top-left cell, a recent one in the bottom-right.
  const g = { ...l, cols: 2, rows: 2, maxy: l.miny + 2 * l.size }, img = () => new Uint8ClampedArray(6 * 6 * 4), hour = img(), recent = img();
  hour[(1 * 6 + 2) * 4 + 3] = 255; recent[(5 * 6 + 3) * 4 + 3] = 255; hour[(4 * 6 + 0) * 4 + 3] = 30;
  const f = crossFeatures(g, hour, recent, 3).features;
  assert.deepEqual(f.map(x => x.properties.kind), ['hour', 'recent'], 'faint pixels are not flashes');
  assert.ok(f[0].geometry.coordinates[1] > f[1].geometry.coordinates[1] && f[0].geometry.coordinates[0] < f[1].geometry.coordinates[0], 'rows from the north');
}

// Why a forecast failed, and whether a grid still serves the centre.
assert.equal(failText('the wind forecast', { status: 429 }), "Open-Meteo's free request limit is reached for now: the wind forecast will be back later.");
assert.match(failText('the wind forecast', { status: 'timeout' }), /^The wind forecast took too long/);
assert.equal(failText('the wind forecast', null, false), 'The wind forecast needs a connection, or a saved area here.');
assert.equal(failText('the wind forecast', new Error('x')), 'The wind forecast is not available right now.');
assert.ok(gridServes({ centre: [46, 9] }, [46.1, 9.1], 20));
assert.ok(!gridServes({ centre: [46, 9] }, [46.3, 9], 20));
assert.ok(gridServes({ bounds: [8.5, 45.5, 9.5, 46.5] }, [46, 9], 1), 'saved grid: its bounds');
assert.ok(!gridServes(null, [46, 9], 20));

{
  const { temperatureText } = await import('../terra/weather-layers.js');
  assert.equal(temperatureText(null), 'No temperature forecast here'); assert.equal(temperatureText(-.3), 'Temperature here: 0 °C'); assert.equal(temperatureText(-6.6, 1840), 'Temperature here: −7 °C at 1,850 m');
}

// From a pack: visibility between its places, low cloud, none outside; and
// the places around a map centre for the snow line.
{
  const { packFog, packSamples } = await import('../terra/weather-layers.js'), { visibilityCode, snowCode, groundCode, NONE } = await import('../terra/weather-pack.js');
  const line = { west: 0, south: 45, dLon: 1, dLat: 1, nx: 5, ny: 2 }, two = row => Uint8Array.from([...row, ...row]);
  const cloud = { grid: line, planes: [two([100, 100, 100, 100, 100]), two([0, 0, 0, 90, NONE])] }, seen = { grid: { ...line, dLon: 2, nx: 2 }, planes: [two([visibilityCode(200), visibilityCode(20000)])] };
  assert.deepEqual([...packFog(cloud, seen)].slice(0, 5), [3, 2, 0, 1, NONE]); assert.deepEqual([...packFog(cloud, null)].slice(0, 5), [0, 0, 0, 1, NONE]);
  const fine = { west: 9, south: 45, dLon: .05, dLat: .05, nx: 41, ny: 41 }, depth = Uint8Array.from({ length: 41 * 41 }, (_, k) => snowCode(k % 41 > 20 ? 40 : 0)), ground = Uint8Array.from({ length: 41 * 41 }, (_, k) => groundCode((k % 41) * 100));
  const samples = packSamples({ grid: fine, planes: [depth] }, ground, [46, 10]);
  assert.ok(samples.length > 60 && samples.length < 110 && samples.every(p => p.snowy === p.h > 2000), `${samples.length} places`);
  assert.equal(packSamples({ grid: fine, planes: [depth] }, ground, [60, 10]).length, 0);
}
console.log('Terra weather layers: snow tint, forecast steps, line in words, satellite days and colours, storm levels, risk in words, live window and colours, wind profile, wind field, fog, cloud heights and failures passed.');
