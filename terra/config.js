// The relay supplies Terra's User-Agent for permitted OpenFreeMap offline
// downloads. Browsers cannot reliably set that header themselves.
export const TILE_RELAY = 'https://terra-tiles.marco-lombardi.workers.dev';
// Keep in step with VERSION in sw.js: verify the current shell, not merely
// an older controlling service worker, before publishing an offline download.
export const APP_SHELL_VERSION = 'terra-v104';
