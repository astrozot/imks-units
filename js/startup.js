// Repairs a mixed start, before anything else runs (a plain script, first on
// each page). On a first visit the browser can still hold older copies of
// files shared by the apps, and a new module that imports a name an old one
// does not have stops the whole page: "Importing binding name 'x' is not
// found" (Safari), "does not provide an export named" (Chrome, Firefox).
// The app's own service worker installs one complete set of current files
// past every cache, so install it and start again; once, else the error shows.
(() => {
  const worker = document.currentScript.dataset.worker, KEY = 'startup-repaired', PATIENCE = 60e3;
  const MIXED = /importing binding name|does(?: not|n['’]t) provide an export named|indirectly exported binding name/i;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function installed() {
    if (!worker || !navigator.serviceWorker || navigator.serviceWorker.controller?.scriptURL === new URL(worker, location.href).href) return false;
    const registration = await navigator.serviceWorker.register(worker, { scope: './' });
    const active = async () => { while (registration.installing || registration.waiting || registration.active?.state !== 'activated') { if (!registration.installing && !registration.waiting && !registration.active) throw new Error('not installed'); await wait(100); } return true; };
    return Promise.race([active(), wait(PATIENCE).then(() => false)]);
  }
  // Without a worker: every script of the page once more past the browser's cache.
  const refreshed = () => Promise.all(performance.getEntriesByType('resource').map(e => e.name).filter(url => url.startsWith(location.origin) && /\.m?js(?:\?|$)/.test(url)).map(url => fetch(url, { cache: 'reload' }).catch(() => {})));
  addEventListener('error', event => {
    if (!MIXED.test(event.message || '')) return;
    try {
      if (Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 10 * 60e3) return;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch { return; } // it could not tell a second try from the first
    event.stopImmediatePropagation(); // not shown by errorbox.js
    installed().catch(() => false).then(done => done || refreshed()).then(() => location.reload());
  });
})();
