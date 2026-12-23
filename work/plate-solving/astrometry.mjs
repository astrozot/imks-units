// Coelum's plate solution of real photos against astrometry.net's, solved
// locally (astrometry_net.py: its own star detection, the astrometry.net
// solver, astropy for its WCS). Nothing is uploaded.
//
//   node astrometry.mjs <python> <index folder> <photo>...
//
// <python> has the packages astrometry, sep and astropy (a venv, see the
// README); <index folder> holds astrometry.net's index-4111…4119.fits.
// Each photo is decoded by macOS (sips), solved as Coelum's worker does
// (platesolveworker.js with no metadata: grayImage, detectStars,
// solveZoom to 5×), and by astrometry.net on the full-size pixels. Both
// solutions are then evaluated at the same pixels: a grid over the frame,
// and the stars Coelum matched. Differences are given in arcseconds and in
// pixels (astrometry.net's direction projected by Coelum's camera), per
// region: the centre, the edge bands (the outer tenth) and the corners.
// And each is scored on the same stars: Coelum's chart stars, as each
// solution places them, against SEP's detections (which side is right
// where they differ). Results go into astrometry-results.json (merged by
// photo: the photos' SHA-256, both solutions, the comparison), which
// tests/platesolve-astrometry.mjs checks.
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { grayImage, detectStars, solveZoom, catalogStars, project, unproject } from '../../js/platesolve.js';
import { skyWcs, wcsSky } from '../../js/avm.js';
import { CHART_STARS } from '../../js/stardata.js';
import { compare, grid, headerWcs, scored } from './astrometry-compare.mjs';

const [python, indexDir, ...photos] = process.argv.slice(2);
if (!photos.length) { console.log('node astrometry.mjs <python> <index folder> <photo>...'); process.exit(1); }
const here = fileURLToPath(new URL('.', import.meta.url)), TMP = `${os.tmpdir()}/plate-solving`;
fs.mkdirSync(TMP, { recursive: true });
const LIMIT = 400, RAD = Math.PI / 180, ARCSEC = 3600 / RAD, F35 = Math.hypot(36, 24), CONFIGS = [1, 3].flatMap(noise => [3, 5].map(sip => ({ stars: 400, noise, sip })));
const unit = ([ra, dec]) => [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];
const radec = e => [(Math.atan2(e[1], e[0]) / RAD + 360) % 360, Math.asin(Math.max(-1, Math.min(1, e[2]))) / RAD];
const angle = (a, b) => Math.atan2(Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);

// Any image macOS reads → RGBA (sips writes a BMP, bottom-up or top-down,
// 24 or 32 bits, BGR).
function readRgba(path) {
  const out = `${TMP}/astrometry-${process.pid}.bmp`;
  execFileSync('sips', ['-s', 'format', 'bmp', path, '--out', out], { stdio: 'ignore' });
  const b = fs.readFileSync(out), off = b.readUInt32LE(10), W = b.readInt32LE(18), h = b.readInt32LE(22), bytes = b.readUInt16LE(28) / 8;
  const H = Math.abs(h), row = (W * bytes + 3) & ~3, rgba = new Uint8Array(4 * W * H);
  for (let y = 0; y < H; y++) {
    const sy = h < 0 ? y : H - 1 - y;
    for (let x = 0; x < W; x++) { const o = off + sy * row + bytes * x, i = 4 * (y * W + x); rgba[i] = b[o + 2]; rgba[i + 1] = b[o + 1]; rgba[i + 2] = b[o]; rgba[i + 3] = 255; }
  }
  fs.unlinkSync(out);
  return { rgba, W, H };
}
const round = (v, d = 6) => Array.isArray(v) ? v.map(x => round(x, d)) : +v.toFixed(d);

const results = [];
for (const path of photos) {
  const name = path.split('/').pop(), bytes = fs.readFileSync(path);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const { rgba, W, H } = readRgba(path);
  // Coelum, as its worker: binned to at most 2600 px, back to full size.
  const t0 = performance.now();
  const image = grayImage(rgba, W, H), dets = detectStars(image.gray, image.W, image.H);
  const r = solveZoom(dets, { W: image.W, H: image.H }, { chart: CHART_STARS });
  const ms = performance.now() - t0, s = image.scale;
  console.log(`${name}: ${W}×${H}, Coelum ${r.ok ? `solved, ${r.n} stars, rms ${(r.rms * s).toFixed(2)} px, ${r.focal35.toFixed(1)} mm-equiv` : `not solved (${r.why})`}, ${Math.round(ms)} ms`);
  const entry = { photo: name, sha256, width: W, height: H };
  results.push(entry);
  if (!r.ok) { entry.coelum = { ok: false, why: r.why }; continue; }
  const cam = { W, H, R: r.cam.R, f: r.cam.f * s, cx: r.cam.cx * s, cy: r.cam.cy * s, k1: r.cam.k1 || 0, k2: r.cam.k2 || 0, mirror: !!r.cam.mirror };
  const stars = r.stars.map(m => [m.x * s, m.y * s]);
  entry.coelum = { ok: true, n: r.n, rms: round(r.rms * s, 3), focal35: round(r.focal35, 2), ms: Math.round(ms), cam: { ...cam, R: round(cam.R, 12), f: round(cam.f, 6), cx: round(cam.cx, 6), cy: round(cam.cy, 6), k1: round(cam.k1, 9), k2: round(cam.k2, 9) }, stars: round(stars, 2) };
  entry.coelum.wcsError = round(skyWcs(cam, { width: W, height: H }).error, 3);

  // astrometry.net: full-size luminance (grayImage's weights, unbinned),
  // a phone's scale range (10 to 150 mm equivalent), its 400 brightest
  // detections, positional noise 1 px (its default) and 3 px (blurred
  // phone stars), SIP of order 3 (its default) and 5. The solution kept is
  // the one that fits most of its index stars to the detections, then
  // most closely (its own score: index stars within `radius` of a
  // detection), Coelum aside.
  const full = grayImage(rgba, W, H, { maxSide: Infinity }).gray, gray = `${TMP}/astrometry-${process.pid}.gray`;
  fs.writeFileSync(gray, full);
  const D = Math.hypot(W, H), scale = [F35 / 150 / D * ARCSEC, 1.2 * 2 * Math.atan(F35 / 20) / D * ARCSEC], radius = Math.max(3, 0.0012 * Math.max(W, H));
  // The catalog stars about the field (Coelum's chart, to V 6.5), to score
  // both solutions on the same detections.
  const catalog = catalogStars({ chart: CHART_STARS }), axis = unproject(cam, W / 2, H / 2), cone = Math.cos(Math.atan(D / 2 / cam.f) + 3 * RAD), near = [];
  for (let i = 0; i < catalog.N; i++) { const e = [catalog.xyz[3 * i], catalog.xyz[3 * i + 1], catalog.xyz[3 * i + 2]]; if (e[0] * axis[0] + e[1] * axis[1] + e[2] * axis[2] > cone) near.push(e); }
  const points = [...grid(W, H), ...stars].map(([x, y]) => [x + 0.5, y + 0.5]);
  const request = `${TMP}/astrometry-${process.pid}-request.json`, answer = `${TMP}/astrometry-${process.pid}-answer.json`;
  // One solve at a time, each given at most LIMIT seconds (a blind search
  // that finds nothing can run for many minutes).
  const a = { solutions: [] };
  for (const config of CONFIGS) {
    fs.writeFileSync(request, JSON.stringify({ gray, width: W, height: H, index: indexDir, scale, stars: 400, configs: [config], radius, points, directions: near.map(radec) }));
    try {
      execFileSync(python, ['-I', `${here}astrometry_net.py`, request, answer], { stdio: 'inherit', timeout: LIMIT * 1000 });
      const one = JSON.parse(fs.readFileSync(answer, 'utf8'));
      a.detections = one.detections;
      a.solutions.push(one.solutions[0]);
    } catch (error) {
      if (error.code !== 'ETIMEDOUT' && error.signal !== 'SIGTERM') throw error;
      a.solutions.push({ config, ok: false, seconds: LIMIT, why: 'time limit' });
    }
  }
  for (const f of [gray, request, answer]) if (fs.existsSync(f)) fs.unlinkSync(f);
  // SEP's detections, in Coelum's pixels; both solutions' predictions of
  // Coelum's chart stars against them (mutual nearest within radius).
  const seps = (a.detections || []).map(([X, Y]) => [X - 0.5, Y - 0.5]);
  entry.radius = round(radius, 2);
  entry.detections = round(seps, 2);
  entry.coelum.scored = scored(near.map(e => project(cam, e)), seps, W, H, radius);
  console.log(`  scored on SEP's ${seps.length} detections within ${radius.toFixed(1)} px: Coelum ${entry.coelum.scored.n} stars, rms ${entry.coelum.scored.rms.toFixed(2)} px (edges ${entry.coelum.scored.regions.edges.n}, ${entry.coelum.scored.regions.edges.rms?.toFixed(2)} px)`);
  const tried = a.solutions.map(sol => {
    if (!sol.ok) { console.log(`  astrometry.net (${sol.config.stars} stars, noise ${sol.config.noise} px, SIP ${sol.config.sip}): not solved${sol.why ? `, ${sol.why}` : ''}`); return { config: sol.config, ok: false, seconds: round(sol.seconds, 1), ...(sol.why && { why: sol.why }) }; }
    const e = { config: sol.config, ok: true, logodds: round(sol.logodds, 1), seconds: round(sol.seconds, 1), own: { n: sol.own.n, rms: round(sol.own.rms, 3) } };
    e.scored = scored(sol.pixels.map(([X, Y]) => Number.isFinite(X) && Number.isFinite(Y) ? [X - 0.5, Y - 0.5] : null), seps, W, H, radius);
    // The comparison, astrometry.net's sky from astropy (and avm.js's
    // TAN-SIP, wcsSky, on its header against astropy: the test recomputes
    // the comparison with it).
    const sky = sol.sky.map(unit), theirs = headerWcs(sol.header);
    e.comparison = compare(cam, stars, sky);
    e.comparison.wcsSkyVsAstropy = round(Math.max(...sky.map((d, k) => angle(d, wcsSky(theirs, ...points[k])) * ARCSEC)), 6);
    e.header = sol.header;
    const c = e.comparison, { stars: n, noise, sip } = sol.config;
    console.log(`  astrometry.net (${n} stars, noise ${noise} px, SIP ${sip}): log-odds ${sol.logodds.toFixed(0)}, ${sol.seconds.toFixed(1)} s; own ${e.own.n} index stars, rms ${e.own.rms.toFixed(2)} px; scored ${e.scored.n} stars, rms ${e.scored.rms.toFixed(2)} px (edges ${e.scored.regions.edges.n}, ${e.scored.regions.edges.rms?.toFixed(2)} px), shift ${e.scored.mean.map(v => v.toFixed(2)).join(', ')} px; centre ${c.centre.toFixed(1)}″ apart, scale ${c.scale.map(v => v.toFixed(3)).join(' / ')}″/px, roll ${c.roll.toFixed(4)}°`);
    for (const [k, v] of Object.entries(c.regions)) console.log(`    ${k.padEnd(8)} ${String(v.n).padStart(5)} points: median ${v.medianPx.toFixed(2)} px (${v.medianArcsec.toFixed(0)}″), max ${v.maxPx.toFixed(2)} px (${v.maxArcsec.toFixed(0)}″)`);
    return e;
  });
  // (as many index stars as the best, within 3%, then the lowest rms)
  const most = Math.max(0, ...tried.filter(t => t.ok).map(t => t.own.n));
  const solved = tried.filter(t => t.ok && t.own.n >= 0.97 * most).sort((p, q) => p.own.rms - q.own.rms);
  if (solved.length) {
    entry.astrometry = solved[0];
    entry.astrometryOthers = tried.filter(t => t !== solved[0]).map(({ header, comparison, ...t }) => ({ ...t, ...(comparison && { centre: comparison.centre, stars: comparison.regions.stars, all: comparison.regions.all }) }));
  } else entry.astrometry = { ok: false, tried };
}
// Merged into the earlier results (a photo at a time is fine).
const file = `${here}astrometry-results.json`, old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).photos : [];
for (const r of results) { const k = old.findIndex(o => o.photo === r.photo); if (k >= 0) old[k] = r; else old.push(r); }
old.sort((p, q) => p.photo.localeCompare(q.photo));
fs.writeFileSync(file, JSON.stringify({
  generated: new Date().toISOString().slice(0, 10),
  method: 'Coelum (js/platesolve.js solveZoom, zoom 5, no metadata) against astrometry.net (the astrometry Python package, index series 4100, SEP detection on the full-size pixels, a phone scale range, positional noise 1 or 3 px, SIP order 3 or 5: the solution kept fits most of its index stars to the detections); both evaluated at a grid over the frame and at the stars Coelum matched, and scored on the same SEP detections against Coelum’s chart stars',
  photos: old,
}, null, 1) + '\n');
