# Terra trail cells

Terra's optional **Signed routes & difficulty** layer needs data that the
OpenFreeMap tiles do not carry:

- the hiking routes each way belongs to (`route=hiking|foot` relations), so a
  signed route stays one line where OSM maps parts of it as tracks, and its
  number shows on unnamed ways too;
- trail difficulty: `sac_scale`, `highway=via_ferrata`, `via_ferrata_scale`.

These scripts build that data from an OpenStreetMap extract and package it for
static hosting. Terra works without it: where a cell is missing, the map shows
its usual trails.

## Build

```sh
tools/trails/build.sh                 # europe/italy
tools/trails/build.sh europe/alps     # any Geofabrik region path
```

It needs Java 21+ and Node 22+. It downloads Planetiler (SHA-256 checked) and
the Geofabrik extract (MD5 checked, refreshed only when newer) into
`$TERRA_TRAILS_WORK` (default `$TMPDIR/terra-trails`), runs
[TrailsProfile.java](TrailsProfile.java) and packs the result with
[package.mjs](package.mjs) into `$TERRA_TRAILS_WORK/public`.

Italy (2.3 GB extract) builds in about 30 s on an M-series Mac: 55 cells,
10 MB in total, the largest 1 MB.

Several regions at once (e.g. Italy and the Alps) need one merged extract,
for example with `osmium merge` (`brew install osmium-tool`), or a larger
Geofabrik region.

## Data

One layer, `trails`, at zoom 12 only (MapLibre overzooms it; precision is about
2.5 m). Kept: ways in hiking routes, and ways with `sac_scale` or via ferrata
tags. Attributes:

| Field | Meaning |
| --- | --- |
| `rank` | Most important network of the way's routes: 4 `iwn`, 3 `nwn`, 2 `rwn`, 1 `lwn` or other, 0 no route |
| `refs` | Up to two route refs, signpost numbers first (`117/131A`) |
| `sac` | `sac_scale` 1–6 (T1–T6), 0 untagged |
| `vf` | 1 for a via ferrata |

## Cell files

One file per z8 tile, holding its 16 × 16 z12 tiles: `v1/<x>-<y>.trl`, format
`TRL1` (magic, uint16 count, count × (uint8 dx, uint8 dy, uint32 offset,
uint32 length), then the gzipped vector tiles; little endian). A cell is
fetched whole, so the host needs no range requests. `v1/manifest.json` lists
the cells and their sizes; `_headers` allows any origin to read them.

`v1` changes only if the format or the attributes change (then update
`BASE` in [terra/trails.js](../../terra/trails.js) and keep the old folder for
installed apps). Monthly rebuilds overwrite the same URLs: Terra refreshes
viewed cells after a week, and saved areas keep the cells they were saved with.

## Publish

The cells are served by the static-assets Worker in
[workers/trails-static](../../workers/trails-static/wrangler.jsonc), at
`https://terra-trails.marco-lombardi.workers.dev/v1/` (`BASE` in
`terra/trails.js`):

```sh
npx wrangler deploy --config workers/trails-static/wrangler.jsonc --assets "$TERRA_TRAILS_WORK/public"
```

Static assets are free on Cloudflare's plan; the limits (25 MiB per file,
20,000 files) are far above what the cells need.
