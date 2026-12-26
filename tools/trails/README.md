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
tools/trails/build.sh                                  # Italy, CH, LI, Austria, Norway, New Zealand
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

All six default regions (5.4 GB of extracts) build in about 7 minutes on an
M-series Mac, with the official matching: 252 cells, 26.9 MB in total, the
largest 1.8 MB.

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
segment within the line's radius (10 m, more for coarser sources) running in
the same direction (within 30°), and the way takes the grade covering most of
it if that is at least 60 % of its length. The geometry stays OSM's (the base
map's lines); only the grade is added. Grades are per route in several
sources, so roads a route follows get its grade too.

| Source (key in official.mjs) | Grades → T scale for styling | Radius | Licence |
| --- | --- | --- | --- |
| `switzerland`: swisstopo swissTLM3D Wanderwege, Switzerland and Liechtenstein, yearly | yellow T1, white-red-white T3, white-blue-white T5 | 10 m | open use, “© swisstopo” |
| `vorarlberg`: VoGIS Wanderwegenetz (WFS) | yellow-white T1, white-red-white T3, white-blue-white T5 | 10 m | CC BY 4.0 |
| `emilia-romagna`: REER routes (WFS), with CAI | CAI T T1, E T2, EE T3, EEA T5 | 10 m | CC BY 4.0 |
| `trentino`: SAT trail register, daily | CAI (EEA-F…MD → EEA) | 10 m | ODbL 1.0 |
| `lombardia`: REL routes and vie ferrate | CAI (EA → EEA) | 15 m (dated geometry) | CC BY 4.0 |
| `norway`: Kartverket Tur- og friluftsruter, foot routes with a DNT grade (about a quarter) | green T1, blue T2, red T3, black T5 | 1.5 × stated accuracy, 10–20 m | CC BY 4.0, “© Kartverket” |
| `new-zealand`: DOC Tracks (ArcGIS), by asset subtype | short walk, walking track, Great Walk T1; easy tramping T2; tramping T3; route T5 | 15 m (script-generated geometry) | CC BY 4.0, “DOC, © Crown”, may be out of date |

Matching, build of 2026-12-08 (OSM length graded / official length; official
routes that share segments count each, so shares are lower bounds):

| Source | Graded | Mean offset | Graded length off its grade | Left ungraded |
| --- | --- | --- | --- | --- |
| Switzerland | 65,600 / 67,000 km | 1.4 m | 2,100 km | 5,100 km |
| Vorarlberg | 6,200 / 6,300 km | 1.4 m | 300 km | 570 km |
| Trentino | 5,450 / 5,470 km | 2.0 m (Italy) | — | — |
| Emilia-Romagna | 12,700 / 17,500 km | 2.0 m (Italy) | — | — |
| Lombardy | 12,700 / 19,600 km | 2.0 m (Italy) | — | — |
| Italy together | | 2.0 m | 1,060 km | 1,880 km |
| Norway | 9,900 / 14,700 km | 2.0 m | 820 km | 1,640 km |
| New Zealand | 8,800 / 11,700 km | 4.5 m | 1,110 km | 1,490 km |

To add a source: append its grades to `OFFICIAL` and its credits to `SOURCES`
in terra/trails.js (codes are never reused or reordered), add a reader under
the same key to `SOURCES` in official.mjs, its OSM extract to build.sh, its
outline to tools/terra-sources.mjs (the map of data sources), and its credit to
Terra's Credits. South Tyrol (CC0) has official numbers but no grades.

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

## Huts and bivouacs

OpenFreeMap shows huts only from z12–14 (by its own POI ranks), too late to
see at a glance where one could walk to. TrailsProfile also writes every
`tourism=alpine_hut` (kind 1), `tourism=wilderness_hut` (2: bivouacs,
unstaffed huts) and `amenity=shelter` + `shelter_type=basic_hut` (3), as a
node or a point on its area, with name, elevation and phone numbers, to `<region>.huts`.
package.mjs keeps each element once (and a hut mapped twice, node and
building, once: same kind within about 30 m, with the phone either has) and writes one small file per z8
cell, `v3/<x>-<y>.huts` (format `TRH2`, see `parseHuts` in
[terra/trails.js](../../terra/trails.js); a hut within one z14 tile of a cell
edge is in both cells). Kept apart from the trail cells, so the map can show
huts at low zoom without fetching the larger cells. `TRH1` files (without
phone numbers, in areas saved before) are still read, but versions of Terra
up to v216 reject `TRH2`: publish the app first, then the files.

For base tiles from z9 asked for with `?huts=1` (the app asks while Points
of interest is on), the service worker (`addHuts`) adds the huts to the
tile's `poi` layer, by priority: kind 1 from z9, kind 2 from z10, kind 3
from z12. They carry `class`/`subclass` (`alpine_hut`, `wilderness_hut`,
`shelter` + `shelter_type=basic_hut`), `name`, `ele` and `terra_hut` (the
kind); the base map's own hut or shelter within about 40 m of one of them is
left out. The style draws them in a layer of their own (`huts`) above the
other points.

### More phone numbers (Overture Maps)

[hut-phones.py](hut-phones.py) matches the staffed huts (kind 1) in the
`.huts` files to [Overture's places](https://docs.overturemaps.org/guides/places)
by name and distance and writes `terra/hut-phones.json`, which the app keeps
offline whole (74 KB, 28 KB compressed). It is apart from the `.huts` files, so
OpenStreetMap's data and Overture's stay distinct and no file format changes.
Run it after a build, with a recent Overture release:

```sh
python3 tools/trails/hut-phones.py --release 2026-12-16.0 --out terra/hut-phones.json --report matches.tsv "$TERRA_TRAILS_WORK"/*.huts
node tools/stamp-apps.mjs
```

It needs `duckdb` (`pip install duckdb`) and reads Overture's public bucket for
a few minutes. Release 2026-12-16.0: 4,176 huts, 1,776 with a number in
OpenStreetMap; Overture has one for 2,059: 862 new, 826 the same, 371 different.

[place-phones.py](place-phones.py) does the same for the named hotels and
restaurants in the extracts (`tourism=hotel|motel|hostel|guest_house|bed_and_breakfast|chalet`,
`amenity=restaurant`; nodes and ways) and writes `terra/place-phones.bin` (1.2 MB, its format is
in the script). In towns the next business is a few metres away, so the rules
are stricter and the app looks a place up by a hash of its name too:

```sh
python3 tools/trails/place-phones.py --release 2026-12-16.0 --out terra/place-phones.bin --report matches.tsv "$TERRA_TRAILS_WORK"/osm/{italy,switzerland,liechtenstein,austria,norway,new-zealand}.osm.pbf
node tools/stamp-apps.mjs
```

It also needs `osmium` and `phonenumbers`, which drops invalid numbers.
Release 2026-12-16.0: 182,986 places, 72,036 with a number in OpenStreetMap;
Overture has a valid one for 122,777: 70,209 new, 43,436 the same, 9,132
different (often a mobile against a landline).

Default regions, build of 2026-12-08: 10,170 huts (Italy 4,111, Switzerland 986, Austria 1,730, Norway 1,613, New Zealand 2,007, before removing the ones in two extracts) in 243 files, 183 KB in all, the largest 12 KB.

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
