// Whether the browser has promised to keep this site's data (saved maps
// included) when the device runs low on space, and a line saying so in the
// offline panel. Shared by Terra and Aqua: both apps live on one origin, so
// they are protected (or not) together.
//
// persist() is asked again only while something is saved, and once per page:
// Chrome and Safari answer silently (by their own heuristics; an installed
// Home Screen app counts), but Firefox shows a prompt.
let asked = false;
export async function storageProtection({ saved = false } = {}) {
  const storage = globalThis.navigator?.storage;
  if (typeof storage?.persisted !== 'function') return 'unknown';
  let kept = await storage.persisted().catch(() => false);
  if (!kept && saved && !asked && typeof storage.persist === 'function') {
    asked = true;
    kept = await storage.persist().catch(() => false);
  }
  return kept ? 'protected' : 'unprotected';
}

const iOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = () => navigator.standalone === true || globalThis.matchMedia?.('(display-mode: standalone)').matches === true;

export function protectionText(state, app) {
  if (state === 'protected') return 'Saved maps are protected: the browser will not delete them to free up space.';
  if (state !== 'unprotected') return '';
  // Safari and Home Screen apps keep separate storage: areas saved in a Safari tab are not in the app.
  if (iOS() && !installed()) return `Saved maps are not protected: Safari may delete them. Add ${app} to the Home Screen and save areas from there (Safari and the Home Screen app keep separate copies).`;
  return `Saved maps are not protected: the browser may delete them when the device runs low on space.${installed() ? '' : ` Installing ${app} as an app usually protects them.`}`;
}

// Fills `element` (a .hint paragraph); the warning colour when unprotected.
export async function showStorageProtection(element, app, options) {
  const state = await storageProtection(options).catch(() => 'unknown');
  element.textContent = protectionText(state, app);
  element.classList.toggle('warn', state === 'unprotected');
  return state;
}
