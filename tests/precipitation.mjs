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
console.log('precipitation: amounts, mixed phases, continuous density, accumulation intervals, wind units/direction and camera projection passed');
