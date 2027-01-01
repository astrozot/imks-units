import { terrainFeatureEnabled, terrainFeatureGroup, terrainFeatureColor } from './terrainfeatures.js';
import { atmosphericState, atmosphericExtinction, atmosphericTransmission } from './atmosphere.js';
import { skyRadiance, sourceTransmission, columnTransmission, displayRadiance, EARTH_RADIUS } from './scattering.js';
import { tableToward, rayColumns } from './refraction.js';
import { drawRefractedSun } from './refracteddisc.js';
import { createCloudRenderer, cloudLight, cloudShade } from './cloudlayer.js';
// One cloud renderer per drawing context (weather.js layers, cloudlayer.js).
const cloudRenderers = new WeakMap();
import { showDeepObject } from './deepcatalog.js';
// The realistic view of coelum: a stereographic camera at the horizon, the
// sky's colour with the time of day, stars dimmed by twilight, moonlight and
// extinction, the Milky Way, the Sun's glare, the textured Moon with its
// phase, and the ground in front. Always drawn on a canvas.
import { shownThrough } from './precipitation.js';
import { R, pen, lookAt, planetMoons, hasMoons, diskRadius, saturnRings, skyGrid, gridLabelAt, projectVector, unprojectSky, pointVector, refractVector, eachFaint, FaintHit, placeLabels, horizonToJ2000, findObject, reticle, trackedNames, binaryCenterVisible, binaryCenterSymbol, deepColor, fontFor } from './coelum.js';
import { skyRaster, skyLight, skyColours } from './skyraster.js';
import { terrainRaster } from './terrainraster.js';
import { hourNear } from './nightlights.js';
import { terrainForeground, moonFlux as lunarIrradiance } from './terrainmesh.js';
import { lunarLimb, covered, tracePlanet, planetMap, planetPixelRatio, earthshineBrightness, lunarShadowLight, lunarShadowMean, lunarEclipseColor } from './skyview.js';
import { observerOrigin, moonDisk, moons, planetDisk, equatorial, earthShadow } from './astro.js';
import { projectLunarFeatures, LUNAR_COLOR } from './lunarfeatures.js';
import { projectMarsFeatures, MARS_COLOR } from './marsfeatures.js';

import { limbRadius, appendLunarLimb } from './lunarlimb.js';

const SOLID = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']);
const SUN_GLOW_REACH = 9;
const FLAT = () => 0;
export const SKY_LAYERS = { horizon: 'flat', ground: true, atmosphere: true, milkyway: true, constellations: false, boundaries: false, ecliptic: false, horizontal: false, equatorial: false, galactic: false, deep: false, minor: false, comets: true, satellites: true, framing: false, labels: true, labelSize: 14, moonSize: 'magnitude' };
// The diagonal of the view spans 140° at scale 1.
export const skyRadius = (W, H, scale) => Math.hypot(W, H) / 2 / Math.tan(35 * R) * scale;
// The default direction: toward the Sun near sunrise or sunset, otherwise
// toward the equator; tilted up so the horizon sits low in the view.
export function defaultSkyView(frame, W, H) {
  const sun = frame.bodies[0], az = sun.alt > -15 && sun.alt < 8 ? sun.az : frame.place[0] >= 0 ? 180 : 0;
  return { az, alt: 2 * Math.atan(0.24 * H / skyRadius(W, H, 1)) / R, scale: 1, auto: true };
}

// B−V to colour (after M. Charity's blackbody star colours, a little less
// saturated, as the eye sees them).
const BV = [[-0.4, [155, 178, 255]], [-0.1, [175, 196, 255]], [0.15, [212, 222, 255]], [0.4, [245, 245, 255]], [0.65, [255, 244, 228]], [0.9, [255, 228, 196]], [1.3, [255, 206, 156]], [2, [255, 180, 110]]];
const bvRGB = (bv = 0.6) => {
  let i = 1;
  while (i < BV.length - 1 && bv > BV[i][0]) i++;
  const [a, ca] = BV[i - 1], [b, cb] = BV[i], u = Math.max(0, Math.min(1, (bv - a) / (b - a)));
  return ca.map((x, k) => Math.round(x + (cb[k] - x) * u));
};
const BODY_RGB = { sun: [255, 246, 228], moon: [240, 238, 230], mercury: [230, 218, 205], venus: [255, 250, 232], mars: [255, 178, 140], jupiter: [255, 238, 214], saturn: [252, 236, 190], uranus: [196, 240, 238], neptune: [176, 196, 255], minor: [225, 218, 205], comet: [190, 245, 225] };

// Soft glow sprites, one per colour.
const sprites = new Map();
function glow(rgb) {
  const key = rgb.join(',');
  if (sprites.has(key)) return sprites.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${key},0.9)`); grad.addColorStop(0.12, `rgba(${key},0.45)`); grad.addColorStop(0.4, `rgba(${key},0.1)`); grad.addColorStop(1, `rgba(${key},0)`);
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  sprites.set(key, c);
  return c;
}

// The near side of the Moon (north up), as in the lunar eclipse sheet.
let moonImage = null;
export const moonTexture = typeof Image === 'undefined' ? Promise.resolve(null) : new Promise((resolve) => {
  const img = new Image();
  img.onload = () => { moonImage = img; resolve(img); };
  img.onerror = () => resolve(null);
  img.src = new URL('../img/moon.webp', import.meta.url).href;
});

// Share the rendering conditions with search's visibility calculation.
function skyLighting(frame, atmosphere, settings = null) {
  const sun = frame.bodies[0], moon = frame.bodies.find((o) => o.body === 'moon');
  // Eclipses: the part of the Sun covered by the Moon darkens the sky as
  // the Sun lower in the sky would (at totality, as 8° below the horizon);
  // the Moon in the Earth's shadow gives less light
  const sunV = pointVector(sun), moonV = moon ? pointVector(moon) : sunV, sunR = Math.asin(Math.min(1,695700 / sun.dist)), moonR = moon ? Math.asin(1737.4 / moon.dist) : 0;
  const apart = Math.acos(Math.max(-1, Math.min(1, sunV[0] * moonV[0] + sunV[1] * moonV[1] + sunV[2] * moonV[2])));
  const eclipsed = moon && apart < sunR + moonR ? covered(sunR, moonR, apart) : 0, total = moon && apart <= moonR - sunR;
  const sunAlt = eclipsed > 0.5 ? Math.min(sun.alt, 15 + (Math.log10(Math.max(1 - eclipsed, 1e-3)) + 0.5) * 9.2) : sun.alt;
  const illum = moon ? (1 + Math.cos(moon.phase * R)) / 2 * moonDim(moon) : 0;
  const moonAlt = moon?.alt ?? -90;
  const light = skyLight(sunAlt, { alt: moonAlt, illum }, atmosphere, settings, frame.place[2] || 0);
  return { sun, moon, eclipsed, total, sunAlt, illum, moonAlt, light };
}

// The Sun's and Moon's discs as light added to the sky in front of them
// (Terra's sky does the same): their surface brightness (flux over solid
// angle) times the air's transmission, on the sky's exposure and display
// curve. `sky`: the exposed sky radiance at the disc; returns the display
// increment (0–1 per channel) of sky + disc over the sky, so a disc is never
// darker than the sky around it, and the Sun never darker than its glitter.
const addedLight = (sky, X) => { const a = displayRadiance(sky, 1), b = displayRadiance(sky.map((x, k) => x + X[k]), 1); return a.map((v, k) => Math.max(0, b[k] - v)); };
function discLight(physical, v, brightness, table = null) {
  const dip = Math.acos(EARTH_RADIUS / (EARTH_RADIUS + physical.height));
  // Along the refracted ray (refraction.js) when known; else straight, with
  // a disc the straight-ray model would put below the horizon grazing it.
  const cols = table && rayColumns(table, Math.asin(Math.max(-1, Math.min(1, v[2]))));
  const T = cols ? columnTransmission(physical.medium, cols, [0, 0, 0]) : sourceTransmission(physical.medium, physical.height, Math.max(v[2], -Math.sin(dip) + 2e-4), false, [0, 0, 0]);
  const sky = skyRadiance(physical, v).map((x) => x * physical.exposure);
  return { sky, X: T.map((t) => t * brightness * physical.exposure) };
}
// Refraction lifts a disc's lower limb more than its upper one: near the
// horizon it is squashed along the vertical, to ~0.8 at the horizon. A
// squash by s along the screen direction u about the disc's centre q.
const squashMatrix = (q, { s, ux, uy }) => {
  const a = 1 + (s - 1) * ux * ux, b = (s - 1) * ux * uy, d = 1 + (s - 1) * uy * uy;
  return [a, b, b, d, q.x - a * q.x - b * q.y, q.y - b * q.x - d * q.y];
};
const unsquash = (q, sq, x, y) => { const k = (1 / sq.s - 1) * ((x - q.x) * sq.ux + (y - q.y) * sq.uy); return [x + k * sq.ux, y + k * sq.uy]; };

// Leave one magnitude of headroom so the target is a visible point rather
// than a barely perceptible dot at the exact limiting magnitude.
export function skyPointScale(frame, o, layers = {}) {
  if (!Number.isFinite(o.mag) || o.body === 'sun' || o.body === 'moon' || o.size || !o.body && !o.planet && o.type !== 'star') return 1;
  const opts = { ...SKY_LAYERS, ...layers }, { light } = skyLighting(frame, opts.atmosphere, opts.atmosphereSettings);
  const air = atmosphericState(opts.atmosphereSettings, frame.place[2] || 0);
  const mag = o.mag - (!o.body && !o.planet ? opts.starBoost || 0 : 0) + (opts.atmosphere ? atmosphericExtinction(o.alt, air) : 0);
  return 2 ** Math.max(0, (mag + 1 - light.limit) / 0.8);
}

// Reject only the barely perceptible dots at the limiting magnitude. A
// visible core can be smaller than a CSS pixel, especially during twilight.
// Resolved disks and explicitly drawn symbols remain targets.
export function skyPointHit(mag, limit, radius, resolved = false) {
  return { pickMag: mag, pickRadius: radius, pickResolved: resolved,
    pickable: radius >= 0.5 && (resolved || limit - mag >= 0.5) };
}

export function nearbySkyObjects(objects, p) {
  const nearby = [];
  for (const o of objects) {
    if (o.pickable === false) continue;
    const r = o.pickRadius ?? o.radius, d = Math.hypot(o.x - p.x, o.y - p.y);
    if (d < Math.max(14, r + 4)) nearby.push({ o, d });
  }
  nearby.sort((a, b) => a.d - b.d);
  if (!nearby.length) return nearby;
  // Only blend within a few screen pixels. Separately resolved companions
  // keep their own targets, even inside a larger body's touch tolerance.
  const anchor = nearby[0].o;
  const merged = nearby.filter(({ o }) => {
    const blend = o.pickResolved === false && anchor.pickResolved === false
      ? Math.max(4, o.pickRadius + anchor.pickRadius) : 4;
    return Math.hypot(o.x - anchor.x, o.y - anchor.y) <= blend;
  });
  const brightness = (o) => o.pickMag ?? o.mag ?? Infinity;
  merged.sort((a, b) => brightness(a.o) - brightness(b.o) || a.d - b.d);
  const best = merged[0];
  return [best, ...nearby.filter(hit => hit !== best)];
}

// view: az, alt and scale; a rotation (rows: the camera axes in horizontal
// coordinates), when given, turns the camera (the equatorial mount).
export function skyScene(frame, W, H, layers, view, ctx) {
  const opts = { ...SKY_LAYERS, ...layers }, radius = skyRadius(W, H, view.scale), rotation = view.rotation || lookAt(view.az, view.alt);
  if (observerOrigin(frame.place) !== 'topocentric') opts.ground = false;
  const cx = W / 2, cy = H / 2, p = pen(ctx), f = (x) => x.toFixed(2);
  const { sun, moon, eclipsed, total, sunAlt, illum, moonAlt, light } = skyLighting(frame, opts.atmosphere, opts.atmosphereSettings);
  const proj = (v) => { const q = projectVector(v, rotation, true); return { x: cx + q.x * radius, y: cy + q.y * radius, z: q.z }; };
  // With the atmosphere, objects are seen raised by the refraction (for the
  // pressure at the place's height); the horizontal grid is not.
  const air = atmosphericState(opts.atmosphereSettings, frame.place[2] || 0);
  const height = frame.place[2] || 0, refract = opts.atmosphere ? (v) => refractVector(v, height, opts.atmosphereSettings) : (v) => v;
  const apparent = (v) => { const q = proj(v); q.alt = Math.asin(Math.max(-1, Math.min(1, v[2]))) / R; q.az = (Math.atan2(v[0], v[1]) / R + 360) % 360; return q; };
  const xy = (o) => apparent(refract(pointVector(o)));
  // A disc's refraction squash (see squashMatrix), or null.
  const squashOf = (o, rad) => {
    if (!opts.atmosphere || !Number.isFinite(o.alt) || !Number.isFinite(o.az)) return null;
    const up = { az: o.az, alt: o.alt + rad / R }, down = { az: o.az, alt: o.alt - rad / R };
    const t = xy(up), b = xy(down), t0 = apparent(pointVector(up)), b0 = apparent(pointVector(down));
    const d = Math.hypot(b.x - t.x, b.y - t.y), d0 = Math.hypot(b0.x - t0.x, b0.y - t0.y), s = d0 > 0 ? d / d0 : 1;
    if (!(d > 0) || !(s > 0.2) || Math.abs(1 - s) < 2e-3) return null;
    return { s, ux: (b.x - t.x) / d, uy: (b.y - t.y) / d };
  };
  // The horizon: the local terrain (its skyline, while the surface loads), or flat.
  const hill = opts.horizon === 'terrain' && opts.terrain ? opts.terrain : FLAT;
  // Render first so a lost/unavailable WebGL context still gets the complete
  // legacy ground fallback. A successful surface owns its distant silhouette.
  const skySun={alt:sun.alt,vector:pointVector(sun),flux:1-eclipsed};
  const skyMoon={alt:moonAlt,illum,flux:moon?lunarIrradiance(moon.phase,moon.dist)*moonDim(moon):0,vector:moon?pointVector(moon):[0,0,-1]};
  const sky=opts.atmosphere?skyColours({sun:skySun,moon:skyMoon,atmosphere:true,atmosphereSettings:opts.atmosphereSettings,eyeElevation:height}):null;
  // Forecast clouds (opts.clouds: { layers, origin, drift }): over the sky's
  // objects, under the ground; they also dim the terrain's light.
  const clouds = opts.atmosphere && sky?.physical && opts.clouds?.layers?.length ? opts.clouds : null, cloudLit = clouds ? cloudLight(clouds.layers, sky.physical) : null;
  const surface = opts.ground && opts.horizon === 'terrain' && opts.terrainSurface ? terrainRaster(ctx, opts.terrainSurface, { W, H, radius, rotation, moving: !!(view.moving || view.animating), sun, lightingSunAlt: sunAlt, solarFlux: 1 - eclipsed, moon, appearance: opts.terrainAppearance, atmosphere: opts.atmosphere, atmosphereSettings: opts.atmosphereSettings, snow: opts.terrainSnow, precipitation: opts.terrainPrecipitation, streetWet: opts.terrainWet || 0, hour: hourNear(new Date(frame.t * 1000), frame.place[1]), wind: opts.terrainWind, lakeIce: opts.terrainLakeIce, sea: opts.terrainSea, clouds: clouds && { ...clouds, light: cloudLit }, sky, onRedraw: opts.onTerrainRedraw }) : null;
  const bg = skyRaster(ctx, {
    W, H, radius, camera: { rotation, stereographic: true }, samples: view.moving ? 22000 : 45000, toJ2000: horizonToJ2000(frame), kind: 'sky',
    milkyWay: opts.milkyway, ground: opts.ground, atmosphere: opts.atmosphere, atmosphereSettings: opts.atmosphereSettings, eyeElevation: frame.place[2] || 0, hill: surface ? terrainForeground(opts.terrainSurface) : hill,
    groundColor: opts.horizon === 'terrain' && opts.terrainSurface?.metrics.water?.observer && opts.terrainAppearance?.waterColor !== false ? [0.035,0.11,0.22].map(v => v*light.day+.003*light.twilight+.001) : null,
    sun: skySun, moon: skyMoon, colours: sky, shade: clouds ? cloudShade(clouds.layers, sky.physical) : null,
  });
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(bg.sky, 0, 0, bg.w, bg.h, 0, 0, bg.width, bg.height);
  const above = (q) => !opts.ground || q.alt > hill(q.az);
  const onScreen = (q, r) => q.z > -0.2 && q.x > -r && q.x < W + r && q.y > -r && q.y < H + r;
  // A disk whose centre is hidden can still cross the skyline. Test its
  // screen extent against the projected terrain, including sloping sides,
  // and let the ground painted last cover the occulted part. Build this
  // lazily at the terrain profile's 0.1 degree spacing, without refraction.
  let skyline = null;
  const aboveDisk = (q, r) => {
    if (above(q)) return true;
    if (!(r > 0)) return false;
    if (!skyline) skyline = Array.from({ length: 3601 }, (_, i) => {
      const az = i / 10;
      return proj(pointVector({ az, alt: hill(az) }));
    });
    for (let i = 1; i < skyline.length; i++) {
      const a = skyline[i - 1], b = skyline[i];
      if (a.z < -0.3 || b.z < -0.3) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy) || 0));
      if (Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy) < r) return true;
    }
    return false;
  };
  // Lines: drawn before the ground, which hides them; segments far behind
  // the camera are dropped.
  const line = (points, st, fixed = false) => {
    let d = '', last = null;
    for (const o of points) {
      const q = fixed ? proj(pointVector(o)) : xy(o);
      if (last && q.z > -0.3 && last.z > -0.3 && Math.hypot(q.x - last.x, q.y - last.y) < Math.max(W, H)) d += `M${f(last.x)},${f(last.y)}L${f(q.x)},${f(q.y)}`;
      last = q;
    }
    p.path(d, st);
  };
  const fade = opts.atmosphere ? 1 - 0.7 * light.day : 1;
  // Grids, denser as the view zooms in; labels are drawn with the others.
  const gridLabels = [];
  for (const [kind, stroke, opacity] of [['horizontal', '#7fbf8f', 0.45], ['equatorial', '#6f95e6', 0.5], ['galactic', '#c2a0d7', 0.5]]) {
    if (!opts[kind]) continue;
    const fixed = kind === 'horizontal';
    for (const g of skyGrid(kind, frame, rotation.slice(6, 9), 2 * Math.atan(Math.hypot(W, H) / 2 / radius) / R, radius / 2 * R)) {
      line(g.points, { stroke: opts.layerColors?.[kind] || stroke, width: 0.7, opacity: opacity * fade }, fixed);
      const key = `${kind}:${g.parallel}:${g.label}`;
      const q = gridLabelAt({ parallel: g.parallel, points: g.points.map((o) => (fixed ? apparent(pointVector(o)) : xy(o))) }, W, H, (o) => o.z > 0 && above(o), view.gridHistory?.get(key));
      if (view.gridHistory) { if (q) view.gridHistory.set(key, q); else view.gridHistory.delete(key); }
      if (q) gridLabels.push([q, g.label, opts.layerColors?.[kind] || stroke, opacity * fade]);
    }
  }
  if (opts.boundaries && frame.boundaries) for (const b of frame.boundaries) line(b, { stroke: '#c49a7a', width: 0.7, dash: [2, 3], opacity: 0.45 * fade });
  if (opts.ecliptic && frame.ecliptic) line(frame.ecliptic, { stroke: opts.layerColors?.ecliptic || '#e3b45c', width: 1, dash: [6, 4], opacity: 0.6 * fade });
  // The disks of the Sun, the Moon and the planets (pixels; at least the
  // size they are drawn) hide more distant sources, even on their night sides.
  const pxPerRadAt = (q) => radius / 2 / Math.cos(Math.acos(Math.max(-1, Math.min(1, q.z))) / 2) ** 2;
  const diskOf = (o, pxPerRad) => (o.body === 'sun' ? Math.max(5, Math.asin(Math.min(1,695700 / o.dist)) * pxPerRad) : o.body === 'moon' ? Math.max(6, Math.asin(1737.4 / o.dist) * pxPerRad) : diskRadius(o) * R * pxPerRad);
  const disks = [];
  let lunarDisk = null;
  for (const o of frame.bodies) {
    if (o.hidden) continue;
    if (!SOLID.has(o.body)) continue;
    const q = xy(o), r = diskOf(o, pxPerRadAt(q));
    if (!onScreen(q, Math.max(60, r * (o.body === 'moon' ? 1.01 : 1))) || !aboveDisk(q, r * (o.body === 'moon' ? 1.01 : 1))) continue;
    if (r > 1) {
      let profile = null, north = 0;
      if (o.body === 'moon' && r >= 80) {
        lunarDisk = moonDisk(frame.t, o, frame.place);
        profile = lunarLimb(lunarDisk, r, surfaceCanvas);
        const n = xy(o.north); north = Math.atan2(n.y - q.y, n.x - q.x) + Math.PI / 2;
      }
      let min = 1, max = 1;
      if (profile) { min = Infinity; max = 0; for (const v of profile) { min = Math.min(min, v); max = Math.max(max, v); } }
      const squash = o.body === 'sun' || o.body === 'moon' ? squashOf(o, o.body === 'sun' ? Math.asin(Math.min(1, 695700 / o.dist)) : Math.asin(1737.4 / o.dist)) : null;
      disks.push({ x: q.x, y: q.y, r: r * max, base: r, min: r * min, profile, north, dist: o.dist, squash });
    }
  }
  // Drawing order alone cannot hide a background object: textured bodies
  // add/screen their light onto the sky, including their dark hemispheres.
  // Mask every more distant source against the complete foreground disk.
  const behind = (q, dist = Infinity, extent = 0) => disks.some((d) => {
    if (!(d.dist < dist)) return false;
    const [px, py] = d.squash ? unsquash(d, d.squash, q.x, q.y) : [q.x, q.y], dx = px - d.x, dy = py - d.y;
    const edge = d.profile && extent === 0 ? d.base * limbRadius(d.profile, d.north - Math.atan2(dy, dx)) : d.min;
    return Math.hypot(dx, dy) + extent < edge;
  });
  const clipForeground = (dist = Infinity, q = null, extent = Infinity) => {
    for (const d of disks) {
      if (!(d.dist < dist) || q && (Math.abs(q.x - d.x) > d.r + extent || Math.abs(q.y - d.y) > d.r + extent)) continue;
      if (!d.cut) {
        d.cut = new Path2D(); d.cut.rect(0, 0, W, H);
        const disc = new Path2D();
        if (d.profile) appendLunarLimb(disc, d.profile, d.x, d.y, d.base, d.north);
        else { disc.moveTo(d.x + d.r, d.y); disc.arc(d.x, d.y, d.r, 0, 2 * Math.PI); }
        d.cut.addPath(disc, d.squash ? new DOMMatrix(squashMatrix(d, d.squash)) : undefined);
      }
      ctx.clip(d.cut, 'evenodd');
    }
  };
  const labels = [], objects = [];
  if (opts.constellations) for (const k of frame.constellations) {
    if (k.curves) for (const l of k.curves) line(l, { stroke: '#6d9be0', width: 0.9, opacity: 0.55 * fade });
    else for (const l of k.lines) line(l, { stroke: '#6d9be0', width: 0.9, opacity: 0.55 * fade });
    const q = xy(k);
    if (above(q) && onScreen(q, 0)) labels.push({ labelKind: 'constellations', ...q, name: k.name, color: `rgba(140,175,230,${0.8 * fade})`, r: 0, priority: 4, size: Math.max(10, opts.labelSize - 2), center: true });
  }
  if (opts.deep) for (const o of frame.deep) {
    if (!showDeepObject(o, view.scale, view.selected)) continue;
    const q = xy(o);
    if (!above(q) || !onScreen(q, 5) || behind(q)) continue;
    ctx.save(); clipForeground(Infinity, q, 5);
    p.circle(q.x, q.y, 4.5, { stroke: deepColor(o.type), width: 1, opacity: 0.75 * fade });
    ctx.restore();
    objects.push({ ...o, x: q.x, y: q.y, radius: 4.5 });
    labels.push({ ...q, name: o.name, color: deepColor(o.type), r: 5.5, priority: 3 });
  }
  // Stars: visible to the sky's limiting magnitude, dimmed near the
  // horizon; brighter ones with a soft halo. Sizes follow the magnitude
  // below the limit, which deepens as the view zooms in, so a magnified
  // cluster keeps its bright and faint members apart.
  const starBoost = opts.starBoost || 0;
  const zoom = Math.log2(Math.max(1, view.scale)), limit = light.limit + 0.8 * zoom, grow = Math.min(1.4, 1 + 0.1 * zoom);
  const pointRadius = (mag) => mag > limit ? 0 : Math.min(4.2, 0.5 + 0.05 * (limit - mag) ** 2) * grow;
  const point = (o, mag, rgb, q) => {
    const rel = limit - mag;
    if (rel < 0) return 0;
    const r = pointRadius(mag), a = Math.min(1, Math.max(0.15, rel / 1.8));
    ctx.save(); clipForeground(o.dist, q, r * 9);
    if (rel > 4 || o.body) {
      const s = r * (o.body ? 9 : 7) * (0.6 + 0.4 * Math.max(0, Math.min(1, (rel - 4) / 4)));
      ctx.globalAlpha = Math.min(1, 0.55 * a * (opts.atmosphere ? 1 : 0.6)); ctx.drawImage(glow(rgb), q.x - s, q.y - s, 2 * s, 2 * s);
    }
    ctx.globalAlpha = a; ctx.fillStyle = `rgb(${rgb.join(',')})`; ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return r;
  };
  for (const o of frame.stars) {
    const q = xy(o);
    if (!onScreen(q, 4) || !above(q) || behind(q)) continue;
    const mag = o.mag - starBoost + (opts.atmosphere ? atmosphericExtinction(o.alt, air) : 0);
    const r = point(o, mag, bvRGB(o.bv), q);
    if (!r) continue;
    objects.push({ ...o, x: q.x, y: q.y, radius: r, ...skyPointHit(mag, limit, r) });
    if (o.name === view.selected || o.named && o.mag < (view.scale > 1.5 ? 4.5 : 2.5) && o.mag + 0.5 < limit) labels.push({ labelKind: 'stars', ...q, name: o.name, color: `rgba(215,225,240,${0.85 * fade + 0.15})`, r, priority: 2 });
  }
  // Downloaded fainter stars, to the same limit.
  eachFaint(frame, limit + starBoost, (i, v, mag, bv) => {
    const q = apparent(refract(v));
    if (!onScreen(q, 2) || !above(q) || behind(q)) return;
    const apparentMag = mag - starBoost + (opts.atmosphere ? atmosphericExtinction(Math.asin(Math.max(-1, Math.min(1, v[2]))) / R, air) : 0);
    const r = point({}, apparentMag, bvRGB(bv), q);
    if (r) objects.push(Object.assign(new FaintHit(i, q.x, q.y, r), skyPointHit(apparentMag, limit, r)));
  }, { v: rotation.slice(6, 9), radius: 2 * Math.atan(Math.hypot(W, H) / 2 / radius) + 0.03 });
  const moonsOf = frame.bodies.filter((o) => !o.hidden && hasMoons(o)), surfaceBodies = [];
  const northAt = (o, q) => {
    const n = { ra: o.ra, dec: o.dec + 0.001 }, v = xy({ ...n, ...frame.hor(n) });
    return Math.atan2(v.y - q.y, v.x - q.x) + Math.PI / 2;
  };
  let lunarFeatures = [], marsFeatures = [], moonSizing = false;
  const surfaceAboveGround = (f) => {
    if (!opts.ground) return true;
    const v = unprojectSky((f.x - cx) / radius, (f.y - cy) / radius, rotation, true);
    return above({ alt: Math.asin(v[2]) / R, az: (Math.atan2(v[0], v[1]) / R + 360) % 360 });
  };
  // Paint nearer sources last as well, including unresolved minor bodies.
  for (const o of [...frame.bodies].sort((a, b) => b.dist - a.dist)) {
    if (o.hidden) continue;
    const minor = o.body === 'minor' || o.body === 'comet';
    if (o.body === 'satellite' || minor && !opts.minor && !(o.bright && opts.comets) && o.name !== view.selected && !view.revealed?.has(o.name)) continue;
    const q = xy(o);
    const pxPerRad = pxPerRadAt(q);
    const extent = diskOf(o, pxPerRad) * (o.body === 'saturn' ? 2.34 : o.body === 'moon' ? 1.01 : 1);
    // The solar glow extends beyond the limb (and the eclipse corona).
    // Keep painting it until the terrain or viewport covers the entire glow;
    // occultation masks and hit targets still use the solid disk's extent.
    const lightExtent = o.body === 'sun' ? extent * SUN_GLOW_REACH : extent;
    if (!onScreen(q, Math.max(60, lightExtent)) || !aboveDisk(q, lightExtent)) continue;
    // At totality the Sun's disk is hidden, but its corona remains visible.
    if (o.body !== 'sun' && behind(q, o.dist, extent)) continue;
    ctx.save(); clipForeground(o.dist, q, Math.max(60, extent * 10));
    let r, resolved = false;
    if (o.body === 'sun') {
      resolved = true;
      const transmission = opts.atmosphere ? atmosphericTransmission(o.alt, air) : [1, 1, 1], rgb = transmission.map((v, k) => Math.round([255, 246, 228][k] * v / Math.max(transmission[0], 1e-8)));
      r = diskOf(o, pxPerRad);
      const s = r * SUN_GLOW_REACH, squash = squashOf(o, Math.asin(Math.min(1, 695700 / o.dist)));
      // its light, the glare, the corona at totality and the disk, but
      // where the Moon covers them
      ctx.save();
      // clipForeground already uses the same terrain outline as the Moon.
      // A second circular cut would erase light visible through lunar valleys.
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.9 * Math.sqrt(1 - eclipsed); ctx.drawImage(glow(rgb), q.x - s, q.y - s, 2 * s, 2 * s);
      if (total) {
        const g = ctx.createRadialGradient(q.x, q.y, r, q.x, q.y, 5 * r);
        g.addColorStop(0, 'rgba(250, 248, 240, 0.9)'); g.addColorStop(0.12, 'rgba(225, 230, 240, 0.45)'); g.addColorStop(0.4, 'rgba(190, 205, 230, 0.12)'); g.addColorStop(1, 'rgba(160, 180, 220, 0)');
        ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(q.x - 5 * r, q.y - 5 * r, 10 * r, 10 * r);
      }
      ctx.globalAlpha = 1;
      if (sky?.physical) {
        // Through the refraction table toward the Sun, row by row and per
        // colour channel (refracteddisc.js): squashed near the horizon, with
        // any mirage images and the green rim; limb darkened, added to the sky.
        const table = tableToward(height, opts.atmosphereSettings, o.az), rho = Math.max(Math.asin(Math.min(1, 695700 / o.dist)), r / pxPerRad);
        const sky0 = skyRadiance(sky.physical, refract(pointVector(o))).map((x) => x * sky.physical.exposure);
        drawRefractedSun(ctx, table, { project: (v) => { const p = proj(v); return p.z > -0.2 ? p : null; }, az: o.az, alt: o.alt * R, rho, physical: sky.physical, X0: sky0, scale: Math.min(2, window.devicePixelRatio || 1), bounds: { W, H }, moving: !!(view.moving || view.animating) });
      } else {
        if (squash) ctx.transform(...squashMatrix(q, squash));
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = `rgb(${rgb.join(',')})`; ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else if (o.body === 'moon') {
      resolved = true;
      r = diskOf(o, pxPerRad);
      const northPoint = xy(o.north), shadowPoint = o.shadow && xy(o.shadow.center);
      if (r >= 10) surfaceBodies.push('moon');
      const disk = { ...(lunarDisk || moonDisk(frame.t, o, frame.place)), terrainOutline: r >= 80 }, north = Math.atan2(northPoint.y - q.y, northPoint.x - q.x) + Math.PI / 2;
      // With the atmosphere, the surface's light is scaled to the Moon's
      // physical brightness added to the sky (by day a faint pale disc); the
      // texture's white stands for the lit surface's mean brightness.
      let tint = null;
      if (sky?.physical) {
        const rho = Math.asin(1737.4 / o.dist), lit = Math.max(0.01, (1 + Math.cos(o.phase * R)) / 2);
        const { sky: X0, X } = discLight(sky.physical, refract(pointVector(o)), lunarIrradiance(o.phase, o.dist) / (Math.PI * rho * rho * lit), tableToward(height, opts.atmosphereSettings, o.az));
        tint = addedLight(X0, X.map((x, k) => x * MOON_ALBEDO[k]));
      }
      const squash = squashOf(o, Math.asin(1737.4 / o.dist)), M = squash && squashMatrix(q, squash);
      ctx.save(); if (M) ctx.transform(...M);
      const textured = drawMoon(ctx, o, q, r, xy(o.light), northPoint, light, opts.atmosphere, shadowPoint, { t: frame.t, W, H, unsquash: squash && ((x, y) => unsquash(q, squash, x, y)) }, disk, tint);
      ctx.restore();
      // Surface positions are transformed exactly like the GPU texture.
      // The fallback near-side photograph has no libration, so needs no labels.
      if (textured) lunarFeatures = projectLunarFeatures(disk, q, r, north, W, H,
        shadowPoint && { ...shadowPoint, umbra: o.shadow.umbra }, view.selected, view.unlitLunar === view.selected)
        .map((f) => M ? { ...f, x: M[0] * f.x + M[2] * f.y + M[4], y: M[1] * f.x + M[3] * f.y + M[5] } : f).filter(surfaceAboveGround);
    } else {
      const mag = o.mag + (opts.atmosphere ? atmosphericExtinction(o.alt, air) : 0);
      r = pointRadius(mag);
      if (!r) { ctx.restore(); continue; }
      const disk = diskRadius(o) * R * pxPerRad;
      if (disk >= r) {
        resolved = disk >= 2;
        if (hasMoons(o) && planetMap(o.body)?.moons) moonSizing = true;
        surfaceBodies.push(o.body);
        const model = planetSurface(frame, o);
        const textured = traceSurface(ctx, { ...model, hideMoons: true }, q, disk, northAt(o, q), { W, H }, opts.atmosphere ? 0.75 + 0.25 * (1 - light.day) : 1);
        if (textured && o.body === 'mars') marsFeatures = projectMarsFeatures(model, q, disk, northAt(o, q), W, H, view.selected).filter(surfaceAboveGround);
        if (!textured) drawPlanet(ctx, o, q, disk, xy(o.light), o.body === 'saturn' && saturnRings(frame, o, xy, disk));
        r = disk;
      } else point(o, mag, BODY_RGB[o.body], q);
    }
    ctx.restore();
    if (o.body === 'sun' && !aboveDisk(q, extent)) continue;
    objects.push({ ...o, x: q.x, y: q.y, radius: Math.max(r, 4),
      ...skyPointHit(o.mag + (opts.atmosphere ? atmosphericExtinction(o.alt, air) : 0), limit, r, resolved) });
    // Close-up disks identify themselves; omit both the name and its leader.
    if (!SOLID.has(o.body) || o.body === 'sun' || r < 40) labels.push({ labelKind: 'solar', ...q, name: o.name, color: o.body === 'sun' || o.body === 'moon' ? '#fff1c9' : '#ffc98f', r: Math.max(r, 3), priority: o.name === view.selected ? 0 : minor && !o.bright ? 2 : 1, important: !minor || !!o.bright, mag: o.mag });
  }
  // Test each moon against the viewport, independently of its planet.
  // Recenter the system tracer on the moon, preserving its mapped face,
  // illumination and eclipses even when the planet is far off screen.
  for (const o of moonsOf) for (const m of planetMoons(frame, o)) {
    if (m.hidden) continue;
    const q = xy(m), pxPerRad = pxPerRadAt(q), disk = m.diameter / 2 * R * pxPerRad;
    if (pxPerRad * R <= 20 || !onScreen(q, Math.max(4, disk)) || !aboveDisk(q, disk) || behind(q, m.dist, disk)) continue;
    const mag = m.mag + (opts.atmosphere ? atmosphericExtinction(m.alt, air) : 0), dot = pointRadius(mag);
    if (!dot && m.name !== view.selected) continue;
    // Share the planet's texture threshold, even when it is off screen.
    // Magnitude mode keeps a small moon at least as large as its former dot.
    const parentDot = pointRadius(o.mag + (opts.atmosphere ? atmosphericExtinction(o.alt, air) : 0));
    const parentResolved = parentDot > 0 && diskRadius(o) * R * pxPerRad >= parentDot;
    if (parentResolved && planetMap(o.body)?.moons) moonSizing = true;
    let mr = dot;
    if (parentResolved || disk >= Math.max(1, dot)) {
      mr = opts.moonSize === 'actual' ? disk : Math.max(disk, dot);
      surfaceBodies.push(o.body);
      const model = planetSurface(frame, o), moon = model.moons.find((v) => v.name === m.name);
      ctx.save(); clipForeground(m.dist, q, mr * 1.02);
      const textured = traceSurface(ctx, { ...model, moonsOnly: true }, q, mr / moon.r, northAt(m, q), { W, H },
        opts.atmosphere ? 0.75 + 0.25 * (1 - light.day) : 1, { center: moon, reach: moon.r * 1.02 });
      if (!textured) drawPlanet(ctx, { body: 'moon', phase: o.phase, opaque: true }, q, mr, xy(o.light), false);
      ctx.restore();
    } else point(m, mag, BODY_RGB[o.body], q);
    objects.push({ ...m, x: q.x, y: q.y, radius: Math.max(mr, 3), ...skyPointHit(mag, limit, mr, disk >= 2) });
    labels.push({ labelKind: 'solar', ...q, name: m.name, color: '#ffd9b0', r: Math.max(mr, 2), priority: m.name === view.selected ? 0 : 2, mag: m.mag });
  }
  // Satellites: sunlit ones as stars of their magnitude, with the trail of
  // the last seconds; in the Earth's shadow, unseen unless selected. The
  // stations are named, and the others brighter than magnitude 1.
  for (const o of frame.bodies) {
    if (o.hidden) continue;
    if (o.body !== 'satellite' || !opts.satellites && o.name !== view.selected && !view.revealed?.has(o.name)) continue;
    const q = xy(o), chosen = o.name === view.selected;
    if (!onScreen(q, 4) || !above(q) || behind(q, o.dist)) continue;
    let r = o.lit ? point(o, o.mag + (opts.atmosphere ? atmosphericExtinction(o.alt, air) : 0), [228, 242, 255], q) : 0;
    if (!r && !chosen) continue;
    ctx.save(); clipForeground(o.dist);
    if (o.trail?.length) line([o, ...o.trail], { stroke: o.lit ? '#cfe9ff' : '#8090a8', width: 1, opacity: 0.35 });
    if (!r) { r = 2; p.circle(q.x, q.y, r, { stroke: '#8090a8', width: 1 }); }
    ctx.restore();
    const hit = skyPointHit(o.mag + (opts.atmosphere ? atmosphericExtinction(o.alt, air) : 0), limit, r);
    objects.push({ ...o, x: q.x, y: q.y, radius: Math.max(r, 4), ...hit, pickable: o.lit && hit.pickable });
    if (chosen || o.satellite.group === 'stations' || o.mag < 1) labels.push({ labelKind: 'satellites', ...q, name: o.name, color: '#cfe9ff', r: Math.max(r, 3), priority: chosen ? 0 : 2, mag: o.mag });
  }
  // With local terrain the terrain renderer draws the clouds (by depth);
  // otherwise a separate cloud image over the sky.
  if (clouds && !surface) {
    if (!cloudRenderers.has(ctx)) cloudRenderers.set(ctx, createCloudRenderer());
    const layer = cloudRenderers.get(ctx).draw({ W, H, radius, rotation, layers: clouds.layers, physical: sky.physical, eye: height, origin: frame.place, drift: clouds.drift, cover: clouds.cover, scale: view.moving || view.animating ? 0.4 : 0.6 });
    if (layer) ctx.drawImage(layer, 0, 0, layer.width, layer.height, 0, 0, W, H);
  }
  if (bg.ground) ctx.drawImage(bg.ground, 0, bg.groundY, bg.w, bg.h, 0, 0, bg.width, bg.height);
  if (surface) ctx.drawImage(surface.canvas, 0, 0, W, H);
  // A photo pinned on the sky (opts.photo: { overlay (photooverlay.js),
  // opacity }): over the sky, its objects and the ground, under the labels.
  if (opts.photo?.opacity > 0) {
    const layer = opts.photo.overlay.render({ W, H, dpr: ctx.getTransform().a, radius, rotation, toJ2000: horizonToJ2000(frame), refract: opts.atmosphere ? { height, settings: opts.atmosphereSettings ?? null } : null });
    if (layer) { ctx.save(); ctx.globalAlpha = opts.photo.opacity; ctx.drawImage(layer, 0, 0, W, H); ctx.restore(); }
  }
  // Cardinal points on the horizon (with the ground), then labels over
  // everything.
  if (opts.ground) for (const [name, az, size, color] of [['N', 0, 17, '#ff8a6b'], ['NE', 45, 12, '#ffb49e'], ['E', 90, 17, '#ff8a6b'], ['SE', 135, 12, '#ffb49e'], ['S', 180, 17, '#ff8a6b'], ['SW', 225, 12, '#ffb49e'], ['W', 270, 17, '#ff8a6b'], ['NW', 315, 12, '#ffb49e']]) {
    const q = proj(pointVector({ alt: -1.2, az }));
    if (onScreen(q, 20)) { ctx.font = fontFor(size, 700); ctx.textAlign = 'center'; ctx.fillStyle = color; ctx.shadowColor = '#000a'; ctx.shadowBlur = 4; ctx.fillText(name, q.x, q.y + size / 2); ctx.shadowBlur = 0; }
  }
  ctx.font = fontFor(11); ctx.textAlign = 'left'; ctx.shadowColor = '#000c'; ctx.shadowBlur = 3;
  for (const [q, text, color, alpha] of gridLabels) { ctx.globalAlpha = Math.min(1, 1.8 * alpha); ctx.fillStyle = color; ctx.fillText(text, q.x + 3, q.y - 4); }
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  for (const feature of lunarFeatures) if (feature.label || feature.key === view.selected) {
    labels.push({ ...feature, size: opts.labelSize, color: LUNAR_COLOR, r: 2, priority: feature.key === view.selected ? -1 : 2, mag: -(feature.diameter || 0), key: feature.key });
  }
  const marsLabels = marsFeatures.filter((f) => f.label || f.key === view.selected)
    .sort((a, b) => Number(b.key === view.selected)-Number(a.key === view.selected) || Number(b.major)-Number(a.major) || b.size-a.size).slice(0, 28);
  for (const feature of marsLabels) labels.push({ ...feature, size: opts.labelSize, color: MARS_COLOR, r: 2, priority: feature.key === view.selected ? -1 : 2, key: feature.key });
  // Names fade in the fog with what they name; that selected keeps its own.
  const through = surface && opts.atmosphere ? shownThrough(opts.terrainPrecipitation) : null;
  if (through) for (const l of labels) {
    const body = l.key?.startsWith('lunar:') ? 'moon' : l.key?.startsWith('mars:') ? 'mars' : null, alt = body ? objects.find(o => o.body === body)?.alt : l.alt;
    if (Number.isFinite(alt) && (l.key || l.name) !== view.selected) l.alpha = through(Math.sin(alt * R), Infinity);
  }
  const surfaceFeatures = [...lunarFeatures, ...marsFeatures];
  // Terrestrial features are already occlusion-tested against the mesh.
  // Project them directly, bypassing astronomical refraction and sky clipping.
  const terrainFeatures = [];
  if (surface) {
    // Skyline summits first, then the highest within each category.
    // A first pass takes the best two per category and screen column, so a distant high
    // range does not take every label from the rest of the panorama.
    const ranked = (opts.terrainFeatures || []).filter(feature => terrainFeatureEnabled(feature, opts.terrainAppearance) && (sun.alt >= -6 || feature.key === view.selected))
      .map(feature => ({ ...feature, alpha: feature.key === view.selected ? 1 : through?.(feature.vector[2], feature.distance) ?? 1 })).filter(feature => feature.alpha > 0).map(feature => ({ ...feature, ...proj(feature.vector) }))
      .filter(q => onScreen(q, 8)).sort((a, b) => Number(b.key === view.selected) - Number(a.key === view.selected) || Number(b.skyline) - Number(a.skyline)
        || (b.elevation ?? b.modelElevation) - (a.elevation ?? a.modelElevation) || a.distance - b.distance);
    // Share crowded views between enabled categories, so a dense skyline
    // cannot consume every slot before settlements, water and cabins appear.
    const groups = new Map();
    for (const feature of ranked) {
      const group = terrainFeatureGroup(feature);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(feature);
    }
    const balanced = [], queues = [...groups.values()];
    for (let i = 0; balanced.length < ranked.length; i++) for (const queue of queues) if (queue[i]) balanced.push(queue[i]);
    const limit = Math.min(120, Math.ceil(W / 24 * Math.sqrt(view.scale || 1))), columns = new Map(), rest = [];
    for (const f of balanced) {
      const c = `${terrainFeatureGroup(f)}:${Math.floor(f.x / 48)}`, n = columns.get(c) || 0;
      if (n < 2 || f.key === view.selected) { columns.set(c, n + 1); terrainFeatures.push(f); } else rest.push(f);
      if (terrainFeatures.length >= limit) break;
    }
    terrainFeatures.push(...rest.slice(0, Math.max(0, limit - terrainFeatures.length)));
  }
  for (const [rank, feature] of terrainFeatures.entries()) {
    const chosen = feature.key === view.selected, color = terrainFeatureColor(feature, opts.layerColors);
    ctx.globalAlpha = feature.alpha; p.circle(feature.x, feature.y, chosen ? 3 : 2, { fill: color, stroke: '#17202b', width: 1 }); ctx.globalAlpha = 1;
    // Bilingual OSM names ("Königspitze - Gran Zebrù"): the first on the
    // label, both in the details.
    if (chosen || terrainFeatureGroup(feature) !== 'peaks' || opts.terrainAppearance?.peakLabels !== false) labels.push({ ...feature, name: feature.name.split(/ - | \/ /)[0] || feature.name, size: opts.labelSize, color, r: 3, priority: chosen ? -1 : 3, important: true, up: true, mag: rank });
    if (chosen) reticle(p, feature.x, feature.y, 5, color);
  }
  surfaceFeatures.push(...terrainFeatures);
  const symbols = objects.filter((o) => o.body && !(o.body === 'moon' && lunarFeatures.length || o.body === 'mars' && marsFeatures.length)), names = new Set([...objects.filter(o => o.pickable !== false).map((o) => o.name), ...surfaceFeatures.map((f) => f.key)]);
  for (const o of frame.barycenters || []) {
    if (!binaryCenterVisible(o,frame,xy,view)) continue;
    const q = xy(o); if (!onScreen(q,4) || !above(q) || behind(q,Infinity)) continue;
    binaryCenterSymbol(p,q.x,q.y); objects.push({...o,...q,radius:4});
  }
  let hitLabels = [];
  const enabledLabels = labels.filter(label => opts.labelKinds?.[label.labelKind] !== false && label.alpha !== 0);
  const visibleLabels = opts.labels ? enabledLabels : enabledLabels.filter(l => l.key?.startsWith('terrain:') || l.key && l.key === view.selected);
  if (visibleLabels.length) {
    ctx.shadowColor = '#000c'; ctx.shadowBlur = 3;
    hitLabels = placeLabels(visibleLabels, {
      W, H, size: opts.labelSize, symbols, history: view.labelHistory,
      draw: (l, x, y) => {
        ctx.font = fontFor(l.size || opts.labelSize); ctx.textAlign = 'left'; ctx.globalAlpha = l.alpha ?? 1;
        if (l.key?.startsWith('lunar:') || l.key?.startsWith('mars:')) { ctx.strokeStyle = '#08162b'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeText(l.text, x, y); }
        ctx.fillStyle = l.color; ctx.fillText(l.text, x, y); ctx.globalAlpha = 1;
      },
      leader: (l, x, y) => { ctx.beginPath(); ctx.moveTo(l.x, l.y); ctx.lineTo(x, y); ctx.strokeStyle = l.color; ctx.globalAlpha = 0.6 * (l.alpha ?? 1); ctx.lineWidth = 0.7; ctx.stroke(); ctx.globalAlpha = 1; },
    }).filter((l) => names.has(l.name));
    ctx.shadowBlur = 0;
  }
  for (const [name,color] of [[view.selected,view.selectionColor || '#ffe9a8'],...trackedNames(view).map(name=>[name,'#ff5555'])]) {
    const chosen = findObject(frame,name);
    if (!chosen || (chosen.body === 'sun' || chosen.outOfRange) && chosen.hidden) continue;
    const o = objects.find(x=>x.name===chosen.name), q = o || xy(chosen);
    if (o || q.z > -0.2 && !behind(q,chosen.dist ?? Infinity)) reticle(p,q.x,q.y,o ? o.radius : 3,color);
  }
  for (const [selectionKey,selectionColor] of [[view.selected,view.selectionColor],...trackedNames(view).map(name=>[name,'#ff5555'])]) {
  const selectedFeature = lunarFeatures.find((f) => f.key === selectionKey);
  if (selectedFeature) {
    ctx.save(); ctx.shadowColor = '#08162b'; ctx.shadowBlur = 3;
    const e = selectedFeature.ellipse;
    p.ellipse(e.x, e.y, e.rx, e.ry, e.angle / R, { stroke: '#08162b', width: 3.5 });
    p.ellipse(e.x, e.y, e.rx, e.ry, e.angle / R, { stroke: selectionColor || LUNAR_COLOR, width: 1.5 });
    ctx.restore();
    if (selectedFeature.sunlight <= 0.005 && selectedFeature.size < 8) reticle(p, selectedFeature.x, selectedFeature.y, 4, selectionColor || LUNAR_COLOR);
  }
  const selectedMars = marsFeatures.find((f) => f.key === selectionKey);
  if (selectedMars) {
    if (selectedMars.outline) {
      ctx.save(); ctx.beginPath();
      let previous = null;
      for (const point of selectedMars.outline) {
        if (point.visible) ctx[previous?.visible ? 'lineTo' : 'moveTo'](point.x, point.y);
        previous = point;
      }
      ctx.strokeStyle = '#08162b'; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.strokeStyle = selectionColor || MARS_COLOR; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
    } else reticle(p, selectedMars.x, selectedMars.y, 4, selectionColor || MARS_COLOR);
  }
  }
  return { objects, radius, hitLabels, light, lunarFeatures, marsFeatures, terrainFeatures, surfaceBodies, moonSizing, terrainSurface: !!surface, lamps: surface?.lamps ?? [] };
}

// Keep the physical disk and moon-shadow geometry with the frame, independent
// of pan/zoom. The tracer's axes are celestial west, north, toward Earth.
const planetSurfaces = new WeakMap();
function planetSurface(frame, o) {
  let cache = planetSurfaces.get(frame);
  if (!cache || cache.t !== frame.t) { cache = { t: frame.t }; planetSurfaces.set(frame, cache); }
  if (!cache[o.body]) {
    const system = hasMoons(o) ? moons(o.body, frame.t) : planetDisk(o.body, frame.t);
    cache[o.body] = { ...system, planet: o.body, t: frame.t,
      moons: system.moons.map((m) => ({ name: m.name, ...m.view })) };
  }
  return cache[o.body];
}

// A planet's disk with its phase (the night side faint), darker toward the
// limb; Saturn's rings behind it, then their near half in front.
function drawPlanet(ctx, o, q, r, lightPoint, rings) {
  // Blend the outer planets' dark limbs into the sky. The inner planets
  // keep their dark silhouettes so their crescent phases remain clear.
  ctx.save();
  if (o.body !== 'venus' && o.body !== 'mercury' && !o.opaque) ctx.globalCompositeOperation = 'screen';
  const rgb = BODY_RGB[o.body], ring = (near) => {
    ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(rings.angle);
    if (near) { ctx.beginPath(); ctx.rect(-rings.outer - 2, 0, 2 * rings.outer + 4, rings.near * (rings.outer + 2)); ctx.clip(); }
    ctx.beginPath(); ctx.ellipse(0, 0, rings.outer, rings.outer * rings.open, 0, 0, Math.PI * 2); ctx.ellipse(0, 0, rings.inner, rings.inner * rings.open, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(214, 196, 150, 0.85)'; ctx.fill('evenodd'); ctx.restore();
  };
  if (rings) ring(false);
  const k = Math.cos((o.phase || 0) * R), lit = new Path2D();
  for (let i = 0; i <= 32; i++) { const a = -Math.PI / 2 + i * Math.PI / 32; lit[i ? 'lineTo' : 'moveTo'](r * Math.cos(a), r * Math.sin(a)); }
  for (let i = 0; i <= 32; i++) { const a = Math.PI / 2 - i * Math.PI / 32; lit.lineTo(-k * r * Math.cos(a), r * Math.sin(a)); }
  ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(Math.atan2(lightPoint.y - q.y, lightPoint.x - q.x));
  ctx.fillStyle = `rgb(${rgb.map((x) => Math.round(x * 0.07)).join(',')})`; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  const g = ctx.createRadialGradient(r * 0.3, 0, 0, 0, 0, r);
  g.addColorStop(0, `rgb(${rgb.join(',')})`); g.addColorStop(1, `rgb(${rgb.map((x) => Math.round(x * 0.55)).join(',')})`);
  ctx.clip(lit); ctx.fillStyle = g; ctx.fillRect(-r, -r, 2 * r, 2 * r);
  ctx.restore();
  if (rings) ring(true);
  ctx.restore();
}

// Sky illumination uses physical flux, without the disk's display exposure.
// The Moon's colour (slightly reddish).
const MOON_ALBEDO = [1, 0.96, 0.9];
const moonDim = (o) => lunarShadowMean(o.shadow).brightness;

// A resolved surface traced on the GPU (skyview.js), with its rotation,
// lighting, relief or moon shadows, and Saturn's rings. Crop to the screen
// in the body's celestial frame before tracing, even with its center outside
// the viewport. The Moon adds its light; planets use the close-up's blend.
// False without WebGL (or before its map is loaded).
const surfaceCanvas = typeof document === 'undefined' ? null : document.createElement('canvas');
const moonFallback = typeof document === 'undefined' ? null : document.createElement('canvas');
// Multiply a canvas's colour by tint (0–1 per channel), over opaque black:
// only for drawing with 'lighter', where black adds nothing (tinting the
// semi-transparent limb in place would leave a ring of the tint colour).
const tintCanvas = typeof document === 'undefined' ? null : document.createElement('canvas');
function tinted(src, w, h, tint) {
  if (!tint) return src;
  if (tintCanvas.width !== w || tintCanvas.height !== h) { tintCanvas.width = w; tintCanvas.height = h; }
  const g = tintCanvas.getContext('2d');
  g.globalCompositeOperation = 'copy'; g.drawImage(src, 0, 0, w, h, 0, 0, w, h);
  g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'multiply'; g.fillStyle = `rgb(${tint.map((v) => Math.round(255 * Math.min(1, v))).join(',')})`; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  return tintCanvas;
}
function traceSurface(ctx, disk, q, r, north, { W, H, unsquash = null }, alpha, { center = { x: 0, y: 0 }, reach = disk.planet === 'saturn' ? 2.34 : 1.02, tint = null } = {}) {
  if (!surfaceCanvas || (disk.planet === 'moon' && r < 10) || !planetMap(disk.planet)?.img) return false;
  // the screen's corners in the body's frame (celestial north up)
  const c = Math.cos(north), s = Math.sin(north), xs = [], ys = [];
  for (const corner of [[0, 0], [W, 0], [0, H], [W, H]]) { const [x, y] = unsquash ? unsquash(...corner) : corner, dx = x - q.x, dy = y - q.y; xs.push(dx * c + dy * s); ys.push(-dx * s + dy * c); }
  const extent = r * reach;
  const L = Math.max(-extent, Math.min(...xs)), Rt = Math.min(extent, Math.max(...xs)), T = Math.max(-extent, Math.min(...ys)), B = Math.min(extent, Math.max(...ys));
  if (Rt <= L || B <= T) return true;
  const requested = Math.min(2, window.devicePixelRatio || 1);
  const k = disk.planet === 'moon' ? planetPixelRatio(Rt - L, B - T, requested) : requested;
  const w = Math.ceil((Rt - L) * k), h = Math.ceil((B - T) * k);
  if (!tracePlanet(surfaceCanvas, disk, center.x + L / r, center.y - T / r, w, h, r * k)) return false;
  ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(north);
  ctx.globalCompositeOperation = disk.moonsOnly ? 'source-over' : disk.planet === 'moon' ? 'lighter' : disk.planet === 'venus' || disk.planet === 'mercury' ? 'source-over' : 'screen'; ctx.globalAlpha = alpha;
  ctx.drawImage(tinted(surfaceCanvas, w, h, tint), 0, 0, w, h, L, T, w / k, h / k);
  ctx.restore();
  return true;
}

// The Moon: its near side turned with celestial north, the lit part bright
// and the rest faint with earthshine; paler by day; in a lunar eclipse,
// the Earth's shadow on it, centered at shadowPoint: the penumbra darker
// inward, the umbra dark red.
// tint: the Moon's physical light added to the sky (see addedLight), which
// replaces the fixed day/night alpha; null without the atmosphere.
function drawMoon(ctx, o, q, r, lightPoint, northPoint, light, atmosphere, shadowPoint = null, screen, disk, tint = null) {
  const k = Math.cos(o.phase * R), angle = Math.atan2(lightPoint.y - q.y, lightPoint.x - q.x), north = Math.atan2(northPoint.y - q.y, northPoint.x - q.x) + Math.PI / 2;
  const night = 1 - light.day;
  if (shadowPoint) {
    const dx = (shadowPoint.x - q.x) / r, dy = (shadowPoint.y - q.y) / r;
    disk = { ...disk, eclipse: { ...o.shadow,
      x: dx * Math.cos(north) + dy * Math.sin(north),
      y: dx * Math.sin(north) - dy * Math.cos(north),
      exposure: lunarShadowMean(o.shadow).exposure } };
  }
  const alpha = tint ? 1 : atmosphere ? 0.75 + 0.25 * night : 1;
  const textured = traceSurface(ctx, disk, q, r, north, screen, alpha, { tint });
  const target = ctx;
  if (!textured) {
    // Isolate the surface so eclipse lighting never multiplies the sky.
    const fallback = moonFallback, size = Math.max(2, Math.min(1024, Math.ceil(2 * r)));
    fallback.width = fallback.height = size;
    const ctx = fallback.getContext('2d', { willReadFrequently: true });
    ctx.save(); ctx.scale(size / (2 * r), size / (2 * r));
    const lit = new Path2D();
    for (let i = 0; i <= 32; i++) { const a = -Math.PI / 2 + i * Math.PI / 32; lit[i ? 'lineTo' : 'moveTo'](r * Math.cos(a), r * Math.sin(a)); }
    for (let i = 0; i <= 32; i++) { const a = Math.PI / 2 - i * Math.PI / 32; lit.lineTo(-k * r * Math.cos(a), r * Math.sin(a)); }
    lit.closePath();
    const face = (alpha) => {
      ctx.globalAlpha = alpha;
      if (moonImage) { ctx.save(); ctx.rotate(north - angle); ctx.drawImage(moonImage, -r, -r, 2 * r, 2 * r); ctx.restore(); }
      else { ctx.fillStyle = '#e9e5d9'; ctx.fillRect(-r, -r, 2 * r, 2 * r); }
    };
    ctx.save(); ctx.translate(r, r); ctx.rotate(angle);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.clip();
    // Low-resolution fallback uses the same phase/distance brightness;
    // the detailed shader also lights individual slopes toward Earth.
    face(Math.min(1, 1.3 * earthshineBrightness(disk)));
    ctx.clip(lit);
    face(1);
    ctx.restore(); ctx.restore(); ctx.globalAlpha = 1;
    if (disk.eclipse) {
      const image = ctx.getImageData(0, 0, size, size), px = image.data, e = disk.eclipse;
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const at = 4 * (j * size + i);
        if (!px[at + 3]) continue;
        const dx = 2 * (i + 0.5) / size - 1, dy = 2 * (j + 0.5) / size - 1;
        const x = dx * Math.cos(north) + dy * Math.sin(north), y = dx * Math.sin(north) - dy * Math.cos(north);
        const rgb = lunarEclipseColor([px[at], px[at + 1], px[at + 2]].map((v) => v / 255),
          lunarShadowLight(e, Math.hypot(x - e.x, y - e.y)), e.exposure);
        for (let k = 0; k < 3; k++) px[at + k] = 255 * rgb[k];
      }
      ctx.putImageData(image, 0, 0);
    }
    target.save(); target.globalCompositeOperation = 'lighter'; target.globalAlpha = alpha;
    target.drawImage(tinted(fallback, size, size, tint), 0, 0, size, size, q.x - r, q.y - r, 2 * r, 2 * r); target.restore();
  }
  return textured;
}

// A geocentric, celestial-north-up close-up for the eclipse sheet. Use
// exactly the Sky surface path, including libration, relief, eclipse light
// and the Canvas fallback, without the horizon or observer's atmosphere.
export function lunarAppearance(canvas, t) {
  const W = canvas.width, H = canvas.height, q = { x: W / 2, y: H / 2 }, r = Math.min(W, H) * 62 / 140;
  const moon = equatorial('moon', t), disk = moonDisk(t, moon), g = earthShadow(t);
  const dra = ((g.center.ra - moon.ra + 540) % 360) - 180;
  const x = -dra * Math.cos(moon.dec * R) / g.moon.r, y = (g.center.dec - moon.dec) / g.moon.r;
  const d = Math.hypot(x, y), shadow = d <= g.penumbra / g.moon.r + 1
    ? { umbra: g.umbra / g.moon.r, penumbra: g.penumbra / g.moon.r, d } : null;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  drawMoon(ctx, { phase: Math.acos(Math.max(-1, Math.min(1, disk.sun[2]))) / R, shadow }, q, r,
    { x: q.x + disk.sun[0], y: q.y - disk.sun[1] }, { x: q.x, y: q.y - 1 }, { day: 0 }, false,
    shadow && { x: q.x + x * r, y: q.y - y * r }, { W, H }, disk);
}
