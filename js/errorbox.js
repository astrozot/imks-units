// Uncaught errors on screen, for phones without a console at hand: a small
// box with the message and where it happened (tap to close; the text can be
// screenshotted; it never blocks taps). Also lists lost WebGL contexts, since a lost context
// is what turns later graphics calls into puzzling errors.
const shown = [];
function show(text) {
  if (shown.includes(text) || shown.length >= 6) return;
  shown.push(text);
  let box = document.getElementById('error-box');
  if (!box) {
    box = document.createElement('div');
    box.id = 'error-box';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;z-index:2147483647;left:8px;right:8px;top:calc(env(safe-area-inset-top,0px) + 8px);max-height:40vh;overflow:auto;'
      + 'padding:10px 12px;border-radius:10px;background:rgba(120,20,20,.94);color:#fff;font:12px/1.35 ui-monospace,Menlo,monospace;'
      + 'white-space:pre-wrap;word-break:break-word;pointer-events:none;box-shadow:0 4px 16px rgba(0,0,0,.4)';
    const close = document.createElement('button');
    close.textContent = '×'; close.setAttribute('aria-label', 'Close');
    close.style.cssText = 'pointer-events:auto;float:right;margin:-4px -4px 0 8px;border:0;background:none;color:#fff;font:20px/1 system-ui';
    close.onclick = () => { box.remove(); shown.length = 0; };
    box.append(close);
    (document.body || document.documentElement).append(box);
  }
  const line = document.createElement('div');
  line.textContent = text;
  line.style.marginTop = box.childElementCount > 1 ? '8px' : '0';
  box.append(line);
}
const where = (file, line, column) => file ? ` (${String(file).replace(location.origin, '')}:${line ?? '?'}:${column ?? '?'})` : '';
const firstFrame = stack => String(stack || '').split('\n').find(l => /:\d+:\d+/.test(l))?.trim() ?? '';
addEventListener('error', event => {
  // A browser notice, not an error: a resize took more than one frame to settle.
  if (/ResizeObserver loop/.test(event.message || '')) return;
  if (event.error || event.message) show(`Error: ${event.message || event.error}${where(event.filename, event.lineno, event.colno)}\n${firstFrame(event.error?.stack)}`.trim());
});
addEventListener('unhandledrejection', event => {
  const reason = event.reason;
  if (reason?.name === 'AbortError') return;
  show(`Unhandled: ${reason?.message || reason}\n${firstFrame(reason?.stack)}`.trim());
});
// WebGL contexts that are unavailable or get lost, including canvases that
// are never attached to the page (their events do not reach the document).
// A context released on purpose (WEBGL_lose_context.loseContext, used when
// disposing a renderer) is not an error.
const watched = new WeakSet(), released = new WeakSet(), getContext = HTMLCanvasElement.prototype.getContext;
for (const Context of [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]) {
  const getExtension = Context?.prototype.getExtension;
  if (getExtension) Context.prototype.getExtension = function (name, ...rest) {
    const extension = getExtension.call(this, name, ...rest);
    if (extension && /^WEBGL_lose_context$/i.test(name) && !extension.loseContext.patched) {
      const lose = extension.loseContext, canvas = this.canvas;
      extension.loseContext = function () { if (canvas) released.add(canvas); return lose.call(this); };
      extension.loseContext.patched = true;
    }
    return extension;
  };
}
HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
  const context = getContext.call(this, type, ...rest);
  if (/webgl/.test(type)) {
    const name = `${this.width}×${this.height}${this.className ? ' .' + this.className : ''}`;
    // A request allowed to fail (software rendering) is not an error.
    if (!context) { if (!rest[0]?.failIfMajorPerformanceCaveat) show(`WebGL (${type}) unavailable for a ${name} canvas`); }
    else if (!watched.has(this)) {
      watched.add(this);
      if (context.isContextLost()) show(`WebGL (${type}) context already lost for a ${name} canvas`);
      this.addEventListener('webglcontextlost', () => { if (!released.has(this)) show(`WebGL context lost (${name} canvas)`); });
    }
  }
  return context;
};
