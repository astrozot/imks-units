// Terra without a connection and without any saved area: places looked at
// before still have their map, routes and traced trips.
import assert from 'node:assert/strict';
import { onTheGround, at } from './terra-ground-helper.mjs';
await onTheGround(async ({ page, context, net, text, ready, shot }) => {
  // Looked at from z12.6: its detailed tiles are kept too.
  for (let i = 0; i < 100 && ![[0, 0], [1, 0], [0, 1], [-1, -1]].every(([x, y]) => net.tiles.has(`14/${8686 + x}/${5837 + y}`)); i++) await page.waitForTimeout(100);
  assert.ok(net.tiles.has('14/8686/5837') && net.tiles.has('14/8685/5836'), [...net.tiles].join(' '));
  await page.waitForTimeout(1500);
  await context.setOffline(true); await page.reload(); await ready();
  await text('#connection', /^Offline · recently viewed map$/);
  const before = net.tiles.size; net.routed = 0;
  // A route, on this device.
  await page.click('#open-route');
  for (const [lng, lat] of [at(1000, 2000), at(2000, 3000)]) await page.evaluate(([lng, lat]) => { const map = window.terraTestMap, lngLat = { lng, lat }; map.fire('click', { point: map.project(lngLat), lngLat, originalEvent: { target: map.getCanvas() } }); }, [lng, lat]);
  await text('#route-note', /Routed on this device from saved maps/);
  await page.waitForFunction(async () => (await window.terraTestMap.getSource('route')?.getData())?.features?.some(f => f.properties.state === 'ok'));
  const line = await page.evaluate(async () => (await window.terraTestMap.getSource('route').getData()).features.find(f => f.properties.state === 'ok').geometry.coordinates);
  assert.ok(line.some(c => Math.hypot(c[0] - at(2000, 2000)[0], c[1] - at(2000, 2000)[1]) < 1e-5), 'round the corner, along the paths');
  assert.match(await page.textContent('#route-up'), /\d/);
  // The recorded trip follows the paths too, and is kept.
  await page.locator('#route-sheet [data-close]').click(); await page.click('#open-track'); await page.locator('#log-list .log-trip').click();
  await text('#route-note', /likely walk between your logged positions/);
  const track = await page.evaluate(() => JSON.parse(localStorage.getItem('terra:route')).track);
  assert.equal(track.guessed, 0, 'no straight stretch'); assert.ok(track.segments.flat().some(c => Math.hypot(c[0] - at(2000, 2000)[0], c[1] - at(2000, 2000)[1]) < 1e-5));
  await shot('cached');
  assert.equal(net.tiles.size, before); assert.equal(net.routed, 0, 'nothing asked of the network');
  // Far away, never seen: said so.
  await page.evaluate(() => window.terraTestMap.jumpTo({ center: [20, 50], zoom: 14 })); await text('#connection', /this area is not saved/);
}, { zoom: 12.6, store: { log: [[0, 1000, 2000], [8, 1900, 2000], [16, 2000, 2900]].map(([m, x, y]) => [Date.now() - 3600e3 + m * 60000, ...at(x, y), 8, Date.now() - 3600e3, 0]) } });
console.log('Terra offline from recently viewed tiles: map, route and recorded trip passed.');
