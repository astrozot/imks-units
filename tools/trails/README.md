# Terra trail cells

Terra's optional **Signed routes & difficulty** layer needs data that the
OpenFreeMap tiles do not carry:

- the hiking routes each way belongs to (`route=hiking|foot` relations), so a
  signed route stays one line where OSM maps parts of it as tracks, and its
  number shows on unnamed ways too;
- trail difficulty: `sac_scale`, `highway=via_ferrata`, `via_ferrata_scale`;
- official trail grades from the authorities' own trail networks, where they
  publish them as open data (see [Official networks](#official-networks)).

These scripts build that data from an OpenStreetMap extract and package it for
static hosting. Terra does not draw it as a second set of lines: the service
worker writes it onto the base map's own trails (see below). Terra works
without it: where a cell is missing, the map shows its usual trails.

## Build

```sh
tools/trails/build.sh                                  # Italy, Switzerland, Liechtenstein
tools/trails/build.sh europe/austria europe/slovenia   # any Geofabrik region paths
TERRA_TRAILS_OFFICIAL=none tools/trails/build.sh       # without official networks
```

It needs Java 21+, Node 22+ and unzip. It downloads Planetiler (SHA-256
checked) and the Geofabrik extracts (MD5 checked, refreshed only when newer)
into `$TERRA_TRAILS_WORK` (default `$TMPDIR/terra-trails`), converts the
official networks with [official.mjs](official.mjs), runs
[TrailsProfile.java](TrailsProfile.java) on each extract, which writes one
record per tagged way, and packs the records with [package.mjs](package.mjs)
into `$TERRA_TRAILS_WORK/public`. A way that crosses a border is in both
extracts; it is kept once, from the extract that knows more of its routes.

Switzerland (550 MB extract) builds in about 30 s on an M-series Mac, with the
official matching; Italy (2.3 GB, 580,000 tagged ways) in about a minute.

## Data

Kept: ways in hiking routes (`route=hiking|foot` relations), and ways with
`sac_scale` or via ferrata tags. Per way:

| Field | Meaning |
| --- | --- |
| `rank` | Most important network of the way's routes: 4 `iwn`, 3 `nwn`, 2 `rwn`, 1 `lwn` or other, 0 no route |
| `refs` | Up to two route refs, signpost numbers first (`117/131A`) |
| `sac` | `sac_scale` 1–6 (T1–T6), 0 untagged |
| `vf` | 1 for a via ferrata |
| `off` | Official grade: index in `OFFICIAL` in [terra/trails.js](../../terra/trails.js), 0 none |

and a few of its nodes, in z14 tile units (the base tiles' own grid): both
ends, the node next to each end, and one inner node per z14 tile it crosses
(a "witness"), with the node after it.

## Official networks

Some authorities publish their whole signed trail network with its official
categories as open data, more complete and consistent than OSM's `sac_scale`.
[official.mjs](official.mjs) downloads and converts them into graded lines;
TrailsProfile gives each OSM way the grade of the official lines running along
it: the way is walked in 5 m steps, each step counts for the nearest official
segment within 10 m running in the same direction (within 30°), and the way
takes the grade covering most of it if that is at least 60 % of its length.
The geometry stays OSM's (the base map's lines); only the grade is added.

| Source | Area | Grades | Licence |
| --- | --- | --- | --- |
| swisstopo [swissTLM3D Wanderwege](https://www.swisstopo.admin.ch/en/landscape-model-swisstlm3d) (yearly) | Switzerland, Liechtenstein | yellow → T1, white-red-white → T3, white-blue-white → T5 | open use, credit “© swisstopo” |

Switzerland (2026-07 release, OSM 2026-12-08): 67,000 km official network;
302,000 OSM ways graded (41,100 km yellow, 23,500 km white-red-white, 990 km
white-blue-white); mean offset OSM–official 1.4 m. About 2,100 km of graded
ways' length is not along a line of their grade (ways only partly on the
network), and 5,000 km along official lines stays ungraded (ways less than 60 %
on it, including roads that only touch or cross the network). Of the ways
graded white-red-white, 38,700 have no `sac_scale` in OSM.

To add a source: append its grades to `OFFICIAL` in terra/trails.js (codes are
never reused or reordered), add a reader to `SOURCES` in official.mjs, credit
it in Terra's Credits and the Layers hint. Candidates checked 2026-12: South
Tyrol (CC0, numbers but no grades), Vorarlberg (CC BY, categories), Emilia-
Romagna and Lombardy (CAI grades T/E/EE/EEA), Trentino SAT (ODbL).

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
4. writes `trail_rank`, `trail_sac`, `trail_vf`, `trail_refs` and (when
   graded) `trail_off` on the pieces; everything else in the tile stays as it
   was.

With *Official trail grades* on (Layers), the style treats a trail with
`trail_off` as signed and draws it by `OFFICIAL[trail_off].sac` instead of
`trail_sac`.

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

One file per z8 tile: `v3/<x>-<y>.trw`, gzipped, format `TRW3` (described in
`parseCell` in terra/trails.js, which still reads `TRW2` cells kept in areas
saved before). A way goes into every cell its stored
nodes lie in or near. A cell is fetched whole, so the host needs no range
requests. `v3/manifest.json` lists the cells, their sizes and the official
sources; `_headers` allows any origin to read them. A deploy replaces the
whole site, so older version folders go unless they are in the public dir
(v1/ and v2/ were dropped with v3, while Terra had no other users).

`v3` changes only if the format or the attributes change (then update
`BASE` in [terra/trails.js](../../terra/trails.js) and, once Terra has other
users, keep the old folder in the public dir for installed apps). Monthly rebuilds overwrite the same URLs: Terra refreshes
viewed cells after a week, and saved areas keep the cells they were saved with.

## Publish

The cells are served by the static-assets Worker in
[workers/trails-static](../../workers/trails-static/wrangler.jsonc), at
`https://terra-trails.marco-lombardi.workers.dev/v3/` (`BASE` in
`terra/trails.js`):

```sh
npx wrangler deploy --config workers/trails-static/wrangler.jsonc --assets "$TERRA_TRAILS_WORK/public"
```

Static assets are free on Cloudflare's plan; the limits (25 MiB per file,
20,000 files) are far above what the cells need.
