// Terra's recorder on the ground: the location button adds no point, Stop and
// Pause wait for a good position, and their times can be corrected.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { onTheGround, at } from './terra-ground-helper.mjs';
const near = (entry, x, y) => Math.hypot(entry[1] - at(x, y)[0], entry[2] - at(x, y)[1]) < 2e-5;
await onTheGround(async ({ page, context, text, stand, log, shot, ready }) => {
  await page.click('#open-track'); await page.click('#rec-start'); await text('#rec-chip-text', /1 point/);
  await page.locator('#log-sheet [data-close]').click();
  // Where am I, after moving the map: no point.
  await page.click('#locate'); await stand(1300, 2000); await page.waitForTimeout(1500);
  assert.equal((await log()).length, 1, 'the location button only shows where you are');
  assert.ok(await page.isVisible('#rec-add')); await shot('recording');
  await page.click('#rec-add'); await text('#rec-chip-text', /2 points/);
  // Paused with a poor position: it waits, then the stretch ends there, at the time of the tap.
  await stand(1500, 2000, 120); await page.waitForTimeout(300);
  await page.click('#open-track'); const tapped = Date.now(); await page.click('#rec-pause');
  await text('#rec-chip-text', /Keep Terra open/); await text('#notice', /Keep Terra open a moment/); await shot('waiting');
  await page.waitForTimeout(1200); await stand(1700, 2000, 6); await text('#rec-chip-text', /Paused · 3 points/);
  let list = await log(); assert.ok(near(list[2], 1700, 2000)); assert.ok(Math.abs(list[2][0] - tapped) < 900, `${list[2][0] - tapped}`);
  // Terra closed and opened while it still looks for the end: it goes on.
  await page.click('#rec-resume'); await text('#rec-chip-text', /4 points/);
  await stand(1900, 2000, 200); await page.waitForTimeout(300); await page.click('#rec-stop'); await text('#rec-title', /Stopped/);
  assert.ok(await page.isVisible('#rec-finish')); await page.reload(); await ready(); await text('#rec-chip-text', /Keep Terra open/);
  await stand(1950, 2000, 8); await text('#notice', /Trip saved: 5 points/); assert.ok(await page.isHidden('#rec-chip'));
  list = await log(); assert.ok(near(list[4], 1950, 2000));
  // Not found: finished without it.
  await page.click('#open-track'); await page.click('#rec-start'); await text('#rec-chip-text', /1 point/); await stand(1950, 2300, 300); await page.waitForTimeout(300);
  await page.click('#rec-stop'); await page.click('#rec-finish'); assert.ok(await page.isHidden('#rec-chip')); assert.equal((await log()).length, 6);
}, {});
// A trip of this morning: paused at 9:20 though there since 9:10; stopped late, on the way home.
const day = new Date(); day.setHours(0, 0, 0, 0); const T = day.getTime() - 86400e3 + 9 * 3600e3, MIN = 60000, f = (m, x, y, gap = 0) => [T + m * MIN, ...at(x, y), 8, T, gap];
await onTheGround(async ({ page, text, log, shot }) => {
  await page.click('#open-track'); await page.click('.log-clock'); await page.waitForSelector('.log-times'); await shot('times');
  const minutes = async () => (await log()).map(e => (e[0] - T) / MIN), set = async (kind, value) => { await page.fill(`.log-times input[data-event="${kind}"]`, value); await page.click('.log-times button:has-text("Save"):visible'); };
  await page.click('.log-times button:has-text("There since")'); await text('#notice', /^Paused at .*corrected/);
  assert.deepEqual(await minutes(), [0, 10, 40, 50, 60]);
  await set('resume', '09:35'); await text('#notice', /^Resumed at .*corrected/); assert.deepEqual(await minutes(), [0, 10, 35, 40, 50, 60]);
  await set('stop', '09:55'); await text('#notice', /^Stopped at .*corrected/); assert.deepEqual(await minutes(), [0, 10, 35, 40, 50, 55]);
  await page.click('#notice button'); await page.waitForFunction(() => document.querySelector('.log-times input[data-event="stop"]')?.value === '10:00'); assert.deepEqual(await minutes(), [0, 10, 35, 40, 50, 60]);
  await set('stop', '08:00'); await text('#notice', /Choose a time between/); assert.deepEqual(await minutes(), [0, 10, 35, 40, 50, 60]);
  await page.click('#log-list .log-trip'); await text('#route-note', /likely walk/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
}, { store: { log: [f(0, 1000, 2000), f(10, 1500, 2000), f(20, 1500, 2004), f(40, 1800, 2000, 1), f(50, 2000, 2200), f(60, 2000, 2500)] } });
// Finished trips are in the large storage, the one being recorded in the small one. A point
// that cannot be stored is said; the trip is still saved when it stops.
await onTheGround(async ({ page, text, stand, log, shot, ready }) => {
  const small = () => page.evaluate(() => JSON.parse(localStorage.getItem('terra:log')).length);
  await page.waitForFunction(() => localStorage.getItem('terra:log') === '[]'); assert.equal((await log()).length, 3);
  await page.click('#open-track'); await page.waitForSelector('#log-list .log-trip'); await page.click('#rec-start'); await text('#rec-chip-text', /1 point/); assert.equal(await small(), 1);
  await page.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (key === 'terra:log' && value.length > (this.getItem(key)?.length ?? 0)) throw new DOMException('Full', 'QuotaExceededError'); return set.call(this, key, value); }; });
  await stand(1400, 2000); await page.click('#rec-now'); await text('#rec-chip-text', /^Not saved: storage full/); await text('#notice', /The track is not being saved/); await text('#rec-detail', /export the trip before closing/); assert.equal(await small(), 1); await shot('unsaved');
  await page.click('#rec-stop'); await text('#notice', /Trip saved: 2 points/); assert.ok(await page.isHidden('#rec-chip')); assert.equal(await small(), 0);
  await page.reload(); await ready(); assert.equal((await log()).length, 5); await page.click('#open-track'); await page.waitForFunction(() => document.querySelectorAll('#log-list .log-trip').length === 2);
}, { store: { log: [f(0, 1000, 2000), f(10, 1500, 2000), f(20, 1500, 2004)] } });
// The trip list: two trips, the later first.
await onTheGround(async ({ page, shot }) => {
  await page.click('#open-track'); await page.locator('#log-list').scrollIntoViewIfNeeded(); await shot('trips');
  // Every operation is an icon with a name; the export is of its own trip only.
  const buttons = await page.locator('#log-list li').first().locator('button:not(.log-trip)').evaluateAll(all => all.map(b => [b.textContent, !!b.querySelector('svg use'), b.getAttribute('aria-label')]));
  assert.equal(buttons.length, 5); assert.ok(buttons.every(([text, svg, label]) => text === '' && svg && label), JSON.stringify(buttons));
  await page.evaluate(() => { navigator.canShare = () => false; });
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#log-list .log-export').first().click()]);
  const gpx = await fs.readFile(await download.path(), 'utf8');
  assert.match(download.suggestedFilename(), /^terra-trip-\d{4}-\d\d-\d\d\.gpx$/); assert.equal((gpx.match(/<trkpt/g) || []).length, 6, 'only this trip');
  await page.locator('#log-list .log-remove').first().click(); await shot('armed'); assert.equal(await page.locator('#log-list .log-remove').first().textContent(), 'Again');
  await page.waitForFunction(() => document.querySelector('#log-list .log-remove').querySelector('svg'));
  for (const width of [390, 320]) { await page.setViewportSize({ width, height: 844 }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#log-list').scrollWidth <= document.querySelector('#log-list').clientWidth), true, `fits ${width}`); await shot(`trips-${width}`); }
}, { store: { log: [[T - 1440 * MIN, ...at(1000, 2000), 8, T - 1440 * MIN, 0], [T - 1380 * MIN, ...at(1500, 2000), 8, T - 1440 * MIN, 0], f(0, 1000, 2000), f(10, 1500, 2000), f(20, 1500, 2004), f(40, 1800, 2000, 1), f(50, 2000, 2200), f(60, 2000, 2500)] } });
console.log('Terra recorder: position asked without a point, waiting for the end of a stretch, corrected times, both storages and a full one passed.');
