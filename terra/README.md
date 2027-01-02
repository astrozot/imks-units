# Terra

The third standalone application in this repository: a topographic map for
walking and cycling. Serve the repository over HTTPS or localhost and open
`terra/`. Like iMKS and Coelum, this is a buildless static application. Its
service worker, preferences and regional data have separate namespaces.

## Using Terra

The map fills the screen. A status pill at the top says whether you are
online, inside a saved area, or offline outside saved coverage (tap it to open
**Offline**). At the top right is search; below it, from the top: your
location (tap again to follow); north, which shows the map rotation (when the
map is turned, a tap turns it north up; when it is north up, a tap makes the
map turn with the phone's compass, and the button turns green; a third tap, or
turning the map by hand, stops it and turns it north up); **3D** terrain; the
base map, which steps through the map, aerial photos and the geological map
(its icon shows the one on screen, and it is green off the plain map; the
same choice is under **Base map** in Options); and weather, which unfolds a
row of weather layers to its left, level with it (it scrolls sideways on a narrow screen), the rain radar, snow, thunderstorms, wind, temperature, fog and avalanches, one at a time (tap
one to show it, tap it again to hide it; the button is green and shows the
layer's icon while one is on, and its icon breathes while the layer's
forecast or tiles are loading, as Coelum's terrain buttons; the same choice
is under **Weather layer** in Options). A small tab sits on the shown layer's
bar: ⌄ hides the bar for a clear map (the tab stays, with the layer's icon,
to bring it back; choosing a layer shows it again), × turns the layer off.
While your location is shown,
a blue cone shows where the phone points: the top edge of the screen when the
phone is flat, the back camera when it is upright (it turns smoothly between
the two, in portrait or landscape). On an iPhone the first tap shows only your
position; tap again while following to add the direction (the button turns
into a compass, and iOS asks for motion access then), a third time to stop.
iOS forgets that permission whenever it reloads the app, so it asks again only
when you want the direction. The bottom bar opens **Route**,
**Track**, **Places**, **Panorama** and, on the right, **Options** (map style, layers and settings, and the **text size**: normal, or small as it was designed at first); panels slide up from the bottom on a phone and
appear on the left on wide screens. On a phone, drag a panel's header to make
it lower or taller (a tap on the header brings it back to its size; dragged
below its header, it closes); on wide screens, swipe the header down to close.
The route's buttons stay at the bottom of its panel however low it is, and
*Edit* lowers it by itself.

**Tap anything on the map** — a peak, hut, spring, trail, road or empty
ground — for its name, type, mapped details, coordinates and elevation (mapped
elevation for summits, the terrain model elsewhere), plus **Panorama** (from that place)
and **Coordinates** (copies them). **Route here** (the route icon beside the place's type) plans a route from your
position to the place; when a planned route is already on the map the icon
has a small +, **Add to route**, and adds the place as its last point. (An imported
track or a recorded trip cannot be extended: a new route takes its place, and
*Undo* in the notice brings back an unsaved track.)

**Rock.** Online, the panel also says what the ground is made of: rock type
in English, the formation's name and its age (stage names and millions of
years); tap it for the map's own description and its source. It asks the most
detailed geological map there: swisstopo GeoCover (1:25,000) in Switzerland,
ISPRA's Carta Geologica d'Italia (1:100,000, else 1:500,000) in Italy,
GeoSphere Austria (1:500,000) in Austria, Macrostrat elsewhere (in Europe
mostly 1:1,000,000). In Italy ISPRA's newer 1:25,000 survey (CARG, about 220 of
some 650 sheets) gives the name and age where it is published; the 1:100,000
map's description is kept beside it, and its rock type is used if the ages
agree (else the 1:500,000 map's, on the same condition). Formations whose names
say no rock ("Formazione di Monte Brione") are in `FORMATIONS` in `geology.js`,
those of Trentino from the notes to ISPRA's sheets; for the others the row says
that the map gives only a name. Nothing is stored; offline the row is left out (`geology.js`).

Opened, the row shows a picture of a typical example (not of this place), the
rock (how it formed, how to recognise it), the period it dates from, the
formation's Wikipedia article if one has the same name, and then the geological
map's own technical description. *Highlight on the map* shows where that kind of
rock is (see **Geological map**). Two buttons open the geology page
(`geology-page.js`), in five languages, also reached without a place from
Options › *Rocks, geological time, crystals*:
- the rock (`rock-book.js`): its group (intrusive igneous…), texture, typical
  chemical composition (silica and the other oxides, averages after Le Maitre
  1976), and its minerals with formula, hardness and crystal, linked to
- the list of all rocks, by kind, each with its picture, for looking around;
- the crystals (`SCHEMES`, `CELLS`): one drawing for each of the 14 Bravais
  lattices, and one for the larger triclinic cell usual for feldspar and clay
  (`crystals/`, from Wikipedia, CC BY-SA 3.0, with edges a, b, c and angles
  marked) and the sizes of the cell of each mineral that has it;
- the geological time scale (`time-scale.js`): eons, eras, periods, epochs and
  ages, dates and colours from the data file of the International
  Chronostratigraphic Chart (version 2026-06). Bars to scale, each enlarging
  the part chosen in the one above, with a triangle at the rock's age; a chosen
  part too narrow for its name has it written in full below; then a table. Each unit has its own text (`time-texts.js`) and a Wikipedia link.

Each unit but the eons also shows the Earth in its middle (`paleo.js`,
`paleo/`, `paleo-maps.js`, made by `tools/terra-paleomaps.py`): 100 maps with the
names of continents, supercontinents and seas, and a red mark where the place
was. To 540 million years ago they are Scotese & Wright's PALEOMAP elevations and
plate model; before, back to 1,800, Cao et al. 2024, continental crust only (both
CC BY 4.0; credited in *Credits & details* and over the whole screen). `plates.bin` holds the plate under each quarter degree of today's
Earth, the age of its crust and each plate's rotation at each time, so the
position is computed on the phone; it is not marked where the crust is younger or
its position unknown (most of the Alps before 540 million years ago). The maps
are not kept offline.

A tap on a map (a sign in its corner tells) opens it over the whole screen (`paleo-view.js`): zoom (pinch,
wheel, double tap, buttons) and pan, and play all maps from 1,700 million years
ago to today, or move through them with a slider, with the time, era, period and
epoch above. The Earth is flat (Mollweide's projection: all of
it, with true areas) or, with a button, a globe to turn (orthographic, drawn by
WebGL from the same maps: `paleo-globe.js`; its geometry, `js/orthographic.js`, is
that of Coelum's eclipse maps); it follows the place, or else the
continents, just enough to keep them in view, until turned by hand; another button adds a grid every 30°, with the
latitudes. Both choices are remembered. Names and the place's mark move with their continents. The steps
are maps, not equal times: 5 to 15 million years back to 535, wider before. Maps three
times larger (`paleo/large/`, 5 MB in all) are loaded only when zoomed in or on
a large screen.

ISPRA's legends arrive with their accented letters already lost ("pi�"):
`geology-letters.js` puts them back; the few it cannot tell are shown as "?".

The texts (also `rock-guide.js`), minerals and averages are drafts **to be
checked by a geologist**; the pictures (`rocks/`, listed in `rock-pictures.js`)
are from Wikimedia Commons, with author and licence shown. They and the crystals'
drawings are kept with the app, so the geology page has them offline.

**Nature here.** Opened, this section of the panel shows plants and animals
often seen around, six of each and up to twelve with *Show more*, from
iNaturalist observations confirmed by its community. They are chosen by
- altitude: within 200 m of the place's height. The observations carry none, so
  Terra takes it from its own terrain model at their coordinates; species whose
  exact places are hidden, being at risk, are therefore left out;
- season: last month to next;
- how many different people reported them, among the newest 600 at most;
  animals are mixed, so that birds do not fill the list.

Where that gives fewer than four species within 5 km, the search widens to
20 km, then to the whole year, then to 400 m up and down; the heading says
which. The order shows what people notice and photograph, not how common a
species is. Tap one for a larger photo, Wikipedia's summary, the heights where
it is mostly seen, class, order and family, IUCN status, months in flower and
months seen. Only photos with an open licence are used, with their author. The
protected area around the point comes from OpenStreetMap through Overpass.
Nothing is asked until the section is opened (or a route is saved for offline
use, see there); iNaturalist gets the position
rounded to 0.01° (about 1 km; whole degrees for a species' months) and never
the height, Overpass gets 0.001° (about 100 m), to tell which side of a park's
border it is on. Answers stay on the device (asked again after two weeks), so
places seen before also show offline, without the photos (`nature.js`); saved
routes have them with photos.

**Weather.** The panel also gives the forecast for the place, at its
elevation: a line for now (weather, temperature and how it feels, wind,
freezing level, UV index, air quality), the air in detail (European air quality
index, the pollutant that sets it, PM2.5, PM10, NO₂, O₃ and SO₂ in µg/m³);
tap it for the days (lowest and highest temperature, precipitation, strong
gusts, UV when high). Tap a day for its hours (weather, temperature,
precipitation in mm with its chance, wind and gusts in km/h, UV index, air
quality index; scroll sideways). UV is the forecast's index raised 8 % per km
above the model's ground; air quality is CAMS Europe's (5 days) for the air
near the ground of its ~10 km cells; today opens on its own and
shows the next 24 hours, and opening a day closes the one open before. Forecasts come from
Open-Meteo, at the place's elevation: temperature, precipitation, clouds, wind,
gusts and freezing level are the medians of the models that cover the place (up
to 8 in the Alps, 2 outside Europe; `loadMedianForecast`), and a day's
precipitation is the median of the models' totals. In and around the Alps the
temperature is then corrected for the terrain, for the whole week
(`../js/terraintemperature.js`, [how good it is](../ACCURACY.md)); the note under
the days says so. The rest (humidity, UV, chance
of rain…), and everything where the models do not load, is of its best available
model for the place. Routes and saved areas use the best model alone. Forecasts are kept on the device for 40 places and refreshed after an hour;
offline, the last one is shown with its age. The module (`../js/weather.js`)
is shared with Coelum.

**Search** (magnifier, or `/` on a keyboard) finds summits, passes, huts,
towns, lakes and rivers within 150 km of the map centre, ignoring accents and
matching word beginnings, nearest first. Names come from the same catalogue as
panorama labels (GeoNames, completed with OpenStreetMap's passes, hamlets,
villages, lakes, localities, farms, quarters and alpine pastures in the Alps, Italy, Switzerland, Austria, Norway and New
Zealand; elsewhere passes are GeoNames'), Terra's hut files (every mapped
hut and bivouac in the countries they cover, with saved areas' own offline)
and the names in the map tiles already loaded; hotels and restaurants come only
from those tiles, and are listed after the rest. Inside an area saved with panoramas the catalogue is read
offline from the area's package (as it was when saved); elsewhere offline, only loaded map names are
searched. The first search in an area downloads its names: huts, passes and lakes
(about 1 MB) can be found first, while the larger lists of towns and summits
are still loading. Localities, farms and quarters are listed after towns and
summits of the same name nearby. Choosing a result centres the map and opens
its details.

The search also takes coordinates (`46.028394 11.101640`, or in degrees, minutes
and seconds) and **Plus Codes**, the [open codes](https://github.com/google/open-location-code)
Google Maps shows for a position. A full code (`8FQFF57R+MQ`) works offline. A
short one needs its town, as Google Maps writes it (`F57R+MQ Milan, Italy`): the
town is looked up with Photon, with either setting of the globe below, or, when
that gives nothing, among the names around the map centre. If several towns have
that name, each gives a result that names its town. The result is the centre of
the code's cell, about 14 m across for the usual codes. Terra itself always
gives positions as coordinates.

Opened, the search lists the last eight places chosen (**Recent searches**, kept
in this browser only). The cross beside a place forgets that one, **Clear** all of
them. The panorama lists those visible from it.

The globe in the map's search bar switches to **worldwide** search (online;
remembered). Up to three matching saved places and names on the loaded map
stay on top, followed by [Photon](https://photon.komoot.io/) results (komoot's OpenStreetMap geocoder),
favouring places near the map centre; each shows its region and country.
Queries start after 3 letters and a short typing pause, and repeat queries are
answered from memory, to stay within Photon's fair-use terms. Hotels and
restaurants come after the places that carry the searched name. Lakes, towns and
regions are framed by their extent. The panorama's search is another: it finds
only what is visible from there (see below).

**Saved places.** In a place's panel, **Favourite** saves a place you like
(typically a mapped one: its name is kept) and **Add marker** saves your own
point (tap empty ground, or the centre readout to use the cross). Either way
you choose a type (place, summit, hut, water, viewpoint, campsite, parking,
food & drink, photo spot, danger) and can add a comment; the type is guessed
for mapped huts, springs, summits and so on. Saved places are drawn as pins in
their type's colour, favourites with a small heart; tapping one shows its
comment with **Edit** and **Remove** (tap twice). **Places** in the bottom bar
lists them nearest the map centre first, filtered by favourites/markers and by
type; swipe a place left to uncover **Remove** (a long swipe removes it at
once, with **Undo** in the notice). Places come first in name search. The switches *Favourites on the map* and *Markers on the map*
hide either kind there; a hidden one is still in the list and the search, and has a pin while its panel is open. The camera beside the filters shows your photos (see [Photos](#photos)). Places are kept in this browser's
storage only: **Export GPX** writes them as GPX waypoints (type in `<type>`,
comment in `<desc>`, favourites in a Terra extension) and **Import** reads
waypoints from GPX, KML or KMZ files (e.g. Google My Maps), skipping places
already saved.

Some iOS versions give a home-screen Terra a viewport that stops above the
home indicator; iOS paints the strip below with the page background and
nothing can be drawn there. Terra detects this and turns the bottom bar into
a full-width bar of the same colour, so the two read as one.

The page itself cannot be pinch- or double-tap-zoomed (only the map and the
panorama zoom), and text fields use 16 px text so iOS does not zoom on focus.

## Route planning

Open **Route** and tap the map to add points in order (up to 60). Terra
routes each leg between consecutive points for **Hike**, **Bike** or **Car**
and shows the total distance, ascent and descent, an estimated duration and
the elevation profile. Drag a point to move it; tap it twice to remove it.
**Undo** removes the last point, **Reverse** turns the route round, **Loop**
adds a last leg back to the first point, the frame icon beside *Save* fits the
route on the screen and **Export** saves it as GPX (shared on phones, downloaded elsewhere).
**Clear** (tap twice) removes everything. Drag along the profile to see each
place on the map with its distance, elevation and gradient. The route stays on
the map when the panel is closed (taps then inspect the map again) and is
remembered for the next visit. The bar at the bottom shows only the buttons that
apply (six at most, so their names fit on a phone). While legs are being routed the figures dim
and the note under them counts the legs, with a spinner.

*Edit* changes a planned route the way it corrects a rebuilt trip (below):

- Drag the route line anywhere: a point is added on that leg and moved where
  you drop it. Drag a numbered point to move it.
- Tap a leg for *Add a point here* or *Join with a straight line* (where the
  map is wrong or has no path; *Follow the trails again* undoes it). The menu
  says when a leg was routed on the device or could not be routed.
  Straight legs are drawn as orange dashes, also outside *Edit*, and are kept
  with the route (a point is `[lon, lat, 1]` when the leg from it to the next
  is straight); a point added on a straight leg keeps both halves straight.
- Tap a point to remove it (a route keeps at least two). A tap on the map
  away from the route adds a point at the end.
- *Undo* and *Redo* step through the edits (moving points, Loop and Reverse
  included); *Redo* takes *Export*'s place while editing. Changing the travel
  mode routes the route again and stays in *Edit*.

**Import** (while the sheet is empty: *Clear* what is shown first) shows a recorded or planned track from GPX (tracks and routes), KML
(LineStrings and `gx:Track`s) or KMZ files in place of the planned route, with
the same figures, profile and points along the way. Several files can be
picked at once: their parts are put in time order (file order without times),
parts that continue each other are joined, and the others stay separate parts
with a dashed line between them (for example the days of a tour). Elevations
come from the terrain model like a planned route's, the file's own where the
terrain is not available; the duration is estimated for the chosen mode, and
the recorded time (with breaks) is shown when the file has timestamps. Long
tracks are simplified to at most 5000 points. **Reverse** and **Export**
work on the track (exports keep the parts, the file's elevations and times);
map taps do not add points until **Clear** removes it. The file picker
accepts any file, because iOS greys out `.gpx` files it does not recognise.
Apple Health has no GPX export per workout: *Export All Health Data* writes
one GPX file per workout route under `apple_health_export/workout-routes/`.

### Names, saved routes, and everything on the map

The field at the top of the route sheet names what is shown: a planned route,
an imported track (named after its file at first) or a recorded trip (unnamed
trips are called by their day and times). Under it, a track with times shows
its day, clock times and total duration, with the time without pauses when
there were any. The name goes into exported GPX files and their file names.

**Save** keeps a planned route or an imported track on this device
(IndexedDB `terra-routes`, route-store.js): a planned route as its points and
loop (routed again when opened), a track as its own line, both with their
figures and a simplified line for the map. Unnamed routes are saved as e.g.
“Hiking route, 12.3 km”, in the language in use. Once saved, a new name is kept
at once; other changes make the button *Save* again, and saving replaces the
saved route (*Keep both* in the notice keeps the old one too). *Saved routes* (under the profile) lists
them, newest first: tap one to open it (*Undo* brings back an unsaved route it
replaced), *Remove* takes two taps. Recorded trips need no saving: Track keeps
them, and their names (`terra:trip-names`, by trip id; a joined trip keeps the
earlier one's name, else the later one's).

*Show saved routes on the map* (in Saved routes) and *Show all trips on the
map* (in Track) draw them all as thin lines, routes blue and trips purple,
with their names along them from zoom 11 (my-map.js). A trip is drawn along
the trails where its track was built (shown, or when recording stopped),
otherwise in straight lines between its points. With the sheets closed, a tap
on these lines lists the routes and trips that pass there, the first
highlighted (others light up as you point at them); tap one to open it.

### Following a route

*Follow this route* (in the route sheet, for hiking and biking) guides you
along the route shown: a planned one, a saved one, an imported track or a
recorded trip. A card under the top bar shows the next turn with its distance,
the climb and descent to it and the time it takes, and, below, the same for the
rest of the route with the time of arrival. Climb and time come from the
planner (your walking pace in Options, without breaks); what is left and the
arrival also follow how you are really doing, breaks included, more so the
longer you have been going. The next turn is also marked on the map.

Terra also looks ahead once a minute, and warns you on the card, with a notice
and by voice:

- when you would arrive after sunset (at least 5 minutes), and, if you joined
  the route at its start, by when to turn around to be back there before it.
  Sunset is that of a flat horizon: behind mountains it gets dark earlier.
  Going back is taken to last as long as coming;
- when the forecast has thunderstorms, rain, snow, freezing rain or strong gusts
  where you will be at that time. The forecast is refreshed every hour with a
  connection; without one the last is used, and its age told from 3 hours on.

Each is said once, and again only if it gets clearly worse (30 minutes later
after sunset, weather 45 minutes sooner or stronger). They need Terra open.

Terra says each turn twice, in the language of the interface if the device has
a voice for it, after a tone: ahead of it (80 m on foot; 20 seconds, between 80
and 200 m, by bike) and at the turn itself (within 15 m). When the phone was
off or the position came late it is said at once, and only once if that is
within 40 m. Nothing can be said while the phone is locked. A locked phone also
silences the page: sound comes back when you return or with your next tap.

On a planned route or an imported track it also warns you, by voice, tones and
a notice, 150 m before a stretch marked as avalanche terrain (orange or red on
the route), or on entering it, and the card shows it while you are in it: the
same check as in the route sheet, for the time you are really there. Once for
each stretch, again where it gets worse. No warning means only that nothing
was flagged or that no bulletin could be read, not that a slope is safe.

Terra also warns you when you leave the route (beyond about 35 m, 45 m for an
imported track, plus the uncertainty of the position, and only after several
positions over ten seconds or more), then shows how far the route is and in
which direction; again if you go 50 m farther; and when you are going back
along it. The speaker button turns voice and tones off. Android phones also
vibrate; iPhones do not let web apps do that.

- **Terra must stay open with the screen on**: web apps get no position in the
  background. Terra keeps the screen on while you follow a route, which uses
  more battery; if you lock the phone, following goes on when you come back.
- *Record the track too*, under *Follow this route*, starts the track recorder
  (or resumes a paused one) whenever you start following; Terra remembers the
  choice. The recording goes on when you arrive or stop following, and a notice
  reminds you: stop it under *Track*.
- To spare the battery the position is taken **every 30 seconds**, and the GPS
  rests in between (location.js). Within about 150 m of a turn or of the end
  (400 m or more by bike), and when you seem to have left the route, it is
  taken continuously. It is also continuous while something else needs it, such
  as *Where am I* or the panorama. Coming back to Terra takes one at once.
  The GPS rests only once it has found where you are *now*: a phone may first
  answer with the position it remembers, which is held back (after 5 s with
  nothing newer it is shown, faded and as uncertain, and never recorded).
  When nothing better than ±50 m comes it goes on for up to 40 s, and a GPS
  silent for a minute is started again.
- If Terra is closed or reloaded on the way, it takes the same route up again
  within 12 hours (sound needs a tap first).
- Turns are found in the map (where the route meets other ways), so they work
  offline inside a saved area. Where the map is not on the device a notice says
  that the turns are not known; the line and the warnings still work. Paths
  missing from the map give no turn, and stretches drawn as straight lines have
  none.
- **The way back**: off the route, Terra looks in the map for a path from where
  you are to the route and draws it in blue-green. The card shows its distance,
  climb and time, and its next turn, which is also said. Your route does not
  change. The path may meet it further on, but not where that would leave out
  much of it (a summit, most of a loop). It works offline where the map is on
  the device. If you go another way, a new path is looked for, at most every
  30 seconds. With no trail within 100 m of you, or none in the map that leads
  to the route, a notice says so and the arrow points straight at the route. A
  path is as good as the map: it may be faint, steep or closed.
- There is nothing of the kind for cars.

The code: follow.js (position along the route, warnings), follow-turns.js
(junctions, computed in route-worker.js), follow-back.js (the way back, also there), follow-ahead.js
(pace, sunset, weather, how often the position is taken) and follow-ui.js (card, voice, map).

### Saving a route for offline use

*Save for offline use* (under *Follow this route*) keeps on the device what
the route needs without a connection:

- the map and elevations within about 1.5 km of it, and an overview of the area
  around (some 20 MB for a 20 km route), with signed routes and huts;
- the route's line as it was routed. A planned route is worked out again
  whenever Terra starts; a saved one comes back as it was, instead of being
  routed approximately on the device. While online too, for 30 days: then it
  is asked of BRouter again;
- the forecast at places along it, renewed when Terra is open online and it is
  older than 3 hours, like that of saved areas;
- the plants and animals of *Nature here* around up to eight places along it,
  with their small photos (`nature-saved.js`).

**Plants and animals.** The places are chosen so that every point of the route
has one within 5 km and 300 m of height; a long route, or one with much climbing,
has some farther. Offline, or when iNaturalist takes more than six seconds,
*Nature here* shows the saved place most like the one asked about, within 10 km
and 300 m of height, and says how far it is; elsewhere it shows nothing. Longer
descriptions of species are not saved. They are chosen for the month: opening
the route online in another month (or language) asks for them again, and so does
one saved without them. Routes no longer opened ask for nothing. Requests are at
most one a second, so this can add a minute to saving; Cancel then leaves only
these out. iNaturalist gets each place's position rounded to 0.01° (about
1 km), never its height. A route that is ready because it lies inside a saved
area has none until *Save its plants and animals too*, which saves it as a route
of its own; the area's files are reused, not downloaded again.

The avalanche bulletin is kept whenever the route is shown online (yesterday's
to tomorrow's, as published by then; older ones are deleted): open the route the evening before to
have the newest one.

The button then reads *Ready offline*, with the age of the forecast. It looks
at the map really on the device, so a route inside a saved area is ready
without saving it, and a route changed beyond what is saved offers *Save the
rest*. Starting to follow a route that is not all saved brings a reminder. Tap
the button while it saves to cancel; keep Terra open until it ends.

Saved routes are listed with the saved areas in **Offline**, marked *Along a
route*: shown, checked, updated and removed there. Files are shared with other
areas, and the same limits per download apply (a very long route may have to be
split). They have no offline panoramas; save an area for those. Beside the
route the detailed map is empty offline, and Terra says that place is not saved.

The code: offline-route.js (what a strip covers), stripPlan in download.js, and
the button in app.js.

### Sharing a place or a route

The small share symbol (Apple's on its devices, the three dots elsewhere), beside *Route* in the route sheet and among the small
links of a place, makes a link that opens the same thing in Terra. On phones it
goes to the share sheet, elsewhere it is copied. The link carries everything
itself, after the `#`, which browsers do not send to the server: nothing is
stored anywhere, and only who has the link can read it.

- A **place**: its position, name (yours, for a saved place), type and mapped
  height. Your comment is not in it. For your own position, use *Where am I*
  (below); for the middle of the map, tap the coordinates in the top bar.
- A **planned route**: its points, straight legs, loop, mode and name. It is
  routed again where it is opened, so it can differ a little if the map has
  changed, if the other device is offline, or if you noted places to avoid.
- An **imported track** or a **recorded trip**: the line itself, without times
  or elevations, simplified to at most about 400 points (a notice says how
  closely when it is more than 10 m off). *Export* sends the whole GPX.

Opening a route link replaces the route shown; *Undo* in the notice brings
back one you had not saved. Any route being followed stops.

On iPhones a link opens in the browser, not in Terra on the home screen, which
keeps its own saved areas and routes: to open it there, copy the link and paste
it in Terra's **search**. This works everywhere, also with the message around
the link. The code: share.js.

### Friends: sharing your position

**Options › Friends: share your position**, or *Let friends follow your
position* in *Where am I*, lets friends see each other on the map in Terra.
There are no accounts.

- **One friend**: tap *Add a friend* and *Create the invitation*. Terra shows a
  QR code to scan when you are together, and a code of eight letters and digits
  to send with its link, or read out. When
  your friend accepts, you see each other. The invitation works once, within a
  day.
- **A group**: *New group*, a name, and one invitation for everybody, good for a
  day. Your phone sends its position once for the whole group. Whoever made the
  group can also remove people (*Invite or remove*); invitations already sent
  then stop working.
- **To accept**, tap *Scan a code* and point the camera at the QR code, open the
  link, or tap *Enter a code* and type or paste it. The camera's pictures stay on
  the phone. Accepting needs a connection, however the code came. On
  iPhones a link, or a QR code read by the phone's own Camera app, opens in the
  browser, not in Terra on the home screen: the page then shows the code to type
  there.
- **Sharing is each one's choice**, asked when inviting or accepting: for 3, 6,
  12, 24 or 48 hours, until you stop, or not at all, to only see the others.
  Friends stay in the panel afterwards: a switch shares again. Nothing is sent
  while nobody else is there. While you share, *Sharing your position* stays on
  the map.
- **On the map**, friends show with their initial and name; the panel gives the
  age of the position and your distance, and a tap opens the place. The marker
  fades after 15 minutes without news. The **eye** hides a friend or a whole
  group from your map only; *Show everybody on the map* brings all back.
  Somebody in two of your groups is drawn once.
- **Only while Terra is open**, with the screen on and a connection: a web app
  cannot send positions otherwise. Friends then see the last one, with its age.
  It is no emergency service: use *Where am I* for that.
- A position is sent after 25 m, at most every 30 seconds, and every two minutes
  when still. Friends' positions come with the same request, or at a similar
  pace.
- Switching off, *Remove* or *Leave* deletes your position at the relay. Without
  a connection, that waits for the next one with Terra open.

Links sent by earlier versions, for one direction only, work until they end.

Positions pass through a small relay
([`workers/terra-share`](../workers/terra-share/README.md)). They, and the names,
are encrypted on the phone; the relay keeps each member's last position alone,
unreadable, until the chosen time or for 7 days without news. It can still tell
how many are in a group and when they are active, and from which internet
address. The invitation's code opens the key: whoever has it within its day can
come in, so send it only to friends. A friend's name is not sent to the place
search; opening their place asks for the forecast there, as for any other place.

The code: groups.js (pure), friends.js (encryption, when to send, earlier links),
qr.js (drawing and reading QR codes) and friends-ui.js; the relay's address is `SHARE_RELAY` in config.js.

### Where am I

A panel with your position, to read out, copy or send, also in an emergency.
It opens by tapping your **dot on the map**, by tapping the **top bar** when the
cross is on the dot (after the location button), or from **Options › Where am I ·
Emergency**, which also works with the location off. With the route sheet open, a
tap on the dot still adds a route point.

- **Coordinates** in decimal degrees and in degrees, minutes and seconds, with
  their accuracy and age. Without a fix it shows the last known position, which
  stays on this device (*terra:last-position*), and says so.
- **Copy** the coordinates, or **Share** the message below with any app.
- **Send by SMS** opens the phone's SMS app with the message written, for the
  contacts ticked under *SMS to* (kept on this device, *terra:sms-contacts*);
  with none, the SMS app asks. Fill in the same list beforehand in **Options ›
  Emergency contacts**. You send it: a web page cannot. The text fits
  in one SMS, and has the time, coordinates, accuracy, terrain height and a map link.
- **Call 112** opens the phone's dialler. The SMS does not reach the rescuers.
- Height, the nearest named place among the map tiles loaded, signed routes
  there (from zoom 13), and the next sunset or sunrise on a flat horizon:
  behind mountains it gets dark earlier.

The code: here.js (pure) and here-ui.js.

### Track recorder

**Track** (in the dock) records trips. *Start recording* begins a trip; while
it runs and Terra is open, Terra follows your position and keeps a fix every
two minutes when you move (every quarter of an hour when you do not), plus one
whenever you tap *Add a point now* (also the pin beside the recording chip) or
come back to Terra; the location button only shows where you are
(once you are beyond the GPS noise, 25 m or the fix's accuracy, or a minute has
passed; otherwise a notice says why no point was added). A point that is due
waits for the position to settle: the best fix of the next 15 s is kept, at
once if it is within ±10 m, and never one worse than ±50 m (those are Wi-Fi
or cell positions, not GPS; Terra keeps waiting until one is). Under trees,
in valleys or between buildings GPS is often ±15–50 m: such points are kept
with their accuracy and used loosely when the track is rebuilt. A point is
also replaced by the next good fix when that shows it was off: reaching it and
coming back would have been faster than walking. While you follow a route the position is taken every
half minute anyway, so a point is kept about that often when you move; one on
the straight line between its neighbours, no more than two minutes apart, is
dropped (not one you asked for). Nothing runs in the
background: web apps cannot, so a locked phone records nothing and the track
is rebuilt along the trails between the points.

*Pause* and *Stop* end the track where you are, at the time of the tap. If the
position is not precise at that moment, Terra asks you to keep it open until it
is (within ±20 m at once, otherwise the best fix after a short settling; three
minutes at most, also across a reload), then adds that point with the time of
the tap. *Finish without it* ends the track at its last point. If you had
already been there for a while, the notice offers the time you arrived. The
clock button beside a trip (*Correct times* for the current one) lists its
pauses, resumptions and end, each with a time to set: an earlier end drops the
points after it and puts the end where the track was then. *Undo* is in the
notice; edits of the track are kept.

*Pause* / *Resume* keep the
same trip but leave the time in between out of the track; *Stop* ends it (stop
and start again to split), and the merge icon (*Join*) in the trip list puts a trip together
with the one before. *Edit track*, and the pencil beside each trip, open it ready
to be corrected (points moved, removed or added). A chip under the top bar shows the state while a trip is
recorded or paused, and *Show the track while recording* draws the trip live
(a red line with a thin dark core; along a planned route the core is drawn
over the orange line, so the stretch already walked shows there too). The log stays in this browser (entries
`[time, lon, lat, accuracy, trip id, gap]`; old entries
without a trip are grouped by day, split after four hours). The trip being recorded is in
localStorage (`terra:log`), where each point is written at once; when it stops it moves to
IndexedDB (`terra-log`, one record per trip), which has room for any number of trips, and
leaves localStorage only once read back equal (trip-log.js). If a point cannot be stored,
a notice and the chip say so: Terra must then stay open until the trip is exported. The export icon beside a trip writes
its recorded points as GPX; *Export* in the route sheet writes its track along
the trails.

Tapping a trip rebuilds the likely track in the route sheet (log-trace.js):
every pair of fixes is routed along the trails and streets like a planned leg
(two at a time, cached, so the live track only routes its newest pair). Legs
are joined at the trail points nearest the fixes, not at the fixes (which are
a few metres off, e.g. inside a building), unless a fix is far from any trail;
fixes closer than the noise count as staying put. The router's lines are
never cut across: a fix that does not fit is left out and the trip routed
again without it. A fix is suspect when it is uncertain (worse than ±20 m),
when its leg ends far from it, or when the legs into and out of it make an
out-and-back (a spur up to 300 m); for each suspect the leg that skips it is
routed, and the fix is left out when going through it is longer than
skipping it by more than twice its accuracy (at least 20 m) and the route
that skips it still passes near it. Up to three rounds, never two
neighbours in the same round; points placed by hand always count. In *Edit*
a left-out fix shows as a grey handle, and dragging it where you were makes
it count. Out-and-backs a router makes in the middle of a leg (into a side
lane and straight back, up to 100 m, over the same ground) are taken out;
hairpins stay. A routed leg longer
than you could have walked in the time, or a detour over 2.5 × the straight
distance + 150 m, is drawn straight, and pairs faster than walking (12 km/h;
45 km/h for Bike) count as rides and are left out. Hundreds of fixes are
expected: they are drawn as faint dots (from zoom 13), only the start and end
are markers, and a point in *Points along the route* (with its clock time) is
added every ten minutes.

A trip is traced on foot (Hike), whatever mode the planner was left in:
picking *Bike* or *Car* while it is shown traces it again for that mode (its
edits kept), and it opens in that mode next time. The note says which: the
likely walk, ride or drive.

The rebuilt track is kept (trip-tracks.js, IndexedDB `terra-trips`), so a
trip opens at once the next time. *Stop* starts building it in the background,
and *Show* waits for that build. A kept track belongs to the exact fixes it was
built from, to its mode and to the rules it was traced by (a track from
older rules is traced again from its kept legs, without routing, edits
kept) (a key of their times, places and pauses): joining, splitting or a
new fix rebuilds it. An edit made while the trip is still recorded (a detour
the fixes missed, added from *Statistics* → *Edit*) goes on as the trip
grows: the edited points, then the fixes taken since (also when the last
fix was since replaced by a more accurate one), on the live line too and
into the track *Stop* builds. A build where some leg could not be routed at all (no
connection, no map tiles) is not kept, so the next showing tries again. The
tracks of removed or joined trips are dropped when Terra starts. Rebuilding
routes the legs only; the elevation profile is worked out once, for the joined
track.

The way between two points is first looked for on the map itself
(trail-match.js, with the map's own tiles, so also offline, in a saved area or where the map was recently viewed),
without asking BRouter. A point may lie anywhere within twice its accuracy (at
least 20 m); for all points in a row together, Terra chooses the places on the
trails that are near them and joined by ways about as long as the points are
apart. So the points before and after decide between a road and the trail beside
it, and a side path at a junction is not run into. A way longer than 500 m (up
to 2 km) is taken only when no clearly different one of a reasonable length
exists. Where there is no trail near a point, no map, several ways over a long
gap, or no way that fits the time, the pair is routed as before. A trail
missing from the map can still mislead it: *Edit* corrects that.

*Edit*, for a rebuilt trip, corrects the track where the
rebuild went wrong. What is edited is the list of waypoints (the recorded
fixes), never the computed line: after every edit the trip is traced again
from its waypoints, and only the stretches that changed are routed (the legs
are kept with the trip, so starting to edit routes nothing). Every waypoint
shows as a handle, white for a recorded one, orange for one placed by hand.

- Drag the line anywhere: a waypoint is added on that stretch and moved where
  you drop it (its time falls in between, by the distance along the stretch).
- Drag a waypoint to move it (it keeps its time).
- Tap a stretch (from one waypoint to the next) to *Join with a straight line*
  instead of routing it, where the map is wrong (a trail marked closed, a
  missing path), or to *Follow the trails again*; or *Add a point here*, to
  split it in two. The menu says why a stretch is drawn straight.
- Lines: solid along the trails; orange dashes straight by your choice; grey
  dashes straight because the route found is a long detour or longer than
  you had time to walk (outside editing these are drawn plain, as part of the
  track); red where no route was found.
- Tap a waypoint to remove it (not the start or the end).

A waypoint placed by hand within 20 m of a trail joins the trail there
(dropping it beside a trail means "along here"); one farther off is reached,
and the out-and-back to it is not cut as GPS noise. Next to a straight
stretch it is reached exactly. It is never merged with its neighbours as
staying put, and the time next to it (only interpolated) is not checked
against the walking speed. A straight stretch is never routed and never
counts as a ride. *Undo* and *Redo* step through the edits; *Start again from the recorded points* restores the fixes. Each edit is
saved with the trip at once (trip-tracks.js: the waypoints, the line and the
routed legs).

After an edit only a window of the trip is traced again: the waypoints that
changed and a few on each side (`editWindow`, `joinWindow` in log-trace.js),
joined to the rest of the last track. The device's own router answers first, so
the new line appears at once; BRouter then checks those legs and the line is
corrected if it differs. Meanwhile a chip says that the track is being
recomputed and the stretch concerned pulses. Closing the sheet does not lose
the edit. While editing, the line is drawn a little to the right of the
direction of travel, with arrows, so the way out and the way back along the
same trail are two lines, each with its own handles and clock times.

 If the trip changes afterwards (joined or split), its track is
rebuilt from the recorded points and Terra says so. Changing the travel mode
(which traces the waypoints again for it), closing the sheet or reversing the
track ends editing (a reversed track has
lost its times, so it can no longer be edited).

For any track with times (a rebuilt log or a recorded GPX), Terra cuts the
track into stretches of at least five minutes between timed points: slower
than 0.5 km/h with little climbing is a break, faster than walking is a ride.
It shows the time on the move, the breaks, the speed, the climbing and
descending rates (stretches mostly up or down, at least ten minutes of each)
and, for hikes, your pace: the weighted median of the model's time over the
time you took, with a button to set **My walking pace** to the nearest value.
With a sparse log, breaks between two fixes count as walking, so the pace comes
out slow unless you log a position when you stop.

### Learning your pace

**Options › Route times › Learn my pace from my trips** (off at first) sets the
pace from your recorded hikes, apart for walking **without snow** and **on snow**.

- Each hike gives its pace on each ground, for the walking-time model chosen.
  Yours is the median over the 30 newest, each weighted by the length of the walk
  (the model's time for it, at most 6 h), not by the hours it took: a day with
  slower friends then counts no more than others. At least an hour of walking is
  needed on a ground; until then its slider applies.
- The **snow** is estimated for the day of the hike: the snow line from the snow
  depths of 49 places around it (Open-Meteo's kept forecasts since 2022, its coarser
  reanalysis before). Only those places, on a fixed 7 km grid, and the day are sent.
  Stretches near the line count for neither.
- In a trip's panel, turn off **Count in my pace** to leave it out, or set **Snow
  on the ground** to *All on snow* or *No snow* where the estimate is wrong.
- Trips count once their track has been built (at *Stop*, or when opened), traced
  on foot. Ski descents faster than 12 km/h count as rides; slower ones as walking on
  snow, so leave ski tours out if they distort it.

Planned hikes use both paces: the part above the forecast snow line at the time
you walk takes the one on snow, and the note under the route says so. Without a
forecast (more than a week ahead, or offline without a saved one) the pace without
snow applies throughout. With learning off, the two sliders do the same; *On snow*
follows *My pace* until moved. The code: walk-pace.js (pure) and pace-ui.js.

Where routes come from:

- **Online**: [BRouter](https://brouter.de/) (the public server at
  brouter.de, profiles `hiking-mountain`, `trekking` and `car-fast`), from
  OpenStreetMap with its full tags, access rules and turn restrictions. Only
  the leg's two coordinates and the profile are sent.
- **Offline**: on the device, from the same vector
  tiles as the map, those of saved areas and the recently viewed ones (the OpenMapTiles `transportation` layer at zoom 14), in a
  worker (`route-worker.js`, `route-graph.js`). Tiles are clipped at their
  edges and joined across them; ways ending a few metres from another way
  are connected; points snap to the nearest way (within 300 m) that belongs
  to a well-connected piece of the network. Walking avoids main roads and
  prefers trails; cycling prefers cycleways and quiet roads and pushes on
  footways and steps; driving uses road-class speeds and one-way streets.
  Private ways (`access=no`) are strongly avoided, not excluded. There are no
  turn restrictions or detailed access rules, so these routes are
  approximate (the tiles do not say where a footway meets a road, so a
  crossing can be missed and the route go round). The device router also
  answers online when BRouter cannot be reached; when BRouter's public server
  turns a request away as busy ("thread-priority-watchdog"), it is asked
  twice more first. Legs routed on the device are asked of BRouter again the
  next time a trip is shown or edited online, and a stretch's menu in *Edit*
  says when it was routed on the device. Offline, a leg whose map is
  not on the device at all is refused; nothing is fetched.

Elevations come from the same terrain model as the map (saved elevations
offline), sampled every 25 m or more; bridges and tunnels are interpolated
on device-routed legs. Ascent and descent ignore changes under 4 m. Durations
exclude breaks:

- **Hike**: chosen in **Options → Route times**, integrated along the profile
  in stretches of at least 100 m and scaled by **My pace** (50–200 %), and **On snow** above the snow line:
  - *Modified Tobler* (default; Márquez-Pérez, Vallejo-Villalta and
    Álvarez-Francoso 2017, fitted to recorded hikes): 4.8·e^(−5.3·|0.7·s + 0.03|)
    km/h for gradient s; about 4.1 km/h on the flat.
  - *Tobler* (1993): 6·e^(−3.5·|s + 0.05|) km/h; about 5 km/h on the flat,
    fastest on gentle descents, optimistic on steep ones.
  - *DIN 33466* (the Alpine clubs' signposts): 4 km/h on the flat, 300 m/h up,
    500 m/h down, the larger of horizontal and vertical time plus half the
    smaller, per leg; the most cautious. For 10 km with 800 m up and down this
    gives 5.5 h, against 3.8 h (modified Tobler) and 3.0 h (Tobler).
- **Bike**: a steady 120 W rider on a touring bike (95 kg in all), from the
  gradient of the profile: about 21 km/h on the flat, 11 km/h at 3 %,
  6.5 km/h at 6 %, at most 35 km/h downhill.
- **Car**: BRouter's time online; road-class speeds on the device. No traffic.

**Weather on the way.** Under the profile, **Weather** gives the forecast
along the route for a start you choose (today or one of the next six days,
and a time): about 20 points (at most 25: the ends, the highest point and
every 1.5 km or more), each at its own elevation and at the time you get there
by the route's walking or riding time (each leg's time spread along it by the
gradient). It shows the conditions at each point (arrival time, weather,
temperature, precipitation and its chance, wind and gusts, UV, air quality,
km), warnings grouped from where to where (thunderstorms, rain, snow, freezing
rain, strong gusts, fog, heat and cold as they feel, very high UV, poor air,
precipitation above the freezing level, after dark), a coloured band under the profile (sun, cloud, rain, storm, dark), and
in the profile's readout the arrival time and weather. **Better: start …**
suggests the best whole hour from 5:00 to 20:00 in the next seven days
(storms, rain, gusts and darkness weigh most; mornings are preferred); **Use**
sets it. Offline, each point takes the nearest forecast saved with an area.
Heat and cold go by the forecast's feels-like temperature (humidity, wind,
sunshine; on a bike, wind chill with 20 km/h of riding wind): hot from 31,
36 and 41 °C, cold from −10, −20 and −28 °C; very high UV from index 8 (6
on snow); poor air from European index 60. Cars get none of these.

**Avalanches.** Where an avalanche bulletin covers the route (EAWS members:
Italian regions, Euregio, Switzerland, Austria, France, Bavaria, Slovenia…,
read from avalanche.report; `avalanche-regions.js`, built by
`tools/terra-avalanche-regions.mjs`, tells which bulletin covers a place:
outlines simplified to about 500 m with each shared border simplified once,
so neighbours still meet; where two services' own outlines leave a gap, the
nearest region within about 2 km answers), the
**Avalanches** section checks the route every 40 m at the time you get there:
the slope you are on (steepest within 15 m) and the slopes above that could
reach you (25–55° over ~50 m, facing the route, within 1.2 km, no ridge or
counter-slope in between, alpha angle ≥ 28°, or 24° at considerable and 20°
from high), each against the danger level at its elevation and half-day and
the bulletin's problems (core zone: their aspects and elevations; wet snow
only on slopes in the sun, above 1 °C or in rain). Red (avoid) above
Munter's limits (40° moderate, 35° considerable, 30° high, one level lower
outside the core zone; "+" half a level), orange within 5° of them; slopes
above count one class less when only large avalanches reach. How far up they
count follows the [Swiss avalanche leaflet](https://www.slf.ch/fileadmin/user_upload/SLF/Lawinen/Lawinenkunde_und_Praevention/KAT/20221218_Lawinenfolder_e-web.pdf),
by the bulletin's level there: up to moderate only within 100 m, as care at
most; at considerable fully within 300 m, and as care farther up; from high,
all of them. The leaflet says "vicinity of the track" and "entire slope": the
distances are ours (`NEAR_TRACK`, `WHOLE_SLOPE`). Slopes with a wet or gliding
snow problem, which often release on their own, count at any distance, below
considerable as care. The check was tried on Swiss accidents and tracks: see
[ACCURACY.md](../ACCURACY.md#terras-avalanche-check). Slopes below
the forecast snow line at the time you pass (as the Snow layer's, from grids
around places ~30 km apart along the route, higher on south faces, less its
transition width) or in the bulletin's "no snow" band are left out, so a
rating for all elevations does not flag the cliffs above a lake. Flagged
stretches are listed (tap: show on the map), tinted on the profile and
haloed on the map; the bulletin's ratings, problems and highlights link to
the full bulletin. Starts the check finds worse than the week's best
(afternoon ratings, wet snow in the sun, a worse bulletin) count in the
timeline and the best start. Later days use the latest bulletin, marked as
assumed. Where every slope that flags a stretch is in forest on the map (the
~50 m around it, from the z12 vector tiles), the list notes that it may be
less exposed if the trees are dense; the map does not tell how dense, so the
class stays the same. Terrain comes from the z12 terrain model (~13 m):
cornices, small terrain traps and the snowpack are not seen. It is a planning aid,
not a verdict. Not for cars.

### Photos

**On their own.** **Places** → the camera at the top lists all your photos by month;
**Add photos** there takes one or many. Each goes on the map where it says it was
taken, or else where the recorded trips put you at that time (within half an hour of
a point). Those without either are put there by hand, all together: the map moves
under the first of them, a point tapped or found by the search goes under its tip,
and **Place here** puts them there (*Cancel* leaves them out).
**Add photos** in a place's panel puts them at that place, saved or not, and the
panel shows the photos within 30 m of it, wherever they were added.

- They are thumbnails on the map, together where they are close, with those of all
  trips. Two switches hide those taken during trips (*Photos of trips on the map*) and
  the others (*Other photos on the map*); those of the trip open in the route sheet, and
  the one last looked for with *Map*, are shown anyway.
- *Move*, under a photo, puts it elsewhere on the map (*Undo* in the notice). The
  position in the picture itself is not changed.
- A photo taken during a recorded trip shows with that trip too, but, added
  here, does not depend on it. Pictures without a date are kept as well.
- They are not in the places' GPX. The rest is as for the photos of a trip:

**Of a trip.** Open a recorded trip and tap **Add photos and videos**. Choose all those of that day at
once: Terra reads when each was taken and keeps those of this trip, from half an
hour before its first point to half an hour after its last (phones are often
locked then). A notice counts the ones left out, and why. Web apps cannot search
the photo library, so Terra never finds photos by itself.

- They show as a strip in the trip's panel and as thumbnails on the map, together
  where they are close. A tap opens them one at a time: swipe, *Show on map*,
  *Outline*, *Google Photos*,
  *Apple Photos* or *Remove*.
- Pinch to look closer, double-tap to see it all again. The button at the bottom right
  shows the picture alone over the whole screen, turned when it fills it better so (a
  landscape photo on an upright phone).
- *Outline* lines up the skyline and its names, as in *Outline a photo*. **Save** there
  keeps them with the photo as data (the camera, pins and choices, the line and the
  names), not in the picture, and they are drawn over it without a panorama, also
  offline. From then on *Outline* shows or hides them, as last left for each photo, and
  *Adjust* goes on from where you were. After **Save** the photo stays as you were
  looking at it, at the same zoom.
- **Share**, at the top, shares (or downloads) the picture as shown: with outline and
  names if they are on.
- A photo is placed where it says it was taken; without a position (iPhones leave
  it out unless *Options › Location* is on in the picker), at its time along the track.
- Terra keeps **small copies** (1000 pixels, about 200 kB each), on this device
  only: a web page cannot keep a link to the original, which is never changed. They
  are not in the GPX or in shared links, and go with the browser's data for Terra.
- Of a **video** (MP4 or MOV), Terra keeps only the central frame, marked ▶, with
  the time and place the file gives.
- *Google Photos* searches there for the original by its exact file name
  (`"IMG_1234.HEIC"`), so older files of the same name may show too. iPhones may hand
  over a HEIC photo as `.jpeg`: Terra then looks for the HEIC. Both buttons are missing
  where the picker gave no real name, and for photos added before names were
  kept: choose those again to get them.
- *Apple Photos* (on Apple devices) finds the original by its name in Photos, with a
  [shortcut](https://www.icloud.com/shortcuts/d3e91896141549be930c0f5c71a92001)
  called *Terra Photo*, which Terra offers the first time: add it once and do not
  rename it. Safari asks each time whether to open Shortcuts; a page cannot avoid
  that. In Safari on iPhone and iPad it comes back to Terra when the preview is closed; from the home
  screen or in other browsers, use ◀ at the top left. The link holds the shortcut as it was when shared: after a change, share it
  again and update `SHORTCUT` in trip-photos.js. A signed copy, in case the link
  stops working, is in `shortcuts/` (Terra does not use it).
- Photos without the time cannot be added to a trip: copies from chats and screenshots often
  lack it. A camera that writes no time zone is read in this device's.
- Photos follow the time, so they stay right when trips are joined. Removing a
  trip that has photos asks about them: *Only the trip* keeps them on their own, where
  they were along its track; *Trip and photos* removes all of them, also those added in
  My places. *Undo* brings back both (the photos are deleted the next time Terra starts).

The code: trip-photos.js (which trip, where, and the storage: IndexedDB
`terra-photos`), trip-photos-ui.js, photo-stage.js (zoom, whole screen and
the kept outline) and video-meta.js (a video's time and place).

## Map and appearance

The map uses [OpenFreeMap](https://openfreemap.org/) vector tiles
([OpenMapTiles schema](https://openmaptiles.org/schema/)) and
[Mapterhorn elevations](https://mapterhorn.com/data-access/). Contours (with
heavier, labelled index lines), multidirectional shaded relief and a gentle
elevation tint are generated locally from the elevations. Labels use the
device's own fonts and map pictograms are drawn locally, so nothing besides
tiles is downloaded.

### Rain radar

**Rain radar** (weather button or Options → **Weather layer**, online) draws what weather radars see: rain and snow
in the last two hours, every 10 minutes, and 90 minutes ahead. A bar above the
dock plays the frames or steps through them with its slider; forecast times
are marked as such. Colours follow the echo strength, labelled with the rain
rate it usually means (0.5 to 50 mm/h; Marshall–Palmer); purple is hail or
very heavy rain. The rain is drawn over the map and under names, saved areas,
tracks and routes; the overlay is never saved offline.

- Italy: the Civil Protection's national composite
  ([Radar-DPC](https://radar.protezionecivile.it/)), vertical maximum
  reflectivity at ~1 km, new every 5 minutes. Terra reads the tiles of DPC's
  own viewer, which carry values instead of colours. **They are not a
  documented service** and may change; if they stop working, a small relay
  around DPC's documented GeoTIFF download would replace them.
- Elsewhere in Europe: EUMETNET OPERA's maximum-reflectivity composite (1 km,
  every 5 minutes, about 5 minutes late), read by HTTP ranges from its
  cloud-optimised GeoTIFFs. It includes no Italian radars. Where both cover a
  place, the stronger echo is shown.
- The forecast carries the latest composite along the rain's motion, measured
  by optical flow between composites 30 minutes apart (Lagrangian
  persistence). Showers are not born, do not grow and do not die in it. On 14
  days of archived composites (55 cases over Europe, 17 rainy ones over
  Italy) it beat simply holding the last frame still at every lead to 90
  minutes on average, by ~20 % in Europe and ~10 % over Italy (critical
  success index at 20 dBZ); beyond 90 minutes it no longer did over Italy.

Everything runs in the browser (`../js/radar.js`, `../js/radar-worker.js`,
`../js/radar-core.js`, shared with Aqua): about 0.5–2 MB for a regional view
and its frames.
The rain's motion is measured as soon as the latest frame is shown, and while
playing the next frames are made ready. A request without an answer after a
second gets a second one beside it (in Safari some of a session's first
requests hang), and a block that comes short is asked for again: a hole in a
composite would also bend the motion measured from it.
Tests: `node tests/radar.mjs`, `node tests/radar-worker.mjs`.

### Aerial photos

**Snow** (weather button or Options → **Weather layer**; `weather-layers.js`)
shows where the ground is snowy, in two views chosen in its bar above the
dock (remembered):

- **Forecast**: the terrain above the forecast snow line is tinted pale blue,
  every three hours for the next week (slider and play, as for the radar; the
  bar says the line in words, "Snow above about 1,850 m"). The line comes from
  the snow depths Open-Meteo forecasts for a 7×7 grid of places 42 km wide
  around the map centre, each at its own model elevation (`snowForecasts` and
  `snowLineFrom` in `../js/weather.js`, the same line as the panorama's snow).
  The places lie on a fixed 7 km lattice (`latticeGrid`), and the grid is
  fetched again only when the map centre is more than 8 km from its centre:
  a new grid is a different sample and can move the line by hundreds of
  metres, which zooming in on a corner of the view used to do. The elevation
  model's coarser tiles zoomed out average valleys and ridges, so narrow
  valley floors read a little higher there. It is one line for
  the whole view, drawn on the elevation model as a `color-relief` layer
  (so it also works offline over saved areas' terrain, from a saved area's
  forecast grid), and is shown from zoom 8 in: farther out a single line
  would mislead. Aspect is ignored: sunny south faces often thaw a few hundred
  metres higher, north faces lower. Where a forecast pack (below) covers the
  map, depths and model elevations come from it instead of the grid
  (`packSamples`), without a request, and zoomed out beyond zoom 8 the depth
  of the snow is drawn in colours. Past ICON-2I's three days the line rests
  on ECMWF's 25 km model and is rougher.
- **Satellite**: NASA's daily VIIRS snow maps (NOAA-21, about 375 m, through
  [GIBS](https://earthdata.nasa.gov/gibs), no key) of the last six days,
  stacked newest on top: clouds and night are transparent in each day's map,
  so every place shows its latest clear view, and stays blank only if clouds
  hid it all six days. NASA's palette runs from pale yellow (NDSI snow cover
  1) to salmon (99) and jumps to pure red at full cover (100); the tiles are
  recoloured in the page (a `snowsat://` protocol, `snowCoverOf`,
  `snowColor`) to one blue ramp, pale for patchy snow to deep for full
  cover, with a legend in the bar.
  Needs a connection; never saved offline.

**Thunderstorms** (weather button or Options → **Weather layer**;
`weather-layers.js`), two views chosen in its bar (remembered):

- **Forecast**: the storm risk hour by hour for the next three days, drawn as
  a soft field over an 11×11 grid of places 100 km wide around the map centre
  (`stormGrid` in `../js/weather.js`; places on a fixed 10 km lattice, three
  days fetched, again only when the centre is more than 20 km from the
  grid's, kept two hours; offline, a saved area's forecast grid).
  Each place and hour is *possible* (yellow), *likely* (orange) or *expected*
  (magenta) (`stormLevel`): expected when the model forecasts a thunderstorm
  (weather code 95, 96, 99) backed by DWD ICON-D2's lightning potential index
  (from 2 J/kg) or CAPE (from 500 J/kg), or the index alone reaches 10 J/kg;
  likely for the model's storm alone (in heavy winter rain and snow models
  flag storms place by place without either), an index from 3 J/kg, or CAPE
  from 1,500 J/kg with rain likely (probability 30 % or 0.1 mm); possible from
  1.5 J/kg, or CAPE from 800 J/kg with rain likely (the route warnings' rule).
  Hail (`hailFlags`) is drawn in ice blue over the level: the model's
  thunderstorm with hail (weather codes 96 and 99, which Open-Meteo has only
  in central Europe), or anywhere a likely storm with CAPE from 2,000 J/kg;
  the bar then adds "with hail". The lightning index covers
  central Europe for about two days and is missing elsewhere and later. Each
  level holds an hour either side, since models place storms better in the
  day than in the hour. The bar says the risk at the map centre ("here", its
  nearest grid place) or within 25 km ("nearby"), and offers a jump to the
  next hour with a risk nearby. Shown from zoom 7 in.
- **Live**: lightning seen from space by the Lightning Imager on Meteosat
  Third Generation (EUMETSAT's [EUMETView](https://view.eumetsat.int/) map
  service, layer `mtg_fd:li_afa`, accumulated flash area, no key): one
  request merges the five-minute products of the last 15 minutes, and another
  the 45 minutes before. Each lists its times (nine work, twelve fail): of an
  interval `from/to` EUMETView gives only the first five minutes. EUMETView draws a single flash near white, so
  the tiles are recoloured in the page (`lightningPixels`): the last hour
  orange, the last 15 minutes red, deeper with more flashes, each spot
  widened by a pixel so it stays visible zoomed out. Data arrive
  10–15 minutes late, so the window ends 15 minutes ago; it moves every five minutes. Needs a
  connection. With the **Rain radar** on, the same lightning is drawn on top
  of the rain as small crosses (`lightningCrosses`), so the rain shows
  between them: one × (orange, red for the last 15 minutes, with a dark rim)
  in each cell of a lattice 11 screen pixels wide, fixed to the map for the
  whole zoom, wherever a flash fell in it. The lattice is read from one
  EUMETView picture of the view, three pixels a cell (`crossLattice`,
  `crossFeatures`), fetched again when the view moves or the window does;
  always the latest hour, whatever time the radar's slider shows.

**Wind** (weather button or Options → **Weather layer**; `weather-layers.js`)
draws arrows where the wind blows, coloured by speed, with the speed in km/h under some of them,
hour by hour for the next four days, at a height chosen in its bar
(remembered): the ground (Open-Meteo's wind 10 m up, with gusts in the bar's
text) or 1,500–4,000 m in 500 m steps for ridges and summits. Where a
forecast pack (below) covers the map centre it comes from the pack, at any
zoom; elsewhere from a grid. The grid is 9×9
places 96 km wide, 12 km apart on a fixed lattice, around the map centre
(`windGrid` in `../js/weather.js`, four days fetched, again only when the
centre is more than 20 km from the grid's, kept three hours): the air above
the ground changes slowly across it. A grid is about 1.2 MB: a fetch the map
has moved away from is cancelled, grids get 40 s, and the bar says why one
failed (Open-Meteo's free request limit, a slow connection, offline). At a height the wind is
interpolated as a vector between the ground wind and the pressure levels
from 900 to 500 hPa above that place's ground (`windAt`); levels below the
ground are left out (models fill them with made-up air), and a place more
than 300 m higher than the chosen height gets no arrow. Colours: under 20,
from 20, 40 (tiring on a ridge), 60 (hard to stand on an exposed crest), 80
(dangerous), 100 km/h. Crests and passes speed the wind up, and gusts are not
forecast above the ground. The arrows are Aer's (`wind-arrows.js`): slender,
longer the stronger the wind up to about 150 km/h. They stand 42 px apart (Aer's 31, over a plainer map) on
screen at any zoom (`windFeatures`; further in a tilted view that reaches
far), one in nine with its speed, always drawn over names without hiding them; the
grid's are shown from zoom 7. Offline, a saved area's forecast
grid gives the ground wind.

**Forecasts on the map** come straight from Open-Meteo's open data on AWS (CC BY 4.0),
with no server of ours and no request limit, anywhere in the world. Four
modules, each usable without the next:

- `../js/omfile.js` reads `.om` files: only the bytes needed, in blocks of 8 KB,
  from files of up to 200 MB. Written from a description of the format, not from
  Open-Meteo's reader, which is GPL-2.0-only.
- `../js/omgrid.js` knows where the places of a model's grid are, from what the files say of themselves.
- `../js/omweather.js` gives any variable of any model and run over a view (`field`, `wind`,
  `planes` of several models as one) or at a place over time (`series`). A new model needs no entry.
- `live-fields.js` makes this app's and Aer's layers from them (`MODELS` has the models and their layers),
  in a worker (`live-worker.js`) that keeps the last 240 fields on the device; `live-pack.js` chooses
  the model and the time and holds what is in memory.

| Model | Where | Ahead | Layers |
|---|---|---|---|
| ICON-CH1 (MeteoSwiss, 1 km) | Alps, northern Italy | 33 h | rain, ground wind, temperature, clouds, snow, freezing level, 24-hour rain and sunshine |
| ICON-2I (ItaliaMeteo–ARPAE, 2 km) | Italy and around | 3 days | the same, wind aloft, 24-hour fresh snow, storms |
| ECMWF (9 km; aloft, snow and pressure 0.25°) | world | 7 days | the same, visibility, pressure |
| ICON-CH1 and CH2 ensembles (11 and 21 forecasts) | Alps, northern Italy | 33 h, 5 days | chance of rain |
| ECMWF ensemble (0.25°, 51 forecasts) | world | 15 days | chance of rain |
| CAMS (10 km Europe, 40 km world) | Europe, world | 4, 5 days | Aer: air quality, dust; pollen in Europe |
| Météo-France (waves, sea temperature, 9 km) | world | 7 days | Aer |

ECMWF's 06 and 18 UTC runs stop after six days, so the last 00 or 12 UTC run
is used beside them. The map never mixes models: at each time it shows the
finest one that fills (90 % of) the view, and names it with its run in the
bar (`entriesFor`). From afar the coarser files of ECMWF do (`most`). The **Rain radar** bar has two more views:
**Forecast**, in the radar's colours, for a week, and **Chance**, the share of the
ensemble with at least 0.1 mm/h as a mean over the step, Open-Meteo's `precipitation_probability`.
MeteoSwiss's few forecasts at 1 to 2 km would give a speckled chance, so it is
averaged over about 10 km (`around`). A first map is 0.2 to 2 MB; the widest views and the
24-hour totals up to about 3 MB. Files stay on AWS for about a week.

Before, the same layers came from **forecast packs**, small files made every few hours by
`tools/weather-pack.mjs` and published by `workers/weather-static`. The pages still read one where
`WEATHER_PACK` (`config.js`) has its address: the way back, should the open data ever fail, and what
the browser tests use. Aer's **More maps** (`../aer/more-maps.js`) show any variable of any model.

Tests: `node tests/open-data.mjs` (numbers against the official reader's, grids, fields), `tests/terra-live-pack.mjs`
(choice of model, what is given up and kept), `tests/open-data-browser.mjs` (Aer on a made-up bucket),
`tests/terra-weather-pack.mjs` and `tests/terra-weather-pack-browser.mjs` (packs).

**Animate** in the wind bar (remembered, off by default) replaces the arrows with trails
drifting with the wind on a canvas of their own over the map, so the map is
not redrawn (`wind-flow.js`). The wind is interpolated bilinearly between
the grid's places (`windField`, `fieldAt`) and turned into screen motion on
a 12 px grid each time the map stops: its direction by projecting a short
step along it (so bearing and pitch are right), its speed exaggerated to
4 px/s × (km/h)^0.7 at any zoom (less than in proportion, or light winds would be dots); colours as
the arrows'. A trail for every 120 px² of screen, at most 17,000, each 1.3 seconds long and
thinner and fainter towards its end. They are whole from the first picture, found going back against
the wind. They move in steps of 1/20 s and the pictures, up to 60 a second, slide between the steps, so that a busy
moment does not change their length; the graphics processor (WebGL) gets only each step's new places. Without
one they are fewer (every 180 px², at most 4,000) and drawn plainly, 30 times a second. They go with the map
while it moves, and then those gone off it or too many start again where there are none. For the battery nothing is
drawn while the page is hidden, and they stop after a minute
without a touch, a move or a new hour (the bar says so; touching the map
resumes them). It shows the broad flow, not winds bending through valleys and passes.

**Temperature** (weather button or Options → **Weather layer**;
`temperatureOverlay` in `weather-layers.js`) maps the air temperature 2 m above
the ground from the forecasts on the map (above) only, at any zoom and for about a
week: colours (`heatColor`) and numbers a constant distance apart
(`numbersOf`), both shared with Aer. The bar says the temperature at the map
centre and, where the model's elevations are in the pack (not ECMWF's, after
the first three days), the height of the model's smoothed ground it is for.
Nothing is corrected to the real elevation: a fixed lapse rate would be wrong
in winter inversions. Outside the packs there is no temperature layer.

**Fog** (weather button or Options → **Weather layer**; `weather-layers.js`)
maps fog and low cloud hour by hour for the next three days, as a soft field
like the storm risk, over a 9×9 grid of places 80 km wide, 10 km apart on a
fixed lattice (`fogGrid` in `../js/weather.js`: Open-Meteo's visibility and
low cloud cover; fetched again when the centre is more than 16 km from the
grid's, kept two hours). Each place and hour (`fogLevel`) is *fog*
(visibility under 1 km, dark grey), *poor visibility* (under 5 km: mist, or
heavy rain or snow) or *low overcast* (low cloud over 80 %: hills and summits
may be in cloud, pale grey); the bar says it at the map centre. Visibility is
the model's near its own smoothed ground, so it serves valleys and plains
better than single summits. The bar also gives the heights of the cloud
layers at the map centre from the panorama's profile (`loadCloudProfile` and
`cloudLayersAt`, for the centre rounded to 0.2°): layers with a base below
5,000 m and at least 30 % cover make bands, merged across gaps under 300 m
(`cloudBands`), said as "cloud 1,100–2,350 m, clear above" (`cloudText`);
heights come from levels 500–1,000 m apart, good to a few hundred metres.
(An earlier version tinted the ground between those heights on the elevation
model, but one profile for the whole view made it all or nothing.) Shown
from zoom 7 in; needs a connection. Where a forecast pack (below) covers the
map the field comes from it, at any zoom and for a week: low cloud from the
finest model, visibility from ECMWF (`packFog`); the cloud heights still come
from Open-Meteo.

**Avalanches** (weather button or Options → **Weather layer**;
`avalanche-layer.js`) maps the EAWS bulletins the route's avalanche check
uses (`avalanche.js`: avalanche.report's files for yesterday, today and
tomorrow, for the warning areas in view, at most 12, from zoom 6.5). Its times
are now, this afternoon when a bulletin rates morning and afternoon apart,
and tomorrow (morning and afternoon) once tomorrow's bulletin is out. Two
views (remembered):

- **Regions**: each micro-region filled in the EAWS colour of its highest
  level then (`dangerSplit`; "+" levels as their whole level), outlined, and
  from zoom 8 labelled with the level, or both levels and the elevation limit
  where the rating changes with elevation ("3 above 2,200 m / 2 below").
  Outlines are the regions' rings turned into GeoJSON polygons (even-odd:
  `ringsToPolygons`). The bar gives the region at the map centre: its rating
  in words and, below, its name and problems with aspects and elevations
  (`regionText`).
- **Slopes** (from zoom 10.5, at most 16 elevation tiles, `slopeDem`): from
  zoom 12 every second pixel of the z12 Terrarium tiles (about 27 m) gets
  its slope and aspect over about 50 m (`DemGrid.coarse`, ±2 pixels); from
  10.5 to 12 every second pixel of the z11 tiles (about 53 m), over the same
  ~50 m (±1 pixel; z11 heights are averages, so short steep steps read a
  little gentler); slopes of 25–55° are classified by
  the route check's `classify` against the bulletin of their region (looked
  up per block of about 430 m) at their elevation: orange care, red avoid.
  Only the slopes themselves: the runouts below them are not traced (the
  route check does that along a route), wet-snow problems always count (no
  warming test), and what a 13 m elevation model cannot see (gullies,
  cornices, small terrain traps) is missing. A planning aid, not a decision.

**Slope steepness** (Options, off at first; slope-layer.js) colours the ground
from 25, 30, 35, 40 and 45 degrees over any base map, from zoom 10, all year
and without a bulletin, offline where the elevations are saved. It is computed
on the device from the elevation tiles, over about 50 m like the avalanche
check (more, so gentler, at zoom 10). A key over the map shows the colours;
tapping it tells their limits: cliffs, gullies and short steps look gentler
or are missing, and a slope is not safe because it is not coloured. The slope
at a point and the way it faces are in the point's panel.

The line of a route's **elevation chart** is coloured by the gradient of the
path (from 10, 20, 30 and 45 % on foot; 4, 8, 12 and 18 % by bike or car), and
below it are the steepest climb and descent over 300 m (500 m), with where
they start.

**Geological map** (base-map button, or Options → **Base map**, online) colours the ground under the shaded
relief, lakes, contours, trails and labels, as on a printed geological map.
It replaces aerial photos (one or the other), and comes in two styles:

**Rock types** (default) uses one palette everywhere, with a legend in
Options, of 14 classes: limestone & mixed carbonates, dolomite, evaporites
(gypsum), marl/shale/flysch, sandstone & conglomerate, granite & plutonic
rocks, volcanic rocks, gneiss & migmatite, schist & phyllite, marble &
quartzite, greenstone/serpentinite/amphibolite, moraine/scree/alluvium,
glacier, other. The colours are chosen to stay apart also for colour-blind
eyes. (Austria's map does not tell most limestones from dolomites: both show as
limestone.) After any change to classes or colours raise `PALETTE`, so kept
tiles are drawn again.
Tap a kind in the legend to **highlight** it: it is drawn in a stronger colour and the
rest in grey, with its name at the top of the map (tap that for all rocks again). The
service worker recolours the plain tiles (`rocks/…?only=id`, `highlight` in
`geology-tiles.js`), so it works offline too where they are saved. Not in the panorama.
Each survey's legend is sorted into these classes (tables in
`geology-tiles.js`):

- Italy: ISPRA's lithological map 1:100,000 (48 classes, `cod_lito`) from z9,
  the 1:500,000 geological map (`LITHO1`) zoomed out; ISPRA draws them in
  our colours (ArcGIS `dynamicLayers`, sent as a POST form because the
  parameter is ~9 KB). Its lithological layer ends at 1:10,000, so past z14
  the map enlarges the z14 tiles. Its sheets were surveyed separately, some
  decades apart, so units can stop at a sheet's edge (every 30′ of longitude
  from Rome, 20′ of latitude). One case is an error and is corrected: between
  Riva and Monte Baldo (sheet 35) basalts and tuffs carry the names of Adamello
  granodiorite and diorite, and are drawn as volcanic (`MISNAMED`, in
  `geology-tiles.js` and, for the Rock row, `geology.js`);
- Austria: GeoSphere 1:500,000, by legend row (`L_SORT`), drawn the same way;
- Switzerland: swisstopo's lithological map 1:500,000, recoloured pixel by
  pixel from its legend colours (to z12, then enlarged);
- elsewhere (France included): Macrostrat's vector units
  (`tiles/auto/macrostrat`), coloured by the map itself with the
  `MACROSTRAT_COLOR` expression (Quaternary sediments by age, then class,
  type and rock words).
  Macrostrat's tiles keep its small-scale maps (Africa, Europe 1:5M, the
  world map) only up to z8, so where nothing more detailed exists (e.g.
  Morocco) a copy of the source capped at z8 is drawn underneath, enlarged;
  the survey-map style does the same with its image tiles, and the Rock line
  asks Macrostrat again at z7 when its z12 answer is empty.

The national rock tiles (`tiles/auto/rocks/{z}/{x}/{y}`) are clipped to the
country outlines and lie over the Macrostrat layer.

**Survey maps** shows each country's own geological map in its own colours
(more detailed in Switzerland, but colours change at borders). The service
worker draws each tile (`tiles/auto/geology/{z}/{x}/{y}`, logic in
`geology-tiles.js`, 512 px for sharp phone screens) from each country's own
map, clipped to the country's outline in `aerial-coverage.js`, with
Macrostrat underneath where a tile reaches beyond them:

- Switzerland: swisstopo's 1:500,000 geological map up to z10, GeoCover (the
  1:25,000 Geological Atlas) from z11, its pastel colours slightly saturated;
- Italy: ISPRA's Carta Geologica d'Italia, 1:100,000 units from about z11 over
  the 1:500,000 map, with faults. Its sheets were surveyed separately, so colours
  can change along a sheet's straight edge; a note in Options says so when the
  map's centre is in Italy;
- Austria: GeoSphere Austria 1:500,000 (its 1:50,000 service has no layer to draw);
- France: BRGM's scanned geological maps (1:50,000 sheets zoomed in);
- elsewhere: Macrostrat (in Europe mostly 1:1,000,000).

The national services draw beyond their borders (swisstopo's atlas sheets
paint unmapped white over parts of Italy, ISPRA's sheets reach into Ticino,
BRGM paints white outside France), hence the outlines. Complete tiles are
kept for revisits and offline viewing (`terra-browse-geology`, 3000 tiles);
a tile with a failed part is shown but not kept. Tap the map for the rock at
a point (see **Rock**).

**Offline**: an area can be saved with the geological map (option in Offline
maps), in both styles, from z6 to z14 (or less if it would need more than 4,000
tiles): `geologyPlan` in `download.js`, a few MB for 10 km around a place. The
tiles are the service worker's own (`savedKinds` in `geology-tiles.js`), plus
Macrostrat's vector units where a tile is not wholly inside a national map.
ISPRA, GeoSphere Austria and Macrostrat publish under CC BY, swisstopo as free
geodata; BRGM's scanned sheets have no clear licence for keeping copies, so in
France only the rock types are saved. A survey that does not answer leaves its
tiles out and the app says so. The rock at a point still needs a connection.

The base-map button (or Options → **Base map** → **Aerial photos**) puts photos under the trails, roads, contours and
labels (shaded relief, elevation tint and buildings are hidden under them).
The service worker (`tiles/auto/aerial/{z}/{x}/{y}`, logic in `aerial.js`)
picks a source per tile:

- a **national open orthophoto** when the tile lies wholly inside its outline,
  at least 1.5 km from the edge, at z8–19: swisstopo SWISSIMAGE
  (Switzerland), basemap.at Orthofoto (Austria), IGN orthophotos (France),
  PNOA (Spain), the 2023 orthophoto of the Province of Bolzano (South Tyrol),
  and the AgEA orthophotos for the rest of Italy (20 cm, CC BY 4.0) from z12
  (zoomed out its images are hazy and differ by year; at z19, where AgEA has
  no tiles, its z18 tile is enlarged).
  If the national server fails, Esri is used for that tile;
- otherwise **Esri World Imagery**.

These servers do not stop at their border: swisstopo and PNOA return
lower-resolution filler there, basemap.at and IGN return 404, and South Tyrol
returns a transparent PNG. That is why the choice uses outlines rather than
layering the sources. `aerial-coverage.js` is generated by
`node tools/terra-aerial.mjs` from OpenStreetMap boundaries simplified by
Nominatim.

AgEA photographs about a third of Italy each year, region by region, and
publishes each year as its own tiled service (`Ortofoto_AgEA_<year>`): JPEG
where a tile is fully covered, PNG with transparency at the edge of a flight,
an empty PNG or 404 outside. The generator reads the regions of each year from
AgEA's `Quadro_Unione_<year>` services and stores their outlines as
`it<year>`; a tile inside one year's regions comes from that year, and a tile
across a region border is drawn from every year that reaches it (newest on
top, then saved as JPEG, or PNG if some of it stays uncovered). Add a new year
to `years` in `aerial.js` and to `YEARS` in the generator, then re-run it.
The older Italian national orthophoto (Geoportale Nazionale) is HTTP-only;
the regional services of Trentino and Friuli do not allow cross-origin use.

**Offline**: an area can be saved with its national aerial photos (option
in Offline maps) from z8 to z16 (about 2 m per pixel), or to a lower zoom when
the area would need more than 4,000 tiles. Esri imagery is never stored by
Terra (its terms do not allow it), so outside the national areas photos need
a connection, and the vector map shows where photos are missing. Recently
viewed national tiles are also kept (at most 1,500).

### Signed routes & difficulty

Options → **Signed routes & difficulty** (off by default) draws, over the usual
trails, the ways of OpenStreetMap hiking routes (`route=hiking|foot`) as one
continuous line in the trail colour, whatever the way's type: a route stays red
where OSM maps it as a track. Line patterns follow difficulty, as on printed
hiking maps: solid for T1–T2 or ungraded, dashed for T3–T4, dotted for T5–T6 and
vie ferrate (`sac_scale`, `highway=via_ferrata`, `via_ferrata_scale`). Unsigned
paths graded T3 or harder are added, thinner. Route numbers come from the
relations themselves, so unnamed stretches are numbered too; they replace the
usual trail numbers while the option is on. Tapping a trail shows its routes
and grade. An ungraded trail is not necessarily easy.

The OpenFreeMap tiles have none of this, so Terra builds its own small trail
cells from Geofabrik extracts (`tools/trails`, currently Italy: 12 MB): the
tagged ways, each by a few of its nodes. With the option on, the base map is
asked for with `?trails=1` and the service worker writes the routes onto the
base map's own trails at z12–14 (`tagTile` in `trails.js`, explained in
tools/trails/README.md), so routes and trails are the same lines. Via ferratas,
which the base map leaves out, are added as lines of their own. Cells come
from saved areas first, then recently viewed cells (refreshed weekly), then
online. Saved areas include the cells that cover them. Where a cell is missing
(outside the built area, offline elsewhere, a failed download) the usual trails
show; an area saves without cells that cannot be fetched. At z12 OpenFreeMap
leaves out many paths, so routes appear there only on the paths it draws.

- **Hiking trails** (your colour; dashed, solid in Contrast): OpenMapTiles
  `path` features (OSM `highway=path`, `bridleway`) except urban footways,
  plazas and steps (drawn separately) and cycle paths.
- **Cycle paths** (solid, your colour): `subclass=cycleway`, or paths and tracks
  with `bicycle=designated/official`. A shared path uses the cycling colour.
  Other roads may be rideable; this is not a route-relation map.
- **Trail numbers** from zoom 14: the signposted numbers of the hiking routes
  a trail belongs to (up to two, e.g. `705/713`), in the trail colour. They come
  from the route relations in the tiles' `transportation_name` layer, which
  only holds named ways: unnamed stretches of a route carry no number.
- **Tracks and farm roads** (OSM `highway=track`; brown dashes with a light
  halo, your colour): signed routes often follow them, so a route can switch
  between trail and track style along its course. **Footways and town
  paths** from zoom 14 (grey dots, your colour), roads by importance, railways, cable cars and
  ferries, national borders, buildings from zoom 13.
- **Water, huts & viewpoints**: drinking water, springs, huts and bivouacs,
  shelters, viewpoints, campsites, signposts, toilets, bike services, and
  trailhead parking from zoom 16. **Huts show early**, as hints of where one
  could walk to: staffed alpine huts from zoom 9, bivouacs and unstaffed huts
  from zoom 10, basic shelters from zoom 12 (names of staffed huts from zoom
  11, the others from 12). They come from Terra's hut files (built with the
  trail cells, see [tools/trails](../tools/trails/README.md)) where these
  exist; elsewhere the base map's own huts show from zoom 12–14. Mapped water is not a guarantee of supply or
  potability.
- **Hotels & restaurants** (their own switch): lodging and restaurants from
  zoom 14, names from zoom 16. They give way to every other icon and label,
  so in towns only some show until you zoom in. Those named as mountain inns
  (Albergo Rifugio Graziani, a hotel in OpenStreetMap) always show from zoom
  14, with their name.
- **Phone and address** of a staffed hut, hotel or restaurant appear in its
  panel (tap the number to call), with its website. A hut's number comes from Terra's hut files,
  so it also shows offline in saved areas (for areas saved before these files
  had numbers, once a hut there has been seen online). The rest is looked up online, one place at a
  time, with OpenStreetMap's [Nominatim](https://nominatim.org/), and kept on
  the device, so places opened before show them offline (the last 500, with the
  Wikipedia links below). About
  half of the staffed huts and hotels have a number there; the panel says when
  one has none. For a saved place its position, or the map's own name for
  what is there, is sent, never your name for it.
- **More hut numbers** come from [Overture Maps](https://overturemaps.org/)
  (`hut-phones.json`, always offline, made by
  [hut-phones.py](../tools/trails/hut-phones.py)): 2,059 of the 4,176 staffed
  huts, 862 of them without a number in OpenStreetMap. Where the two differ
  both are shown, each with its source; either may be out of date.
- **Hotels' and restaurants' numbers** come from Overture too
  (`place-phones.bin`, 1.2 MB, always offline, made by
  [place-phones.py](../tools/trails/place-phones.py)), in the same countries:
  122,777 of the 182,986 on the map, 70,209 of them without a number in
  OpenStreetMap. The panel finds a place there by its name and position.
- Numbers are written as country code, area or mobile code, number (+39 0464
  791003; `formatPhone` in contacts.js) for Italy, San Marino, Switzerland,
  Liechtenstein, Austria, Norway, New Zealand, France, Slovenia, Spain and
  North America; other countries' stay as mapped, and so do numbers without a
  country code.
- **Your corrections**: ✓ confirms a number (it then comes first), ✕ deletes a
  wrong one (*Undo*, or *Restore deleted* later), and *Add a number* enters
  one. They are kept on this device only (`terra:phones` in localStorage).
- **The pencil button** in a panel records what the map has wrong, with a
  comment. *Correct this place* (huts, hotels, restaurants, water points):
  name, website, closed for good or no longer there, no water / seasonal / not
  drinkable; for huts also the months open, staffed or not, and a winter room.
  *Note a problem here* (trails): blocked, a landslide, a missing bridge,
  overgrown, or another problem in your own words (private ground, hunting…);
  also the trail's number and difficulty. *Correct this name* (peaks,
  passes, lakes, villages…). *Missing on the map?* (where nothing is mapped): a
  spring, water, bivouac, shelter, signpost or trail. A corrected name shows in
  the panel, not on the map's labels; a hut's icon does not change.
  Your website replaces the mapped one in the panel; badges on the map mark the
  rest. A trail noted as blocked does
  not change routing by itself: turn on *Avoid here when planning routes* too. After three months the panel asks whether a
  problem is still true. Kept on this device only (`terra:corrections`;
  `corrections.js`, `corrections-ui.js`).
- **Avoid here when planning routes** (in *Note a problem here*, no-entry sign on
  the map): planned routes of every mode do not pass within 25 m of that spot,
  so the rest of the trail can still be used up to it. The planned route is
  worked out again at once. Online the spots near a leg (at most 30) are sent to
  BRouter as `nogos`; offline the ways are cut there (`buildGraph`). A leg may
  start or end on such a spot, a straight leg may cross it, and recorded trips
  ignore it. With no other way the leg says so.
  The form is saved however it is left (the tick that replaces the
  panel's cross, dragging the panel down, tapping elsewhere, the app going to the background), with one *Undo* for all of it.
- **Problems on the route**: the route sheet lists what you noted along a
  planned route or an imported track: trail problems within 30 m, and closed or
  vanished places and water that is missing, seasonal or not drinkable within
  100 m, with the distance from the start (each time it passes); tap one to see
  it. No connection needed. Recorded trips list none.
- **Options → My corrections** lists them with your phone numbers, and exports
  and imports them (GeoJSON). Terra sends nothing to OpenStreetMap: each entry
  has a link to the page there where you can add a note (closures,
  trails, missing things) or edit the place (name, phone, website, hut season
  and kind, seasonal or undrinkable water),
  and its text is copied to paste. A source without water stays private. The
  link opens the exact object only when Nominatim gave a single match;
  otherwise the editor opens at the position.
- **Small links** beside a place's type open it in Google Maps and Apple Maps:
  a hut, hotel or restaurant is searched there by name, anything else is a pin
  at its coordinates. A **Wikipedia** link appears when a named feature (peak,
  pass, lake, river, town, hut…) has an article, in your language if there is one,
  found through Nominatim and Wikidata when the panel opens.
- Peaks (▲) and passes (`)(`) show their mapped elevation.

**Options** offers four map styles: **Classic**, **Contrast** (deeper colours,
stronger relief and contours, darker labels, for bright sun), **Muted** (a pale
base so your routes and markers stand out) and **Night** (dark and dim; the
panels turn dark too, the panorama keeps its own look). Each style has its own
trail, cycle-path, track and footway colours and line patterns (Contrast draws
trails solid, as printed hiking maps do); a colour you change stays when
you switch style, and the restore button returns to the style's colours.

**Map for cycling** marks unpaved roads with brown dashes and draws paved tracks
solid (tracks and paths count as unpaved unless mapped as paved: most carry no
surface tag), widens cycle paths, keeps paths open to bikes, fades other paths
and footways, and nearly hides paths closed to bikes. Signed cycle routes are
not in the tiles, so they are not shown.

**Options** also changes relief, tint, contours and their interval
(20/50/100 m at zoom 14; coarser at wider scales), outdoor points, 3D terrain,
and which kinds of panorama labels are shown. Choices persist and also apply
offline.

## Offline maps

**Forecasts for saved areas.** Each saved area also keeps a weather forecast:
a grid of places over it (at most 7 × 7, about 8 km apart; 49 forecasts in one
request), refreshed while online when older than 3 hours (on start, on
returning to the app and when the connection comes back). Offline, a place's
sheet and panorama use the nearest grid place within 15 km, brought to the
place's elevation (temperature by 6.5 °C per km, pressure by the barometric
law). The area's card shows the forecast's age; removing the area removes it.

Open **Offline**. A frame appears on the map above the panel; move the map to
place it and choose its size (10, 20, 40 or 80 km across). The name is
optional (by default, the nearest place). Leave **Offline panoramas anywhere
in the area** checked to also save the terrain out to 150 km around it,
land cover, water and names. **Download** fetches map tiles through zoom 14 and
elevations through zoom 12 (with a one-tile margin for contours). Closer zooms
overzoom the saved tiles. Online, the map uses Mapterhorn's finer elevations
through zoom 14 where they exist (much of the Alps and Europe); elsewhere, and
offline, the service worker cuts each missing z13–14 tile from its parent, so
contours and 3D stay whole and keep the same levels.

Saved areas are drawn as blue frames while Offline maps is open, and always
when the device is offline. They are not "opened": the map
always prefers saved tiles, from any saved area (adjacent downloads join
seamlessly), then fetches online. Tiles viewed online are also kept in a
bounded browsing cache (about 9,000 tiles), so recently viewed places often
still show without a connection, and routes and trips are traced on them too.
The map only asks for tiles of its own zoom, while routing needs those of z14:
so, online, Terra quietly also keeps the z14 map and z12 elevations of the
places you look at from zoom 12 on, and 2.5 km around your position
(keep-ahead.js; not with the browser's data saver on). Only saved areas are
guaranteed: the oldest tiles go when the cache is full. While the
device is offline, Terra makes no tile requests to the network.

OpenFreeMap's [offline download terms](https://openfreemap.org/tos/) permit
at most 3,000 vector tiles and 50 MB per user-started download, with at most
four concurrent requests and an app-specific User-Agent. Terra limits each
download accordingly and uses the small `workers/terra-tiles` relay to set
that header reliably. Requests are pinned to the returned source snapshot.
Large regions can be saved as separate downloads. Panorama terrain comes from other sources
(Mapterhorn, the land-cover tiler, Terra's own data) and downloads eight files
at a time.

Saved areas share one store of files, keyed by what each file is (its source
address, with the map snapshot version), so overlapping and neighbouring areas
keep each tile once. A download reuses whatever is already saved, without a
request: a second area next to the first fetches only its new map tiles and
little of its panorama terrain, which reaches 150 km around. Each map tile
records its own OpenFreeMap snapshot, so a tile another area saved from an
earlier snapshot is reused too (as are the panoramas' water outlines). The
area's card gives the date of its map; when OpenFreeMap has a newer snapshot,
**Update map** fetches the current one for the area's older tiles (one
download within the limits above), then its panoramas' water outlines as far
as those limits allow (any left over are fetched by updating again). Every
saved area and panorama package that lists those tiles moves to the new
copies, so the old ones are removed. Each area lists
its files with their size and SHA-256 hash; a file stays while any saved area
lists it, so **Remove** deletes only what no other area uses. Every downloaded
file is checked, saved, read back and checked against its size and hash
(reused ones are checked when reused). An area appears only when all its tiles
(and panorama terrain, if requested) are complete; failed or cancelled
downloads leave nothing behind. While a download runs, the offer of a new
version of Terra waits (its button reloads the page); if the page is closed or
reloaded before the end, the next start says that the download was
interrupted. Areas saved by earlier versions, one store
each, are moved into the shared one when Terra starts. Each saved area has **Show**
(frames it beside the open sheet and blinks it three times in amber),
**Update map** (when OpenFreeMap has a newer snapshot),
**Add panoramas** (when saved without them), **Update panoramas** (when
saved before panoramas kept water outlines, lake colours and ice
temperatures), **Check** (re-verifies without
the network) and **Remove** (tap twice). Downloads retry transient network,
429 and 5xx errors up to three times, bound each request to 30 seconds, and can
be cancelled.

The tile relay is deployed at
`https://terra-tiles.marco-lombardi.workers.dev`; its address is in `config.js`.
It accepts the GitHub Pages app origin and local development origins. It
proxies only the fixed OpenFreeMap tile catalogue and bounded z0–14 tile
paths, without retaining user data. See its [deployment notes](../workers/terra-tiles/README.md).

## Panoramas

**Panorama** in the bottom bar opens the view from your GPS position (if the
location button has found it in the last five minutes), otherwise from the map
centre; **Panorama** in a tapped place's panel opens it from there. Opening it from a
summit or hut uses its mapped elevation for the eye when it is not below the
terrain model. The view appears as soon as the terrain is ready. Online,
land cover (rendered on the fly by its tile server, often the slowest
download) may follow: until it arrives the ground is coloured by slope. Names are
added a moment later ("Adding names…"), and while walking the previous labels
stay until the new position's are computed. The view first faces the skyline's
highest point, then turns to the highest named summit on it when the names
arrive, unless you have already turned it.

Terra uses Coelum's actual terrain builder, renderer, land-cover colours,
water and label-visibility algorithms (five rings to a 150 km horizon, with a
lighter mesh budget for phones). The sky and the lighting are those of the
current time (night is night: moonlit, or a silhouette under the stars).
**Light** opens a slider for any time of day, and a row of days: today and the next six, the forecast's range, so a panorama shows the forecast weather (air, snow, clouds) and the Sun of the day chosen; **Now** returns to the present. The thumb and the time follow the finger at once; the view (sky, shadows, air and snow) follows a moment later, a few times a second while dragging, and settles on release. The **play** button runs the time from the one shown, an hour a second, through the days to the end of the forecast; dragging the slider or **Now** stops it, and with the panel closed it goes on.

**Layers** in the panorama's bar sets the **Outline** (the skyline line; always
on over the camera), the **Sky** (Forecast or Clear), the **Ground**, the
towns' **Lights** (On or Off), and when their **Buildings** and **Streets** are
shown (Off, Night or Always): the same settings as Options › Panorama. At first
buildings show at night only, since by day a guessed height would hide real
mountains; streets show always.

**Ground colours** (Panorama in Options, or **Ground** under **Layers** in the
panorama: Cover, Rocks, Survey) colour the mountains by their land
cover (default) or by a geological map, in the two styles of the map's
**Geological map**: **Rock types** (one palette, legend in Options) or
**Survey maps** (each survey's own colours, with ISPRA's faults as lines).
Online, after the view (`geology-drape.js`): the service worker draws the
geological tiles as for the map — `tiles/auto/rocks-full` for rock types,
which also fills Macrostrat's vector units with the rock palette where the
map would draw them itself (`MACROSTRAT_ROCK`, evaluated in
`geology-tiles.js`), `tiles/auto/geology` for survey maps — at zooms
13/12/11/9/8 for the five rings (about 60 tiles), and a worker
(`geology-drape-worker.js`) resamples them onto each ring like land cover.
The renderer packs the colour into the ring's land-cover texture (class
byte | 128, then sRGB), so no texture unit is added; there it replaces the
cover, its vegetation tint and seasonal snow, under the same light. Water
stays water. Both styles are kept with the view while it is open. With geological colours, a long press
on the terrain also gives the rock there (type and formation, and its age:
the map's **Rock** lookup, `geology.js`) under elevation, distance and bearing.

With **Weather from the forecast** (Panorama in Options, on by default) the air of
the view follows the forecast for the chosen time: temperature, humidity and
pressure at the eye, and the haze from the CAMS aerosol optical depth (brought
to the scattering model's aerosol setting, swollen by the humidity), so a
clear winter morning shows far ridges sharp and a humid summer afternoon
softens them. The Light line shows the forecast temperature and humidity.

**Falling rain and snow.** The selected hour’s rain and showers (mm) and new
snowfall (cm) control density continuously, with finer drops for drizzle and
both phases for mixed precipitation. Particles follow the local 10 m wind in
world coordinates; turning the view changes their apparent direction.
Forecast visibility fades distant terrain during precipitation. Hourly amounts
are rendered as average rates, not exact shower timing. The independent layer
is capped at 30 fps, stops when the panorama/page is hidden, and stays still
with reduced motion. Clear sky and the live camera omit it. No forecast means
no invented precipitation. Falling snow does not imply ground accumulation.

**Snow.** With the same switch, the ground is snowy above the snow line of the
chosen hour: snow depths are fetched for a grid of 49 places around the eye
(42 km across, 7 km apart; offline, a saved area's grid), and the line is the
elevation that best separates the snowy places (3 cm or more) from the bare
ones, with a wider transition where they overlap. It lies 250 m higher on
south faces, is ragged with the ground's noise, leaves cliffs steeper than
about 50° bare, and shows half as bright through forest. The Light line gives
the line ("snow above 1450 m"). Beyond the first day or two the forecast comes
from coarser models, and the line is rougher. Glaciers (WorldCover snow and
ice) are always white.
**Clouds.** The same switch draws the forecast's cloud layers. A cloud
profile (cloud cover and height at 13 pressure levels from 1000 to 200 hPa,
wind at four, convection) is fetched for the place (rounded to 0.05°, kept for
offline use). Each hour, runs of levels with 10 % cloud or more become layers,
split into low, middle and high, each with its base, top and cover, and a kind
from simple rules: cumulus (cumulonimbus) where convection is forecast,
nimbostratus with steady rain, stratus or stratocumulus, altostratus or
altocumulus, cirrostratus or cirrus. Without a profile (offline), the point
forecast's low, middle and high cover give layers at typical heights. A shared
WebGL pass (`../js/cloudlayer.js`) follows each pixel's ray to every layer above
the eye and reads a noise field there, anchored to the ground, stretched along
the wind for cirrus and carried by the forecast winds (their integral, so the
pattern drifts smoothly with time). Between forecast hours the layers are
interpolated (heights, cover and wind; a layer that appears or goes away
fades), so clouds change smoothly as time runs. Cover also varies across the
view: a coarse grid of low, middle and high cover 200 km wide (7 × 7 places,
33 km apart) around the eye shifts each layer's cover locally, keeping the
forecast's at the eye. The field is cut so that the cloudy
fraction equals the forecast cover: where, and the shapes, are only plausible.
Opacity grows with the path through the layer (veils thicken toward the
horizon) and fades with the haze. The light is the same physical sky as the
terrain's: sunlight reaching the layer's height (high clouds stay pink after
sunset), the sky's light, the light let through a thick base, silver linings
near the Sun. The clouds hide the stars, Sun and Moon, and change the
terrain's diffuse light (expected values over the cover).
The Light line lists the layers in WMO abbreviations (Cu, Cb, Sc, St, Ns, Ac,
As, Ci, Cs) with their cover.

Each layer is a slab between its base and top, and each view ray is followed
through it up to the terrain (the terrain renderer draws the clouds in their
own pass, at reduced resolution while moving, reading its depth): so a layer
below a summit is a sea of clouds with the peaks rising out of it (its sunlit
top seen from above, gently undulating), a layer you stand in is fog, and
clouds hide the mountains behind them and the mountainsides inside them.
Distant clouds turn toward the sky's light with the haze. The terrain gets
the clouds' shadows: each point looks through the same pattern toward the
Sun, so shadows match the clouds above (and drift with them). Heaped clouds with height
(cumulus, cumulonimbus) are stepped through: each heap is a dome on a flat
base, its height from the same field (with smaller bubbles on top), its
density thinning toward the surface so edges are wispy; lit more on its top
and its sunward side. Other kinds are thin shells; all use gradient noise
with turned octaves (no grid) plus a large-scale field that gathers them
into patches; heaped kinds add cellular noise that makes separate heaps. Without a forecast (offline and none saved for the
place) the standard clear air is used.

The sky uses Coelum's physical scattering model, the same one that hazes the
distant terrain, so far ridges meet a matching horizon; it is never shown
darker than a moonless night sky. The Sun and Moon (with its phase, its map
once zoomed in, and a halo) and the planets Mercury to Uranus come from
Coelum's ephemerides (series fitted to JPL's DE441); the 5,064 stars to V 6 come
from `stars.js`, generated by `tools/terra-stars.mjs` from Coelum's catalogue.
Stars and planets appear when they would be visible to the eye: the limiting
magnitude follows the local sky brightness, the Moon's light and extinction
near the horizon. Light pollution brightens the night sky and the clouds over it, and hides
stars, as in Coelum (`../js/skyglow.js`): the level of the place comes from the Light
Pollution Atlas, a file of some 100 kB for 5° that is then kept; until it is there, or offline
without it, the sky is dark. Planet names follow the **Labels** button. The sky is drawn
behind the terrain on the same canvas, which is opaque. **Skyline outline** in
**Options** draws the terrain's profile as a thin line. Labels are stacked above their points with
leader lines (peaks with elevation, towns, lakes and rivers, huts) and can be
switched off with **Labels** or by kind in **Options**. Tap a label for its
elevation, distance and bearing, **Show on map**, or **View from there**. A
compass scale runs along the bottom. The magnifier at the top right searches
the summits, places (towns, localities, farms, quarters) and huts visible from
the viewpoint, and nothing else: for any other name, lakes and passes included,
it answers “Not visible”. Localities and the huts of Terra's own files, which
have no label, are tested against the terrain when the search opens (about a
second, once for each view). Choosing a result turns the view to it,
selects it and rings it in gold. With the Compass or the camera on, the view
stays the phone's: a red ring with an arrow leads to the place, with the degrees
left, as in Coelum (`js/guidemarker.js`, shared). The ring stays, also when
they are turned on or off, until its card is closed or something else is tapped.

Drag to look around, pinch or scroll to zoom; arrow keys and +/− work on a
keyboard. **Compass** turns the view with the phone (hold it upright; iOS asks
for permission). **GPS** follows your position smoothly (`glide.js`):
fixes are filtered, and the eye glides after them, 2 m above the ground, within
the terrain already built. The renderer subtracts the eye's movement from every
vertex (`shift`), so the perspective and what hides what are exact; compared
with views built on the spot, the skyline is within 0.05° on average up to
200 m, and the ground 10 m away within about 0.4° up to 100 m. Standing still,
the eye rests until the filtered position leaves a dead band of about the
accuracy. A new view is built every 100 m (or the fix accuracy, if larger), at
least five seconds apart, and where you stop, more than 20 m from the last one
(2 m with the skyline outline, which is traced for one eye and hidden while
moving). Names move with the eye; which are visible is found again with each
view. Fixes worse than ±100 m wait, and fixes coalesce while a view is being
built. Within
1 km of the view shown, the new view is prepared out of sight and replaces it
complete, without messages (only problems are told, once): the first view's
land cover is awaited, lake colours already sampled are carried over (new
lakes hold a view back at most 3 s), and shadows, names, geological colours
and the forecast stay until the new ones come. A view that fails online is
tried again after 30 s. The
eye is 2 m above the terrain model's ground; **Height** raises it, as from a
tower, a drone or a balloon, up to 1,000 m (slider, finer near the ground, or
10 / 30 / 100 / 300 / 1000 m; **Ground** returns; the title then shows the
eye's height, and the button an outline). The view follows the slider at
once: the terrain already built is drawn from the higher eye (its positions,
heights and water levels are relative to the eye, so they move down by the
lift in the shaders; shadows, sky visibility and water features do not
depend on the eye and are kept). Names, their visibility and the skyline are
traced again from the new height when the slider rests (labels move with the
view meanwhile; the skyline outline waits), and the sky and refraction use
the raised eye. The terrain still ends 150 km away, which can show from high
up over flat land, and GPS keeps the height while walking. On phones the
panorama's buttons show their icon above a short label, so five fit. The
phone's back gesture or Escape returns to the map.

**Photos with the outline** (`pano-photo.js`). With the camera on, the
**shutter** takes what the camera shows, with the phone's attitude and lens at
that moment, and freezes it under the outline. A photo taken earlier is opened
with Options › **Outline a photo…** (or pasted, or dropped on the page). Either
way there are two tabs. In **Line up**, one finger moves the outline and two fingers
only look closer, so that it can be matched in detail. Drag it onto the photo; where
it matches, tap it: that point stays fixed, and a drag elsewhere then sizes and tilts
the outline about it. A second tap frees the point; with two or more, they decide how
the outline lies, and each can be dragged. With an approximate place, drag summits'
dots onto the summits in the photo instead. **Undo** goes back one change at a time,
**Reset** frees all points and undoes size and tilt. A double tap shows the whole photo
again (or, if it is, undoes size and tilt).
In **Names**, tap a summit or place to add or remove its name; small dots mark
those without. Up to the first tap the names are as many as there is room for; then they
are those you see. A name chosen is always shown: beside or below its point if there
is no room above. **Choose names** lists everything in the photo, from left to right, and **All**
shows or hides them together. The tab breathes until the names have been found, and
**Save** waits for them. **Outline** switches the line off. **Save**, at the top right, makes a JPEG with
the place, direction and time in its EXIF data, as it looks on the screen, shares
or downloads it, and ends. The names are part of the saved picture: to change them
later, save it also without names and outline, and open that one with **Outline a
photo…** (it starts from the saved place, direction and lens; only its tilt
must be set again). A shutter photo has the video's resolution (about
1920 × 1440), and is seen from the ground (**Height** returns to 2 m); for a
sharper one use the phone's camera app. The arrow at the top left leaves without saving (it asks first if there are changes),
back to the camera.

Where panoramas come from:

- **Inside an area saved with panorama terrain**: entirely offline. Sources
  live in a separate `terra-terrain-<id>` package with a SHA-256 inventory;
  reads are cache-only, even online, so a missing or corrupt source fails
  explicitly instead of silently using the network. The downloader covers
  every position in the area (each ring's square around every point, plus all
  lower DEM fallback levels, water polygons and name catalogues). It also
  saves the OpenStreetMap water outlines of the inner rings (OpenFreeMap tiles,
  mostly the saved map's own; new ones come through the tile relay within
  what is left of the download's OpenFreeMap limits, else the views keep the
  DEM shoreline), each lake's Sentinel-2 colour (sampled once per area;
  lakes another saved area sampled are reused) and the season's temperatures
  at the area for lake ice (up to the forecast's last day at download time;
  offline, the nearest saved area's within 40 km). Areas saved earlier lack
  these (their views still work, with the DEM shoreline and modelled colours):
  **Update panoramas** downloads the package again with them.
- **Anywhere else, online**: the terrain is downloaded as in Coelum (and kept
  in Coelum's shared terrain-tile cache). Lake colours, once sampled, are
  remembered on the device for a year (also by Coelum), so later panoramas
  nearby do not wait for them.
- **Elsewhere, offline**: the panorama explains that the place is outside
  offline coverage.

After dusk the panorama shows the lights of towns (`js/nightlights.js`). They
are plausible, not surveyed: lamps are spaced along the OpenStreetMap streets
within 4 km, where ESA WorldCover has built-up ground, and farther out are
spread over the built-up ground itself. How far apart (22 to 36 m by kind of
street), how far from the middle of the street and how often in a single row
(about three streets in four) were measured with `tools/street-lamps.py` on the
some 28,000 lamps that OpenStreetMap has in 13 European cities where it maps them
well (© OpenStreetMap contributors, ODbL); few service ways are lit. Terrain hides them, and so do
the OpenStreetMap buildings within 4 km, also where these are not shown. Shown
(from dusk, or by day too), they stand solid in the view, in the light of the
Sun, the sky and the Moon and in the mountains' and clouds' shadow, and cast
their own on each other and on the ground (within about 1 km), with roofs whose shape is a guess from the
outline (`js/roofs.js`: gables, hips, some flat) and doors toward the street,
and the names of what is behind them are left out (not over the camera). Their
fronts (`js/facades.js`) are invented, in the style of the building's kind and
place: old towns, houses, blocks of flats, works, churches, sheds, greenhouses
and public buildings differ in colours, windows, shutters, shops and balconies,
and the few colours in OpenStreetMap are kept. Storeys are OpenStreetMap's
where it has them (some 10,000 in Trentino, in the files of the heights), else
as high as they usually are there. A door takes the place of a window and is as
high as those beside it. Most shutters close at dusk, more as people go to bed;
some stay ajar or tilted. The windows are lit by the hour like the
others, and walls and streets catch the light of the lamps near them. Most have
no height in OpenStreetMap. In Trentino they get it from EUBUCCO
(`js/buildingheights.js`, `data/building-heights/`): first the Province's own
survey, to the top of the roof, for about two thirds of the outlines; then
OpenStreetMap's; then EUBUCCO's estimate for that building. Saved areas keep
these files too (those saved before need **Update panoramas**). Elsewhere the
height is estimated from the known heights within
some 150 m and from how densely the ground is built (two floors where houses
stand apart, four in a dense centre, one for sheds). Where a kept landscape
has no outlines, invisible houses strewn over the built-up ground hide a
likely share of the lights. Rise and set times never count buildings. The ground
shows the OpenStreetMap streets within 4 km in asphalt with its pavements, paving,
gravel or railway ballast. Windows are placed on the OpenStreetMap building outlines, or over
the built-up ground farther out, and are lit by the hour: most go dark between
22 and midnight (the device's clock, or the Sun's time at places far from its
time zone). Each keeps its colour however bright it is. Some street lamps are still the old
orange sodium ones, in whole quarters (`sodium`, a guess too), the others white; windows are
mostly warm, of uneven brightness. Sodium ones look more golden from afar. What carries the
lamps within 1.1 km follows from the street and its houses (`js/lampfixtures.js`). Where houses
stand less than 16 m apart, most lamps are on brackets on the walls, or hang from a cable
between two houses; a mast is set only where it stands clear of every roadway, and else
the lamp goes on a wall or a cable, or is moved along the street. Large roads mostly have lamps on both sides in turn,
pedestrian streets lower lanterns, globes or columns. How often each is
used was measured with `tools/lamp-mounts.py` on some 5,400 lamps that OpenStreetMap has in Bologna,
Bolzano, Grenoble, Madrid and Ljubljana (© OpenStreetMap contributors, ODbL), with fewer
cables than there, as half of those lamps are Bologna's; the shapes of the lanterns are invented.
Where the houses are not shown, a wall lamp gets a mast and a cable hangs between two.
These are drawn within 450 m. Lamps light the ground under them, where a mast casts its shadow
(not where a house that is not shown hides the lamp: light from nowhere);
near ones dazzle, with a glow around them, wider in rain, snow and fog, and light the
flakes and drops near them. Wet asphalt mirrors them, and snow throws more of their light
back (`../aer/README.md`). Windows
closer than some 800 m fade out where the buildings are not shown, as they would hang in the air.
Lakes and the sea mirror the lights near the shore as streaks that
follow the wind. In the shelter of a mountain a lake is smooth; the wind comes
back over it in patches, more of them farther from the shore. They need no download beyond the water outlines' tiles, so saved
areas have them too.

Individual trees are not modelled. GPS updates run while the
app is open; this is not background route recording.

## Advanced: import a region

Open **Offline maps → Advanced: import prepared map archives**, give the
region a name, and choose both files:

- An MVT **PMTiles v3** archive using OpenMapTiles layer names. Required
  layers are `transportation`, `landcover`, and `water`; additional layers
  used by the style are `landuse`, `park`, `building`, `waterway`, `water_name`,
  `transportation_name`, `place`, `mountain_peak`, and `poi`.
- A **PMTiles v3** archive of **512 px Terrarium PNG or WebP** elevation
  tiles, covering the whole vector region **plus neighbouring DEM tiles**.
  Do not substitute Mapbox terrain RGB. Header validation cannot determine
  pixel encoding when the archive has no `encoding` metadata.

Alternatively enter URLs for **prepared regional** archives with CORS enabled.
Terra downloads the complete files. Do not enter a planet archive URL. For
very large regions prefer file import, which avoids buffering a network
response in memory. Regional files remain seekable Blobs in IndexedDB;
PMTiles reads byte ranges without loading a whole archive into JavaScript.
Saving the map, elevations and region record is one atomic transaction.
Failed or canceled downloads do not appear as saved regions.

Once saved, the region's map, relief and contours appear automatically
wherever it covers the map, online or offline (it has no panorama terrain;
use a downloaded area for offline panoramas). The geolocation button uses device GPS;
it does not require the map server.

Regions can be switched, exported back to two original PMTiles files, and
removed. Browser quotas and eviction policies still apply: Terra requests
persistent storage, but keep the original files. The app shell must finish its
first installation before going offline. Installability varies by browser;
Terra has its own icon (SVG, plus PNGs for iOS and Android home screens);
no store-specific packaging is included.

## Prepare large regions

Use [Planetiler](https://github.com/onthegomap/planetiler) with its default
OpenMapTiles profile, a [Geofabrik OSM extract](https://download.geofabrik.de/)
covering your area, and the [PMTiles CLI](https://docs.protomaps.com/pmtiles/cli).
Install the native executables and put `planetiler` and `pmtiles` on PATH.
The helper does not install software or overwrite existing archives:

```sh
python3 tools/terra-region.py \
  --osm /path/to/nord-est-latest.osm.pbf \
  --bbox=10.4,45.6,11.4,46.4 \
  --output /path/to/terra-garda
```

Add `--dry-run` to review the two commands. Planetiler builds a vector archive
through zoom 14 from the OSM extract (overzoomed for closer viewing). It also
downloads its auxiliary datasets. The elevation step extracts the same region
with a 0.2° margin from Mapterhorn's z0–12 planet archive using HTTP range
requests. It does **not** download that entire archive. This is roughly 10–20 m
DEM pixel spacing in mid-latitudes; it cannot represent every small landform.
Preparing big vector regions can require substantial RAM, disk space and time.
The helper rejects antimeridian-crossing regions; use two separate regions.

Mapterhorn's [official extraction instructions](https://mapterhorn.com/data-access/)
also describe optional z13–17 regional archives and merging with the z0–12
baseline for finer DEMs. Preserve the baseline and extract with enough padding
for contours to sample neighbouring tiles. Prefer server-built regional packs
for a public catalogue; this first version has no hosted catalogue.

No bulk downloads use `tile.openstreetmap.org` or public Overpass instances.
OSM's [standard raster tile policy](https://operations.osmfoundation.org/policies/tiles/)
prohibits offline prefetching, and raster paths would not be recolorable.

## Map rendering on phones

The map caps its drawing density at 1.5 pixels per CSS pixel (on a 3× iPhone
this draws a quarter of the pixels). Existing contours move with the map
during gestures; new contour extraction waits until movement ends. One contour
worker serves all areas. While the panorama is open the map is hidden and GPS
updates do not move it; closing the panorama applies the latest position. The
adapter in `contour-actor.js` implements the vendored maplibre-contour 0.1.0
worker protocol; run its browser checks when upgrading that dependency.

## Dependencies and attribution

Weather: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0, free for
non-commercial use), from MeteoSwiss, DWD, ECMWF and other national weather
services; aerosols from Copernicus CAMS. Commercial use needs an Open-Meteo
subscription or a self-hosted instance (only `../js/weather.js` changes).

Rain radar: Radar-DPC, Dipartimento della Protezione Civile (CC BY-SA 4.0);
EUMETNET OPERA composites (CC BY 4.0).

Worldwide search: [Photon](https://photon.komoot.io/) public API by komoot
(OpenStreetMap data, ODbL), fair use only; the typed query is sent to komoot.
A self-hosted Photon needs only `PHOTON_URL` in `search.js` changed.

Phone numbers and addresses: [Nominatim](https://nominatim.openstreetmap.org/)
(OpenStreetMap data, ODbL), at most one request a second; the opened place's
name and position are sent (`contacts.js`).

Vendored browser distributions, with no runtime CDN dependency:

- MapLibre GL JS **5.14.0**, BSD-3-Clause: `vendor/maplibre-gl.js`, `.css`,
  `maplibre-LICENSE.txt` (from unpkg's npm distribution). Local patch: the
  color-relief shader decodes each DEM texel before bilinear interpolation;
  filtering encoded Terrarium RGB values creates coastal stripes in WebKit.
- PMTiles **4.3.0**, BSD-3-Clause: `vendor/pmtiles.js`, `pmtiles-LICENSE.txt`
  (unpkg npm distribution; license from the upstream repository).
- maplibre-contour **0.1.0**, BSD-3-Clause plus included notices:
  `vendor/maplibre-contour.js`, `contour-LICENSE.txt` (unpkg npm distribution).
- jsQR **1.4.0**, Apache-2.0: `vendor/jsqr.js`, `jsqr-LICENSE.txt` (npm
  distribution, unchanged), to read QR codes; loaded only when scanning.

Stars: AT-HYG v4.0 (David Nash, CC BY-SA 4.0) with Hipparcos V and B−V, via
Coelum's catalogue; `stars.js` is under CC BY-SA 4.0.

Map data © OpenStreetMap contributors, ODbL; OpenMapTiles schema credits;
elevation © Mapterhorn and its [underlying sources](https://mapterhorn.com/attribution/).
Aerial photos: Esri, Maxar, Earthstar Geographics and the GIS User Community;
AgEA orthophotos (Italy), CC BY 4.0;
© swisstopo; basemap.at (CC BY 4.0); © IGN (Licence Ouverte 2.0); PNOA © IGN
España (CC BY 4.0); Orthophoto 2023 © Autonomous Province of Bolzano. The map
shows the credit of the imagery around its centre; all credits are in Map layers.
Supply the corresponding licensing/provenance when distributing archives.
Imported archive attribution is shown as plain text in the saved-region list.

## Verification

```sh
node tests/terra.mjs
node tests/terra-relay.mjs
node tests/terra-walking.mjs
node tests/terra-map-performance.mjs
node tests/terra-route.mjs
node tests/terra-follow.mjs
node tests/terra-slope.mjs
node tests/terra-share.mjs
node tests/terra-offline-route.mjs
node tests/terra-log.mjs
node tests/terra-trail-match.mjs
node tests/terra-trip-times.mjs
node tests/terra-edit-trace.mjs
node tests/terra-places.mjs
node tests/radar.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-download-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-walking-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-map-performance-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-follow-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-slope-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-share-browser.mjs
node tests/terra-walk-pace.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-pace-browser.mjs
node tests/terra-trip-log.mjs
node tests/terra-trip-photos.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-trip-photos-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-photos-browser.mjs
node tests/terra-friends.mjs
node tests/terra-groups.mjs
node tests/terra-qr.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-friends-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-offline-route-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-cached-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-record-browser.mjs
PLAYWRIGHT=/path/to/playwright-core node tests/terra-edit-browser.mjs
```

The browser check uses synthetic vector and elevation archives and blocks
external map requests. It exercises paired import, map rendering, contour
generation through the service worker, independent path colors and persistence,
offline reload, tap details (archive names stay text), saved places (favourite,
marker, list filters, edit, two-tap removal, GPX export and re-import), export,
cancellation/failure behavior and deletion. `terra.mjs` also checks path
classification and that every style expression keeps `zoom` at the top level. It does
not establish geographic completeness or real-world DEM accuracy.

The download integration check exercises the user-facing area downloader,
four-request limit, stored tile hashes, missing-tile rollback, an online
panorama from a tapped point (Coelum's builder/renderer, camera and light
controls), and an offline reload served from saved tiles without any provider
requests, where a panorama outside panorama coverage is refused and a route
is computed on the device with its profile, and an imported two-part GPX track
is shown, exported and cleared, and a position log of 275 fixes (a walk, a
break, routed stretches back and a car ride) is rebuilt with its statistics.
`terra-log.mjs` checks the log's throttling, trips (pause, join, legacy grouping), GPX, the joining of routed legs (spur cutting, staying put, detours), and the track
statistics on a synthetic day with hundreds of fixes.

`terra-route.mjs` checks the on-device router on synthetic tiles (decoding,
joins across tile edges, simplified junctions, one-way streets, private ways,
snapping past isolated stubs, bridges) and the route figures (climb
hysteresis, walking-time models, the cycling model, GPX) and the track import
(GPX, KML, KMZ, joining parts, simplification, export).
`TERRA_MOUNTAIN_SCREENSHOT=/tmp/terra.png` captures the offline map.

The walking tests compare regional source plans with Coelum's actual per-view
request planner at boundaries/interior points and several latitudes. They also
exercise GPS coalescing, jitter/accuracy rejection, adjacent areas and watch
cleanup. The browser check upgrades an older map, rejects an incomplete
upgrade, removes Coelum's caches, reloads offline, and rebuilds at the center,
a GPS position with different sampled ground elevation, and the area's edge.
It checks that no tile, water or name source is requested from the network and
that leaving/re-entering coverage cannot relabel a stale view as current.
`TERRA_WALKING_SCREENSHOT=/tmp/walking.png` saves a synthetic walking view.

The map performance browser check uses a 390×844 viewport at 3x density,
checks contour deferral and that a single contour worker serves all areas, and reports frame timings at both
drawing densities. Set `TERRA_BROWSER=webkit` to exercise WebKit, `CHROME` to
override the selected engine's executable, and `TERRA_MAP_SCREENSHOT` to save
the map. Optional `TERRA_PERF_VECTOR=/path/to/tile.pbf` substitutes a denser
OpenMapTiles fixture. Requests stay local. Desktop WebKit timings do not
establish performance on a physical iPhone.
