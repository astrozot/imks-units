// Made-up .om files and a made-up bucket of them, for the tests of the reader and of what draws from it: nothing is downloaded.
const bytesOf = (n, fill) => { const b = new Uint8Array(n); fill(new DataView(b.buffer), b); return b; }, join = parts => { const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all; };
const u64 = (view, at, v) => { view.setUint32(at, v % 2 ** 32, true); view.setUint32(at + 4, Math.floor(v / 2 ** 32), true); };
// One chunk as scaled 16-bit numbers, packed in the plainest way the format has: all bits of every difference.
function chunkOf(values, across, scale) {
  const raw = values.map(v => Number.isNaN(v) ? 32767 : Math.round(v * scale)), rows = raw.map((v, k) => k < across ? v : v - raw[k - across]), parts = [Uint8Array.of(0xC0, rows[0] & 255, rows[0] >> 8 & 255)];
  for (let k = 1; k < rows.length; k += 128) { const some = rows.slice(k, k + 128).map((v, i) => { const d = (v - rows[k + i - 1]) << 16 >> 16; return (d << 1 ^ d >> 31) & 65535; }); parts.push(bytesOf(1 + 2 * some.length, view => { view.setUint8(0, 16); some.forEach((d, i) => view.setUint16(1 + 2 * i, d, true)); })); }
  return join(parts);
}
// { name: { dims, chunks, values (a function of the indices), scale } } or a text. A single array with the name '' is the file itself.
export function omFile(arrays) {
  const parts = [Uint8Array.of(0x4F, 0x4D, 3)], records = []; let at = 3; const put = b => { const from = at; parts.push(b); at += b.length; return [from, b.length]; }, name = text => new TextEncoder().encode(text);
  for (const [id, a] of Object.entries(arrays)) {
    if (typeof a === 'string') { const n = name(id), t = name(a); records.push(put(bytesOf(16 + t.length + n.length, (view, b) => { b[0] = 11; b[1] = 4; view.setUint16(2, n.length, true); u64(view, 8, t.length); b.set(t, 16); b.set(n, 16 + t.length); }))); continue; }
    const { dims, chunks, values, scale = 20 } = a, many = dims.map((d, q) => Math.ceil(d / chunks[q])), total = many.reduce((x, y) => x * y, 1), ends = [at];
    for (let c = 0; c < total; c++) {
      let left = c; const from = [], cut = []; for (let q = dims.length - 1; q >= 0; q--) { const i = left % many[q]; left = Math.floor(left / many[q]); from[q] = i * chunks[q]; cut[q] = Math.min(chunks[q], dims[q] - from[q]); }
      const count = cut.reduce((x, y) => x * y, 1), all = Array.from({ length: count }, (_, k) => { const where = []; for (let q = dims.length - 1; q >= 0; q--) { where[q] = from[q] + k % cut[q]; k = Math.floor(k / cut[q]); } return values(...where); });
      put(chunkOf(all, cut.at(-1), scale)); ends.push(at);
    }
    // Where the chunks are: blocks of 64 positions, each equally long.
    const blocks = Math.ceil((total + 1) / 64), table = put(join(Array.from({ length: blocks }, (_, b) => bytesOf(514, view => { const own = ends.slice(64 * b, 64 * b + 64); view.setUint8(0, 255); u64(view, 1, own[0]); view.setUint8(9, 63); own.slice(1).forEach((v, k) => u64(view, 10 + 8 * k, v - own[k])); }))));
    const n = name(id); records.push(put(bytesOf(40 + 16 * dims.length + n.length, (view, b) => { b[0] = 20; b[1] = 0; view.setUint16(2, n.length, true); u64(view, 8, table[1]); u64(view, 16, table[0]); u64(view, 24, dims.length); view.setFloat32(32, scale, true); view.setFloat32(36, 0, true); dims.forEach((d, k) => u64(view, 40 + 8 * k, d)); chunks.forEach((d, k) => u64(view, 40 + 8 * (dims.length + k), d)); b.set(n, 40 + 16 * dims.length); })));
  }
  const root = '' in arrays ? records[0] : put(bytesOf(8 + 16 * records.length, (view, b) => { b[0] = 0; b[1] = 4; view.setUint32(4, records.length, true); records.forEach(([from, size], k) => { u64(view, 8 + 8 * k, size); u64(view, 8 + 8 * (records.length + k), from); }); }));
  put(bytesOf(24, (view, b) => { b.set([0x4F, 0x4D, 3]); u64(view, 8, root[0]); u64(view, 16, root[1]); }));
  return join(parts);
}
export const plainWkt = ([south, west, north, east]) => `GEOGCRS["WGS 84", CS[ellipsoidal,2], USAGE[SCOPE["grid"], BBOX[${south},${west},${north},${east}]]]`;
// A bucket of models { name: { box: [south, west, north, east], ny, nx, runs: [ms], steps (h), variables: { name: (lat, lon, time) → value }, scales: { name: 20 } } }:
// `answer(url, headers)` → { status, headers, body } or null when it is another address, `fetch` the same as a fetch. `asked`: the addresses so far.
export function fakeBucket(models, base = 'https://openmeteo.s3.amazonaws.com') {
  const files = new Map(), asked = [], folder = run => { const t = new Date(run).toISOString(); return `${t.slice(0, 10).replaceAll('-', '/')}/${t.slice(11, 13)}${t.slice(14, 16)}Z`; }, json = v => new TextEncoder().encode(JSON.stringify(v)), xml = list => new TextEncoder().encode(`<ListBucketResult>${list.map(p => `<CommonPrefixes><Prefix>${p}</Prefix></CommonPrefixes>`).join('')}</ListBucketResult>`);
  for (const [id, m] of Object.entries(models)) {
    const wkt = plainWkt(m.box), [s, w, n, e] = m.box, place = (j, i) => [s + (n - s) * j / (m.ny - 1), w + (e - w) * i / (m.nx - 1)], chunks = [Math.min(20, m.ny), Math.min(20, m.nx)];
    const meta = run => json({ completed: true, reference_time: new Date(run).toISOString(), last_modified_time: new Date(run + 36e5).toISOString(), valid_times: m.steps.map(h => new Date(run + h * 36e5).toISOString()), variables: Object.keys(m.variables), crs_wkt: wkt });
    for (const run of m.runs) { files.set(`/data_spatial/${id}/${folder(run)}/meta.json`, () => meta(run)); for (const h of m.steps) files.set(`/data_spatial/${id}/${folder(run)}/${new Date(run + h * 36e5).toISOString().slice(0, 16).replace(':', '')}.om`, () => omFile({ ...Object.fromEntries(Object.entries(m.variables).map(([v, of]) => [v, { dims: [m.ny, m.nx], chunks, values: (j, i) => of(...place(j, i), run + h * 36e5), scale: m.scales?.[v] }])), crs_wkt: wkt })); }
    files.set(`/data_spatial/${id}/latest.json`, () => meta(Math.max(...m.runs)));
    if (m.long) { files.set(`/data/${id}/static/meta.json`, () => json({ chunk_time_length: m.long, temporal_resolution_seconds: 3600, crs_wkt: wkt, data_end_time: 4e9 })); files.set(`/data/${id}/static/HSURF.om`, () => omFile({ '': { dims: [m.ny, m.nx], chunks, values: (j, i) => m.height(...place(j, i)), scale: 1 } })); }
  }
  const series = path => { const [, id, v, c] = path.match(/^\/data\/([^/]+)\/([^/]+)\/chunk_(\d+)\.om$/) ?? [], m = models[id]; if (!m?.long || !m.variables[v]) return null; const [s, w, n, e] = m.box; return omFile({ '': { dims: [m.ny, m.nx, m.long], chunks: [2, 3, 12], values: (j, i, t) => m.variables[v](s + (n - s) * j / (m.ny - 1), w + (e - w) * i / (m.nx - 1), (c * m.long + t) * 36e5) } }); };
  function answer(url, headers = {}) {
    if (!url.startsWith(base)) return null; asked.push(url.slice(base.length)); const { pathname, searchParams: q } = new URL(url), any = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range,content-length,etag', 'cache-control': 'no-store' };
    if (q.has('prefix')) { const prefix = q.get('prefix'); return { status: 200, headers: { ...any, 'content-type': 'application/xml' }, body: xml([...new Set([...files.keys()].map(k => k.slice(1)).filter(k => k.startsWith(prefix) && k.slice(prefix.length).includes('/')).map(k => prefix + k.slice(prefix.length).split('/')[0] + '/'))]) }; }
    let body = files.get(pathname); if (typeof body === 'function') files.set(pathname, body = body()); body ??= series(pathname); if (!body) return { status: 404, headers: any, body: new Uint8Array(0) };
    const range = (headers.Range ?? headers.range)?.match(/bytes=(\d*)-(\d*)/); if (!range) return { status: 200, headers: any, body };
    const from = range[1] ? +range[1] : Math.max(0, body.length - range[2]), to = range[1] && range[2] ? Math.min(body.length, +range[2] + 1) : body.length; return { status: 206, headers: { ...any, 'content-range': `bytes ${from}-${to - 1}/${body.length}` }, body: body.slice(from, to) };
  }
  return { asked, answer, fetch: async (url, { headers, signal } = {}) => { await null; signal?.throwIfAborted(); const a = answer(String(url), headers); return new Response(a.body, { status: a.status, headers: a.headers }); } };
}
