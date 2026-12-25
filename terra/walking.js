import { containsPosition } from './terrain-source.js';

export function walkingDistance(a, b) {
  const radians = Math.PI / 180, p = a[0] * radians, q = b[0] * radians;
  const h = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin((b[1] - a[1]) * radians / 2) ** 2;
  return 12742017.6 * Math.asin(Math.sqrt(Math.min(1, h)));
}
const RETRY = 30000;
// One worker job at a time. Frequent fixes replace the pending destination,
// rather than repeatedly aborting useful work and never finishing a view.
export class WalkingView {
  constructor({ resolveArea, build, onView, onStatus, onPosition = () => {}, onFollowing = () => {}, geolocation = globalThis.navigator?.geolocation, interval = 5000, step = 20, onFix = place => place }) {
    Object.assign(this, { resolveArea, build, onView, onStatus, onPosition, onFollowing, geolocation, interval, step, onFix });
    // step: metres from the view shown that call for a new one (or the fix's
    // accuracy, if larger). onFix: smooths each GPS fix before its use.
    this.active = false; this.watch = null; this.controller = null; this.timer = null; this.currentPlace = null;
  }
  open(area, place, adopt = false) {
    this.close(); this.active = true; this.currentArea = area; this.blocked = null; this.lastStarted = 0;
    this.currentPlace = adopt ? [...place] : null;
    this.position(place, { force: !adopt });
  }
  position(place, { accuracy = 0, force = false } = {}) {
    if (!this.active || !place?.every(Number.isFinite)) return;
    // A lasting issue stays one object, so that it can be shown once.
    if (accuracy > 100) { if (this.issue?.kind !== 'accuracy') this.issue = { kind: 'accuracy', message: `GPS accuracy is ±${Math.round(accuracy)} m. Waiting for a better position; the displayed view has not moved.` }; this.onStatus(this.issue); return; }
    // A saved area stays in use while inside it; online terrain gives way to
    // any saved area as soon as one covers the position.
    const area = !this.currentArea?.online && containsPosition(this.currentArea?.terrain?.bounds, place) ? this.currentArea : this.resolveArea(place);
    if (!area?.terrain || !containsPosition(area.terrain.bounds, place)) {
      if (this.issue?.kind !== 'outside') this.issue = { kind: 'outside', message: 'Outside your offline panorama areas, with no connection. The last view stays at its displayed coordinates.' };
      this.latest = null; clearTimeout(this.timer); this.timer = null; this.controller?.abort(); this.onStatus(this.issue); return;
    }
    this.issue = null; this.lastFix = { place: [...place], area, accuracy };
    this.onPosition(place, area);
    // A failed view is not tried again at every fix: an online one after a
    // while (the signal comes and goes on a walk), a saved one only on request.
    if (this.blocked?.id === area.terrain.id && !force && Date.now() < this.blocked.until) return;
    this.blocked = null;
    this.latest = { ...this.lastFix, force }; this.schedule();
  }
  schedule() {
    if (!this.active || this.controller || !this.latest) return;
    const target = this.latest;
    if (!target.force && this.currentPlace && this.currentArea?.terrain.id === target.area.terrain.id && walkingDistance(this.currentPlace, target.place) < Math.max(this.step, target.accuracy)) {
      this.onStatus(this.issue || { kind: 'ready', message: `${this.following ? 'Following GPS' : target.area.online ? 'Panorama ready' : 'Offline landscape ready'}${target.accuracy ? ` · accuracy ±${Math.round(target.accuracy)} m` : ''}. View updates after about ${Math.round(Math.max(this.step, target.accuracy))} m of movement.` }); return;
    }
    const delay = target.force ? 0 : Math.max(0, this.interval - (Date.now() - this.lastStarted));
    if (delay) { if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.schedule(); }, delay); return; }
    clearTimeout(this.timer); this.timer = null;
    const controller = this.controller = new AbortController(); this.lastStarted = Date.now();
    this.onStatus({ kind: 'building', place: target.place, message: `Building offline view at ${target.place[0].toFixed(5)}, ${target.place[1].toFixed(5)}…` });
    Promise.resolve().then(() => this.build(target.area, target.place, { signal: controller.signal, progress: (message, fraction) => {
      if (this.active && !controller.signal.aborted) this.onStatus(this.issue || { kind: 'building', place: target.place, message, fraction });
    } })).then(data => {
      if (!this.active || controller.signal.aborted || this.controller !== controller) return;
      this.onView(data, target.place, target.area);
      this.currentArea = target.area; this.currentPlace = target.place; this.blocked = null;
      this.onStatus(this.issue || { kind: 'ready', message: target.area.online ? (this.following ? 'Following GPS.' : 'Panorama ready.') : `${this.following ? 'Following GPS' : 'Offline landscape ready'}. No internet is used to update this view.` });
    }).catch(error => {
      if (!this.active || controller.signal.aborted || this.controller !== controller) return;
      this.blocked = { id: target.area.terrain.id, until: target.area.online ? Date.now() + RETRY : Infinity };
      this.onStatus({ kind: 'error', message: `${error.message} The last completed view remains at its displayed coordinates.` });
    }).finally(() => {
      if (this.controller !== controller) return;
      this.controller = null;
      if (this.latest === target) this.latest = { ...target, force: false };
      if (this.active && !this.blocked) this.schedule();
    });
  }
  follow() {
    if (this.following) { this.stop(); return; }
    if (!this.active || !this.geolocation) { this.onStatus({ kind: 'error', message: 'Device location is unavailable. Tap a place on the map instead.' }); return; }
    this.following = true; this.blocked = null; let located = false; this.onFollowing(true);
    this.onStatus({ kind: 'locating', message: 'Waiting for a GPS position…' });
    this.watch = this.geolocation.watchPosition(fix => { located = true; const { latitude, longitude, accuracy } = fix.coords; this.position(accuracy > 100 ? [latitude, longitude] : this.onFix([latitude, longitude], accuracy), { accuracy }); }, error => {
      // Once located, no new fix is no problem to tell: a phone standing still
      // reports none (a timeout), and the signal comes and goes.
      if (!this.active || (located && error.code !== 1)) return;
      if (error.code === 1) this.stop();
      this.onStatus({ kind: 'error', message: error.code === 1 ? 'Location permission was denied. Allow device location to follow your walk.' : 'GPS position is unavailable. The last completed view remains at its displayed coordinates.' });
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }
  // The view as seen from `place`, a short way from the one shown, once
  // nothing else is being built.
  rebuild(place) {
    if (!this.active || this.controller || this.issue || this.blocked || !this.currentArea?.terrain || !containsPosition(this.currentArea.terrain.bounds, place)) return;
    this.latest = { place: [...place], area: this.currentArea, accuracy: this.lastFix?.accuracy || 0, force: true }; this.schedule();
  }
  stop() {
    if (this.watch !== null) this.geolocation?.clearWatch(this.watch);
    this.watch = null; this.following = false; this.onFollowing(false);
  }
  retry() {
    if (this.issue) { this.onStatus(this.issue); return; }
    this.blocked = null;
    if (this.lastFix) this.position(this.lastFix.place, { accuracy: this.lastFix.accuracy, force: true });
  }
  close() {
    this.active = false; this.stop(); this.controller?.abort(); this.controller = null;
    clearTimeout(this.timer); this.timer = null; this.latest = null; this.lastFix = null; this.currentPlace = null; this.issue = null;
  }
}
