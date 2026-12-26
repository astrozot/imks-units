// The sky explorer (coelumui.js) held up to the sky: the phone's orientation
// and its camera.
import { skyRadius } from './coelumsky.js';
import { SKY_MAX, zenithSide, levelChart } from './chartcamera.js';
import { PhoneCamera, bindPhoneModel, lensPanel } from './phonecamera.js';
import { observerOrigin } from './astro.js';
import { PhoneOrientation } from './phoneorientation.js';
import { declination } from './geomag.js';
import { findObject, refractVector, pointVector } from './coelum.js';

export const orientationSupported = () => typeof window !== 'undefined' && 'DeviceOrientationEvent' in window && matchMedia('(any-pointer: coarse)').matches;

export function createPhone(ui) {
  const {
    skyView, root, $, requestDraw, viewport, say, closeMoons, showPanel, stopFlight, setLock, draw, panelDismissal, findTerrainFeature,
    mountCamera, mountMatrix, lookOf, toMount, views, interact, clearGuide, settle, atmosphereOn,
  } = ui;
  let orient = null, orientationRequest = 0, phoneLevel = false;
  // The sky's scale fitting the camera's whole frame: set when the overlay
  // starts, and again (keeping any zoom) when the frame or the screen
  // changes shape, as when the phone turns.
  let cameraFit = null;
  const fitCamera = (first = false) => {
    const video = camera.video;
    if (!camera.active || camera.pending || !video?.videoWidth) { cameraFit = null; return; }
    if (!first && !cameraFit) return;
    const key = `${video.videoWidth}x${video.videoHeight}|${ui.size}x${ui.height}`;
    if (!first && cameraFit.key === key) return;
    const fit = camera.geometry(ui.size, ui.height).radius / skyRadius(ui.size, ui.height, 1), v = skyView();
    v.scale = Math.max(.6, Math.min(SKY_MAX, first ? fit : v.scale * fit / cameraFit.fit));
    v.auto = false;
    cameraFit = { key, fit };
  };
  const syncCameraUI = () => {
    const starting = camera.pending || (camera.active && !orient);
    const active = camera.active && !starting;
    root.classList.toggle('coelum-camera-on', active);
    root.dataset.camera = starting ? 'starting' : active ? 'on' : 'off';
    $('[data-action="camera-close"]').hidden = !active && !starting;
    $('[data-action="camera-lens"]').hidden = !active;
    if (!active && lensUI?.open) lensUI.show(false);
    if (active) { const before = cameraFit?.key; fitCamera(); if (cameraFit?.key !== before) requestDraw(); } else cameraFit = null;
    const button = $('[data-action="orient"]');
    button.dataset.camera = String(active || starting);
    button.title = active || starting ? 'Stop camera overlay · Hold to return to phone following' : "Follow the phone's orientation · Hold for camera overlay";
    if (!active && !starting && root.isConnected) { if (orient) applyPhone(); requestDraw(); }
  };
  const camera = new PhoneCamera(viewport, syncCameraUI);
  // The lens panel: back cameras, field of view, calibration by panning.
  // The phone model (Configuration › Phone orientation): the camera's
  // lenses from its specifications; the overlay fits the new field.
  if ($('[data-phone-model]')) bindPhoneModel($('[data-phone-model]'), { onChange: () => { camera.notify(); syncCameraUI(); } });
  const lensUI = lensPanel(camera, {
    settings: 'Configuration › Phone orientation',
    rotationAt: time => orient?.tracker.filtered ? orient.tracker.rotationAt(time, screenAngle()) : null,
    hold: () => orient?.tracker.holdHistory() ?? (() => {}),
    say,
    onToggle: open => $('[data-action="camera-lens"]').setAttribute('aria-pressed', String(open)),
  });
  viewport.append(lensUI.element);
  const stopCamera = () => { if (camera.active || camera.pending) camera.stop(); };
  const toggleCamera = async () => {
    if (camera.active || camera.pending) { stopCamera(); return; }
    if (observerOrigin(ui.place) !== 'topocentric') { say('Choose a location on Earth’s surface to use the camera overlay.'); return; }
    if (!navigator.mediaDevices?.getUserMedia) { say('Camera access is unavailable. Open the app over HTTPS on a phone.'); return; }
    // Start both requests in the release gesture, before awaiting either one.
    // On iOS sensor permission cannot originate from the long-press timer.
    const following = orient ? Promise.resolve(true) : startOrientation({ announce: false });
    try {
      const [ready, follows] = await Promise.all([camera.start(), following]);
      if (!ready || !root.isConnected) return;
      // Camera mode is the normal sensor-driven view with video added. Do
      // not leave a static/manual-only overlay if motion permission failed.
      if (!follows || !orient) { stopCamera(); return; }
      if (!orient.tracker.filtered) orient.started = performance.now();
      if (ui.moons) closeMoons();
      showPanel(null); ui.setMode('sky'); stopFlight(); setLock(null);
      fitCamera(true);
      applyPhone(); syncCameraUI();
      draw();
      say(camera.calibrated() ? 'Camera overlay: pan to align; pinch to zoom.' : 'Camera overlay: pan to align. The field of view is estimated: calibrate it under Lens.');
    } catch (error) { say(error.message || 'Camera access is unavailable.'); }
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); }, { signal: panelDismissal.signal });
  const cameraPageHide = () => stopCamera();
  window.addEventListener('pagehide', cameraPageHide);
  try { phoneLevel = localStorage.getItem('imks-phone-level') === 'true'; } catch { /* private mode */ }
  $('[data-orient-level]').checked = phoneLevel;
  const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;
  const syncOrientationUI = () => {
    const b = $('[data-action="orient-align"]');
    const disabled = !orient?.tracker.filtered || !ui.selected, label = ui.selected ? `Align with ${findTerrainFeature(ui.selected)?.name || ui.selected}` : 'Align with selected object';
    if (b.disabled !== disabled) b.disabled = disabled;
    if (b.textContent !== label) b.textContent = label;
    const status = orient?.tracker.filtered && performance.now()-orient.tracker.last > 2500 ? 'Waiting for sensor updates · holding the view' : orient?.tracker.quality;
    const note = $('[data-orient-quality]'), text = orient ? `${status}. Pan to align; pinch to zoom.` : 'Turn on following with the phone button. Pan to align the sky; pinch to zoom.';
    if (note.textContent !== text) note.textContent = text;
  };
  const phoneCamera = () => {
    // With the camera, the attitude when the shown frame was taken: the
    // video lags behind the sensors, and the overlay must not run ahead.
    let r = camera.active && !camera.pending ? orient.tracker.rotationAt(camera.poseTime(), screenAngle()) : orient.tracker.rotation(screenAngle());
    if (phoneLevel && !camera.active) {
      // Fade levelling out near the zenith/nadir rather than choosing an
      // arbitrary azimuth there; the full attitude remains continuous.
      const side = zenithSide(r);
      r = levelChart(r, side);
    }
    return r;
  };
  const applyPhone = () => {
    if (!orient?.tracker.filtered) return;
    const r = phoneCamera(), m = mountCamera(r, mountMatrix()), d = r.slice(6);
    if (ui.mode === 'sky') Object.assign(skyView(), lookOf(toMount(d)), { auto: false });
    else views.chart.rotation = m;
    interact(500); requestDraw();
  };
  const stopOrientation = (message) => {
    orientationRequest++;
    stopCamera();
    clearGuide();
    if (!orient) return;
    // Keep the last complete camera when following stops. Manual sky gestures
    // use az/alt again, so the sky view returns to its level mount.
    for (const [target,event,on] of orient.listeners) target.removeEventListener(event,on);
    clearInterval(orient.timer); orient = null;
    $('[data-action="orient"]').setAttribute('aria-pressed', 'false');
    syncOrientationUI();
    if (message) say(message);
    settle();
  };
  const startOrientation = async ({ announce = true } = {}) => {
    const request = ++orientationRequest, E = window.DeviceOrientationEvent, M = window.DeviceMotionEvent;
    // Both permission requests must originate in the same user gesture on iOS.
    try {
      const orientationPermission = typeof E?.requestPermission === 'function' ? E.requestPermission() : Promise.resolve('granted');
      const motionPermission = typeof M?.requestPermission === 'function' ? M.requestPermission().catch(() => 'denied') : Promise.resolve('granted');
      const [allowed] = await Promise.all([orientationPermission, motionPermission]);
      if (request !== orientationRequest || !root.isConnected) return false;
      if (allowed !== 'granted') { say('Motion and orientation access was not allowed.'); return false; }
    } catch { say('Motion and orientation access is not available.'); return false; }
    stopFlight(); setLock(null);
    const state = { tracker: new PhoneOrientation({ remember: true }), listeners: [], started: performance.now() };
    // The compass gives magnetic north: turned to true north here.
    state.tracker.setDeclination(declination(ui.place[0], ui.place[1], { height: ui.place[2] || 0 }));
    const on = (event, fn, target = window) => { state.listeners.push([target,event,fn]); target.addEventListener(event,fn); };
    for (const event of ['deviceorientation', 'deviceorientationabsolute']) on(event, (ev) => {
      if (document.hidden || orient !== state) return;
      if (state.tracker.update(ev,performance.now(),event === 'deviceorientationabsolute')) applyPhone();
    });
    on('devicemotion', (ev) => { if (!document.hidden) state.tracker.motion(ev,performance.now()); });
    const screenChanged = () => { if (orient === state) applyPhone(); };
    on('orientationchange', screenChanged);
    if (screen.orientation?.addEventListener) on('change',screenChanged,screen.orientation);
    state.timer = setInterval(() => {
      if (orient !== state || document.hidden) return;
      // Permission UI and camera setup can pause sensor delivery. Give the
      // shared tracker its normal startup grace period after that finishes.
      if (camera.pending) { state.started = performance.now(); return; }
      const age = performance.now() - (state.tracker.filtered ? state.tracker.last : state.started);
      if (age > 2500 && !state.tracker.filtered) stopOrientation('No orientation data from this device.');
      else if (age > 2500) syncOrientationUI();
    }, 1000);
    orient = state;
    $('[data-action="orient"]').setAttribute('aria-pressed', 'true'); syncOrientationUI();
    if (announce) say('The sky follows the phone. Pan to align; pinch to zoom.');
    return true;
  };
  const alignPhone = () => {
    const o = ui.selected && (findTerrainFeature(ui.selected) || findObject(ui.frame,ui.selected));
    if (!orient || !o) return;
    const direction = ui.mode === 'sky' && atmosphereOn() && !o.key?.startsWith('terrain:') ? refractVector(pointVector(o),ui.place[2] || 0,ui.airPreferences) : pointVector(o);
    if (!orient.tracker.align(direction)) { say('Choose an object farther from the zenith, and point the phone at it.'); return; }
    applyPhone(); syncOrientationUI(); say(`Heading aligned with ${o.name}.`);
  };
  return {
    fitCamera, camera, lensUI, stopCamera, toggleCamera, cameraPageHide, syncOrientationUI, phoneCamera, applyPhone, stopOrientation,
    startOrientation, alignPhone,
    get orient() { return orient; },
    get phoneLevel() { return phoneLevel; }, set phoneLevel(value) { phoneLevel = value; },
  };
}
