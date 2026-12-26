import { setFaintStars } from './coelum.js';

// Optional fainter stars, from AT-HYG with a Gaia DR3 extension to V12
// (tools/stars.mjs, tools/gaia-stars.mjs): downloaded when asked, kept in a
// cache that app updates leave alone; one set at a time. A set of an
// older version is forgotten. The files and the key of the cache are
// next to iMKS's page, whichever app (iMKS or Coelum) downloads them.
const appFile = (name) => new URL(`../${name}`, import.meta.url).href;
export const STAR_FILES = {
  8: { url: appFile('data/stars-8.bin'), label: 'to magnitude 8', bytes: 1502000 },
  10: { url: appFile('data/stars-10.bin'), label: 'to magnitude 10', bytes: 9717044 },
  11: { url: appFile('data/stars-11.bin'), label: 'to magnitude 11', bytes: 22188744 },
  12: { url: appFile('data/stars-12.bin'), label: 'to magnitude 12', bytes: 68120296 },
};
const STAR_CACHE = 'imks-data-stars', STAR_KEY = appFile('coelum-faint-stars.bin');
export let faintVariant = null, faintLoading = null, faintBytes = 0;
export function loadFaintStars() {
  if (!faintLoading) faintLoading = (async () => {
    try {
      const res = await (await caches.open(STAR_CACHE)).match(STAR_KEY);
      if (!res) return;
      try {
        const data = await res.arrayBuffer();
        setFaintStars(data); faintBytes = data.byteLength;
        faintVariant = res.headers.get('x-variant');
      } catch { await removeFaintStars(); }
    } catch { /* no Cache Storage (private mode): nothing stored */ }
  })();
  return faintLoading;
}
export async function downloadFaintStars(variant, progress) {
  // no-store: past the service worker, which would keep a second copy
  const res = await fetch(STAR_FILES[variant].url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`download failed (${res.status})`);
  // Fetch decodes compressed responses; Content-Length can be the smaller
  // compressed transfer size. Compare decoded bytes with the catalog's size.
  const total = STAR_FILES[variant].bytes, reader = res.body.getReader(), parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    progress(Math.min(0.99, got / total));
  }
  if (got !== total) throw new Error('catalog download has an unexpected size');
  const data = await new Blob(parts).arrayBuffer();
  parts.length = 0;
  setFaintStars(data);
  faintVariant = variant; faintBytes = data.byteLength;
  progress(1);
  try { await (await caches.open(STAR_CACHE)).put(STAR_KEY, new Response(data, { headers: { 'x-variant': variant } })); } catch { /* kept for this session */ }
}
export async function removeFaintStars() {
  try { await caches.delete(STAR_CACHE); } catch { /* nothing stored */ }
  faintVariant = null; faintBytes = 0;
  setFaintStars(null);
}
