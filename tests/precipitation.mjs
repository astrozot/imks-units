import assert from 'node:assert/strict';
import { precipitationState, precipitationBudget, precipitationParticle, projectPrecipitation } from '../js/precipitation.js';
import { forecastAt } from '../js/weather.js';
const dry = precipitationState({ precipitation: 0, snowfall: 0, code: 95, precipitationProbability: 100 });
assert.equal(dry.active, false, 'Codes and probability must not invent precipitation');
assert.equal(precipitationState(null).active, false);
assert.equal(precipitationState({rain:.4,snowfall:.7}).rain,.4, 'A partial liquid-only field excludes snow already');
const mixed = precipitationState({ rain: .42, showers: .38, snowfall: .7, precipitation: 1.8, wind: 36, windDirection: 270 });
assert.equal(mixed.rain, .8); assert.equal(mixed.snow, .7);
assert.ok(Math.abs(mixed.wind[0] - 10) < 1e-10); assert.ok(Math.abs(mixed.wind[1]) < 1e-10);
assert.equal(precipitationState({ precipitation: 2, snowfall: .7 }).rain, 1);
assert.equal(precipitationState({ precipitation: 10, code: 75 }).snow, 7);
assert.equal(precipitationState({ precipitation: 10, code: 75 }).rain, 0);
assert.equal(precipitationState({ precipitation: 0, code: 51 }).drizzle, true);
for (const rate of [.00001, .01, .1, 1, 10, 100]) {
  assert.ok(precipitationBudget(rate) > 0);
  assert.ok(precipitationBudget(rate + .000001) > precipitationBudget(rate), 'Continuous intensity, no categories');
}
assert.ok(precipitationBudget(.1,false,1,true)>precipitationBudget(.1,false), 'Drizzle contains more small drops per unit water');
const time = [1000, 4600, 8200], f = { time, rain: [0, .37, .82], showers: [0, .11, .13], snowfall: [0, .7, 0], wind: [36,36,36], windDirection: [350,10,30] };
const halfway = forecastAt(f, 2800e3);
assert.equal(halfway.rain, .37, 'Use the amount of the containing accumulation interval');
assert.equal(halfway.snowfall, .7); assert.equal(halfway.windDirection, 0, 'Direction crosses north by the short arc');
assert.equal(forecastAt(f, 4600e3).rain, .37);
assert.equal(forecastAt(f, 4600e3 + 1).rain, .82);
assert.equal(forecastAt(f, 8200e3 + 1), null);
// A south-facing camera: east is screen-left; turning north reverses it.
const south = { W: 800, H: 600, radius: 600, rotation: [1,0,0,0,0,1,0,-1,0] }, north = { ...south, rotation: [-1,0,0,0,0,1,0,1,0] };
assert.ok(projectPrecipitation([1,-10,0],south).x < 400);
assert.ok(projectPrecipitation([1,10,0],north).x > 400);
const still = precipitationState({ rain: 1, snowfall: 1, wind: 0, windDirection: 0 });
for(const snow of [true,false])for(let i=0;i<100;i++) {
  const a=precipitationParticle(i,snow,still,0),b=precipitationParticle(i,snow,still,1);
  assert.ok(a.position.every(Number.isFinite)); assert.ok(b.position.every(Number.isFinite));
  assert.ok(a.velocity[2]<0); assert.ok(Math.abs(a.velocity[0])<1e-12); assert.ok(Math.abs(a.velocity[1])<1e-12);
}
const a=precipitationParticle(20,false,mixed,.1),b=precipitationParticle(20,false,mixed,.11);
assert.ok(Math.abs(b.position[0]-a.position[0]-.1)<1e-9, 'Eastward forecast wind advects drops in metres per second');
// Wet streets: 30 hours; 2 mm fall in the tenth.
{
  const { streetWetness } = await import('../js/precipitation.js'), fill = v => Array(30).fill(v), day = (more = {}) => ({ time: fill(0).map((_, i) => i * 3600), precipitation: fill(0).with(10, 2), rain: fill(0).with(10, 2), showers: fill(0), snowfall: fill(0), code: fill(3), temperature: fill(4), humidity: fill(92), wind: fill(4), cloud: fill(100), day: fill(0), ...more });
  const at = (f, hour) => streetWetness(f, hour * 3600e3), winter = day(), summer = day({ temperature: fill(28), humidity: fill(40), wind: fill(12), cloud: fill(20), day: fill(1) });
  assert.equal(at(winter, 9), 0, 'dry before the rain'); assert.equal(at(winter, 10), 1, 'wet after it');
  assert.ok(at(winter, 9.5) > .9, 'soon after it begins');
  assert.ok(at(winter, 18) > .9, 'all night in winter'); assert.ok(at(summer, 10.3) > 0 && at(summer, 13) === 0, 'dry within hours in summer');
  for (let h = 9; h < 14; h += .1) assert.ok(at(summer, h) >= 0 && at(summer, h) <= 1);
  const snow = { precipitation: fill(0).with(10, 2), rain: fill(0), snowfall: fill(0).with(10, 1.4), code: fill(73) };
  assert.equal(at(day({ ...snow, temperature: fill(-5) }), 10), 0, 'snow that stays does not wet'); assert.ok(at(day({ ...snow, temperature: fill(2) }), 10) > .9, 'melting snow does');
  assert.equal(streetWetness(null, 0), 0); assert.ok(at({ time: [0, 3600], precipitation: [null, 1] }, 1) > .9, 'with what an old forecast has');
}
// How murky the air is, and the flakes and drops around a lamp.
{
  const { murkOf, besideLamp } = await import('../js/precipitation.js');
  assert.equal(murkOf(null), 0); assert.equal(murkOf({ rain: 0, snow: 0, visibility: null }), 0, 'clear air');
  assert.ok(murkOf({ rain: 1, snow: 0 }) < murkOf({ rain: 20, snow: 0 }) && murkOf({ rain: 1, snow: 0 }) < murkOf({ rain: 0, snow: 1 }), 'heavier rain, and snow, more');
  assert.equal(murkOf({ rain: 0, snow: 0, visibility: 100 }), 1, 'fog');
  for (let i = 0; i < 200; i++) { const q = besideLamp(precipitationParticle(i, true, still, i * .37), { at: [30, -40, 6] }).position; assert.ok(Math.abs(q[0] - 30) <= 6.26 && Math.abs(q[1] + 40) <= 6.26 && Math.abs(q[2] - 4.5) <= 6.26, q.join()); }
}
// Fog from the visibility: none in clear air, thicker and shallower as it falls.
{
  const { fogOf } = await import('../js/precipitation.js'), at = visibility => fogOf({ visibility });
  // Dry air has no fog, whatever the visibility says (Pinzolo, 2027-01-04: 820 m at 45 %).
  const seen = (humidity, more = {}) => precipitationState({ visibility: 820, humidity, ...more }).visibility;
  assert.equal(fogOf(precipitationState({ visibility: 820, humidity: 45 })), null, 'no fog in dry air');
  assert.equal(seen(95), 820); assert.equal(seen(null), 820, 'unknown humidity'); assert.ok(seen(75) > seen(80) && seen(80) > 820, 'fog comes in smoothly');
  assert.equal(seen(45, { snowfall: 1, precipitation: 1.4 }), 820, 'falling snow hides in dry air too'); assert.equal(precipitationState({ visibility: 3e4, humidity: 45 }).visibility, 3e4);
  // Without a code of fog the mountains stay in sight; between two hours that comes smoothly.
  assert.equal(seen(95, { code: 1 }), 6000, 'mist at most'); assert.equal(seen(95, { code: 45 }), 820); assert.equal(seen(95, { code: 48 }), 820);
  assert.equal(seen(95, { code: 61, rain: 1, showers: 0 }), 820, 'rain hides as before'); assert.equal(precipitationState({ visibility: 8000, humidity: 95, code: 1 }).visibility, 8000);
  const hours = { time: [0, 3600], code: [1, 45], visibility: [820, 820], humidity: [95, 95] }, then = s => precipitationState(forecastAt(hours, s * 1000)).visibility;
  assert.ok(Math.abs(then(0) - 6000) < 1 && Math.abs(then(3600) - 820) < 1 && then(1) > 5900 && then(900) > then(1800) && then(1800) > then(3500), 'no jump between hours');
  assert.equal(fogOf(null), null); assert.equal(at(null), null); assert.equal(at(10e3), null); assert.ok(at(9900).density < 1e-5, 'begins from nothing');
  for (const [a, b] of [[8000, 3000], [3000, 900], [900, 200]]) assert.ok(at(a).density < at(b).density && at(a).depth >= at(b).depth);
  assert.ok(Math.abs(Math.exp(-(at(400).density + 3.912 / 10e3) * 400) - .02) < .001, 'at the visibility 2 % of the contrast is left');
}
// Names fade with what fog and rain hide.
{
  const { shownThrough } = await import('../js/precipitation.js'), { labelCandidates } = await import('../terra/pano-overlay.js'), fog = { visibility: 400 }, up = a => Math.sin(a * Math.PI / 180);
  assert.equal(shownThrough(null), null); assert.equal(shownThrough({ visibility: null }), null); assert.equal(shownThrough({ visibility: 15e3 }), null);
  const near = shownThrough(fog);
  assert.ok(near(0, 50) === 1 && near(0, 200) < 1 && near(0, 300) < near(0, 200) && near(.1, 5000) === 0, 'the farther, the fainter');
  assert.ok(near(up(90), Infinity) > near(up(40), Infinity) && near(up(5), Infinity) === 0, 'stars overhead through less of it than low ones');
  const high = shownThrough(fog, 900); assert.ok(high(.05, 5000) > .95 && high(-.3, 3000) < .5, 'from above it the summits show, the valley does not');
  const rain = shownThrough({ active: true, rain: 5, snow: 0, visibility: 3000 }); assert.ok(rain(0, 500) === 1 && rain(.1, 4000) === 0 && rain(.5, Infinity) === 1);
  const peaks = [['far', 9000, 3000], ['close', 180, 900], ['wanted', 8000, 2000]].map(([key, distance, elevation]) => ({ key, name: key, code: 0, distance, elevation, vector: [0, 1, 0] }));
  const named = seen => labelCandidates(peaks, () => ({ x: 50, y: 50 }), { box: [0, 0, 100, 100], selected: 'wanted', seen }).map(c => [c.f.key, c.alpha]);
  assert.deepEqual(named(null).map(c => c[0]), ['wanted', 'far', 'close']); assert.ok(named(null).every(c => c[1] === undefined));
  const dim = named((v, distance) => near(v[2], distance)); assert.deepEqual(dim.map(c => c[0]), ['wanted', 'close', 'far']); assert.ok(dim[0][1] === undefined && dim[2][1] === .6);
}
console.log('precipitation: wet streets, amounts, mixed phases, continuous density, accumulation intervals, wind units/direction and camera projection passed');
