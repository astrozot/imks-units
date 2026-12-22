// Complete composed tooltips, including dynamically changing control states.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean)) {
  try { ({ chromium } = await import(name)); break; } catch { /* try next */ }
}
if (!chromium) { console.log('Skipped: Playwright is not installed'); process.exit(0); }
const root = fileURLToPath(new URL('../', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const filename = path.join(root, new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!filename.startsWith(root) || !fs.existsSync(filename)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(filename)] || 'application/octet-stream' });
  fs.createReadStream(filename).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://localhost:${server.address().port}/`;
let browser;
const englishFragments = /Hold to|Tap to switch|Next:|Ground:|Peaks:|mount:|the horizon level|RA and Dec fixed|longitude and latitude fixed|Pause real-time playback|Play backward/;
const expected = {
  it: ['Ingrandisci · Tieni premuto per aumentare continuamente la luminosità delle stelle', 'Un’ora prima · Tieni premuto per tornare indietro di un giorno', 'Confini', 'Tieni premuto per configurare'],
  fr: ['Zoom avant · Maintenir pour éclaircir les étoiles en continu', 'Une heure plus tôt · Maintenir pour reculer d’un jour', 'Limites', 'Appui long pour configurer'],
  de: ['Vergrößern · Gedrückt halten, um Sterne stufenlos aufzuhellen', 'Eine Stunde früher · Gedrückt halten, um einen Tag zurückzugehen', 'Grenzen', 'Zum Konfigurieren gedrückt halten'],
  en: ['Zoom in · Hold to brighten stars continuously', 'One hour earlier · Hold to go one day earlier', 'Boundaries', 'Hold to configure'],
};
try {
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  for (const app of ['imks', 'coelum']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', locale: 'en-GB' });
    await context.route(/https:\/\//, route => route.abort());
    await context.addInitScript(() => localStorage.setItem('imks.settings', JSON.stringify({ autoCurrency: false, location: { lat: 45.46, lon: 9.19, h: 120, name: 'Milan' } })));
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url + (app === 'coelum' ? 'coelum/' : ''));
    if (app === 'imks') {
      await page.waitForSelector('#tabs button');
      await page.keyboard.type('coelum(now)');
      await page.keyboard.press('Enter');
      await page.locator('.coelum-preview').click();
    }
    await page.waitForSelector('.coelum-full');
    const titles = () => page.locator('.coelum-explorer [title]').evaluateAll(elements => elements.map(element => element.title));
    const checkComplete = async lang => {
      if (lang !== 'en') for (const title of await titles()) assert.doesNotMatch(title, englishFragments, `${app}/${lang}: ${title}`);
    };
    for (const lang of ['it', 'fr', 'de', 'en', 'it']) {
      await page.evaluate(async language => { const { setLanguage } = await import('/js/i18n.js'); setLanguage(language); }, lang);
      assert.equal(await page.locator('[data-action=in]').getAttribute('title'), expected[lang][0]);
      assert.equal(await page.locator('[data-action=back]').getAttribute('title'), expected[lang][1]);
      assert.equal(await page.locator('[data-toggle-layer=boundaries]').getAttribute('title'), expected[lang][2]);
      for (const title of await page.locator('[data-toggle-layer][title*=" · "]').evaluateAll(elements => elements.map(element => element.title))) {
        assert.ok(title.endsWith(expected[lang][3]), title);
      }
      await checkComplete(lang);
      // Switch through AZ, EQ and GA while the language is active. Both
      // hover text and screen-reader labels must remain fully translated.
      const mounts = await page.evaluate(async () => {
        const button = document.querySelector('[data-action=mount]'), seen = [];
        for (let i = 0; i < 3; i++) {
          button.click(); await Promise.resolve();
          seen.push({ code: button.textContent, title: button.title, label: button.getAttribute('aria-label') });
        }
        return seen;
      });
      assert.deepEqual(new Set(mounts.map(mount => mount.code)), new Set(['AZ', 'EQ', 'GA']));
      if (lang !== 'en') for (const mount of mounts) {
        assert.doesNotMatch(mount.title, englishFragments);
        assert.doesNotMatch(mount.label, englishFragments);
      }
      await checkComplete(lang);
      if (lang !== 'en') assert.doesNotMatch(await page.locator('[data-action=mount]').getAttribute('aria-label'), englishFragments);
      // These controls rewrite their labels after startup. Check every peak
      // display state and both flat-ground visibility states.
      for (const state of ['positions', 'off', 'labels']) {
        // The peak toggle cycles labels -> positions -> off.
        const peaks = page.locator('[data-toggle-layer="peakNames"]');
        for (let i = 0; i < 3 && await peaks.getAttribute('data-peak-display') !== state; i++) await peaks.dispatchEvent('click');
        assert.equal(await peaks.getAttribute('data-peak-display'), state);
        await checkComplete(lang);
      }
      for (const checked of [false, true]) {
        await page.locator('[data-layer=ground]').evaluate((element, checked) => { element.checked = checked; element.dispatchEvent(new Event('change', { bubbles: true })); }, checked);
        await checkComplete(lang);
      }
      // Playback rewrites its tooltip too, including pause/backward states.
      await page.locator('[data-action=reverse]').dispatchEvent('click');
      await checkComplete(lang);
      await page.locator('[data-action=play]').dispatchEvent('click');
      await checkComplete(lang);
      await page.locator('[data-action=play]').dispatchEvent('click');
      await page.locator('[data-action=reverse]').dispatchEvent('click');
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('Tooltip checks passed in both apps: all languages, mount cycles, layers and playback states');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
