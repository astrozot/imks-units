// The Events panel's "Use my horizon and conditions": off at first, kept
// across reloads, the lists over a stored skyline, the note, the refresh
// when the air changes, a place without terrain, and the event's sheet.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let browserType;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) {
  try { browserType = (await import(name))[process.env.BROWSER || 'chromium']; break; } catch { /* try next */ }
}
if (!browserType) { console.log('Skipped: Playwright is not installed'); process.exit(0); }
const root = fileURLToPath(new URL('../', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const filename = path.join(root, new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!filename.startsWith(root) || !fs.existsSync(filename)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(filename)] || 'application/octet-stream' });
  fs.createReadStream(filename).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://localhost:${server.address().port}/coelum/`;
let browser;
try {
  const executable = process.env.BROWSER_EXECUTABLE || (process.env.BROWSER !== 'webkit' && process.env.CHROME);
  browser = await browserType.launch(executable ? { executablePath: executable } : {});
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'en-GB', timezoneId: 'UTC', viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(120000);
  await context.clock.setFixedTime(new Date('2026-07-01T12:00:00Z'));
  await context.route((u) => u.hostname !== 'localhost', (route) => route.abort());
  // Milan in a valley 20° deep (a stored skyline); the forecast off
  await context.addInitScript(() => {
    if (localStorage.getItem('imks.coelumPlace')) return;
    localStorage.setItem('imks.coelumPlace', JSON.stringify({ lat: 45.4642, lon: 9.19, h: 120, name: 'Valley' }));
    localStorage.setItem('imks-coelum-horizons', JSON.stringify({ '45.464,9.190': { time: Date.now(), alt: Array(720).fill(20) } }));
    localStorage.setItem('imks-coelum-air-forecast', 'false');
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const panel = page.locator('[data-panel="events"]'), toggle = panel.locator('[data-local-horizon]');
  const openEvents = async () => { await page.waitForSelector('.coelum-full'); await page.evaluate(() => document.querySelector('[data-action="events"]').click()); await toggle.waitFor({ state: 'attached' }); };
  const list = async (kind) => {
    const section = panel.locator(`[data-category="${kind}"]`);
    if (!await section.evaluate((el) => el.open)) await section.locator('summary').click();
    await section.locator('[data-more]').waitFor();
    return section.locator('[data-event]').evaluateAll((els) => els.map((el) => el.textContent));
  };
  await page.goto(url); await openEvents();
  assert.equal(await toggle.isChecked(), false, 'off at first');
  assert.equal(await panel.getByText('hPa').count(), 0);
  const off = { solar: await list('solar'), lunar: await list('lunar'), seasons: await list('seasons') };
  assert.match(off.solar[0], /12 Aug|2026.08.12|08-12/);
  assert.ok(off.seasons.every((x) => !x.includes('skyline')), 'a level horizon with the switch off, though the terrain is stored');
  await toggle.click();
  assert.equal(await toggle.isChecked(), true);
  assert.equal(await page.evaluate(() => document.activeElement?.matches('[data-local-horizon]')), true, 'keeps the focus');
  const on = { solar: await list('solar'), lunar: await list('lunar'), seasons: await list('seasons') };
  assert.notEqual(on.solar[0], off.solar[0], 'the eclipse at sunset is behind the skyline');
  assert.ok(on.lunar.some((x) => /in view \d/.test(x)), on.lunar.join('\n'));
  assert.ok(on.seasons.every((x) => x.includes('over the skyline')));
  assert.match(await panel.textContent(), /Over the local skyline.*Air of the sky shown, for every date: 10 °C, 99\d hPa/s);
  // another temperature: the lists follow, the sections stay open
  await page.evaluate(() => { const el = document.querySelector('[data-atmosphere-setting="temperature"]'); el.value = '-15'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  await panel.getByText('−15 °C').waitFor();
  assert.equal(await panel.locator('[data-category="solar"]').evaluate((el) => el.open), true);
  await list('solar');
  // the sheet of a lunar eclipse partly in view
  await list('lunar');
  await panel.locator('[data-category="lunar"] [data-event]', { hasText: 'in view' }).first().click();
  await page.waitForSelector('.lunar-svg .lunar-moon.down', { state: 'attached' });
  // the sheets of a solar eclipse and of an occultation partly hidden mark
  // the contacts behind the skyline (deeper valleys)
  const partly = async (kind, text, depth) => {
    await page.evaluate((depth) => {
      localStorage.setItem('imks-coelum-horizons', JSON.stringify({ '45.464,9.190': { time: Date.now(), alt: Array(720).fill(depth) } }));
    }, depth);
    await page.reload(); await openEvents(); await list(kind);
    for (let i = 0; i < 6; i++) {
      const row = panel.locator(`[data-category="${kind}"] [data-event]`, { hasText: text }).first();
      if (await row.count()) { await row.click(); break; }
      await panel.locator(`[data-category="${kind}"] [data-more]`).click(); await list(kind);
    }
    await page.waitForFunction(() => [...document.querySelectorAll('td small')].some((el) => el.textContent === 'behind the skyline'));
    assert.ok(await page.locator('tr', { hasNotText: 'behind the skyline' }).count() > 1, 'other contacts are in view');
  };
  await partly('solar', 'in view', 45);
  await partly('occultations', 'behind the skyline', 10);
  // kept; the anywhere scope has no switch
  await page.reload(); await openEvents();
  assert.equal(await toggle.isChecked(), true, 'persists');
  await panel.locator('[data-scope="anywhere"]').click();
  assert.equal(await toggle.count(), 0);
  await panel.locator('[data-scope="here"]').click();
  assert.equal(await toggle.isChecked(), true);
  // no terrain: level, said so, with its download; in Italian
  await page.evaluate(() => { localStorage.removeItem('imks-coelum-horizons'); localStorage.setItem('imks.coelum.language', 'it'); });
  await page.reload(); await openEvents();
  assert.equal(await toggle.isChecked(), true);
  await panel.getByText('L’orizzonte è piatto finché non si scarica il terreno locale.').waitFor();
  await panel.getByText('Usa il mio orizzonte e le mie condizioni').waitFor();
  assert.equal(await panel.locator('[data-event-terrain]').count(), 1);
  assert.equal((await list('solar')).length, off.solar.length);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  assert.deepEqual(errors, []);
  console.log('Events horizon browser passed: switch, persistence, lists over the skyline, air changes, sheet, no terrain, translation');
} finally {
  await browser?.close(); server.close();
}
