// Saved map, elevation, aerial and trail files of all offline areas share one
// cache, keyed by what each file is (its source URL, with the map snapshot
// version), so overlapping areas store each file once. Each area's record
// lists its files (kind, key, size, SHA-256); a file stays while any saved
// area lists it. A plain script (no import/export) so the service worker can
// load it too; trails.js must be loaded first.
(() => {
  const SAVED = 'terra-saved'; // SAVED_TILES in terrain-source.js
  function key(kind, tile, version) {
    if (kind === 'base') { if (!/^[a-zA-Z0-9_]+$/.test(version || '')) throw new Error('Missing map snapshot version'); return `https://tiles.openfreemap.org/planet/${version}/${tile}.pbf`; }
    if (kind === 'dem') return `https://tiles.mapterhorn.com/${tile}.webp`;
    // Aerial tiles can be drawn from several national sources: not one URL.
    if (kind === 'aerial') return `https://terra.invalid/aerial/${tile}`;
    // Geological tiles, drawn by Terra: rock types (their key starts with the
    // palette's number), survey maps, and Macrostrat's vector units.
    if (kind === 'rocks' || kind === 'geology' || kind === 'macrostrat') return `https://terra.invalid/${kind}/${tile}`;
    if (kind === 'trails') { const [, x, y] = tile.split('/').map(Number); return globalThis.TerraTrails.cellUrl(x, y); }
    if (kind === 'huts') { const [, x, y] = tile.split('/').map(Number); return globalThis.TerraTrails.hutsUrl(x, y); }
    throw new Error(`Unknown saved file kind: ${kind}`);
  }
  // Map tiles carry their own snapshot version: an area can reuse tiles another
  // area saved from an earlier snapshot, and "Update map" moves tiles to a new
  // one. Entries saved before that have none: the area's sourceVersion.
  const tileVersion = (region, t) => t.version || region.sourceVersion;
  const entryKey = (region, t) => key(t.kind, t.key, t.kind === 'base' ? tileVersion(region, t) : undefined);
  // The snapshots an area's map tiles come from, newest first.
  const mapVersions = region => region.mapVersions?.length ? region.mapVersions : region.sourceVersion ? [region.sourceVersion] : [];
  globalThis.TerraStore = Object.freeze({ SAVED, key, tileVersion, entryKey, mapVersions });
})();
