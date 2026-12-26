// The plate solver off the main thread, for Coelum's Stars in a photo
// (coelumphoto.js): one photo per worker, which is ended afterwards, so
// that the quad index (built anew for each photo: 0.2 s, up to 2 s for 20×)
// keeps no memory between photos.
//
// In: { rgba (ArrayBuffer), W, H, zoom (5, 10 or 20), hint, atmosphere }
// where hint, when the photo gives its time, place, tilt and lens, is
// { t (s), place [lat, lon, height], R (photometa.js's photoRotation),
// focal35 }, and atmosphere, when it gives its time and place, { t, place }:
// the camera is then refitted on the apparent sky, the refraction across
// the field included (platesolve.js's atm).
// Out: { type: 'progress', step: 'detect' | 'level', zoom }, then
// { type: 'done', ok, why, cam, n, rms, focal35, zoom, method, refracted,
// detections, matched: [{ x, y, name, mag }] } with the camera (true J2000
// directions in, through cam.atm when refracted) in the given image's
// pixels, or { type: 'error', message }.
import { grayImage, detectStars, solveZoom, catalogStars, horizonSky, hintFor, solveHinted, refitCamera, atmosphereScale, atmosphereRefraction } from './platesolve.js';
import { CHART_STARS } from './stardata.js';
import { readStars, skyFrame, horizonToJ2000 } from './coelum.js';

// The fainter stars Coelum keeps (faintstars.js: the same cache and key).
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

onmessage = async ({ data: { rgba, W, H, zoom = 5, hint = null, atmosphere = null } }) => {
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
      const stars = catalogStars({ chart: CHART_STARS }), f = hint.focal35 / F35 * diag, seen = horizonSky(stars, toHorizon);
      const h = solveHinted(dets, seen, hintFor({ R: hint.R, f, W: image.W, H: image.H, heading: false }), size);
      if (h.ok) {
        // Solved on the refracted horizon sky: refitted on the J2000
        // directions of the same stars, as the camera is used (refitCamera)
        const j2000 = seen.map(({ m, i }) => ({ e: [stars.xyz[3 * i], stars.xyz[3 * i + 1], stars.xyz[3 * i + 2]], m, i }));
        const j = refitCamera(dets, j2000, { ...h, cam: { ...h.cam, R: mul(h.cam.R, toHorizon) } }, size);
        r = { ...j, focal35: j.cam.f / diag * F35, zoom: 5 };
        method = 'hint'; catalog = stars;
      }
    }
    // With the time and place: the apparent sky, refraction and all, in the
    // horizon frame; the camera then maps true directions through it. Kept
    // when it fits as many stars about as closely (refitCamera).
    let refracted = false;
    if (r.ok && atmosphere) {
      const toHorizon = transpose(horizonToJ2000(skyFrame(atmosphere.t, atmosphere.place))), scale = atmosphereScale(atmosphere.place[2]);
      const R = mul(r.cam.R, transpose(toHorizon)), axis = [R[6], R[7], R[8]], cone = Math.cos(Math.min(Math.PI / 2, 1.5 * Math.atan(diag / 2 / r.cam.f) + 2 * Math.PI / 180));
      const seen = horizonSky(catalog, toHorizon, { refraction: alt => atmosphereRefraction(alt, scale) }).filter(st => st.e[0] * axis[0] + st.e[1] * axis[1] + st.e[2] * axis[2] >= cone);
      const a = refitCamera(dets, seen, { ...r, cam: { ...r.cam, R } }, size);
      if (a.refit) { r = { ...a, cam: { ...a.cam, atm: { M: toHorizon, scale } } }; refracted = true; }
    }
    // Back to the given image's pixels (grayImage may have binned it;
    // positions are continuous, pixel i spanning [i, i + 1)).
    const s = image.scale, at = v => v * s;
    const cam = r.ok ? { ...r.cam, W, H, cx: at(r.cam.cx), cy: at(r.cam.cy), f: r.cam.f * s } : null;
    const matched = r.ok ? r.stars.map(m => ({ x: at(m.x), y: at(m.y), name: catalog.name[m.i] || '', mag: catalog.v[m.i] })) : [];
    postMessage({ type: 'done', ok: !!r.ok, why: r.why || null, cam, n: r.n || 0, rms: r.ok ? r.rms * s : null, focal35: r.focal35 ?? null, zoom: r.zoom ?? 5, method, refracted, detections: dets.length, matched });
  } catch (error) {
    postMessage({ type: 'error', message: error.message });
  }
};
