import assert from 'node:assert/strict';
// The zoom selector with a minimal DOM and a fake camera: buttons per lens,
// a lens switch as soon as a pinch crosses its step (the zoom shown kept),
// back to the wider lens 2% below, and a tap resetting the digital zoom.
const el = () => ({ hidden: false, innerHTML: '', style: {}, setAttribute() {}, append() {}, remove() {}, addEventListener(type, fn) { this[`on${type}`] = fn; } });
globalThis.document = { getElementById: () => null, createElement: el, head: { append() {} } };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { zoomSelector } = await import('../js/phonecamera.js');
const lenses = [{ deviceId: 'u', kind: 'ultra', name: '0.5×', label: 'Ultra' }, { deviceId: 'm', kind: 'main', name: '1×', label: 'Back' }];
const ratio = { ultra: .5, main: 1 };
const listeners = new Set();
const camera = {
  active: true, pending: false, switching: false, lenses, lens: lenses[1], switches: [],
  lensRatio: lens => ratio[lens?.kind || 'main'],
  listen(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  async useLens(id) {
    this.switches.push(id); this.switching = true;
    await new Promise(r => setTimeout(r, 5));
    this.lens = lenses.find(l => l.deviceId === id); listeners.forEach(fn => fn());
    this.switching = false; listeners.forEach(fn => fn());
  },
};
let zoom = 1;
const ui = zoomSelector(camera, { getZoom: () => zoom, setZoom: z => { zoom = z; } });
const wait = () => new Promise(r => setTimeout(r, 20));
const buttons = () => [...ui.element.innerHTML.matchAll(/aria-pressed="(\w+)"[^>]*>([^<]*)</g)].map(m => `${m[1] === 'true' ? '*' : ''}${m[2]}`);
ui.update();
assert.deepEqual(buttons(), ['.5', '*1×']);
// Pinch out on the main camera to 0.7×: the ultra-wide at once, still 0.7×.
assert.equal(ui.minZoom(), .5);
zoom = .7; ui.track();
assert.deepEqual(camera.switches, ['u'], 'switches during the pinch');
await wait();
assert.ok(Math.abs(zoom - 1.4) < 1e-9, `zoom ${zoom}`);
assert.deepEqual(buttons(), ['*.7×', '1']);
// Pinch in to 0.99× shown: still the ultra-wide; at 1× the main camera.
zoom = 1.98; ui.track(); await wait();
assert.equal(camera.lens.kind, 'ultra');
zoom = 2; ui.track(); await wait();
assert.equal(camera.lens.kind, 'main'); assert.ok(Math.abs(zoom - 1) < 1e-9);
// Just below 1× on the main camera (within 2%): stays, and settles to 1×.
zoom = .99; ui.track(); await wait();
assert.equal(camera.lens.kind, 'main');
ui.settle(); assert.equal(zoom, 1);
// Zoomed 2× on the main camera: its button shows 2×; a tap resets it.
zoom = 2; ui.update(); assert.deepEqual(buttons(), ['.5', '*2×']);
ui.element.onclick({ target: { closest: () => ({ dataset: { device: 'm' } }) } });
assert.equal(zoom, 1);
// A tap on .5: the ultra-wide at its own zoom.
ui.element.onclick({ target: { closest: () => ({ dataset: { device: 'u' } }) } });
await wait();
assert.equal(camera.lens.kind, 'ultra'); assert.equal(zoom, 1);
console.log('Camera zoom selector: lenses switched during the pinch, zoom kept, taps reset.');
