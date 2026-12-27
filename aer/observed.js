// What was observed, on Aer's map: the rain radar (../js/radar.js) or the
// satellite's pictures (satellite.js), with a strip of their own times that
// stands in for the hours.
const WIDTH = 44;
// `make(handlers)`: the frames on the map, as radarFrames; `now`: the index of
// the latest observation; `cell(frame)`: the strip's HTML for a frame;
// onChange(): another frame or status; onPlaying(on).
export function createObserved({ strip, label, now, make, cell, onChange, onPlaying }) {
  let frame = null, index = now, count = 0, made = '', quiet = 0, status = '', enabled = false;
  const place = () => { quiet = performance.now() + 150; strip.scrollLeft = index * WIDTH + WIDTH / 2; };
  function show(f, i, all) {
    const key = all.map(x => `${x.time}${x.lead ? '+' : ''}`).join(), fresh = key !== made, moved = i !== index;
    frame = f; index = i; count = all.length;
    if (!enabled) return;
    if (fresh) { made = key; strip.innerHTML = all.map(cell).join(''); strip.setAttribute('aria-valuemax', String(count - 1)); }
    strip.setAttribute('aria-valuenow', String(i));
    if (fresh || moved) place();
    onChange();
  }
  const layer = make({ onFrame: show, onStatus: text => { status = text; onChange(); }, onPlaying });
  const to = i => { layer.setPlaying(false); if (count) layer.show(Math.max(0, Math.min(count - 1, i))); };
  const handlers = {
    onscroll() {
      if (performance.now() < quiet || !count) return;
      const i = Math.max(0, Math.min(count - 1, Math.round(strip.scrollLeft / WIDTH - .5)));
      if (i !== index) { index = i; layer.show(i); } // the strip is there already
    },
    onpointerdown() { layer.setPlaying(false); },
    onclick(event) { const c = event.target.closest('.h'); if (c) to([...strip.children].indexOf(c)); },
    onkeydown(event) { const s = { ArrowLeft: -1, ArrowRight: 1 }[event.key]; if (s) { event.preventDefault(); to(index + s); } },
  };
  // The cells again: the strip taken over, another language, or another place's clock.
  function render() { made = ''; if (count) show(frame, index, layer.frames); else strip.replaceChildren(); }
  return {
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      if (on) { Object.assign(strip, handlers); strip.setAttribute('aria-label', label); render(); }
      layer.setEnabled(on);
    },
    toggle: () => layer.setPlaying(!layer.playing),
    latest: () => to(now),
    render() { if (enabled) render(); },
    get frame() { return frame; },
    get index() { return index; },
    get status() { return status; },
  };
}
