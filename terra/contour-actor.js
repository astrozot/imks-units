// Adapter for the actor option of vendored maplibre-contour 0.1.0. Owning the
// worker lets us release its decoded images/contours when changing regions;
// the library's default shared actor retains every previous source manager.
export class ContourActor {
  constructor(url, { WorkerClass = globalThis.Worker, decodePixels = globalThis.mlcontour?.decodeParsedImage, timeoutMs = 20000 } = {}) {
    this.worker = new WorkerClass(url); this.decodePixels = decodePixels;
    this.pending = new Map(); this.decoding = new Map(); this.sequence = 0; this.closed = false; this.timeoutMs = timeoutMs;
    this.worker.onmessage = ({ data }) => {
      if (this.closed) return;
      if (data.type === 'response') {
        const job = this.pending.get(data.id); if (!job) return;
        job.cleanup();
        try { if (data.timings) job.timer?.addAll(data.timings); data.error ? job.reject(new Error(data.error)) : job.resolve(data.response); }
        catch (error) { job.reject(error); }
      } else if (data.type === 'request') this.decode(data);
      else if (data.type === 'cancel') this.decoding.get(data.id)?.abort();
    };
    this.worker.onerror = event => { event.preventDefault?.(); this.destroy(new Error(event.message || 'Contour worker failed')); };
  }
  send(name, transfers, controller, timer, ...args) {
    if (this.closed) return Promise.reject(this.failure);
    const { signal } = controller;
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      const cleanup = () => { clearTimeout(timeout); signal.removeEventListener('abort', abort); this.pending.delete(id); };
      const abort = () => { cleanup(); if (!this.closed) this.worker.postMessage({ type: 'cancel', id }); reject(signal.reason || new DOMException('Canceled', 'AbortError')); };
      const timeout = setTimeout(() => { controller.abort(new Error('Contour request timed out')); }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, cleanup, timer });
      signal.addEventListener('abort', abort, { once: true });
      // The library forwards all initialization options, including the local
      // actor. A Worker object cannot be cloned into its own worker context.
      const wireArgs = name === 'init' ? args.map(({ actor, ...options }) => options) : args;
      try { this.worker.postMessage({ type: 'request', id, name, args: wireArgs }, transfers); }
      catch (error) { cleanup(); reject(error); }
    });
  }
  async decode(message) {
    if (this.closed) return;
    const controller = new AbortController(); this.decoding.set(message.id, controller);
    let bitmap, canvas;
    const timings = { origin: performance.timeOrigin, marks: {}, resources: [], tilesUsed: 0 };
    try {
      if (message.name !== 'decodeImage') throw new Error('Unsupported contour worker request');
      const [blob, encoding] = message.args;
      bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      controller.signal.throwIfAborted();
      canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.globalCompositeOperation = 'copy'; ctx.drawImage(bitmap, 0, 0);
      const response = this.decodePixels(bitmap.width, bitmap.height, encoding, ctx.getImageData(0, 0, bitmap.width, bitmap.height).data);
      if (!this.closed) this.worker.postMessage({ type: 'response', id: message.id, response, timings }, [response.data.buffer]);
    } catch (error) {
      if (!this.closed) this.worker.postMessage({ type: 'response', id: message.id, error: error.message, timings });
    } finally { bitmap?.close(); if (canvas) canvas.width = canvas.height = 0; this.decoding.delete(message.id); }
  }
  destroy(error = new DOMException('Contour source disposed', 'AbortError')) {
    if (this.closed) return;
    this.closed = true; this.failure = error; this.worker.terminate();
    for (const job of this.pending.values()) { job.cleanup(); job.reject(error); }
    for (const controller of this.decoding.values()) controller.abort();
    this.pending.clear(); this.decoding.clear();
  }
}
