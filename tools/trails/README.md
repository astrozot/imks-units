# Terra trail cells

Terra's optional **Signed routes & difficulty** layer needs data that the
OpenFreeMap tiles do not carry:

- the hiking routes each way belongs to (`route=hiking|foot` relations), so a
  signed route stays one line where OSM maps parts of it as tracks, and its
  number shows on unnamed ways too;
- trail difficulty: `sac_scale`, `highway=via_ferrata`, `via_ferrata_scale`.

These scripts build that data from an OpenStreetMap extract and package it for
static hosting. Terra does not draw it as a second set of lines: the service
worker writes it onto the base map's own trails (see below). Terra works
without it: where a cell is missing, the map shows its usual trails.

## Build

```sh
tools/trails/build.sh                 # europe/italy
tools/trails/build.sh europe/alps     # any Geofabrik region path
```

It needs Java 21+ and Node 22+. It downloads Planetiler (SHA-256 checked) and
the Geofabrik extract (MD5 checked, refreshed only when newer) into
`$TERRA_TRAILS_WORK` (default `$TMPDIR/terra-trails`), runs
[TrailsProfile.java](TrailsProfile.java), which writes one record per tagged
way, and packs the records with [package.mjs](package.mjs) into
`$TERRA_TRAILS_WORK/public`.

Italy (2.3 GB extract, 580,000 tagged ways) builds in about a minute on an
M-series Mac: 55 cells, 11.8 MB in total, the largest 1.1 MB.

Several regions at once (e.g. Italy and the Alps) need one merged extract,
for example with `osmium merge` (`brew install osmium-tool`), or a larger
Geofabrik region.

## Data

Kept: ways in hiking routes (`route=hiking|foot` relations), and ways with
`sac_scale` or via ferrata tags. Per way:

| Field | Meaning |
| --- | --- |
| `rank` | Most important network of the way's routes: 4 `iwn`, 3 `nwn`, 2 `rwn`, 1 `lwn` or other, 0 no route |
| `refs` | Up to two route refs, signpost numbers first (`117/131A`) |
| `sac` | `sac_scale` 1–6 (T1–T6), 0 untagged |
| `vf` | 1 for a via ferrata |

and a few of its nodes, in z14 tile units (the base tiles' own grid): both
ends, the node next to each end, and one inner node per z14 tile it crosses
(a "witness"), with the node after it.

## How Terra uses it

OpenFreeMap's tiles are built from the same OSM nodes, so a way's ends lie on
the base map's lines (as vertices at z14; within about a metre at z12–13,
where lines are slightly simplified). OpenFreeMap joins touching ways with
the same class and name into one line, so a line's id cannot say which way a
stretch belongs to. For each base tile at z12–14 asked for with `?trails=1`,
the service worker ([terra/trails.js](../../terra/trails.js), `tagTile`):

1. cuts each `transportation` line where a tagged way ends;
2. gives each piece the way whose witness node and the node after it lie on
   it (both, so a path crossing at a shared node does not count), or else the
   way that ends where the piece ends and whose next node lies on it;
3. carries a way across cuts that are not its own ends (a side trail ending
   on a route cuts it, but the route goes on);
4. writes `trail_rank`, `trail_sac`, `trail_vf` and `trail_refs` on the
   pieces; everything else in the tile stays as it was.

Via ferratas mapped as `highway=via_ferrata` are not in the OpenFreeMap
tiles at all (OpenMapTiles has no class for them; about 280 km in Italy), so
their records carry all their nodes and their name, and the service worker
adds them as lines of their own (`class=path`, `subclass=via_ferrata`).

Measured on real tiles (Riva, Dolomites, Apuan Alps, Valle d'Aosta) against
the exact way geometry: 97–99.5 % of route length tagged correctly at
z13–14 and 94–99.8 % at z12, with almost no wrong tags; the rest stays an
ordinary trail. Most misses come from OSM edits between OpenFreeMap's
weekly planet and the extract. At z12 OpenFreeMap leaves out many paths, so
routes show only where the base map draws one. A tile takes a few
milliseconds.

## Cell files

One file per z8 tile: `v2/<x>-<y>.trw`, gzipped, format `TRW2` (described in
`parseCell` in terra/trails.js). A way goes into every cell its stored
nodes lie in or near. A cell is fetched whole, so the host needs no range
requests. `v2/manifest.json` lists the cells and their sizes; `_headers`
allows any origin to read them. `v1/` (the earlier overlay tiles, `TRL1`)
stays on the host for installed apps that still read it.

`v2` changes only if the format or the attributes change (then update
`BASE` in [terra/trails.js](../../terra/trails.js) and keep the old folder for
installed apps). Monthly rebuilds overwrite the same URLs: Terra refreshes
viewed cells after a week, and saved areas keep the cells they were saved with.

## Publish

The cells are served by the static-assets Worker in
[workers/trails-static](../../workers/trails-static/wrangler.jsonc), at
`https://terra-trails.marco-lombardi.workers.dev/v2/` (`BASE` in
`terra/trails.js`):

```sh
npx wrangler deploy --config workers/trails-static/wrangler.jsonc --assets "$TERRA_TRAILS_WORK/public"
```

Static assets are free on Cloudflare's plan; the limits (25 MiB per file,
20,000 files) are far above what the cells need.
