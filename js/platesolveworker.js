// The plate solver off the main thread, for Coelum's Stars in a photo
// (coelumphoto.js): one photo per worker, which is ended afterwards, so
// that the quad index (built anew for each photo: 0.2 s, up to 2 s for 20×)
// keeps no memory between photos.
//
// In: { rgba (ArrayBuffer), W, H, zoom (5, 10 or 20), hint } where hint,
// when the photo gives its time, place, tilt and lens, is { t (s), place
// [lat, lon, height], R (photometa.js's photoRotation), focal35 }.
// Out: { type: 'progress', step: 'detect' | 'level', zoom }, then
// { type: 'done', ok, why, cam, n, rms, focal35, zoom, method, detections,
// matched: [{ x, y, name, mag }] } with the camera in the J2000 frame and
// in the given image's pixels, or { type: 'error', message }.
import { grayImage, detectStars, solveZoom, catalogStars, horizonSky, hintFor, solveHinted } from './platesolve.js';
import { CHART_STARS } from './stardata.js';
import { readStars, skyFrame, horizonToJ2000 } from './coelum.js';

// The fainter stars Coelum keeps (coelumui.js: the same cache and key).
const STAR_CACHE = 'imks-data-stars', STAR_KEY = new URL('../coelum-faint-stars.bin', import.meta.url).href;
async function storedStars() {
  try {
    const res = await (await caches.open(STAR_CACHE)).match(STAR_KEY);
    return res ? readStars(await res.arrayBuffer()) : null;
  } catch { return null; }
}
const mul = (a, b) => [0, 1, 2].flatMap(r => [0, 1, 2].map(c => a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c]));
const transpose = M => [M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]];
const F35 = Math.hypot(36, 24);

onmessage = async ({ data: { rgba, W, H, zoom = 5, hint = null } }) => {
  try {
    postMessage({ type: 'progress', step: 'detect' });
    const image = grayImage(new Uint8Array(rgba), W, H), size = { W: image.W, H: image.H }, diag = Math.hypot(image.W, image.H);
    const dets = detectStars(image.gray, image.W, image.H);
    const file = zoom > 5 ? await storedStars() : null;
    let r = solveZoom(dets, size, { chart: CHART_STARS, file, zoom, progress: z => postMessage({ type: 'progress', step: 'level', zoom: z }) });
    let method = 'stars', catalog = r.catalog;
    // Too few stars for the index alone: the photo's own time, place, tilt
    // and lens restrict the search (the compass is left out, often wrong).
    if (!r.ok && hint && dets.length >= 4) {
      const toHorizon = transpose(horizonToJ2000(skyFrame(hint.t, hint.place)));
      const stars = catalogStars({ chart: CHART_STARS }), f = hint.focal35 / F35 * diag;
      const h = solveHinted(dets, horizonSky(stars, toHorizon), hintFor({ R: hint.R, f, W: image.W, H: image.H, heading: false }), size);
      if (h.ok) {
        r = { ...h, cam: { ...h.cam, R: mul(h.cam.R, toHorizon) }, focal35: h.cam.f / diag * F35, zoom: 5 };
        method = 'hint'; catalog = stars;
      }
    }
    // Back to the given image's pixels (grayImage may have binned it;
    // positions are continuous, pixel i spanning [i, i + 1)).
    const s = image.scale, at = v => v * s;
    const cam = r.ok ? { ...r.cam, W, H, cx: at(r.cam.cx), cy: at(r.cam.cy), f: r.cam.f * s } : null;
    const matched = r.ok ? r.stars.map(m => ({ x: at(m.x), y: at(m.y), name: catalog.name[m.i] || '', mag: catalog.v[m.i] })) : [];
    postMessage({ type: 'done', ok: !!r.ok, why: r.why || null, cam, n: r.n || 0, rms: r.ok ? r.rms * s : null, focal35: r.focal35 ?? null, zoom: r.zoom ?? 5, method, detections: dets.length, matched });
  } catch (error) {
    postMessage({ type: 'error', message: error.message });
  }
};
