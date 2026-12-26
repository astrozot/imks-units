// Adding events to a calendar: the Events panel, the sheets, the almanac and the moons of the planets.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {parseCalendar} from './icsparse.mjs';
import {fileURLToPath} from 'node:url';
const {chromium} = await import(path.join(process.env.PLAYWRIGHT, 'index.mjs'));
const root = fileURLToPath(new URL('../', import.meta.url));
const server = http.createServer((req, res) => {
  const file = path.join(root, new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.html') ? 'text/html' : 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch(process.env.CHROME ? {executablePath: process.env.CHROME} : {});
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, serviceWorkers: 'block'});
  await context.route(/^https:/, r => r.fulfill({contentType: 'application/json', body: '[]'}));
  await context.route(/celestrak\.org/, r => r.fulfill({headers: {'access-control-allow-origin': '*'}, json: JSON.parse(fs.readFileSync(new URL('fixtures/celestrak.json', import.meta.url)))[/GROUP=([a-z-]+)/i.exec(r.request().url())?.[1].toLowerCase()] || []}));
  await context.clock.setFixedTime(new Date('2026-11-08T12:00:00Z'));
  await context.addInitScript(() => { navigator.canShare = () => false; localStorage.setItem('imks.coelumPlace', JSON.stringify({lat: 45.5, lon: 9.2, h: 120, name: 'Milan, Italy'})); });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/coelum/`);
  await page.waitForSelector('.coelum-full');
  const get = async button => { const [file] = await Promise.all([page.waitForEvent('download', {timeout: 10000}), button.click()]); return {name: file.suggestedFilename(), events: parseCalendar(fs.readFileSync(await file.path(), 'utf8'))}; };
  const shot = async n => { if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', `-${n}.png`)}); };
  await page.click('[data-action="events"]');
  const section = kind => page.locator(`[data-category="${kind}"]`);
  const kinds = ['seasons', 'standstills', 'phases', 'conjunctions', 'oppositions', 'elongations', 'solar', 'lunar', 'occultations', 'passes'];
  for (const kind of kinds) {
    await section(kind).locator('summary').click(); await section(kind).locator('[data-more]').waitFor({timeout: 60000});
    const rows = section(kind).locator('[data-event]'), count = await rows.count();
    assert.ok(count > 0, kind); assert.equal(await section(kind).locator('.coelum-event-line [data-add-calendar]').count(), count, `${kind}: a button for each`);
    const one = await get(section(kind).locator('.coelum-event-line [data-add-calendar]').first());
    assert.equal(one.events.length, 1); assert.equal(one.events[0].SUMMARY, await rows.first().locator('b').textContent());
    assert.equal(one.events[0].LOCATION, 'Milan, Italy'); assert.match(one.name, /^[\p{L}\p{N}-]+-\d{4}-\d\d-\d\d\.ics$/u);
    if (count > 1) { const all = await get(section(kind).locator('[data-add-calendar="all"]')); assert.equal(all.events.length, count); assert.deepEqual(all.events[0].UID, one.events[0].UID); }
    if (kind === 'solar') { assert.match(one.events[0].DESCRIPTION, /covered[^]*\nC1 [^]*max /); assert.equal(one.events[0].alarms[0].TRIGGER, '-PT60M'); }
    if (kind === 'passes') { assert.ok(one.events[0].end - one.events[0].start < 1200); assert.equal(one.events[0].alarms[0].TRIGGER, '-PT10M'); await section(kind).scrollIntoViewIfNeeded(); await shot('events'); }
    assert.ok(await page.locator('[data-panel="events"]').isVisible(), 'the panel stays');
    await section(kind).locator('summary').click();
  }
  // the sheet of an eclipse
  await section('solar').locator('summary').click(); await section('solar').locator('[data-event]').first().click();
  await page.locator('#sheet-calendar').waitFor(); await shot('sheet');
  const sheet = await get(page.locator('#sheet-calendar')); assert.match(sheet.events[0].SUMMARY, /solar eclipse/); assert.equal(sheet.events[0].LOCATION, 'Milan, Italy');
  // a phone that takes such files has the share menu instead
  assert.deepEqual(await page.evaluate(async () => {
    const shared = []; navigator.canShare = () => true; navigator.share = async ({files}) => { shared.push(files[0].name.endsWith('.ics'), files[0].type); };
    document.querySelector('#sheet-calendar').click(); await new Promise(r => setTimeout(r, 100)); navigator.canShare = () => false; return shared;
  }), [true, 'text/calendar']);
  await page.locator('.sheet .text-btn[data-close]').click();
  // the almanac: the night's list, the highlights, the showers
  await page.click('[data-action="almanac"]'); await page.locator('[data-tonight-name]').first().waitFor({timeout: 60000});
  const names = await page.locator('[data-tonight-name] b').allTextContents(), night = await get(page.locator('[data-add-calendar="tonight"]'));
  assert.equal(night.events.length, 1); for (const name of names) assert.ok(night.events[0].DESCRIPTION.includes(name), name);
  assert.ok(night.events[0].end - night.events[0].start > 3 * 3600 && night.events[0].end - night.events[0].start < 15 * 3600);
  await page.locator('.almanac-shower [data-add-calendar]').first().scrollIntoViewIfNeeded(); await shot('almanac');
  const shower = await get(page.locator('.almanac-shower [data-add-calendar]').first()); assert.match(shower.events[0].SUMMARY, /^Meteor showers: /);
  assert.match(new Date(shower.events[0].start * 1000).toISOString(), /^2026-1[012]/);
  const highlights = page.locator('[data-almanac-highlights] .coelum-event-line');
  for (let i = 0; i < 12; i++) { await page.waitForFunction(() => !/Finding/.test(document.querySelector('[data-almanac-highlights]').textContent)); if (await highlights.count()) break; await page.click('[data-almanac-step="1"]'); }
  const highlight = await get(highlights.first().locator('[data-add-calendar]')); assert.equal(highlight.events[0].SUMMARY, await highlights.first().locator('b').textContent());
  await page.locator('[data-panel="almanac"] [data-action="close-panel"]').click();
  // translated, as the page is
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('it', {persist: false}));
  await page.click('[data-action="events"]'); if (!await section('phases').locator('[data-event]').count()) await section('phases').locator('summary').click();
  await section('phases').locator('[data-event]').first().waitFor(); await page.waitForTimeout(300);
  const phases = await get(section('phases').locator('[data-add-calendar="all"]')); assert.ok(phases.events.every(e => /Luna|quarto/i.test(e.SUMMARY) && !/Moon|high/.test(e.SUMMARY + e.DESCRIPTION)), JSON.stringify(phases.events[0]));
  await page.locator('[data-panel="events"] [data-action="close-panel"]').click();
  await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('en', {persist: false}));
  // the moons of a planet
  await page.evaluate(async () => {
    const {moonEventsPanel} = await import('/js/mooneventspanel.js'), body = document.createElement('section');
    body.id = 'moons-test'; body.style.cssText = 'position:fixed;inset:0;z-index:999;overflow:auto;background:#111'; document.body.append(body);
    moonEventsPanel(body, {formatTime: String, timeZone: () => 'UTC', onSelect() {}, onClose() {}}).open('jupiter', Date.parse('2026-07-16T12:00Z') / 1000);
  });
  const moons = page.locator('#moons-test'); await moons.locator('[data-moon-events-more]').waitFor({timeout: 60000});
  const transits = await get(moons.locator('[data-add-calendar="all"]')); assert.equal(transits.events.length, await moons.locator('[data-moon-event]').count()); assert.match(transits.events[0].SUMMARY, /^Jupiter: \w+ (transit|shadow transit|eclipse|occultation)$/);
  assert.deepEqual(errors, []);
  console.log('Calendar export: Events, sheets, almanac, moons of the planets and translation passed');
} finally { await browser?.close(); server.close(); }
