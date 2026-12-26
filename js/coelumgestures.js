// The gestures on the sky of the explorer (coelumui.js): drag, pinch, wheel,
// tap, long press and the keys.
import { nearbySkyObjects, skyRadius } from './coelumsky.js';
import { chartRadius, unprojectSky, horizonToJ2000, SKY_IDENTITY, rotateSky, projectVector, lookAt, R } from './coelum.js';
import { unrefractVector } from './angulardistance.js';
import { pickTerrainPoint } from './terrainlens.js';
import { pickLunarFeature } from './lunarfeatures.js';
import { pickMarsFeature } from './marsfeatures.js';
import { zenithSide, solveLook, levelChart } from './chartcamera.js';

export function createGestures(ui) {
  const {
    svg, interact, zoom, viewport, $, currentView, fit, measurable, atmosphereOn, layers, say, draw, updateTerrainLens, select, settle,
    terrainShare, terrainMove, terrainAlign, root, scaleLimits, phoneCamera, applyPhone, requestDraw, skyView, views, applyLock,
    hideTerrainLens,
  } = ui;
  // Wheels and trackpads: a pinch arrives as a wheel with Ctrl (smaller
  // steps), or in Safari as gesture events. A pinch over the controls
  // zooms the sky too, not the page; over a panel, nothing.
  svg.addEventListener('wheel', (ev) => { ev.preventDefault(); interact(200); zoom(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.002)), true, ev.ctrlKey); }, { passive: false });
  const overPanel = (ev) => ev.target.closest('.coelum-panel');
  for (const el of [viewport, $('.coelum-topbar'), $('.coelum-timebar')]) {
    el.addEventListener('gesturestart', (ev) => { ev.preventDefault(); pinchScale = pointers.size || overPanel(ev) ? 0 : currentView().scale; });
    el.addEventListener('gesturechange', (ev) => { ev.preventDefault(); if (!pinchScale || pointers.size) return; interact(200); zoom(pinchScale * ev.scale / currentView().scale, true, true); });
    el.addEventListener('gestureend', (ev) => { ev.preventDefault(); pinchScale = 0; });
    el.addEventListener('touchmove', (ev) => { if (ev.touches.length > 1) ev.preventDefault(); }, { passive: false });
  }
  svg.addEventListener('dblclick', fit);

  // Gestures: the grabbed point of the sky follows the finger, with the
  // horizon level (the chart may tilt over the zenith); two fingers zoom
  // about their middle.
  const pointers = new Map();
  let gesture = null, lastTap = null, pinchScale = 0;
  const point = (ev) => { const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
  const centroid = () => {
    const p = [...pointers.values()];
    return { x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length, distance: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 };
  };
  const picksAt = (p) => {
    // Choose the nearest rendered symbol, using the same projection.
    const nearby = ui.mode === 'sky' ? nearbySkyObjects(ui.drawn.objects, p)
      : ui.drawn.objects.map((o) => ({ o, d: Math.hypot(o.x - p.x, o.y - p.y) })).filter(({ o, d }) => d < Math.max(14, o.radius + 4)).sort((a, b) => a.d - b.d);
    const label = ui.drawn.hitLabels.find(({ box }) => p.x >= box[0] && p.x <= box[2] && p.y >= box[1] && p.y <= box[3]);
    // A symbol right under the finger wins over a label lying on it.
    const direct = nearby[0] && nearby[0].d <= (nearby[0].o.pickRadius ?? nearby[0].o.radius) + 2 ? nearby[0].o.name : null;
    return { nearby, label, direct };
  };
  // While measuring, a tap sets an end: an object under it, or the point of
  // the sky itself. The first two set both ends, the next move the second.
  const measureAt = (p) => {
    const { nearby, label, direct } = picksAt(p), previous = ui.measure, near = nearby[0]?.o;
    // well inside a large disc (the Moon zoomed in) the point itself is meant
    const inside = ui.drawn.objects.some((o) => o.radius > 60 && Math.hypot(o.x - p.x, o.y - p.y) > 24 && Math.hypot(o.x - p.x, o.y - p.y) < o.radius - 14);
    const name = inside ? null : [direct, label?.name, near?.name].find(measurable);
    let point = name && { name };
    if (!point) {
      const sky = ui.mode === 'sky', radius = sky ? skyRadius(ui.size, ui.height, currentView().scale) : chartRadius(ui.size, ui.height, currentView().scale);
      const seen = unprojectSky((p.x - ui.size / 2) / radius, (p.y - ui.height / 2) / radius, ui.lensRotation, sky);
      const v = sky && atmosphereOn() ? unrefractVector(seen, ui.place[2] || 0, layers.sky.atmosphereSettings) : seen, M = horizonToJ2000(ui.frame);
      point = { j2000: [0, 1, 2].map((i) => M[3 * i] * v[0] + M[3 * i + 1] * v[1] + M[3 * i + 2] * v[2]) };
    }
    if (!ui.measure.from) ui.measure = { from: point, to: null };
    else if (!name || name !== ui.measure.from.name) {
      ui.measure = { from: ui.measure.from, to: point };
      if (!ui.measureHinted) { ui.measureHinted = true; say('Tap elsewhere to move the second end.'); }
    }
    // (a double tap resets the view and leaves the ends as they were)
    lastTap = { time: performance.now(), x: p.x, y: p.y, measure: previous };
    draw();
  };
  const selectAt = (p,held) => {
    if (held && ui.mode === 'sky' && !ui.moons && ui.drawn.terrainSurface && ui.lensRotation) {
      const radius = skyRadius(ui.size, ui.height, currentView().scale);
      const ray = unprojectSky((p.x - ui.size / 2) / radius, (p.y - ui.height / 2) / radius, ui.lensRotation, true);
      const hit = pickTerrainPoint(ui.terrainSurface, ray);
      if (hit) {
        ui.lensRay = ray; ui.lensHit = hit; ui.lensSurface = ui.terrainSurface;
        lastTap = null; updateTerrainLens(); return;
      }
    }
    const { nearby, label, direct } = picksAt(p);
    const lunarDisk = ui.drawn.objects.find((o) => o.body === 'moon');
    const onMoon = lunarDisk && Math.hypot(p.x - lunarDisk.x, p.y - lunarDisk.y) <= lunarDisk.radius;
    const marsDisk = ui.drawn.objects.find((o) => o.body === 'mars');
    const onMars = marsDisk && Math.hypot(p.x - marsDisk.x, p.y - marsDisk.y) <= marsDisk.radius;
    // Summit dots on the terrain: the nearest within a finger's reach.
    const summit = !direct && !onMoon && !onMars && (ui.drawn.terrainFeatures || []).map((f) => ({ f, d: Math.hypot(f.x - p.x, f.y - p.y) })).filter(({ d }) => d < 14).sort((a, b) => a.d - b.d)[0]?.f.key;
    const feature = label?.name.startsWith('lunar:') || label?.name.startsWith('mars:') ? label.name
      : onMoon ? pickLunarFeature(ui.drawn.lunarFeatures, p.x, p.y)?.key : onMars ? pickMarsFeature(ui.drawn.marsFeatures, p.x, p.y)?.key : summit && !label ? summit : null;
    select(feature || direct || label?.name || nearby[0]?.o.name || null, { details: !held, longPress: held });
    lastTap = held ? null : { time: performance.now(), x: p.x, y: p.y };
    draw();
  };
  let skyPressTimer = 0;
  const cancelSkyPress = () => { clearTimeout(skyPressTimer); skyPressTimer=0; };
  const baseline = () => {
    if (!pointers.size) return null;
    const v = currentView();
    return { ...centroid(), scale: v.scale, rotation: v.rotation && [...v.rotation], side: v.rotation ? zenithSide(v.rotation) : 0, started: performance.now(), az: v.az, alt: v.alt, moved: pointers.size > 1 };
  };
  // A new first touch means any finger still listed has left without a
  // pointerup (a system gesture, the app sent to the background): forget
  // it, or one-finger drags would zoom and taps would never select.
  const forgetPointers = () => { cancelSkyPress(); pointers.clear(); gesture = null; pinchScale = 0; settle(); };
  svg.addEventListener('pointerdown', (ev) => {
    if (ev.isPrimary && pointers.size) pointers.clear();
    cancelAnimationFrame(ui.flight); ui.flight = 0; pointers.set(ev.pointerId, point(ev));
    terrainShare.hidden = terrainMove.hidden = terrainAlign.hidden = true;
    try { svg.setPointerCapture(ev.pointerId); } catch { /* already gone */ }
    gesture = baseline(); cancelSkyPress();
    if (pointers.size === 1) skyPressTimer=setTimeout(()=>{
      skyPressTimer=0;
      if (!root.isConnected || !gesture || gesture.moved || pointers.size!==1) return;
      gesture.longPressed=true; lastTap=null; selectAt([...pointers.values()][0],true);
    },500);
  });
  svg.addEventListener('contextmenu',ev=>ev.preventDefault());
  document.addEventListener('visibilitychange', () => { if (!root.isConnected) return; if (document.hidden) forgetPointers(); else if (!ui.playing) draw(); });
  // Pages would scroll under a finger on an empty part of the SVG (WebKit).
  svg.addEventListener('touchmove', (ev) => ev.preventDefault(), { passive: false });
  svg.addEventListener('pointermove', (ev) => {
    if (!pointers.has(ev.pointerId) || !gesture) return;
    pointers.set(ev.pointerId, point(ev));
    if (ui.lensRay && gesture.longPressed && pointers.size === 1) {
      const p = pointers.get(ev.pointerId), radius = skyRadius(ui.size, ui.height, currentView().scale);
      ui.lensRay = unprojectSky((p.x - ui.size / 2) / radius, (p.y - ui.height / 2) / radius, ui.lensRotation, true);
      ui.lensHit = pickTerrainPoint(ui.terrainSurface, ui.lensRay);
      updateTerrainLens(); return;
    }
    const { x, y, distance } = centroid();
    if (Math.hypot(x - gesture.x, y - gesture.y) > 4 || distance) gesture.moved = true;
    if (!gesture.moved) return;
    cancelSkyPress(); lastTap = null;
    const [lo, hi] = scaleLimits(), scale = Math.max(lo, Math.min(hi, gesture.scale * (gesture.distance ? distance / gesture.distance : 1)));
    // The sky point grabbed at the start stays under the finger(s); while
    // following, drags calibrate the attitude and two fingers zoom.
    interact();
    if (ui.orient?.tracker.filtered) {
      currentView().scale = scale;
      if (pointers.size < 2) {
        const radius = ui.mode === 'sky' ? skyRadius(ui.size,ui.height,gesture.scale) : chartRadius(ui.size,ui.height,gesture.scale);
        const from = unprojectSky((gesture.x-ui.size/2)/radius,(gesture.y-ui.height/2)/radius,SKY_IDENTITY,ui.mode === 'sky');
        const to = unprojectSky((x-ui.size/2)/radius,(y-ui.height/2)/radius,SKY_IDENTITY,ui.mode === 'sky');
        const current = phoneCamera(), target = rotateSky(current,from,to);
        ui.orient.tracker.calibrate(current,target);
        // Rebase after each move so sensor motion between pointer events is
        // preserved and repeated drags do not compound an old calibration.
        applyPhone();
        gesture = { ...baseline(), moved: true };
      } else requestDraw();
      return;
    }
    // Locked, the view follows the object: one finger moves the object's
    // place on the screen (and the sky with it), which it keeps as time
    // runs. Two fingers use the usual zoom anchor below, then capture the
    // object's new place so playback follows from there.
    if (ui.lock && !distance) {
      const v = currentView(), prev = gesture.lockPrev || gesture;
      if (ui.lock.spot?.mode === ui.mode) {
        const dx = x - prev.x, dy = y - prev.y;
        if (ui.mode === 'sky') { const r = skyRadius(ui.size, ui.height, v.scale); ui.lock.spot.x += dx / r; ui.lock.spot.y += dy / r; }
        else {
          const r = chartRadius(ui.size, ui.height, v.scale), p = projectVector(ui.lock.spot.c, SKY_IDENTITY), u = p.x + dx / r, w = p.y + dy / r, k = Math.min(1, 1.6 / Math.hypot(u, w));
          ui.lock.spot.c = unprojectSky(u * k, w * k);
        }
      }
      gesture.lockPrev = { x, y };
      requestDraw();
      return;
    }
    if (ui.mode === 'sky') {
      const v = skyView();
      // During playback, take each step in the current tracked camera:
      // a fixed world-space grab would undo the object's motion since touch-down.
      const prev = ui.lock && ui.playing ? gesture.prev || gesture : gesture;
      const r0 = skyRadius(ui.size, ui.height, prev.scale), r1 = skyRadius(ui.size, ui.height, scale);
      const grab = ui.lock && ui.playing
        ? unprojectSky((prev.x - ui.size / 2) / r0, (prev.y - ui.height / 2) / r0, lookAt(v.az, v.alt), true)
        : (gesture.grab ||= unprojectSky((gesture.x - ui.size / 2) / r0, (gesture.y - ui.height / 2) / r0, lookAt(gesture.az, gesture.alt), true));
      const look = solveLook(grab, (x - ui.size / 2) / r1, (y - ui.height / 2) / r1, v.az, v.alt);
      v.scale = scale; v.auto = false;
      if (Number.isFinite(look.az) && Number.isFinite(look.alt)) Object.assign(v, look);
      gesture.prev = { x, y, scale };
    } else {
      // In small steps from the last position, each within 144° of the
      // center: a point dragged toward the projection's edge (its antipode)
      // would otherwise ask for a half turn about an undefined axis.
      const prev = gesture.prev || gesture, r0 = chartRadius(ui.size, ui.height, prev.scale), r1 = chartRadius(ui.size, ui.height, scale);
      const within = (u, v) => { const k = Math.min(1, 1.6 / Math.hypot(u, v)); return unprojectSky(u * k, v * k); };
      const from = within((prev.x - ui.size / 2) / r0, (prev.y - ui.height / 2) / r0), to = within((x - ui.size / 2) / r1, (y - ui.height / 2) / r1);
      const r = rotateSky(views.chart.rotation, from, to);
      gesture.side ||= zenithSide(r);
      const rotation = levelChart(r, gesture.side, to);
      views.chart.scale = scale;
      if (rotation.every(Number.isFinite)) views.chart.rotation = rotation;
      gesture.prev = { x, y, scale };
    }
    if (ui.lock) { ui.lock.spot = null; applyLock(); }
    requestDraw();
  });
  const up = (ev) => {
    if (!pointers.has(ev.pointerId)) return;
    cancelSkyPress();
    const moved = gesture?.moved, longPressed=gesture?.longPressed, held = performance.now() - gesture?.started >= 500, p = point(ev);
    pointers.delete(ev.pointerId);
    if (ev.type === 'pointerup' && !moved && !longPressed && !pointers.size) {
      if (!held && ui.lensPoint) { hideTerrainLens(); lastTap = null; }
      else if (!held && lastTap && performance.now() - lastTap.time < 300 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 18) { if (ui.measure && lastTap.measure) ui.measure = lastTap.measure; fit(); lastTap = null; }
      else if (ui.measure && !held && !ui.moons) measureAt(p);
      else {
        selectAt(p,held);
      }
    }
    gesture = baseline();
    updateTerrainLens();
    if (gesture) gesture.moved = true;
    else settle();
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up); svg.addEventListener('lostpointercapture', up);
  svg.addEventListener('keydown', (ev) => {
    if (ev.key === '+' || ev.key === '=') zoom(1.5);
    else if (ev.key === '-') zoom(1 / 1.5);
    else if (ev.key === 'Home') fit();
    else if (ev.key.startsWith('Arrow')) {
      ev.preventDefault();
      const dx = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0, dy = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
      if (ui.orient?.tracker.filtered) {
        const r = phoneCamera(), amount = .08 / currentView().scale;
        ui.orient.tracker.calibrate(r,rotateSky(r,[0,0,1],unprojectSky(-dx*amount,-dy*amount)));
        applyPhone(); return;
      }
      if (ui.mode === 'sky') {
        const v = skyView(), step = 5 / v.scale;
        v.auto = false;
        v.az = ((v.az + dx * step / Math.max(0.25, Math.cos(v.alt * R))) % 360 + 360) % 360;
        v.alt = Math.max(-90, Math.min(90, v.alt - dy * step));
      } else {
        const v = views.chart, amount = 0.12 / v.scale, r = rotateSky(v.rotation, [0, 0, 1], unprojectSky(-dx * amount, -dy * amount));
        v.rotation = levelChart(r, zenithSide(v.rotation) || zenithSide(r));
      }
      if (ui.lock) ui.lock.spot = null;
      draw();
    }
  });
  return {
    pointers, cancelSkyPress,
    get lastTap() { return lastTap; }, set lastTap(value) { lastTap = value; },
  };
}
