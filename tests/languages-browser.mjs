// Language persistence, live translation and calculator/sky invariants.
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
try {
  browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block', locale: 'en-GB' });
  await context.route(/https:\/\//, route => route.abort());
  await context.addInitScript(() => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', 'yes');
    localStorage.setItem('imks.settings', JSON.stringify({ autoCurrency: false, location: { lat: 45.46, lon: 9.19, h: 120, name: 'Settings' } }));
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await page.locator('#btn-settings').click();
  assert.equal(await page.locator('#set-language').inputValue(), 'en');
  for (const [lang, heading, digits, done] of [['it', 'Impostazioni', 'Cifre significative', 'Fine'], ['fr', 'Paramètres', 'Chiffres significatifs', 'Terminé'], ['de', 'Einstellungen', 'Signifikante Stellen', 'Fertig'], ['es', 'Ajustes', 'Cifras significativas', 'Hecho'], ['en', 'Settings', 'Significant digits', 'Done']]) {
    await page.locator('#set-language').selectOption(lang);
    await page.waitForFunction(value => document.querySelector('#sheet-title').textContent === value, heading);
    assert.equal(await page.locator('html').getAttribute('lang'), lang);
    assert.ok((await page.locator('#sheet-body').textContent()).includes(digits));
    assert.equal(await page.locator('#sheet [data-close].text-btn').textContent(), done);
    assert.equal(await page.locator('#set-theme').inputValue(), 'auto', 'translated option retains its original value');
    assert.equal(await page.locator('#set-system').inputValue(), 'si');
    assert.equal(await page.locator('#loc-found').textContent(), 'Settings', 'user place name is not a UI message');
  }
  await page.locator('#set-language').selectOption('it');
  await page.locator('#set-theme').selectOption('dark');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.locator('#sheet [data-close].text-btn').click();
  await page.evaluate(() => {
    const node = document.createElement('div');
    node.id = 'language-probe';
    node.innerHTML = '<button title="Settings" aria-label="Settings">Settings</button><code>Sun + Moon</code><span translate="no">Sun</span><input value="Sun"><select><option>dark</option></select>';
    document.body.append(node);
  });
  await page.waitForFunction(() => document.querySelector('#language-probe button').textContent === 'Impostazioni');
  assert.equal(await page.locator('#language-probe button').getAttribute('aria-label'), 'Impostazioni');
  assert.equal(await page.locator('#language-probe select').inputValue(), 'dark');
  assert.equal(await page.locator('#language-probe input').inputValue(), 'Sun');
  assert.equal(await page.locator('#language-probe code').textContent(), 'Sun + Moon');
  assert.equal(await page.locator('#language-probe [translate=no]').textContent(), 'Sun');
  await page.evaluate(() => { document.querySelector('#language-probe button').textContent = 'Loading…'; });
  await page.waitForFunction(() => document.querySelector('#language-probe button').textContent === 'Caricamento…');
  // Source text is retained across multiple language switches, including
  // messages created after startup. Input/canonical identifiers stay intact.
  await page.evaluate(async () => { const { setLanguage } = await import('/js/i18n.js'); setLanguage('de'); });
  assert.equal(await page.locator('#language-probe button').textContent(), 'Wird geladen…');
  await page.evaluate(async () => { const { setLanguage } = await import('/js/i18n.js'); setLanguage('en'); });
  assert.equal(await page.locator('#language-probe button').textContent(), 'Loading…');
  await page.locator('#btn-settings').click();
  await page.locator('#set-language').selectOption('it');
  await page.reload();
  await page.locator('#btn-settings').click();
  assert.equal(await page.locator('#set-language').inputValue(), 'it');
  assert.equal(await page.locator('#sheet-title').textContent(), 'Impostazioni');
  // Enter and calculate an expression under the selected language.
  await page.locator('#sheet [data-close].text-btn').click();
  await page.keyboard.type('100 km/h @ m/s');
  await page.keyboard.press('Enter');
  assert.match(await page.locator('#history .entry').last().textContent(), /27[.,]777/);
  assert.equal(await page.evaluate(() => window.imks.history.at(-1).input), '100 km/h @ m/s');
  assert.ok((await page.locator('#history .entry .in').last().textContent()).includes('km'));
  // A fresh Coelum tab has its own default and persisted language.
  const sky = await context.newPage();
  sky.on('pageerror', error => errors.push(error.message));
  await sky.goto(url + 'coelum/');
  await sky.waitForSelector('.coelum-full');
  assert.equal(await sky.locator('html').getAttribute('lang'), 'en');
  // The existing long press on Layers opens the configuration.
  const layers = sky.locator('[data-action=layers]');
  await layers.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, bubbles: true });
  await sky.waitForFunction(() => !document.querySelector('.coelum-toolbar').hidden);
  await layers.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, bubbles: true });
  assert.equal(await sky.locator('[data-language]').inputValue(), 'en');
  for (const [lang, config, horizon, placeholder] of [['it', 'Configurazione', 'Orizzonte', 'Cerca'], ['fr', 'Configuration', 'Horizon', 'Rechercher'], ['de', 'Konfiguration', 'Horizont', 'Suchen'], ['en', 'Configuration', 'Horizon', 'Search']]) {
    await sky.locator('[data-language]').selectOption(lang);
    await sky.waitForFunction(value => document.querySelector('html').lang === value, lang);
    assert.equal(await sky.locator('.coelum-toolbar > .coelum-panel-head h3').textContent(), config);
    assert.equal(await sky.locator('[data-settings-section=ground] summary').textContent(), horizon);
    assert.equal(await sky.locator('.coelum-search input').getAttribute('placeholder'), placeholder);
    assert.equal(await sky.locator('[data-horizon]').inputValue(), 'flat');
    assert.equal(await sky.locator('.coelum-place-label').textContent(), 'Settings');
  }
  await sky.locator('[data-language]').selectOption('de');
  await sky.reload();
  await sky.waitForSelector('.coelum-full');
  assert.equal(await sky.locator('[data-language]').inputValue(), 'de');
  assert.equal(await page.locator('html').getAttribute('lang'), 'it', 'Coelum choice leaves iMKS language alone');
  assert.equal(await sky.evaluate(async () => {
    const { skyFrame, searchSky } = await import('/js/coelum.js');
    const frame = skyFrame(Date.UTC(2026, 10, 30) / 1000, [45.46, 9.19, 120]);
    return searchSky(frame, 'Sonne')[0]?.name;
  }), 'Sun');
  assert.deepEqual(errors, []);
  await context.close();
  // Both installed app shells include the new modules, so switching and
  // restoring languages must also work with no network connection.
  const installed = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
  await installed.route(/https:\/\//, route => route.abort());
  await installed.addInitScript(() => {
    if (!localStorage.getItem('imks.settings')) localStorage.setItem('imks.settings', JSON.stringify({ autoCurrency: false, location: { lat: 45.46, lon: 9.19, h: 120, name: 'Milan' } }));
  });
  for (const [pathname, app, lang, label] of [['', 'imks', 'fr', 'Paramètres'], ['coelum/', 'coelum', 'de', 'Konfiguration']]) {
    await installed.setOffline(false);
    const offlinePage = await installed.newPage();
    offlinePage.on('pageerror', error => errors.push(error.message));
    await offlinePage.goto(url + pathname);
    await offlinePage.evaluate(async () => { await navigator.serviceWorker.ready; });
    await offlinePage.reload();
    await offlinePage.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    assert.ok(await offlinePage.evaluate(async app => {
      const registration = await navigator.serviceWorker.getRegistration(location.href);
      if (!registration?.active || (app === 'coelum' && !registration.scope.endsWith('/coelum/'))) return false;
      for (const key of await caches.keys()) {
        if (!key.startsWith(app + '-v')) continue;
        const cache = await caches.open(key);
        if (await cache.match(new URL('/js/i18n.js', location.href)) && await cache.match(new URL('/js/translations.js', location.href))) return true;
      }
      return false;
    }, app), `${app} cached both language modules`);
    await offlinePage.evaluate(async language => { const { setLanguage } = await import('/js/i18n.js'); setLanguage(language); }, lang);
    await installed.setOffline(true);
    await offlinePage.reload();
    if (app === 'imks') {
      await offlinePage.locator('#btn-settings').click();
      assert.equal(await offlinePage.locator('#sheet-title').textContent(), label);
    } else {
      await offlinePage.waitForSelector('.coelum-full');
      assert.equal(await offlinePage.locator('.coelum-toolbar > .coelum-panel-head h3').textContent(), label);
    }
    assert.equal(await offlinePage.locator('[data-language]').inputValue(), lang);
    await offlinePage.evaluate(async () => { const { setLanguage } = await import('/js/i18n.js'); setLanguage('it'); });
    assert.equal(await offlinePage.locator('html').getAttribute('lang'), 'it');
    await offlinePage.close();
  }
  await installed.close();
  for (const [locale, expected] of [['it-IT', 'it'], ['fr-CA', 'fr'], ['de-AT', 'de'], ['es-ES', 'es'], ['pt-BR', 'en']]) {
    const device = await browser.newContext({ locale, serviceWorkers: 'block' });
    await device.route(/https:\/\//, route => route.abort());
    await device.addInitScript(() => localStorage.setItem('imks.settings', JSON.stringify({ autoCurrency: false, location: { lat: 45.46, lon: 9.19, h: 120, name: 'Milan' } })));
    for (const pathname of ['', 'coelum/']) {
      const devicePage = await device.newPage();
      devicePage.on('pageerror', error => errors.push(error.message));
      await devicePage.goto(url + pathname);
      await devicePage.waitForSelector(pathname ? '.coelum-full' : '#tabs button');
      assert.equal(await devicePage.locator('html').getAttribute('lang'), expected, `${pathname || 'iMKS'} initial language for ${locale}`);
      // Explicit English remains English on a non-English device after reload.
      await devicePage.evaluate(async () => { const { setLanguage } = await import('/js/i18n.js'); setLanguage('en'); });
      await devicePage.reload();
      await devicePage.waitForSelector(pathname ? '.coelum-full' : '#tabs button');
      assert.equal(await devicePage.locator('html').getAttribute('lang'), 'en');
      await devicePage.close();
    }
    await device.close();
  }
  assert.deepEqual(errors, []);
  console.log('Language browser checks passed (both apps, all five languages, offline shells)');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
