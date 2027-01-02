// A row of buttons that can be dragged into another order. A mouse drags at once; a finger
// holds a button down first, as moving it at once scrolls the row. Shift and an arrow key do the same.
const HOLD_MS = 350, STILL = 8, EDGE = 36;
// `moved(from, to)`: a button was put elsewhere; `ended()`: one was let go of, moved or not.
// The buttons must stay the same ones while `busy`.
export function sortRow(row, { moved, ended = () => {} }) {
  let down = null, drag = null, timer = 0, frame = 0, swallow = false;
  const letGo = () => { clearTimeout(timer); down = null; };
  function lift() {
    clearTimeout(timer);
    const all = [...row.children], { b, x, id } = down, from = all.indexOf(b); down = null;
    if (from < 0 || all.length < 2) return;
    const boxes = all.map(e => ({ left: e.offsetLeft, right: e.offsetLeft + e.offsetWidth })), gap = boxes[1].left - boxes[0].right;
    drag = { b, id, all, boxes, from, to: from, start: x, x, scroll: row.scrollLeft, room: b.offsetWidth + gap }; swallow = true;
    row.setPointerCapture(id); row.classList.add('sorting'); b.classList.add('lifted'); frame = requestAnimationFrame(creep);
  }
  function place() {
    const { b, all, boxes, from, room } = drag, own = boxes[from], by = Math.max(boxes[0].left - own.left, Math.min(boxes.at(-1).right - own.right, drag.x - drag.start + row.scrollLeft - drag.scroll));
    // It goes past another when its edge is over the middle of that one.
    const middle = i => (boxes[i].left + boxes[i].right) / 2; let to = from;
    while (to < all.length - 1 && own.right + by > middle(to + 1)) to++;
    while (to > 0 && to <= from && own.left + by < middle(to - 1)) to--;
    drag.to = to;
    all.forEach((e, i) => { const shift = e === b ? by : i > from && i <= to ? -room : i < from && i >= to ? room : 0; e.style.transform = shift ? `translateX(${shift}px)` : ''; });
  }
  // At either end of the row, the rest of it comes along.
  function creep() {
    if (!drag) return;
    const r = row.getBoundingClientRect(), by = drag.x < r.left + EDGE ? drag.x - r.left - EDGE : drag.x > r.right - EDGE ? drag.x - r.right + EDGE : 0, before = row.scrollLeft;
    if (by) { row.scrollLeft += Math.max(-10, Math.min(10, by / 3)); if (row.scrollLeft !== before) place(); }
    frame = requestAnimationFrame(creep);
  }
  function drop(keep) {
    letGo(); if (!drag) return;
    const { all, b, from, to } = drag; drag = null; cancelAnimationFrame(frame);
    row.classList.remove('sorting'); b.classList.remove('lifted'); for (const e of all) e.style.transform = '';
    if (keep && to !== from) moved(from, to);
    ended();
  }
  row.addEventListener('pointerdown', event => {
    if (drag) return;
    const b = event.target.closest('button'); letGo(); swallow = false;
    if (!b || event.button || !event.isPrimary) return;
    down = { b, x: event.clientX, y: event.clientY, id: event.pointerId, mouse: event.pointerType === 'mouse' };
    if (!down.mouse) timer = setTimeout(lift, HOLD_MS);
  });
  row.addEventListener('pointermove', event => {
    if (down?.id === event.pointerId && Math.hypot(event.clientX - down.x, event.clientY - down.y) > STILL) { if (down.mouse && event.buttons & 1) lift(); else letGo(); }
    if (drag?.id === event.pointerId) { drag.x = event.clientX; place(); }
  });
  row.addEventListener('pointerup', event => { if ((drag ?? down)?.id === event.pointerId) drop(true); });
  row.addEventListener('pointercancel', event => { if ((drag ?? down)?.id === event.pointerId) drop(false); });
  row.addEventListener('pointerleave', () => { if (!drag) letGo(); });
  // Once a button is held, the finger moves it and not the row.
  row.addEventListener('touchmove', event => { if (drag && event.cancelable) event.preventDefault(); }, { passive: false });
  row.addEventListener('contextmenu', event => event.preventDefault());
  // Letting go of a button that was held is no tap on it.
  row.addEventListener('click', event => { if (swallow && event.detail) { event.preventDefault(); event.stopPropagation(); } swallow = false; }, true);
  row.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drag) { event.preventDefault(); drop(false); return; }
    const by = event.shiftKey && !drag ? { ArrowLeft: -1, ArrowRight: 1 }[event.key] : 0, from = [...row.children].indexOf(event.target.closest('button')), to = from + by;
    if (!by || from < 0) return;
    event.preventDefault(); if (to < 0 || to >= row.children.length) return;
    moved(from, to); ended(); row.children[to]?.focus();
  });
  return { get busy() { return !!drag; } };
}
