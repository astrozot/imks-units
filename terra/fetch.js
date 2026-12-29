export const DEFAULT_TILE_LIMIT = 2_000_000;
export async function fetchTile(url, signal, { allowMissing = false, maxBytes = DEFAULT_TILE_LIMIT } = {}) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    signal.throwIfAborted();
    const request = new AbortController(), abort = () => request.abort(signal.reason);
    const timer = setTimeout(() => request.abort(new DOMException('Tile request timed out. Check the connection and try again.', 'TimeoutError')), 30000);
    signal.addEventListener('abort', abort, { once: true });
    try {
      const response = await fetch(url instanceof Request ? url.clone() : url, { signal: request.signal });
      if (response.status === 404 && allowMissing) { await response.body?.cancel(); return new Response(null, { status: 404 }); }
      if (response.ok) {
        const reader = response.body?.getReader(), parts = []; let size = 0;
        if (reader) for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.byteLength;
          if (size > maxBytes) { await reader.cancel(); throw Object.assign(new Error('A source tile exceeds the download size limit.'), { status: 413 }); }
          parts.push(value);
        }
        const headers = new Headers(response.headers); headers.delete('Content-Encoding'); headers.delete('Content-Length');
        return new Response(response.status === 204 ? null : new Blob(parts), { status: response.status, headers });
      }
      await response.body?.cancel();
      const error = Object.assign(new Error(`Tile download failed (HTTP ${response.status}).`), { status: response.status });
      throw error;
    } catch (error) {
      signal.throwIfAborted(); last = error;
      if (error.status && error.status !== 429 && error.status < 500) throw error;
      if (attempt < 2) await new Promise((resolve, reject) => {
        const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(signal.reason); };
        const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, 500 * 2 ** attempt);
        signal.addEventListener('abort', abort, { once: true });
      });
    } finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
  }
  throw last;
}
