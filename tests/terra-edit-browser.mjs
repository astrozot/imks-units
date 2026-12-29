// Editing a recorded trip walked there and back, with a slow router: the edit
// shows at once, is never lost, and there and back can be told apart.
import assert from 'node:assert/strict';
import { onTheGround, at } from './terra-ground-helper.mjs';
const T = Date.now() - 5 * 3600e3, MIN = 60000, there = Array.from({ length: 9 }, (_, i) => 600 + i * 350);
const xs = [...there, ...there.slice(0, -1).reverse()], store = { log: xs.map((x, i) => [T + i * 4 * MIN, ...at(x, 2000), 8, T, 0]) };
await onTheGround(async ({ page, net, text, shot }) => {
  await page.click('#open-track'); await page.locator('#log-list .log-edit').click(); await text('#route-note', /^Editing/); await page.waitForTimeout(900);
  await page.evaluate(c => window.terraTestMap.jumpTo({ center: c, zoom: 15.5 }), at(1475, 2300)); await page.waitForFunction(() => window.terraTestMap.loaded()); await page.waitForTimeout(500); await shot('there-and-back');
  const features = () => page.evaluate(async () => (await window.terraTestMap.getSource('route').getData()).features.map(f => ({ ...f.properties, coords: f.geometry.coordinates })));
  assert.ok((await page.evaluate(() => window.terraTestMap.queryRenderedFeatures({ layers: ['route-arrows'] }).length)) > 1, 'arrows'); assert.equal((await features()).filter(f => f.time).length, 17);
  // Each side of the path is its own direction: right of the way out (east) is below, of the way back above.
  const screen = c => page.evaluate(c => { const map = window.terraTestMap, p = map.project(c), box = map.getCanvas().getBoundingClientRect(); return [box.left + p.x, box.top + p.y]; }, c), middle = await screen(at(1475, 2000));
  const tapped = async dy => { await page.mouse.click(middle[0], middle[1] + dy); await page.waitForSelector('.edit-menu'); const title = await page.textContent('.edit-menu b'); await page.mouse.click(40, 200); await page.waitForFunction(() => !document.querySelector('.edit-menu')); return title; };
  const clock = i => new Date(T + i * 4 * MIN).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), digits = s => s.replace(/\s?[AP]M/g, '').match(/\d+:(\d+)/g).map(v => v.split(':')[1]);
  assert.deepEqual(digits(await tapped(7)), [clock(2), clock(3)].map(v => v.split(':')[1]), 'out'); assert.deepEqual(digits(await tapped(-7)), [clock(13), clock(14)].map(v => v.split(':')[1]), 'back');
  // Dragged off the paths, with BRouter taking 4 s an answer.
  net.delay = 4000; net.routed = 0;
  const kept = () => page.evaluate(id => new Promise(resolve => { const r = indexedDB.open('terra-trips'); r.onsuccess = () => { const one = r.result.transaction('tracks').objectStore('tracks').get(id); one.onsuccess = () => { r.result.close(); resolve(one.result); }; }; }), T);
  await page.mouse.move(middle[0], middle[1] + 7); await page.mouse.down(); await page.mouse.move(middle[0] + 10, middle[1] + 60, { steps: 4 }); await page.mouse.move(middle[0] + 15, middle[1] + 130, { steps: 4 }); await shot('dragging');
  const dropped = Date.now(); await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector('#route-busy').hidden); await page.waitForFunction(async () => (await window.terraTestMap.getSource('route').getData()).features.filter(f => f.properties.state === 'anchor').length === 18);
  assert.ok(Date.now() - dropped < 1500, `shown after ${Date.now() - dropped} ms`); await shot('tracing');
  for (let i = 0; i < 20 && !(await kept())?.edited; i++) await page.waitForTimeout(50); assert.ok((await kept()).edited && (await kept()).version === 0, 'saved before it is traced');
  assert.ok(Date.now() - dropped < 3500);
  // Done at once: the edit is finished all the same.
  await page.click('#route-edit'); await page.waitForFunction(() => document.querySelector('#route-busy').hidden, null, { timeout: 40000 }); const took = Date.now() - dropped;
  for (let i = 0; i < 40 && (await kept()).version === 0; i++) await page.waitForTimeout(100);
  const last = await kept(); assert.ok(last.version > 0 && last.waypoints.length === 18, 'and kept'); assert.ok(net.routed <= 6, `${net.routed} asked of BRouter`);
  assert.equal(last.waypoints[3][3], 0, 'on the way out'); assert.ok(last.waypoints[3][0] > T + 8 * MIN && last.waypoints[3][0] < T + 12 * MIN);
  net.delay = 0; const again = Date.now(); await page.click('#route-edit'); await text('#route-note', /^Editing/); assert.ok(Date.now() - again < 1500);
  console.log(`(edit finished after ${took} ms, ${net.routed} legs asked)`);
}, { store });
console.log('Terra track editing: at once, saved, directions passed.');
