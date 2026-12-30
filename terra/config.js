// The relay supplies Terra's User-Agent for permitted OpenFreeMap offline
// downloads. Browsers cannot reliably set that header themselves.
export const TILE_RELAY = 'https://terra-tiles.marco-lombardi.workers.dev';
// Holds the positions shared with friends, encrypted (workers/terra-share).
export const SHARE_RELAY = 'https://terra-share.marco-lombardi.workers.dev';
// Keep in step with VERSION in sw.js: verify the current shell, not merely
// an older controlling service worker, before publishing an offline download.
export const APP_SHELL_VERSION = 'terra-v288';
// Forecast packs made by tools/weather-pack.mjs (weather-pack.js), published
// by a GitHub Actions job (workers/weather-static/README.md); local previews
// use the pack made on this computer. Without one the layers use Open-Meteo.
export const WEATHER_PACK = /^(localhost|127\.0\.0\.1)$/.test(globalThis.location?.hostname ?? '') ? new URL('weather-data/', import.meta.url).href : 'https://terra-weather.marco-lombardi.workers.dev/';
