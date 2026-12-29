# Geographic coverage

Which features of the apps work only in some places, why, and what it would
take to extend them. Internal documentation: a starting point for making the
apps "complete" in a region.

Checked on 25 December 2026 against the code, the data in the repository, the
published data files and live answers of the services. Points marked † come
from a service's documentation, our comments or inference, not from a test.

Contents: [Summary](#summary) · [By country](#by-country) ·
[Terra](#terra) · [Aer](#aer) · [Aqua](#aqua) ·
[Coelum and iMKS](#coelum-and-imks) · [Gaps to fix](#gaps-to-fix) ·
[Adding a region](#adding-a-region)

## Summary

There are three kinds of limit:

- **Ours**: we built the data for some regions only. More can be added with
  our tools.
- **Source**: a national or regional service. Elsewhere another source has to
  be found, or a coarser worldwide one is used.
- **Assumption**: a rule in the code that suits the Alps, Europe or the
  northern hemisphere.

| Feature | App | Where it works | Elsewhere | Kind |
|---|---|---|---|---|
| Signed routes, difficulty, via ferratas | Terra | Italy, Switzerland, Liechtenstein, Austria, Norway, New Zealand | ordinary trails only | ours |
| Official trail grades | Terra | Switzerland, Liechtenstein, Vorarlberg, Trentino, Lombardy, Emilia-Romagna; Norway (part); New Zealand (DOC) | none | source |
| Hut files (from zoom 9, phones offline) | Terra | same countries as signed routes | the base map's huts, from zoom 12–14 | ours |
| Summits from OpenStreetMap | Terra, Coelum | 40–50° N, 0–20° E | GeoNames: fewer | ours |
| Passes, hamlets, lakes, localities from OpenStreetMap | Terra; Coelum (not passes, localities) | the Alps, Italy, Switzerland, Liechtenstein, Austria, Norway, New Zealand | GeoNames: fewer, very few passes | ours |
| National aerial photos (also offline) | Terra | Switzerland, Austria, metropolitan France, Spain, Italy | Esri, online only | source |
| National geology: survey maps | Terra | Switzerland, Italy, Austria, France | Macrostrat, coarser | source |
| National geology: rock types | Terra | Switzerland, Italy, Austria | Macrostrat (France too) | source |
| Avalanche bulletins | Terra | EAWS members, Europe only | no avalanche check | source |
| Forecast packs | Terra, Aer | Europe; finer around Italy and the Alps | Terra: small grids; Aer: no map | ours |
| Temperature layer | Terra | Europe (packs only) | none | ours |
| Rain forecast and chance on the map | Terra, Aer | Europe (packs only) | none | ours |
| Rain radar | Terra, Aqua, Aer | Europe | none | source |
| Satellite pictures | Aer | 70° S–72° N, 65° W–65° E | none, and says so | source |
| Live lightning | Terra, Aer | 70° S–70° N, 70° W–70° E | none | source |
| Lightning index in the storm forecast | Terra | central Europe, about 2 days | instability and rain only | source |
| Median of the models (choice of one in Aer) | Aer, Terra's place forecast | up to 8 models in the Alps | 3 in outer Europe, 2 outside Europe | source |
| Depths | Aqua | European seas | no depths | source |
| Seamarks, marinas, basins | Aqua | Europe from 30° N | none, silently | ours |
| Light pollution | Coelum | 65° S–75° N | set by hand | source |

These work worldwide: the base map, elevations, contours, 3D, land cover†, lake
colours†, online routing (BRouter), worldwide search (Photon)†, point forecasts,
air quality, satellite snow (daylight permitting)†, panoramas and time zones.
Their quality still varies: see each app.

## By country

✓ yes · ◐ partly · – no (the fallback above applies).

| | Signed routes, huts | Official grades | OSM names: summits / passes, hamlets, lakes | Aerial photos | Geology: survey / rock types | Avalanches | Finest pack |
|---|---|---|---|---|---|---|---|
| Italy, north | ✓ | ◐ Trentino, Lombardy, Emilia-Romagna | ✓ / ✓ | ✓ | ✓ / ✓ | ✓ | ICON-CH1, 1 km |
| Italy, centre and south | ✓ | – | ◐ / ✓ | ✓ | ✓ / ✓ | ◐ MeteoMont | ICON-2I, 2 km |
| Switzerland | ✓ | ✓ | ✓ / ✓ | ✓ | ✓ / ✓ | ✓ | ICON-CH1 |
| Liechtenstein | ✓ | ✓ | ✓ / ✓ | – | – / – | ✓ with Switzerland | ICON-CH1 |
| Austria | ✓ | ◐ Vorarlberg | ✓ / ✓ | ✓ | ✓ / ✓ | ✓ | ICON-CH1 to 16° E |
| France | – | – | ◐ / ◐ Alps | ✓ | ✓ / – | ✓ Alps, Pyrenees, Corsica | ICON-CH1 (east), ICON-2I (Corsica), else ECMWF |
| Germany | – | – | ◐ / ◐ Alps | – | – / – | ◐ Bavaria | ICON-CH1 (south), else ECMWF |
| Slovenia | – | – | ✓ / ◐ Alps | – | – / – | ◐ 8 of 16 regions | ICON-CH1 to 16° E |
| Spain | – | – | ◐ / – | ✓ with Canaries | – / – | ◐ Aragon, Catalonia, some others | ECMWF, 9 km |
| Norway | ✓ | ◐ about a quarter | – / ✓ | – | – / – | ✓ | ECMWF |
| Sweden, Finland | – | – | – / – | – | – / – | ◐ / ✓ | ECMWF |
| Scotland | – | – | – / – | – | – / – | ◐ 5 of 6 regions | ECMWF |
| Poland, Slovakia, Czechia | – | – | ◐ / – | – | – / – | ✓ | ECMWF |
| Romania | – | – | – / – | – | – / – | ✓ | ECMWF |
| New Zealand | ✓ | ✓ DOC land | – / ✓ | – | – / – | – | none |
| Rest of the world | – | – | – / – | – | – / – | – | none |

San Marino, Monaco and Andorra have no national photos or rock types of their
own, although their neighbours do. The French survey map is drawn for Monaco.

**Closest to complete: Switzerland**, then **Austria** (official grades missing
outside Vorarlberg) and **northern Italy** (grades missing in Piedmont, Aosta
Valley, South Tyrol, Veneto, Friuli and Liguria). **France** is the next
easiest: photos, geology and avalanches are there, trails and huts are not.

## Terra

### Trails and huts

| What | Coverage | Where it is set |
|---|---|---|
| Trail cells (routes, `sac_scale`, via ferratas) | 252 cells: Italy, Switzerland, Liechtenstein, Austria, Norway, New Zealand | default regions in [build.sh](tools/trails/build.sh); hosted, `BASE` in [trails.js](terra/trails.js) |
| Hut files | 243 cells, same countries | same build |
| Official grades | seven sources, below | `SOURCES` in [official.mjs](tools/trails/official.mjs) and [trails.js](terra/trails.js) |

Published build: 25 December 2026. Cells are whole map tiles, so there is data
a little beyond the borders, incomplete there.

| Official source | Limits |
|---|---|
| Switzerland and Liechtenstein (swisstopo) | whole signed network |
| Vorarlberg | the rest of Austria has no grades |
| Trentino (SAT) | – |
| Lombardy (REL) | dated geometry; about 12,700 of 19,600 km matched |
| Emilia-Romagna (REER) | about 12,700 of 17,500 km matched |
| Norway (Kartverket) | only routes with a grade, about a quarter |
| New Zealand (DOC) | conservation land only |

South Tyrol publishes route numbers but no grades (noted in
[tools/trails](tools/trails/README.md)).

Without hut files a place loses: huts at zoom 9–12, huts missing from the
loaded map in local search, and hut phone numbers offline (online they are
looked up in Nominatim), Overture's included (`terra/hut-phones.json`, same
countries). Overture's numbers of hotels and restaurants
(`terra/place-phones.bin`) cover the same countries too.

### Names (search and panorama labels)

| Names | OpenStreetMap part | Elsewhere |
|---|---|---|
| Summits | 150,351, all within 40–50° N, 0–20° E | GeoNames |
| Passes (search only) | 16,505, in the regions of [osm-names/build.sh](tools/osm-names/build.sh) | GeoNames, 44,021 worldwide |
| Towns, hamlets | 68,799 added, same regions | GeoNames |
| Localities, farms, quarters, alpine pastures (search only) | 458,871, same regions | none |
| Lakes | 75,323 added, same regions | GeoNames |
| Hut labels in panoramas | none | GeoNames only, 7,736 worldwide |

- The summit box leaves out Sicily, Calabria, southern Sardinia, Norway and New
  Zealand, which have OpenStreetMap data for everything else.
- Panorama hut labels do not use our hut files, even in Italy. GeoNames has 12
  huts in the contiguous United States and about 80 around the Pyrenees.

### Aerial photos

National photos are used at zoom 8–19 for tiles at least 1.5 km inside the
country's outline; only they can be saved offline.

| Area | Source | Notes |
|---|---|---|
| Switzerland | swisstopo | not Liechtenstein |
| Austria | basemap.at | |
| France | IGN | metropolitan France and Corsica; not overseas |
| Spain | PNOA | with the Balearics and Canaries |
| South Tyrol | Province of Bolzano, 2023 | |
| Rest of Italy | AgEA, by region: 2022, 2023, 2024 | from zoom 12 |

Set in `NATIONAL` in [aerial.js](terra/aerial.js); outlines in
`aerial-coverage.js`, made by [terra-aerial.mjs](tools/terra-aerial.mjs).
AgEA's 2025 service exists but asks for a token.

### Geology

| Country | Tap for the rock | Survey maps | Rock types |
|---|---|---|---|
| Switzerland | 1:25,000 | 1:500,000, then 1:25,000 from zoom 11 | 1:500,000 |
| Italy | 1:100,000, else 1:500,000 | 1:100,000 over 1:500,000 | 1:100,000 from zoom 9 |
| Austria | 1:500,000 | 1:500,000 | 1:500,000 |
| France | Macrostrat | BRGM, to 1:50,000 | Macrostrat |
| Elsewhere | Macrostrat | Macrostrat | Macrostrat |

Macrostrat is mostly 1:1,000,000 in Europe; in some areas, such as Morocco, it
has only small-scale maps (to zoom 8). Rock and age names are recognised in
English, Italian, German and French only. Set in
[geology.js](terra/geology.js) (`SOURCES`) and
[geology-tiles.js](terra/geology-tiles.js) (`MAPS`, `ROCK_MAPS`). The
rock-type layer also has a fixed box in `app.js` (5.9–18.6° E, 35.4–49.05° N)
that a new country would have to widen.

### Avalanches

Europe only: 37 bulletin areas from avalanche.report. "Regions" counts our
outlines that had a bulletin on 24–25 December 2026.

| State | Areas |
|---|---|
| All regions | Andorra; Carinthia, Upper Austria, Salzburg, Tyrol, Vorarlberg; Bavaria; Aragon, Catalonia; Finland; France; Aosta Valley, Piedmont, Lombardy, Livigno, South Tyrol, Trentino, Veneto, Friuli Venezia Giulia; Norway; Poland; Czechia; Slovakia; Romania |
| Some regions | Switzerland 135 of 149, Styria 25 of 28, Lower Austria 6 of 9, MeteoMont (rest of Italy) 39 of 43, Marche 2 of 4, Slovenia 8 of 16, Sweden 4 of 6, Scotland 5 of 6 |
| Not daily | Val d'Aran (none on 24–25 December, present before); other Spanish areas (occasional, and only some of them) |
| Not working | **Ukraine**: bulletins use other region codes than our outlines (`UA-002`, ours `UA-02`). **Iceland**: outlines, but no bulletin on any of nine dates tried |

A region without a bulletin may just be out of season. Sardinia, the French Jura,
the Vosges and the Black Forest are in no bulletin area. "Treeline" in a bulletin
is always taken as 2,000 m (`TREELINE` in [avalanche.js](terra/avalanche.js)):
right for the Alps, far too high for Scandinavia, Scotland and Iceland.
Outlines come from
[terra-avalanche-regions.mjs](tools/terra-avalanche-regions.mjs).

### Weather layers

Forecast packs, shared with Aer (`MODELS` in
[weather-pack.mjs](tools/weather-pack.mjs)):

| Model | Box used (W, S, E, N) | Ahead | Layers |
|---|---|---|---|
| ICON-CH1, 1 km | 1.4, 43, 16, 49.4 | 33 h | rain, ground wind, temperature, clouds, snow |
| ICON-2I, 2 km | 3, 33.7, 22, 48.9 | 3 days | the same, and wind aloft |
| ECMWF, 9 km (aloft and snow 25 km) | −11, 33.1, 37, 70.9 | 7 days | all, with visibility |
| ECMWF ensemble, 25 km | −11, 33.1, 37, 70.9 | 15 days | chance of rain |
| CAMS, 10 km | −11, 33.1, 37, 70.9 | 4 days | Aer only: air quality, dust, pollen |
| Météo-France waves and sea temperature, 9 km | −11, 33.1, 37, 70.9 | 7 days | Aer only: seas, no lakes |

The European box leaves out Iceland, the Azores, Madeira, the Canaries and
Norway above 70.9° N. A fine model is used only when it
fills 90 % of the screen.

| Layer | With a pack | Without a pack |
|---|---|---|
| Rain forecast, chance of rain | Europe | not available |
| Temperature | Europe | not available |
| Wind | any zoom, 7 days | grid 96 km wide, zoom 7 and closer, 4 days |
| Fog and low cloud | any zoom, 7 days | grid 80 km wide, zoom 7 and closer, 3 days |
| Snow forecast | any zoom | one line from a 42 km grid, zoom 8 and closer |
| Thunderstorms, forecast | not from packs | grid 100 km wide, everywhere |
| Snow, satellite | – | worldwide |

- **Rain radar**: Italy from the Civil Protection, the rest of Europe from
  OPERA. OPERA's grid reaches Iceland, Tromsø, Istanbul and Crete, but not the
  Azores, Canaries, Cyprus, Ankara or Svalbard. Being in the grid does not mean
  there is a radar nearby.
- **Lightning index** (DWD ICON-D2): found in the Alps, northern Italy, Paris,
  Berlin, Vienna and Ljubljana; not in Rome, Marseille, Barcelona, London or
  Warsaw. Forecast hail from the weather code is also central Europe only†.
- **Live lightning** (Meteosat): nothing for the Americas, eastern Asia, New
  Zealand or north of 70° N.

### Point forecasts

They work worldwide, from the best model at each place, with two gaps found in
the "best" model:

| Where | Missing |
|---|---|
| Norway, Sweden, Finland, Denmark, Estonia | freezing level; air temperature at 80–180 m |
| Great Britain, Ireland | the same, after about 3 days |

The first affects the freezing level in Terra and Aer and Terra's warning of
precipitation above it; the second makes the refraction of panoramas simpler.
Air quality is returned worldwide, always as the *European* index; outside
Europe it comes from the coarser global model†.

### Elevations

Worldwide, but the detail differs. Deepest elevation tile found (Terra's map
uses up to zoom 14; one zoom level is a factor of two):

| Zoom | Places tested |
|---|---|
| 14 or more | Trentino, Dolomites, Swiss, French, Austrian and Bavarian Alps, Slovenia, Sardinia, Etna, Spain, Pyrenees, Tatra, Great Britain, Norway, Sweden, Colorado, Japan, New Zealand |
| 13 | Rome, Gran Sasso |
| 12 | Croatia, Montenegro, Romania, Greece, Iceland, Nepal, Patagonia, Morocco |

At zoom 12 contours, slopes and panoramas are noticeably smoother.

### Smaller rules

- Hotels named as mountain inns are recognised by Italian, German, French and
  Spanish words only (`mountainInn` in [style.js](terra/style.js)).
- Worldwide search shows place names in English, German or French only: the
  service has no others.
- The "street number first" address order is known for eight countries
  (`NUMBER_FIRST` in [contacts.js](terra/contacts.js)).
- Lake colours use images from mid-June to mid-September: summer in the north,
  **winter in New Zealand** and the rest of the south.
- Lake ice counts the cold from 1 September. In the south that is the end of
  winter, so lakes still frozen then are taken as thawed.

## Aer

| Part | Where |
|---|---|
| Panorama, hours, days | worldwide |
| Map: rain, wind, pressure, temperature, clouds, snow, air, pollen, seas | Europe: the pack box above |
| Chance of rain, days 8 to 15 | Europe |
| Air quality | worldwide (see above) |

Models with a temperature at each place (tested):

| Places | Models |
|---|---|
| Trento, Milan, Bern | all 8 |
| Vienna, Ljubljana | 7: no AROME HD |
| Marseille | 7: no ICON-D2 |
| Paris | 7: no ICON-2I |
| Rome, Cagliari | 5: AROME HD, ICON-2I, ICON-EU, IFS, GFS |
| Palermo | 4: ICON-2I, ICON-EU, IFS, GFS |
| London, Berlin | 5: AROME HD, ICON-D2, ICON-EU, IFS, GFS |
| Edinburgh | 4: ICON-D2, ICON-EU, IFS, GFS |
| Dublin, Madrid, Barcelona | 4: AROME HD, ICON-EU, IFS, GFS |
| Lisbon, Warsaw, Athens, Oslo, Tromsø, Reykjavik, Tenerife, Istanbul, Marrakech | 3: ICON-EU, IFS, GFS |
| Americas, Asia, New Zealand | 2: IFS, GFS |

The list is `PLACE_MODELS` in [weather.js](js/weather.js). It has no regional
model for Scandinavia, Britain, Iberia, North America or Japan. On the map only
ICON-CH1, ICON-2I and ECMWF can be shown.

## Aqua

| Part | Where | Set in |
|---|---|---|
| Depths, contours, shoal checks | 36° W–43° E, 15–85° N, where EMODnet has a survey | `DEPTH_BOUNDS` in [app.js](aqua/app.js) |
| Seamarks, marinas, regulated areas | 457 cells, 32° W–44° E, 30–72° N | [seamarks.mjs](tools/aqua/seamarks.mjs) |
| Rain radar | Europe, as in Terra | |
| Marine forecast | worldwide; none in some sheltered basins | |

- EMODnet's own grid goes west to 70.5° W and south to 11° N, so part of the
  Atlantic and Caribbean could be added by widening the box.
- **The Canaries have depths but no seamarks**: the tool's box starts at 26° N,
  but the four published cells tried there are missing. The app shows a missing
  cell as empty sea, with no warning; the same happens outside Europe.
- Harbour basins have no depths anywhere (see [TODO.md](TODO.md)).
- The chart is in English only.

## Coelum and iMKS

The sky, eclipses, almanac, coordinates and time zones have no regional limits.
What Coelum shares with Terra has the same ones: terrain detail, names in the
landscape, lake colour and ice, point forecasts and refraction. Also:

- **Light pollution**: 65° S–75° N; beyond, it has to be set by hand.
- **Magnetic declination**: worldwide, but valid to 2030.

iMKS has no regional limits.

## Gaps to fix

Found during this check. None has been changed.

1. Summits from OpenStreetMap stop at 40° N and 20° E, so Sicily, Calabria,
   Norway and New Zealand have GeoNames only.
2. Ukraine's avalanche bulletins never match our regions.
3. The Canaries' seamarks are missing, and a missing cell looks like open sea.
4. Panorama hut labels ignore our hut files.
5. `TREELINE` is 2,000 m everywhere.
6. Lake colours and lake ice assume the northern hemisphere.
7. No freezing level in the Nordic countries; another model could fill it.
8. [Terra's guide](terra/README.md) still says the trail cells are "currently
   Italy: 12 MB", and credits air quality to CAMS Europe everywhere.

## Adding a region

From the easiest, with what each step brings:

1. **Trails and huts**: add the Geofabrik region to
   [tools/trails/build.sh](tools/trails/build.sh), rebuild with *all* the
   regions (a deploy replaces everything) and publish. Add its outline to
   [terra-sources.mjs](tools/terra-sources.mjs) and its name to `ROUTE_AREAS`
   in [sources-map.js](terra/sources-map.js).
2. **Passes, hamlets, lakes, localities**: the same region in
   [tools/osm-names/build.sh](tools/osm-names/build.sh), again with all the
   others.
3. **Summits**: run [terrain-names.py](tools/terrain-names.py) on the whole
   planet once; it settles every region
   ([instructions](data/terrain-names/README.md)).
4. **Finer forecasts**: if Open-Meteo has the country's model, add it to
   `MODELS` (map) and `PLACE_MODELS` (places). For the map outside Europe, a
   wider or second box is needed, at the cost of a larger pack.
5. **Aerial photos**: a tile service with an open licence that browsers may
   read (CORS). Add it to `NATIONAL` and its outline to
   [terra-aerial.mjs](tools/terra-aerial.mjs).
6. **Geology**: the country's map in `SOURCES`, `MAPS` and, with a table from
   its legend to our rock classes, `ROCK_MAPS`. It uses the photo outlines, so
   the country needs one there too.
7. **Official grades**: only where an authority publishes them; steps in
   [tools/trails](tools/trails/README.md#official-networks).
8. **Avalanches**: outside EAWS, a new bulletin source and format.
9. **Sea charts**: harvest the seamarks with `--box`; outside EMODnet, depths
   need another source.

Then update the tables here.
