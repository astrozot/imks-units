// Keep vector geometry, labels and path colors; bound GPU fill cost on
// high-density phones (3x would shade nine pixels per CSS pixel).
export const mapPixelRatio = (ratio = globalThis.devicePixelRatio || 1) => Math.min(ratio, 1.5);
export const contourCacheSize = (width = globalThis.innerWidth || 1024) => width <= 900 ? 16 : 32;

// Reuse already rendered contour tiles during gestures. New extraction waits
// until movement ends, so intermediate pinch zooms don't compete with panning.
export function whenMapSettles(map, signal, delay = 80) {
  signal.throwIfAborted();
  if (!map?.isMoving()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => { clearTimeout(timer); map.off('moveend', ended); signal.removeEventListener('abort', aborted); };
    const aborted = () => { cleanup(); reject(signal.reason || new DOMException('Canceled', 'AbortError')); };
    const ended = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!map.isMoving()) { cleanup(); resolve(); } }, delay);
    };
    map.on('moveend', ended); signal.addEventListener('abort', aborted, { once: true });
    if (!map.isMoving()) ended();
  });
}
