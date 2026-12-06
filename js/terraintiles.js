// Source tiles of local terrain (Mapterhorn elevation, WorldCover land cover)
// kept in Cache Storage, so that a nearby viewpoint or a new eye height
// downloads only the tiles it lacks (a 1 km move needs ~6 of ~325 elevation
// tiles). The tiles of the last KEEP builds stay; older ones are pruned, and
// any tile older than MAX_AGE is fetched again. Caches named imks-data…
// survive app updates (sw.js). Without Cache Storage (private modes), plain
// fetches.
const CACHE = 'imks-data-terrain-tiles', INDEX = 'https://imks.invalid/terrain-tile-builds', KEEP = 3, MAX_AGE = 60 * 864e5;
// A request (with its body) that stalls is abandoned and tried again: one
// hung tile once held a whole panorama for three minutes.
export const TILE_TIMEOUT = 30000, TILE_ATTEMPTS = 3;

// Before the network, other caches of the origin are asked too: the URL
// itself (Terra walking packages), then `alternates(url)` keys (Terra's map
// keeps its elevation tiles under its own tiles/auto/dem/… URLs).
export function terrainTileStore({ cacheStorage = globalThis.caches, fetchImpl = (...a) => fetch(...a), now = () => Date.now(), timeout = TILE_TIMEOUT, attempts = TILE_ATTEMPTS, alternates = () => [] } = {}) {
  const used = new Set(), stats = { cached: 0, fetched: 0, bytes: 0, retries: 0, shared: 0 };
  async function shared(url) {
    if (!cacheStorage?.match) return null;
    for (const key of [url, ...alternates(url)]) try { const hit = await cacheStorage.match(key); if (hit?.ok) return hit; } catch { /* unavailable */ }
    return null;
  }
  // HTTP errors are answers, not retried; network failures and timeouts are.
  async function download(url) {
    for (let attempt = 1; ; attempt++) {
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(new DOMException('Tile request timed out', 'TimeoutError')), timeout);
      try {
        const response = await fetchImpl(url, { signal: controller.signal });
        return { response, body: response.ok ? await response.blob() : null };
      } catch (e) { if (attempt >= attempts) throw e; stats.retries++; }
      finally { clearTimeout(timer); }
    }
  }
  let opened = null;
  const open = () => opened ??= (async () => { try { return cacheStorage ? await cacheStorage.open(CACHE) : null; } catch { return null; } })();
  async function get(url) {
    used.add(url);
    const cache = await open();
    if (cache) try {
      const hit = await cache.match(url);
      if (hit && now() - Number(hit.headers.get('x-imks-stored')) < MAX_AGE) { stats.cached++; return hit; }
    } catch { /* storage unavailable: download */ }
    const elsewhere = await shared(url);
    if (elsewhere) { stats.cached++; stats.shared++; return elsewhere; }
    const { response, body } = await download(url);
    if (!cache) { stats.fetched++; stats.bytes += body?.size || 0; return new Response(body, { status: response.status, headers: { 'content-type': response.headers.get('content-type') || '' } }); }
    // Missing land-cover items (open sea) answer 404: remember those too.
    if (!(response.ok || response.status === 404)) return response;
    const headers = { 'x-imks-stored': String(now()), 'content-type': response.headers.get('content-type') || '' };
    stats.fetched++; stats.bytes += body?.size || 0;
    try { await cache.put(url, new Response(body, { status: response.status, headers })); } catch { /* full: still usable */ }
    return new Response(body, { status: response.status, headers });
  }
  // After a successful build: remember its tiles, drop those of older builds.
  async function commit() {
    const cache = await open();
    if (!cache) return;
    try {
      let builds = [];
      try { builds = (await (await cache.match(INDEX))?.json()) || []; } catch { builds = []; }
      builds = [...builds.filter(Array.isArray), [...used]].slice(-KEEP);
      await cache.put(INDEX, new Response(JSON.stringify(builds), { headers: { 'content-type': 'application/json' } }));
      const keep = new Set(builds.flat());
      for (const request of await cache.keys()) if (request.url !== INDEX && !keep.has(request.url)) await cache.delete(request);
    } catch { /* pruning is best effort */ }
  }
  // URLs read elsewhere (a helper worker) belong to this build too.
  const markUsed = urls => { for (const url of urls) used.add(url); };
  return { fetch: get, commit, stats, used, markUsed };
}

