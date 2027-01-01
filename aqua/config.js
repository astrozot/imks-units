// Keep in step with VERSION in sw.js: the page waits for this shell version.
export const APP_SHELL_VERSION = 'aqua-v141';
// Keep in step with AquaDepth.REVISION, including offline generated tiles.
export const DEPTH_REVISION = '4';
// OpenFreeMap tiles for offline areas go through Terra's relay, which sends
// the User-Agent OpenFreeMap asks bulk downloads to carry.
export const TILE_RELAY = 'https://terra-tiles.marco-lombardi.workers.dev';
