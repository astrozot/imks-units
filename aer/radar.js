// The rain radar on Aer's map, with a strip of its own: two hours back, every
// 10 minutes, and 90 minutes ahead (../js/radar.js, as in Terra and Aqua).
import { radarFrames } from '../js/radar.js';
import { PAST } from '../js/radar-core.js';

const WIDTH = 44;
// `cell(frame)`: the strip's HTML for a frame; onChange(): another frame or
// status; onPlaying(on).
export function createRadar({ map, maplibregl, strip, cell, onChange, onPlaying }) {
  let frame = null, index = PAST, count = 0, made = '', quiet = 0, status = '';
  const place = () => { quiet = performance.now() + 150; strip.scrollLeft = index * WIDTH + WIDTH / 2; };
  function show(f, i, all) {
    const key = all.map(x => `${x.time}${x.lead ? '+' : ''}`).join(), fresh = key !== made, moved = i !== index;
    if (fresh) { made = key; count = all.length; strip.innerHTML = all.map(cell).join(''); strip.setAttribute('aria-valuemax', String(count - 1)); }
    frame = f; index = i; strip.setAttribute('aria-valuenow', String(i));
    if (fresh || moved) place();
    onChange();
  }
  const layer = radarFrames(map, maplibregl, { under: ['relief'], onFrame: show, onStatus: text => { status = text; onChange(); }, onPlaying });
  const to = i => { layer.setPlaying(false); if (count) layer.show(Math.max(0, Math.min(count - 1, i))); };
  strip.onscroll = () => {
    if (performance.now() < quiet || !count) return;
    const i = Math.max(0, Math.min(count - 1, Math.round(strip.scrollLeft / WIDTH - .5)));
    if (i !== index) { index = i; layer.show(i); } // the strip is there already
  };
  strip.onpointerdown = () => layer.setPlaying(false);
  strip.onclick = event => { const c = event.target.closest('.h'); if (c) to([...strip.children].indexOf(c)); };
  strip.onkeydown = event => { const s = { ArrowLeft: -1, ArrowRight: 1 }[event.key]; if (s) { event.preventDefault(); to(index + s); } };
  return {
    setEnabled(on) { layer.setEnabled(on); if (on) place(); },
    toggle: () => layer.setPlaying(!layer.playing),
    latest: () => to(PAST),
    // The cells again: another language, or another place's clock.
    render() { if (!count) return; made = ''; show(frame, index, layer.frames); },
    get frame() { return frame; },
    get index() { return index; },
    get status() { return status; },
  };
}
