// The relay supplies Terra's User-Agent for permitted OpenFreeMap offline
// downloads. Browsers cannot reliably set that header themselves.
export const TILE_RELAY = 'https://terra-tiles.marco-lombardi.workers.dev';
// Holds the positions shared with friends, encrypted (workers/terra-share).
export const SHARE_RELAY = 'https://terra-share.marco-lombardi.workers.dev';
// Keep in step with VERSION in sw.js: verify the current shell, not merely
// an older controlling service worker, before publishing an offline download.
export const APP_SHELL_VERSION = 'terra-v354';
// The maps' forecasts come straight from Open-Meteo's open data (live-pack.js). An address here would
// have them from packs made by tools/weather-pack.mjs instead (weather-pack.js): the tests use some of their own.
export const WEATHER_PACK = globalThis.WEATHER_PACK ?? '';
