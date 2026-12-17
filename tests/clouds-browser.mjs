// Forecast clouds (js/cloudlayer.js) in a real WebGL2 context: the cloudy
// fraction overhead follows the forecast cover, a layer below the eye is a
// sunlit sea of clouds seen from above (and nothing looking up), inside one
// is fog, overcast hides the sky, high clouds stay lit after sunset, and the
// drift moves the pattern. Run with: node tests/clouds-browser.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let chromium;
for (const name of [process.env.PLAYWRIGHT && path.join(process.env.PLAYWRIGHT, 'index.mjs'), 'playwright-core', 'playwright'].filter(Boolean))
  try { ({ chromium } = await import(name)); break; } catch {}
if (!chromium) { console.log('clouds browser: skipped (no Playwright)'); process.exit(0); }
const root = fileURLToPath(new URL('../', import.meta.url));
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><body>'); return; }
  const name = path.resolve(root, '.' + url.pathname);
  if (!name.startsWith(root) || !fs.existsSync(name)) { res.writeHead(404); res.end(); return; }
  res.setHeader('content-type', name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
  fs.createReadStream(name).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(async () => {
    const { physicalSky } = await import('/js/scattering.js');
    const { createCloudRenderer } = await import('/js/cloudlayer.js');
    const RAD = Math.PI / 180, lv = (az, alt) => [Math.sin(az * RAD) * Math.cos(alt * RAD), Math.cos(az * RAD) * Math.cos(alt * RAD), Math.sin(alt * RAD)];
    const sky = sunAlt => physicalSky(null, 100, { alt: sunAlt, vector: lv(180, sunAlt), flux: 1 }, null);
    const renderer = createCloudRenderer(), W = 400, H = 300;
    // Looking straight up (right = east, up = north) or toward the west, low.
    const zenith = [1, 0, 0, 0, 1, 0, 0, 0, 1], west = [0, 1, 0, 0, 0, 1, -1, 0, 0], nadir = [1, 0, 0, 0, -1, 0, 0, 0, -1];
    const read = (layers, { sunAlt = 40, rotation = zenith, fov = 50, eye = 100, drift = null } = {}) => {
      const radius = W / (2 * Math.tan(fov * RAD / 4));
      const canvas = renderer.draw({ W, H, radius, rotation, layers, physical: sky(sunAlt), eye, origin: [45.9, 10.8], drift, scale: 1 });
      if (!canvas) return null;
      const t = document.createElement('canvas'); t.width = canvas.width; t.height = canvas.height;
      const g = t.getContext('2d'); g.drawImage(canvas, 0, 0);
      return g.getImageData(0, 0, t.width, t.height).data;
    };
    const fraction = d => { let n = 0, k = 0; for (let i = 3; i < d.length; i += 4) { n++; if (d[i] > 127) k++; } return k / n; };
    const L = (kind, base, top, cover, extra = {}) => ({ kind, base, top, cover, wind: [6, 2], level: null, ...extra });
    // Altocumulus (small cells: many in view), several origins averaged.
    const cover = [];
    for (const c of [.2, .5, .8]) {
      let sum = 0;
      for (const lat of [45.9, 46.3, 46.7, 47.1]) {
        const radius = W / (2 * Math.tan(50 * RAD / 4)), canvas = renderer.draw({ W, H, radius, rotation: zenith, layers: [L('altocumulus', 4000, 4800, c)], physical: sky(40), eye: 100, origin: [lat, 10.8], scale: 1 });
        const t = document.createElement('canvas'); t.width = W; t.height = H; const g = t.getContext('2d'); g.drawImage(canvas, 0, 0);
        sum += fraction(g.getImageData(0, 0, W, H).data);
      }
      cover.push([c, sum / 4]);
    }
    const belowUp = fraction(read([L('stratus', 500, 900, 1)], { eye: 1500 }));
    const sea = read([L('stratus', 500, 900, 1)], { eye: 1500, rotation: nadir });
    const fog = fraction(read([L('stratus', 500, 900, 1)], { eye: 700, rotation: west, fov: 60 }));
    const overcast = read([L('nimbostratus', 900, 3000, 1)]);
    // After sunset (Sun 1.5° below the horizon), toward the west: cirrus at 9 km
    // is still in sunlight and reddish; a low stratocumulus is not.
    const mean = d => { const s = [0, 0, 0, 0]; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { n++; for (let k = 0; k < 4; k++) s[k] += d[i + k]; } return n ? s.map(v => v / n) : null; };
    const cirrus = mean(read([L('cirrostratus', 8500, 9500, 1)], { sunAlt: -1.5, rotation: west, fov: 80 }));
    const low = mean(read([L('stratus', 900, 1500, 1)], { sunAlt: -1.5, rotation: west, fov: 80 }));
    // Sunlit upper Ac/Ci must supply scattered sunlight to a low St bank.
    // Amplifying the original blue clear-sky ambience made this fog blue.
    const shadedFog = mean(read([L('stratus',900,1800,1),L('altocumulus',3500,4500,.85),L('cirrus',8000,9000,.15)],{sunAlt:19,eye:1300,rotation:west,fov:60}));
    // Drift: 30 km of wind moves the pattern.
    const drifted = l => read([{ ...L('altocumulus', 4000, 4800, .5), level: 700 }], { drift: { 700: [l, 0] } });
    const a = drifted(0), b = drifted(30000);
    let changed = 0; for (let i = 3; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 60) changed++;
    // A cover grid clear in the west and overcast in the east (the eye in
    // between keeps the forecast's 50 %): the east half of the sky is cloudier.
    const n = 4, values = new Float32Array(n * n * 3);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) values.set([i < 2 ? 0 : 1, 0, 0], (j * n + i) * 3);
    const split = read([L('stratocumulus', 1200, 1800, .5)], { fov: 120 });
    const radius = W / (2 * Math.tan(120 * RAD / 4)), grid = renderer.draw({ W, H, radius, rotation: zenith, layers: [L('stratocumulus', 1200, 1800, .5)], physical: sky(40), eye: 100, origin: [45.9, 10.8], cover: { values, n, box: [-3000, -3000, 3000, 3000] }, scale: 1 });
    const t2 = document.createElement('canvas'); t2.width = W; t2.height = H; const g2 = t2.getContext('2d'); g2.drawImage(grid, 0, 0);
    const halves = d => { let west = 0, east = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = d[(y * W + x) * 4 + 3] > 127; if (x < W / 2) east += a; else west += a; } return [west, east].map(v => v / (W * H / 2)); };
    const gridHalves = halves(g2.getImageData(0, 0, W, H).data), plainHalves = halves(split);
    // Cirrostratus whose cover rises from the eye's 91 % to 100 % across the
    // view: where the grid reaches overcast the sheet keeps its texture
    // (it used to turn uniform there, ending at a sharp straight line).
    const m = 6, ramp = new Float32Array(m * m * 3);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const c = .83 + .17 * i / (m - 1); ramp.set([c, c, c], (j * m + i) * 3); }
    const rampCanvas = renderer.draw({ W, H, radius, rotation: zenith, layers: [L('cirrostratus', 8000, 9000, .915)], physical: sky(40), eye: 100, origin: [45.9, 10.8], cover: { values: ramp, n: m, box: [-8000, -8000, 8000, 8000] }, scale: 1 });
    g2.clearRect(0, 0, W, H); g2.drawImage(rampCanvas, 0, 0);
    const rd = g2.getImageData(0, 0, W, H).data, columns = [];
    // Per band of 8 columns, the spread of the opacity (the texture).
    const bands = [];
    for (let x0 = 0; x0 + 8 <= W; x0 += 8) {
      let n = 0, sum = 0, sq = 0;
      for (let y = 0; y < H; y++) for (let x = x0; x < x0 + 8; x++) { const a = rd[(y * W + x) * 4 + 3] / 255; n++; sum += a; sq += a * a; }
      bands.push(Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)));
    }
    const overcastTexture = Math.min(...bands.slice(0, 4));
    // Campiglio regression: Ac 100% must remain a continuous layer, even
    // when the coarse surrounding grid has lower middle-cloud fractions.
    const deck = L('altocumulus', 3600, 4700, 1);
    const origins = [[46.22671,10.82582],[45.9,10.8]];
    const fullCover = [];
    for (const origin of origins) for (const withGrid of [false,true]) {
      const v = new Float32Array(4*4*3);
      for(let j=0;j<4;j++)for(let i=0;i<4;i++)v.set([.78,.5+.5*i/3,.13],(j*4+i)*3);
      const image=renderer.draw({W,H,radius:W/(2*Math.tan(80*RAD/4)),rotation:zenith,layers:[deck],physical:sky(20),eye:1522,origin,scale:1,cover:withGrid?{values:v,n:4,box:[-12000,-12000,12000,12000]}:null});
      const t=document.createElement('canvas');t.width=W;t.height=H;const g=t.getContext('2d');g.drawImage(image,0,0);
      const data=g.getImageData(0,0,W,H).data;let holes=0,lo=255,hi=0;
      for(let k=3;k<data.length;k+=4){if(data[k]<127)holes++;lo=Math.min(lo,data[k]);hi=Math.max(hi,data[k]);}
      fullCover.push({withGrid,holes,minAlpha:lo,maxAlpha:hi});
    }

    return { shadedFog, fullCover, overcastTexture, gridHalves, plainHalves, cover, belowUp, sea: fraction(sea), seaColour: mean(sea), fog, overcast: fraction(overcast), cirrus, low, changed: changed / (a.length / 4) };
  });
  assert.ok(result.shadedFog && result.shadedFog[2] < 1.15 * result.shadedFog[0], `Low clouds under a sunlit deck are too blue: ${result.shadedFog}`);
  for (const c of result.fullCover) {assert.equal(c.holes,0,`Overcast Ac leaves holes: ${JSON.stringify(c)}`);assert.ok(c.maxAlpha>c.minAlpha,'Overcast retains thickness variation');}
  for (const [c, measured] of result.cover) assert.ok(Math.abs(measured - c) < 0.12, `cover ${c}: measured ${measured.toFixed(2)}`);
  // Looking up with right = east: east is on the screen's left (x < W/2).
  assert.ok(result.gridHalves[1] > result.gridHalves[0] + 0.3, `cover grid: west ${result.gridHalves[0]}, east ${result.gridHalves[1]} (without: ${result.plainHalves})`);
  // Closing clear holes reduces opacity contrast; the continuous sheet must
  // still retain measurable thickness texture rather than becoming uniform.
  assert.ok(result.overcastTexture > 0.015, `a sheet the grid makes overcast is uniform (texture ${result.overcastTexture.toFixed(3)})`);
  assert.equal(result.belowUp, 0, 'looking up from above a layer: nothing');
  assert.ok(result.sea > 0.99 && result.seaColour[0] > 150, `sea of clouds below: ${result.sea}, ${result.seaColour}`);
  assert.ok(result.fog > 0.9, `fog inside a layer: ${result.fog}`);
  assert.ok(result.overcast > 0.99, `overcast fraction ${result.overcast}`);
  assert.ok(result.cirrus && result.cirrus[0] > result.cirrus[2], `high cloud after sunset is reddish: ${result.cirrus}`);
  assert.ok(result.low && (result.cirrus[0] + result.cirrus[1] + result.cirrus[2]) > 1.5 * (result.low[0] + result.low[1] + result.low[2]), `high cloud brighter than low after sunset: ${result.cirrus} vs ${result.low}`);
  assert.ok(result.changed > 0.2, `drift moves the pattern (${result.changed})`);
  assert.deepEqual(errors, []);
  console.log('Clouds browser: cover calibration, layers below the eye, overcast, sunset light and drift, cover grid passed', JSON.stringify(result.cover));
} finally { await browser.close(); server.closeAllConnections(); server.close(); }
