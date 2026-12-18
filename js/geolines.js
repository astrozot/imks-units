// Coastlines and country borders (Natural Earth, js/coast.js and
// js/countries.js: about 5 MB of source, millions of numbers in memory) for
// the eclipse maps and globes. Loaded on first use, not when the apps start.
// Until they arrive maps draw without them; whenGeoLines() lets a view
// redraw once they are here.
let lines = null, loading = null;

// The lines, or null while they are not loaded yet.
export const geoLines = () => lines;

export function loadGeoLines() {
  return loading ||= Promise.all([import('./coast.js'), import('./countries.js')]).then(([coast, countries]) => {
    lines = { coast: coast.COAST_LEVELS, coastScale: coast.COAST_SCALE, countries: countries.COUNTRY_LEVELS, countryScale: countries.COUNTRY_SCALE };
    return lines;
  }, error => { loading = null; throw error; });
}

// Calls `then` once the lines are loaded, if they are not yet (starting the
// load); a failure is only logged: the maps stay usable without them.
export function whenGeoLines(then) {
  if (lines) return;
  loadGeoLines().then(() => then(), error => console.warn('Coastlines unavailable', error));
}
