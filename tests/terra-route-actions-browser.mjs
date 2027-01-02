// The bar under a route: only the buttons that apply, their names whole and
// apart in every language, on a phone.
import assert from 'node:assert/strict';
import { onTheGround, at } from './terra-ground-helper.mjs';
await onTheGround(async ({ page, text, shot }) => {
  await page.click('#open-route');
  const bar = () => page.evaluate(() => [...document.querySelectorAll('.route-actions button')].filter(b => b.offsetWidth).map(b => {
    const span = b.lastElementChild, r = span.getBoundingClientRect();
    return { id: b.id.replace('route-', ''), name: span.textContent, cut: span.scrollWidth > span.clientWidth, left: r.left, right: r.right };
  }));
  const check = async (state, ids) => {
    for (const language of ['en', 'fr', 'de', 'es', 'it']) {
      await page.setViewportSize({ width: 375, height: 844 });
      await page.evaluate(async l => (await import('/js/i18n.js')).setLanguage(l), language); await page.waitForTimeout(150);
      const all = await bar(), said = `${state}, ${language}: ${JSON.stringify(all)}`;
      if (process.env.VERBOSE) console.log(said);
      assert.equal(all.map(b => b.id).join(' '), ids, said); assert.ok(all.every(b => !b.cut), said);
      assert.ok(all.every((b, i) => (i ? b.left >= all[i - 1].right + 4 : b.left >= 0) && b.right <= 375), said);
      await shot(`${state}-${language}`);
    }
    await page.evaluate(async () => (await import('/js/i18n.js')).setLanguage('en'));
  };
  // Small text is as it was; the normal one, shown at first, is larger.
  const size = async v => { if (v) await page.evaluate(v => { const b = document.querySelector('#text-size'); b.value = v; b.dispatchEvent(new Event('change')); }, v); return page.evaluate(() => [document.documentElement.dataset.text, parseFloat(getComputedStyle(document.querySelector('.route-stats dt')).fontSize)]); };
  assert.deepEqual([await size(), await size('small'), await size('normal')], [['normal', 13], ['small', 11.52], ['normal', 13]]);
  await check('empty', 'undo import clear');
  await page.evaluate(points => localStorage.setItem('terra:route', JSON.stringify({ mode: 'hike', points })), [at(600, 2000), at(1400, 2000)]);
  await page.reload(); await page.waitForFunction(() => !document.querySelector('#open-packs').disabled); await page.click('#open-route');
  await page.waitForFunction(() => !document.querySelector('#route-gpx').disabled);
  await check('planned', 'undo reverse loop edit gpx clear');
  assert.ok(await page.isVisible('#route-fit')); await page.click('#route-fit');
  await page.click('#route-edit'); await text('#route-note', /^Editing|^Drag/);
  await check('editing', 'undo redo reverse loop edit clear');
  await page.click('#route-edit');
  await page.setInputFiles('#route-file', { name: 'Ridge.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(`<gpx><trk><trkseg>${[600, 1000, 1400].map(x => at(x, 2000)).map(([x, y]) => `<trkpt lat="${y}" lon="${x}"><ele>900</ele></trkpt>`).join('')}</trkseg></trk></gpx>`) });
  await text('#route-note', /Imported/);
  await check('track', 'reverse gpx clear');
});
console.log('Terra route buttons: the ones that apply, names whole in five languages.');
