// Update the app now, on request (Update app in the sky explorer).
// Ask the controlling worker, rather than guessing from old cache names.
export const workerVersion = (worker) => new Promise((resolve) => {
  if (!worker) return resolve(null);
  const channel = new MessageChannel();
  const finish = (version) => { clearTimeout(timer); channel.port1.close(); resolve(version); };
  const timer = setTimeout(() => finish(null), 1500);
  channel.port1.onmessage = (event) => finish(event.data);
  worker.postMessage('version', [channel.port2]);
});
export const updateReceipt = 'imks-coelum-app-update';

// The worker installs the complete new shell atomically, preserving user data
// and downloaded catalogs. An unchanged version needs no cache writes/reload.
export async function forceAppUpdate(reload = () => location.reload(), report = () => {}) {
  const registration = await navigator.serviceWorker?.getRegistration();
  if (!registration) throw new Error('App updates are unavailable in this browser.');
  const current = await workerVersion(navigator.serviceWorker.controller || registration.active);
  report(`Current version: ${current || 'unknown'}. Checking for updates…`);
  const response = await fetch(registration.active?.scriptURL || registration.installing?.scriptURL, { cache: 'no-store' });
  if (!response.ok) throw new Error('Cannot check for updates. Try again when online.');
  const source = await response.text();
  // The shared worker derives its cache name from its registration scope
  // and its VERSION (stamped by tools/stamp-apps.mjs; older workers wrote
  // the number into CACHE itself).
  const build = (/^const VERSION = 'v(\d+)'/m.exec(source) || /const CACHE = `\$\{APP\}-v(\d+)`/.exec(source))?.[1];
  if (!build || !current) throw new Error('Cannot determine the app version. Try again when online.');
  const prefix = new URL(registration.scope).pathname.endsWith('/coelum/') ? 'coelum-v' : 'imks-v';
  const latest = prefix + build;
  if (latest === current) {
    report(`Current version: ${current}. Up to date; no update required.`);
    return;
  }
  report(`Current version: ${current}. Update required: ${latest}. Downloading…`);
  // Keep the result across a reload, including hosts that reload on activation.
  try { sessionStorage.setItem(updateReceipt, JSON.stringify({ current, latest })); } catch { /* private mode */ }
  try {
    await registration.update();
    const worker = registration.installing || registration.waiting;
    if (worker && worker.state !== 'activated') await new Promise((resolve, reject) => {
      const finish = (error) => {
        clearTimeout(timer); worker.removeEventListener('statechange', check);
        if (error) reject(error); else resolve();
      };
      const check = () => {
        if (worker.state === 'activated') finish();
        else if (worker.state === 'redundant') finish(new Error('App update failed.'));
      };
      const timer = setTimeout(() => finish(new Error('App update timed out.')), 60000);
      worker.addEventListener('statechange', check); check();
    });
    const installed = await workerVersion(registration.active);
    if (installed !== latest) throw new Error('App update did not install. Try again when online.');
    report(`Updated from ${current}. New version: ${installed}. Restarting…`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    reload();
  } catch (error) {
    try { sessionStorage.removeItem(updateReceipt); } catch { /* private mode */ }
    throw error;
  }
}
