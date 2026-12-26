// New versions, the same way in all the apps. Looked for at
// the start, when the app comes back to the screen and every hour. The
// service worker installs one in the background; the page then offers it, in
// `box` (hidden until then), whose button starts the page again. Nothing
// reloads without that tap, and the next start has the new version anyway.
//   registration  the registered worker, or its promise
//   version       the version this page was made for (APP_SHELL_VERSION)
//   worker        the worker's file, from the page
export function offerUpdates(registration, { version, box, worker = 'sw.js' }) {
  const sws = navigator.serviceWorker, script = new URL(worker, location.href).href;
  async function offer() {
    const controller = sws.controller;
    // Another app's worker can control the first visit: not ours to compare.
    if (controller?.scriptURL !== script) return;
    const installed = await new Promise(resolve => {
      const channel = new MessageChannel(), finish = answer => { clearTimeout(timeout); channel.port1.close(); resolve(answer); };
      const timeout = setTimeout(() => finish(null), 5000);
      channel.port1.onmessage = event => finish(event.data);
      controller.postMessage({ type: 'shell-version' }, [channel.port2]);
    });
    if (typeof installed === 'string') box.hidden = installed === version;
  }
  box.querySelector('button').onclick = () => location.reload();
  sws.addEventListener('controllerchange', offer);
  offer();
  Promise.resolve(registration).then(found => {
    // (offer() again too: iOS home-screen apps may miss controllerchange.)
    const look = () => { if (document.hidden) return; offer(); found?.update().catch(() => {}); };
    document.addEventListener('visibilitychange', look); setInterval(look, 3600e3);
  }).catch(error => console.info('Offline copy:', error.message));
}
