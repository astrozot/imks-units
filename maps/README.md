# Any weather map

`/maps/`: any variable of any model of Open-Meteo's open data, as many maps together as wanted, each as colours,
lines, still arrows or wind in motion, each of its own model if wanted. Not linked from the apps and in
English only: a workbench to see what is there before something goes into Aer or Terra.

Links are those of maps.open-meteo.com (`link.js`), with one's own address in front: `?domain=ecmwf_ifs&variable=wind_u_component_10m&time=2027-01-02T0300#3.15/37.59/2.28`,
`chart=` with the names of its combined charts, `sources=precipitation:r,temperature_2m:c` for one's own (r colours, c lines,
a wind in motion) and `model_run=`. Ours besides: `s` still arrows, `name:r@model` another model for one map.

- `stack.js`: `weatherStack(map)` puts any list of maps on a MapLibre map; the apps can use it as it is.
- `raster.js`: one field as a WebGL layer; the graphics processor blends the values, not the colours.
- `../js/omcatalog.js`: names, units, colours and usual lines of variables, titles of models, models shown as one (`COMPOSITES`).
  A variable without an entry is shown with colours from its lowest to its highest value.
- The data: see "Forecasts on the map" in `../terra/README.md`. Nothing is asked of Open-Meteo's own servers.

The colours are ours, not those of maps.open-meteo.com. Of the models in the bucket one cannot be drawn: the
places of ICON-EU's ensemble (`dwd_icon_eu_eps_native`) are not published in a form we know. Some models
of their menu are not in the bucket at all (archives, SEAS5, EC46 mean, GraphCast, NAM, KMA, the RRFS ensemble).

Tests: `node tests/open-data.mjs` and, with Playwright, `node tests/open-data-browser.mjs`.
