# Aer

Each place's own skyline under the sky to come, and the weather on a quiet map
of Europe. No account, no key, no advertising.

**Six views**, chosen in the bar at the bottom. **Forecast**: the panorama,
always at the top, and under it the hours and the days, which scroll. **Map**:
the map on the whole screen, with the time under it.
**Stations**: the nearest weather stations. **Almanac**: the Sun and
the Moon of a day. **Climate**: how the weather of the place has changed over many years. **Options**: the language, the starting place, the colours, the units, yesterday, more rows under the hours, and
the **Credits** page, with the sources and how to read the forecast. Aer opens on the forecast;
the map is loaded only when asked for.

**One time for everything.** Scroll the strip of hours and the map, the
panorama and the numbers follow: the sky to the minute, the numbers by the
nearest hour. With the map the strip
stops only at the times that map has: every hour, every 3 for the totals of 24
hours and the snow, every 3 or 6 further ahead (`findStops`); the other hours
are faint. Tap a day for its noon and its
chart (again to close it), ▶ to let time run, **Now** to
come back to the present, which the sky then follows every minute. Hours are those of the place.

**Hours**: under each one, as in Terra, the temperature and how warm it feels,
the rain and its chance, the wind and its gusts, the UV index and the European
air quality index (CAMS, about five days). The freezing level, the humidity and
the visibility can be added in the options. How warm it feels comes from
Open-Meteo's best model, moved by as much as the median or the chosen model
differs from it in temperature (a chosen model's own is used where it has one).

**Air of an hour**: a tap (not a swipe) on the coloured number of the air goes to
that hour and opens its air quality under the strip: the European index and the pollutant that sets it, then PM2.5, PM10,
NO₂, O₃, SO₂ and dust in µg/m³, each over the colour of its own class (dust has
none). It follows the time, and is away at hours without it; another tap on the
same number, or Enter, closes it, and whether it is open is remembered. All of it comes with the forecast already
loaded.

**1h / 3h**, over °C: with 3h a column stands for three hours, those nearest to
hours 0, 3, 6… of the place's clock (`everyThird` in `app.js`). Rain is their sum,
its chance and the gusts are the highest, the sky is that of a thunderstorm or of
the wettest hour; the rest is of the hour written. The time still runs through
every moment, with the same time for a column when played, so three times as fast.
Under the map there is always a column an hour.

**Chart of a day** (`daychart.js`): temperature, precipitation and wind hour by
hour under the day's row, each on its own scale. Lines and bars are the forecast
shown; what will be measured is within the darker shading and the thicker strokes
68 times in 100, within the lighter and the thinner 95 (see Confidence intervals);
gusts are dashed. For the days that have it, the air quality index is under them in
the colours of its classes, with the pollutants of the hour shown. Tap it, or move a finger along it, to go to that hour. Where
the day's amount is of the ensemble (see Model), a note says how few models there are.

**Rain** (map): the colours are the amounts expected by the finest forecast
that fills the view, from a light blue at 0.1 mm/h to red at 50. The holes are
the uncertainty: certain rain is solid, and the fewer of an ensemble's forecasts
have rain, the more holes there are. Around the Alps these are MeteoSwiss's, hour
by hour, averaged over about 10 km: 11 of ICON-CH1 for a day and a half, then 21
of ICON-CH2 up to five days; elsewhere and later ECMWF's 51, every 3 or 6 hours. The ground covered goes from nothing at a
chance of 10 % to all at 95 %; rain of the finest forecast keeps at least 35 %.
Where rain is possible but that forecast is dry, the colour is the lightest
blue. After about a week there are no amounts any more, only the chance, up to
15 days ahead. The percentages of a place are read from the same forecasts.

**Time on the map**: under a finger, or played, the time runs freely; let go
or paused, it rests at one of the times of the map. Maps that change smoothly
(`BLENDED` in `app.js`: temperature, freezing level, wind, pressure, snow
depth, air quality, sea) are drawn in proportion between two steps up to 3
hours apart (12 for the sea temperature), and rest at every hour too; the hours
without a step of their own are a little fainter. The others show their nearest
step: between two, a shower would fade in one place and appear in another.

**Two maps together**: a map held down in the list (or clicked with Shift or
Cmd) is added to the one shown; a tap on any shows that one alone, and the second
map's own button takes it away. `arrange` in `fields.js` says how each is shown,
whichever came first. Wind arrows, stations and the moving wind (then without its
colours, except with the pressure) go over the colours of the other; rain, forecast or
measured, goes over clouds, fog or the satellite; of any other two the smoother, or the
more used to be read so (`LINED`: pressure, then freezing level, temperature, sea…), is shown by
lines of equal value with a light edge, and the other by its colours. The lines
(`contourFeatures` in `pressure.js`) are drawn through a lattice of 8 pixels, as the
forecasts are finer than that from afar and coarser from near; their step is one
of a few (`stepsOf` in `units.js`, in the unit shown), so that they are on average 60
pixels apart or more. Both maps show one time: that of the picture, with the radar or the satellite
(together, the radar leads); now, with the stations; otherwise the strip's, which rests at the
steps of the map that does not change smoothly. Where a map has no step at that time its
nearest is shown, and the legend says which.

**Rain radar** (map): what radars measured in the last two hours, every 10
minutes, and 90 minutes ahead along the rain's motion (`../js/radar.js`,
described in Terra's README), with a strip of times of its own; **Now** is the
latest measure. The time of the other maps stays what it was.

**Satellite** (map): what Meteosat saw in the last two hours, every 10 minutes
and about half an hour late, on the same strip. EUMETSAT's GeoColour: natural
colours by day (snow is as white as cloud); by night high cloud in white, fog
and low cloud in blue, over a fixed picture of the towns' lights. EUMETView
slows down a client after some twenty requests, so each moment is one picture
a little larger than the view, not many tiles. The Americas, eastern Asia and
the poles are out of its sight.

**Lightning** (over the radar and the satellite): crosses where Meteosat saw
flashes, red in the 10 minutes before the time shown, orange in the 20 before
those; none on the radar's forecast. It comes about 15 minutes late, so the
radar's latest picture has the lightning there is. One small picture for every
10 minutes, of two times in a list: EUMETView merges a list (up to about ten
times), but of an interval `a/b` it gives only the first.

**Rain in 24 hours**, **Fresh snow in 24 hours** (map): the totals of the 24
hours from the time shown; the legend says which. Fresh snow is
0.7 cm for each mm of water, as it falls: it settles and melts later. Up to
about six days ahead.

**Thunderstorms** (map): possible, likely or expected within about 10 km, by
Terra's rule (`stormLevel`): the lightning index of ICON-2I, for three days,
and storm energy where rain is expected; ECMWF, after it and outside its map,
has only the latter.

**Gusts** (map): the strongest of the hour before, in km/h.

**Fog** (map): fog (visibility under 1 km), poor visibility (under 5 km) and
low overcast (low cloud over about 80 %), as in Terra but fading from one to
the next (`fogField`): the visibility
is ECMWF's, 20 km coarse, the low cloud the finest forecast's.

**Freezing level** (map): the highest 0 °C above the sea, from ICON-CH1 (every
hour) and ICON-2I, then from ECMWF's temperatures at five pressure levels
(`freezingLevel` in `../terra/live-fields.js`).

**Sunshine in 24 hours** (map): ICON-CH1's own hours; for the others the share
of each step is taken from the direct light on a surface facing the Sun, from
none at 130 W/m² to all at 520 (`sunShare`, fitted to ICON-CH1, which has
both). The mountains cast no shadows in it.

**Pressure** (map): isobars at sea level from ECMWF's 25 km fields, every
4 hPa, every 2 from zoom 5.5, with the centres of highs and lows
(`pressure.js`): the field is first smoothed, and a centre is the highest or
lowest place within 450 km by at least 1 hPa.

**Air quality** (map): the European index of the hour (2025 classes of 20
points), the worst of PM2.5, PM10, NO₂ and O₃ from Copernicus CAMS (10 km,
every 3 hours, four days), like the number under the hours but without SO₂.
**Saharan dust**: CAMS's, near the ground, from 5 µg/m³. **Pollen**: the class
of the 24-hour mean, the worst kind or one of alder, birch, grasses, olive,
mugwort and ragweed, each only in its season; classes of MeteoSwiss (2024),
for the olive of the Spanish network (`POLLEN` in `../terra/live-fields.js`).

**Waves** (map): the significant height in colours and arrows towards where
the waves go; **Sea temperature**: of the surface. Both from Météo-France
(Copernicus Marine), 9 km, a week ahead, every 3 and 12 hours.

**Wind** (map): arrows at 10 m above the ground, or at 1,500 to 4,000 m above
the sea (every 3 hours; empty where the ground is higher), longer for
stronger wind up to about 150 km/h, on one scale for all heights (`arrows.js`, their shape in `../terra/wind-arrows.js` with Terra; also for the waves and for the maps of any model;
the legend has the same arrows). **Wind in motion**: the same as particles drifting over its
speed in colours (Terra's `windParticles`); it rests after three minutes
without a touch, to spare the battery.

**Temperature** (map): 2 m above the ground of the forecast's own terrain,
in colours. On all maps the mountains are faintly shaded
(Mapterhorn's elevations). The number of a place is another: see Model.
**Clouds**: a veil as dense as the cover, darker for
low cloud. **Snow**: the depth on the ground, in centimetres. Like the wind,
these reach about a week ahead.

**Weather stations** (map, and a view of their own): what is measured,
not forecast. The map has a number for each station of one quantity at a time
(temperature, wind, gusts, rain of the last hour, humidity, pressure at sea level,
snow depth), from zoom 5.5 in; those more than two hours old are faint. The
view lists the 25 nearest, asked for only when it is opened, with their distance, direction, elevation and
how much higher or lower than the place they are (than the ground of its
skyline, once known). A tap opens a station: all that it measures, the chart of
its last 24 hours, its records, the means of each month (of each day's
lowest and highest, over the last 30 full years), and what this day of the year has been. A station without a series of its own has the records of the most
alike one within 60 km (25 m of height count as 1 km), and its sheet says so.
Measurements are as the networks send them: only what cannot be is left out.
An elevation with ≈ is that of a terrain model.

**More maps** (under *Other*, with the stations): any forecast of any of some
sixty models, on a page of its own in the list of maps. One chooses the model (those that
suit the place first; *Alps, Italy, world* takes the finest there is at each place) and
what to see; only what the model has is listed, with the rare things under *All the others*.
A tap shows one map; **Add a map** (+), at the foot of the page, has the next one chosen go over those shown, up to three, of
which one is in colours at first and the others are lines or moving wind. (Held, or with Shift, one is added too.) Under *Together* are
ready-made sets, such as the temperature at 850 hPa with the height of 500 hPa. Where a map has
several heights, its level can be changed from the map too. They are shown by themselves, without Aer's
other maps, the radar, the satellite or the stations: choosing either takes the place of the other. There are none for days
gone by. The last 16 fields loaded stay for when there is no connection. Left out: single members
of ensembles, older runs, the levels of the models' own grids and the steps of 15 minutes. A few rare names are in English only.

Two models are special. **ECMWF, weeks 1 to 6** has one map for each week, Monday to Sunday (UTC), chosen with a
button instead of the strip: how much warmer, wetter or sunnier than usual, how likely that is, how
unusual (ECMWF's index from −1 to 1), and the means. The file gives the beginning of each week. **ECMWF IFS** and **AIFS, 51 forecasts** (Europe, 15 days)
have maps of all forecasts together, reckoned in the browser (`members` in `../js/omweather.js`): the middle one and the
1 in 10 lowest and highest, the uncertainty (standard deviation), and chances of frost, heat and strong gusts; of AIFS,
which has steps of 6 hours, also of 1 to 50 mm in the 24 hours that follow. Each map reads 51 forecasts (the last
204), 1 to 7 MB and some seconds, so none are fetched ahead. The chances are as the forecasts say, not corrected by what happened before.

**Almanac**: for the place and any day, to the minute, sunrise and sunset, the
beginning and the end of civil twilight (Sun 6° below the horizon), solar noon
and how long the Sun is in view; moonrise and moonset, the Moon's phase, how
much of it is lit and its age at noon, and the dates of the next phases. Rise
and set are over the panorama's skyline, without trees and buildings: the
first and the last sight of the upper edge. When a ridge hides the Sun or the
Moon in between, for two minutes or more, that is a line of its own. It opens
on the day shown in the forecast. Under the two cards a chart has the Sun through the
whole year of that day: the hours it is in view over the skyline, and paler those
when the mountains hide it; a tap (or a drag, or the arrow keys) marks a day with a
bar and tells its sunrise, its sunset and how long the Sun is in view. The skylines of the last 12 places are kept
on the device, and there it works without a connection.

**The past**: the button with the clock beside the time goes back to any day and hour,
and a bar with the day, ‹ and › moves from there by a day; **Now** comes back. The forecast is then the
newest there was at that moment, from that hour on for a week (`../js/weatherpast.js`), and the bar
says of which runs. What is archived (Open-Meteo) decides how true that is:

- since April 2026 every run of all the models: the medians, the terrain's correction and the
  intervals are as in the present. A run counts from when it was published, 2 to 6 hours
  after its start, not from its start (`runsAt`);
- since March 2024 the runs of ECMWF alone;
- since 2017 no runs, but each hour as it was forecast shortly before (ECMWF alone until November 2022).
  Such a week is better than any forecast of that day was, and the bar says so.

The chance of rain, the air quality and the maps do not go back.
The **stations** show what they measured at the time chosen, in the list and on the map, and
a station's sheet the 12 hours before and after. How far back depends on the network: Lombardy, South
Tyrol, MeteoSwiss, GeoSphere, Catalonia and the airports have years or decades, Trentino a week, Veneto two days,
Japan and MeteoHub about nine days (older data there need an account). For the rest there are the national stations
of Meteostat, hour by hour, without the forecasts that fill its gaps.

**Climate** (`climate-page.js`, `climate.js`): two periods side by side, at first 1961–1990 and the last 20
years, for the whole year or a season: mean temperature, precipitation, humidity, and the extremes: days over 30°,
nights that stay at 20° or more, frost, the wettest day, the longest dry spell, and the days that are
exceptional *here*, beyond what one day in a hundred was in 1961–1990 (or the first thirty years there are). A
change is bold where it is larger than years differ by chance (twice its standard error). A tap on a row shows each year with the
mean of ten, the trend (Theil–Sen, told only where the test of Mann and Kendall finds one at 95 %) and the months of both periods.
The days read for a place serve also for one within 2 km, or in the same square of ERA5-Land (a tenth of
a degree), brought to its height by 6.5° a km, as Open-Meteo does.
The days are those of ERA5 since 1961, which has no gaps but smooths mountains and heavy rain, or of a
station nearby with a long series (MeteoSwiss's homogenised where there is one; the others
may have been moved). Years with more than 7 % of days missing are left out, and periods with fewer than 70 % of
their years. The first look at a place counts as about 520 of the 10,000 requests a day Open-Meteo allows (and of its 600 a minute),
so it is made only when the view is opened, and kept on the device; each month only the last days are asked again.
The days come ten years at a time, three parts at once: all years in one request may take minutes, and count even if
no answer comes. Each part is kept as it comes, so that after a failure only the missing ones are asked, and none is
asked any more for a place left meanwhile. ERA5's humidity, 170 requests more, is asked only when its row is tapped.

**Model** (place): temperature, precipitation, clouds, wind and freezing level
are each the median of the models that have the hour, of eight (ICON-CH1, AROME
HD, ICON-CH2, ICON-2I, ICON-D2, ICON-EU, IFS, GFS), with its 68% confidence
interval under the temperature, and in brackets for precipitation and wind.
The weather code has no median: it, and whether it rains or snows, are derived
from the medians so that all agree (`weatherOf` in `../js/weather.js`: at 0 °C
and below it snows, but for freezing rain; a thunderstorm shows where a third of
the models have one). A day's amount is the median of the models' own totals, not
the sum of the hours: that would lose a shower the models put at different hours.
Where fewer than four models have the whole day (from the fifth on, about), it is
the median of ECMWF's 51 ensemble forecasts. "≥ 1 mm" is the share of those 51 with so much in the whole
day; the chance under each hour is of that hour (or step) only, and of any rain.
In and around the Alps the median temperature is then corrected for the terrain, for
the whole week, from the fifth day on with IFS and GFS alone (`../js/terraintemperature.js`,
[how good it is](../ACCURACY.md)): without ICON-CH1, which the archive it was fitted
on does not have. The list of models then says "adjusted", and the interval
moves with it. Without IFS and GFS, or while finer models are there without ICON-CH2 or ICON-EU, or without the
ground around the place, it stays the median. Wind is not corrected: that made some
summits worse.
With fewer than two models, and for the rest (humidity, visibility, UV), it is
Open-Meteo's best model for the place. The panorama's clouds have the heights of
that model and the amounts of the medians.
Under the hours a single model can be chosen among those that have the hour
shown. Its values then replace the others, in the panorama too, wherever it
has them (AROME HD, for one, has no weather codes: they are derived from its
amounts). The map shows it if it is one of
its own (ICON-CH1, ICON-2I, ECMWF) and it covers the view; its name is in the legend.

**Confidence intervals** (`confidence.js`): of 68 and 95 %, for the temperature,
the wind, the gusts and the precipitation of an hour or of a day. The lowest and the
highest of the models, shown before, are no such thing: with two models, after the fifth
day, they held the measured temperature 3 times in 10. The width comes from how much
the models differ, how far ahead the hour is and whether it is in the Alps, fitted on
the forecasts of 2026 and what stations then measured
([how good they are](../ACCURACY.md)). They are around the median of the models also
where a single model is chosen, whose value can then be outside. Rain of an hour that
is forecast dry is mentioned where 0.5 mm are within its interval of 95 %. The numbers
are those of 68 % since January 2027: after some days those of 95 % were too wide to be of use; the
charts have both. A day's amount has
the interval of the models' totals also where it is the ensemble's median, stretched to
hold it; the ensemble has no archive to be tested on. Nothing is shown with fewer than two models.

**The next two weeks** (`outlook.js`), under the days: the highest and the lowest temperature and
the rain of each day from tomorrow, with both intervals, and the chance of at least 1 mm (the share of the
51 that have it). The days that the hours
cover whole are those of the list. Further ahead they are the medians of ECMWF's 51 ensemble forecasts
(`loadEnsembleDays` in `../js/weather.js`, kept for 3 hours), with the temperatures moved by the mean
difference between forecast and ensemble in the first days: the ensemble's 25 km grid
knows neither the height of the place nor its valley. The width comes from how far the 51 are apart,
fitted on archived ensembles ([how good it is](../ACCURACY.md)). A tap tells a day's numbers.
Not for the past. From about the tenth day it is no better than what is usual for the season.
**Typical temperatures** (an option, off at first) adds two lines, the mean highest and lowest of these days in
the last 20 years, each in a band that holds 68% of them; a tap also says in words how the day compares (`against` in `outlook.js`:
beyond the band, or beyond 95%), unless the forecast is as uncertain as the season (`loadTypical` in `../js/weatherpast.js`): a parabola over 70 days of each year of ERA5, corrected by what
the forecasts of the last two years differ from it ([how good it is](../ACCURACY.md)). It counts as up to 26 requests a place and
serves seven weeks; where the climate's view has the years already, only the correction is asked (2 to 6).

**Panorama**: Terra's renderer, with the real terrain and Sun and the
forecast's clouds, haze, snow line and rain. The kind, height and amount of
the clouds are forecast, their shapes are not. It first looks to the most open
side towards the south; drag it sideways to turn, and the direction is kept
for that place. While it turns, the compass points (N, NE, E…) stand over it. The height of the view is one for all directions of a place, so
turning is only sideways. The days' small pictures turn with it, once it has been
still for four seconds. The night is drawn brighter than it is, and rain and snow
much clearer than the eye sees them, as clear by night as by day: more and longer
streaks for more rain, slanted by the wind. Pictures are kept on
the device and show at once the next time, while the terrain is prepared.

**Place**: search a name or coordinates (Photon, OpenStreetMap; the lens widens
into a bar, which lists the recent searches while it is empty), tap the weather
map, or OpenStreetMap's own, opened from the empty search (two taps zoom in),
or use your position (◎ at the top, or in the search). The name of the place is under the time.
The star beside it adds it to the **favourites**, or removes it; a place without a
name asks for one. They are a row over the hours of the forecast, where a tap
changes place and keeps the time, and where they can be dragged into another order
(with a finger, after holding one down; from the keyboard, Shift and an arrow; `sort-row.js`); in the other views, which have no such row,
they come first in the empty search. They are
kept in this browser, apart from Terra's. The finished landscapes of the last 4
favourites used, and of the last 2 other places seen, are kept too
(`landscapes.js`, about 10 MB each): their panorama
needs no download. Any place seen before shows its last picture at once, even of
another hour, until the new one is drawn. Outside Europe the maps are ECMWF's, 9 km fine, and without pollen.

**Options** (kept in this browser). Aer starts from the last place shown, from where
one is (the last place shows until the position is known), or from a place: a favourite or
the one shown. The colours are the device's, light or dark (`data-theme`, set in
`index.html` before anything is drawn). **Text size**: normal, with hardly any text under 13 px, or small,
as it was designed at first (`data-text`, `../js/textsize.js`, shared with Terra; the names on the maps stay as they are). Temperatures are in °C or °F, winds in km/h, m/s, mph,
knots or Beaufort, heights in metres or feet (of the wind, the freezing level, the stations and the waves; `units.js`): all is reckoned in °C, km/h and metres, and only what is written is converted.
**Yesterday too** starts the hours and the days from yesterday's first hour; those gone by are fainter,
without a chance of rain, and as they were forecast shortly before, not as measured. Today's row
is then of the whole day. **Always upright** is there only where the browser can lock the
screen: on Android, in the installed app or full screen; Safari cannot.

The **options** also set what the panorama shows of the towns near the place:
their lights (off at first: open maps have few of the lamps, so they are placed by rule), and their streets (off, at night, or always), as in Terra
(`../terra/README.md`). Buildings are never drawn: near ones would hide the view.

**Wet streets**: after rain, or snow that melts, asphalt and paving are darker and
mirror the sky, the mountains and, with the town lights on, the street lamps, as long
streaks; gravel and the ground near by only darken. How wet they are (`streetWetness` in
`../js/precipitation.js`) is reckoned from the forecast of the 24 hours before: a film
of at most half a millimetre, which warmth, dry air, wind and the Sun dry up, by rule of
thumb, within a couple of hours in summer, hardly in a winter's night. There are no
puddles, as no map has them, and roads on steep slopes only darken.

**Rain, snow and fog at the street lamps**: with the town lights on, each lamp has a wider
glow the worse the visibility, and the flakes and drops near the closest ten shine in its
light. Snowy ground throws more of the light back. Lamps stand before the clouds and the
haze of what is behind them, and fade by their own distance. All this is shared with Terra
and Coelum.

**Light pollution** brightens the night sky and the clouds, from the Light Pollution Atlas
(`../js/skyglow.js`), as in Terra and Coelum; the picture does not wait for it.

**Fog**: where the forecast gives a visibility under 10 km and no rain or snow falls, a layer
of fog lies on the ground (`fogOf` in `../js/precipitation.js`), by day and by night. What
it hides adds up with distance: mountains and stars go first, then the far lamps and the
light under them. In dry air there is none (full from 85 % of humidity, none under 70 %): the
visibility can be of another model than the humidity, and wrong. Where the weather code is not
of fog, the visibility counts as 6 km at least, so that the mountains stay in sight.
It sets how dense the fog is; no forecast used here says how deep,
so that is an assumption: 650 m when thin, 150 m from 1 km of visibility down. From above
(Terra's **Height**) it is seen as a layer. With the town lights on, the fog around the eye
takes their colour (how much is a guess), and the spots under the lamps get paler with
softer edges. Names fade with what
they name (`shownThrough`): in Coelum they go with the star or the mountain, but for the
one selected; in Terra they stay, dimmed, to tell what is behind the fog, and those of what
can be seen are placed first. In rain that hides the mountains theirs do the same.

## How it works

- `app.js` the page (`showView`: the body's `data-view` is the view shown, and
  the style sheet hides what is not in it); `map.js` the map; `rain.js` colours, texture and picture
  of the rain; `fields.js` those of the other maps, `pressure.js` the isobars; `observed.js` the strip of
  the radar and the satellite, `satellite.js` the latter's pictures, `lightning.js` the crosses over
  both; the forecasts of the maps come from `../terra/live-pack.js`, straight from Open-Meteo's open data (see
  "Forecasts on the map" in `../terra/README.md`), the next day of the layers shown fetched ahead (`pack-ahead.js` is
  the same for a forecast pack, where `WEATHER_PACK` names one);
  `panorama.js` the skyline; `daychart.js` the chart of a day; `almanac.js` the almanac, with the times of Coelum's
  (`../js/dayalmanac.js`); `sun-year.js` the Sun through the year; `place-time.js` the place's clock; `units.js` the units; `symbols.js`.
- `more-maps.js` the maps of any model: their page, legend and scales; `charts.js` the sets that go
  together; `stack.js` several maps one above the other, `raster.js` one in colours (both know nothing of Aer's page);
  `kept-maps.js` those kept. Names, groups and units come from `../js/omcatalog.js`, the fields from
  `../js/omweather.js`, where `righted` puts right what single models give in other units (pressure in Pa,
  heights in tens of metres). New variables of a model turn up by themselves, under *All the others*.
- `stations.js` the networks of stations: one reader each, all giving the same rows, and
  `merge`, which makes one station of a site that several networks have. They are read
  by the page itself, so only those that need no key and allow other sites (CORS):
  EUMETNET MeteoGate (the national services of Europe), ItaliaMeteo MeteoHub (the regions
  of Italy and MeteoNetwork's volunteers, about an hour late), South Tyrol, Trentino, Veneto,
  Lombardy (hours late), MeteoSwiss, GeoSphere Austria, Catalonia, Japan, and the airports of the world
  (METAR, by the Iowa Environmental Mesonet). `station-records.js` the long series:
  those of Trentino, MeteoSwiss and GeoSphere, else NOAA's GHCN-Daily.
  For the past each network has `listPast` and `seriesPast`; of MeteoSwiss's large files only the part
  needed is read (`partOf`).
  `stations-page.js` the list and the sheet, `stations-map.js` the map.
  `station-heights.json` (elevations the networks do not give) and `station-records.json`
  (the series of GHCN of 15 years or more) and `station-history.json` (Meteostat's stations) are made by `../tools/weather-stations.mjs`, to be run now and then.
- `climate-page.js` the climate's view, `climate.js` its numbers, `climate-charts.js` its charts.
- Numbers, clouds and snow line of a place come from Open-Meteo directly
  (`../js/weather.js`), one place at a time, kept for an hour. The
  values of all models are one request more, the ensemble at the place another, a chosen model another.
- At each new hour, on screen or on coming back to it, `refresh` in `app.js`
  drops the hours gone by and replaces the forecast without clearing the page
  (not while it plays or the panorama is being turned; again after five
  minutes if there is no new forecast).
- `sw.js` keeps the app itself offline. New forecasts need a
  connection; the map's last ones are kept (`../terra/live-worker.js`). New versions are looked for at the start, on coming back and
  every hour; once one is installed the page offers **Update now**
  (`../js/updateoffer.js`, the same in the other apps).
- Messages are in `translations.js` (Italian, French, German, Spanish).
- Tests: `node tests/aer.mjs`, `node tests/aer-stations.mjs`, `node tests/aer-past.mjs`, and with Playwright `node tests/aer-browser.mjs`, `node tests/aer-two-maps-browser.mjs`, `node tests/aer-stations-browser.mjs`, `node tests/aer-past-browser.mjs` and `node tests/open-data-browser.mjs` (the maps of any model).
