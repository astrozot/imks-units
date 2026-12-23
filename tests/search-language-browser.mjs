// The sky's search keeps the interface language: choosing "Luna" leaves
// "Luna" in the field, follows a language change, and names in the guide too.
// node tests/search-language-browser.mjs (PLAYWRIGHT/CHROME as browser.mjs)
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
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, serviceWorkers: 'block', locale: 'it-IT' });
  await context.route(/https:\/\//, route => route.abort());
  await context.addInitScript(() => {
    localStorage.setItem('imks.coelumPlace', JSON.stringify({ lat: 45.46, lon: 9.19, h: 120, name: 'Milano' }));
  });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(120000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url + 'coelum/');
  await page.waitForSelector('.coelum-full');
  const input = page.locator('.coelum-search input');
  const language = (lang) => page.evaluate(async (lang) => (await import('/js/i18n.js')).setLanguage(lang), lang);
  const choose = async (query) => {
    await input.fill(query);
    const first = page.locator('.coelum-search [role="option"]').first();
    await first.waitFor();
    const name = (await first.locator('.coelum-result-name').textContent()).trim();
    await input.press('Enter');
    return name;
  };
  for (const [lang, query, shown] of [['it', 'Luna', 'Luna'], ['it', 'moon', 'Luna'], ['fr', 'Lune', 'Lune'], ['de', 'Mond', 'Mond'], ['es', 'Júpiter', 'Júpiter'], ['en', 'Luna', 'Moon']]) {
    await language(lang);
    const listed = await choose(query);
    assert.ok(listed.startsWith(shown), `${lang}: ${query} is listed as ${listed}`);
    assert.equal(await input.inputValue(), shown, `${lang}: ${query} stays in the language`);
  }
  // Catalogue names stay, and what was typed is not touched.
  await language('it');
  await choose('Sirius');
  assert.equal(await input.inputValue(), 'Sirius');
  await choose('Sole');
  await language('de');
  assert.equal(await input.inputValue(), 'Sonne', 'a chosen name follows the language');
  await input.fill('Luna');
  await language('fr');
  assert.equal(await input.inputValue(), 'Luna', 'typed text is the user\'s');
  assert.deepEqual(errors, []);
  console.log('Search names follow the interface language in five languages');
} finally { await browser?.close(); server.close(); }
