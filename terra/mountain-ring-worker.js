// The terrain coordinator's ring helper, started from inside Terra's
// service-worker scope: Safari serves a nested worker from the cache only if
// its own URL is in scope, so offline panoramas need this wrapper.
import '../js/terrainringworker.js';
