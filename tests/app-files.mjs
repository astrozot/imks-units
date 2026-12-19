// Incremental app updates: files.json is current, and the service workers'
// installShell downloads only what changed. node tests/app-files.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SITE = 'https://site.invalid/';

// files.json matches the files (tools/stamp-apps.mjs was run).
execFileSync(process.execPath, [path.join(ROOT, 'tools/stamp-apps.mjs'), '--check'], { stdio: 'pipe' });
const manifest = JSON.parse(await readFile(path.join(ROOT, 'files.json'), 'utf8'));

// Browser storage shared by all workers of the site (one origin).
function fakeCaches() {
  const stores = new Map();
  const open = name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      async put(key, response) { store.set(String(key), { body: await response.arrayBuffer(), type: response.headers.get('Content-Type') }); },
      async match(key) { const hit = store.get(String(key)); return hit && new Response(hit.body.slice(0), { headers: hit.type ? { 'Content-Type': hit.type } : {} }); },
      async keys() { return [...store.keys()]; },
    };
  };
  return {
    stores,
    open: async name => open(name),
    keys: async () => [...stores.keys()],
    delete: async name => stores.delete(name),
    match: async (key, { cacheName } = {}) => (cacheName ? stores.has(cacheName) ? open(cacheName).match(key) : undefined : undefined),
  };
}
// The site: the repository's files, with changes and a files.json of our choosing.
function fakeSite({ files = {}, filesJson }) {
  const fetched = [];
  const fetch = async input => {
    const url = new URL(input), file = url.pathname.slice(1);
    fetched.push(file);
    if (file === 'files.json') return filesJson === undefined ? new Response(null, { status: 404 }) : new Response(JSON.stringify(filesJson));
    if (file in files) return new Response(files[file]);
    try { return new Response(await readFile(path.join(ROOT, file === '' || file.endsWith('/') ? `${file}index.html` : file))); } catch { return new Response(null, { status: 404 }); }
  };
  return { fetch, fetched };
}
// Runs a worker's install, as the browser would, with `version` in place of its own.
async function install(worker, { caches, site, version }) {
  let source = await readFile(path.join(ROOT, worker), 'utf8');
  const own = /^const VERSION = '([^']+)'/m.exec(source)[1];
  if (version) source = source.replace(`const VERSION = '${own}'`, `const VERSION = '${version}'`);
  const scope = worker === 'sw.js' ? SITE : new URL(`${path.posix.dirname(worker)}/`, SITE).href, listeners = {};
  const stub = new Proxy(function () {}, { get: () => stub, apply: () => stub, construct: () => stub });
  const globals = { URL, Map, Set, Response, Promise, Object, JSON, console, caches, fetch: site.fetch, location: new URL(worker, SITE), importScripts() {}, setTimeout, clearTimeout };
  globals.self = { ...globals, registration: { scope }, addEventListener: (type, fn) => { listeners[type] = fn; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  for (let attempt = 0; ; attempt++) {
    try { vm.runInContext(source, vm.createContext({ ...globals })); break; } catch (error) {
      const missing = /^(\w+) is not defined$/.exec(error.message)?.[1];
      if (!missing || attempt > 50) throw error;
      globals[missing] = stub;
    }
  }
  let done;
  listeners.install({ waitUntil: promise => { done = promise; } });
  await done;
  return { version: version || own };
}
const shellFiles = (worker, cache) => [...cache.stores.get(worker).keys()].filter(key => !key.endsWith('.shell-files.json'));
const manifestFor = (worker, version, changes = {}) => ({ ...manifest, workers: { ...manifest.workers, [worker]: { ...manifest.workers[worker], version } }, files: { ...manifest.files, ...changes } });
const terraVersion = manifest.workers['terra/sw.js'].version;
const terraFiles = Object.keys(manifest.files).filter(f => f.startsWith('terra/') || f.startsWith('js/') || f.startsWith('img/'));

// First install: everything downloaded, and this version's hashes stored.
const caches = fakeCaches();
let site = fakeSite({ filesJson: manifest });
await install('terra/sw.js', { caches, site });
const first = site.fetched.filter(f => f !== 'files.json').length;
assert.ok(first > 100, `A first install downloads every file (${first})`);
assert.equal(site.fetched.filter(f => f === 'files.json').length, 1);
const stored = await caches.match(new URL('.shell-files.json', SITE).href, { cacheName: terraVersion });
assert.ok(stored, 'A complete install records its hashes');
assert.equal(Object.keys(await stored.json()).length, first);

// An update with one file changed: only that file comes from the network.
const next = terraVersion.replace(/\d+$/, n => +n + 1);
site = fakeSite({ files: { 'terra/app.js': '// new app' }, filesJson: manifestFor('terra/sw.js', next, { 'terra/app.js': 'changed000000000' }) });
await install('terra/sw.js', { caches, site, version: next });
assert.deepEqual(site.fetched.sort(), ['files.json', 'terra/app.js'], 'Only the changed file is downloaded');
assert.equal(shellFiles(next, caches).length, first, 'The new version holds every file');
assert.equal(new TextDecoder().decode(await (await caches.match(`${SITE}terra/app.js`, { cacheName: next })).arrayBuffer()), '// new app');
const kept = await caches.match(`${SITE}terra/terra.css`, { cacheName: next });
assert.equal(new TextDecoder().decode(await kept.arrayBuffer()), await readFile(path.join(ROOT, 'terra/terra.css'), 'utf8'), 'Unchanged files are copied intact');

// The worker updated without a new version (only sw.js changed): nothing downloaded again.
site = fakeSite({ files: { 'terra/app.js': '// new app' }, filesJson: manifestFor('terra/sw.js', next, { 'terra/app.js': 'changed000000000' }) });
await install('terra/sw.js', { caches, site, version: next });
assert.deepEqual(site.fetched, ['files.json'], 'A reinstall of the same version downloads no file');
assert.equal(shellFiles(next, caches).length, first);

// files.json not made for this version (left stale, or missing): download everything.
for (const filesJson of [manifestFor('terra/sw.js', 'terra-v1'), undefined]) {
  const later = next.replace(/\d+$/, n => +n + 1);
  site = fakeSite({ filesJson });
  await install('terra/sw.js', { caches, site, version: later });
  assert.equal(site.fetched.filter(f => f !== 'files.json').length, first, 'Without a matching files.json, every file is downloaded');
  assert.equal(await caches.match(new URL('.shell-files.json', SITE).href, { cacheName: later }), undefined, 'and no hashes are recorded: it lends nothing');
  caches.stores.delete(later);
}

// Aqua next to Terra: the files they share come from Terra's cache.
site = fakeSite({ filesJson: manifest });
await install('aqua/sw.js', { caches, site });
const aquaVersion = manifest.workers['aqua/sw.js'].version, aquaAll = shellFiles(aquaVersion, caches);
const downloaded = site.fetched.filter(f => f !== 'files.json');
assert.ok(downloaded.every(f => !f.startsWith('terra/vendor/') && f !== 'js/terrainrender.js'), 'Shared files are not downloaded again');
assert.ok(downloaded.every(f => f.startsWith('aqua/') || !terraFiles.includes(f)), `Only Aqua's own files are downloaded: ${downloaded.filter(f => !f.startsWith('aqua/'))}`);
assert.ok(aquaAll.length > downloaded.length + 20);

// An install that did not finish (no hashes recorded) lends nothing.
const partial = fakeCaches();
site = fakeSite({ filesJson: manifest });
await install('sw.js', { caches: partial, site });
const imks = `imks-${manifest.workers['sw.js'].version}`, all = site.fetched.length - 1;
const record = partial.stores.get(imks);
record.delete(new URL('.shell-files.json', SITE).href);
const imksNext = manifest.workers['sw.js'].version.replace(/\d+$/, n => +n + 1);
site = fakeSite({ filesJson: manifestFor('sw.js', imksNext) });
await install('sw.js', { caches: partial, site, version: imksNext });
assert.equal(site.fetched.length - 1, all, 'An unfinished install is not used');

console.log(`App files: files.json current; first install ${first} files, update with one change 1 file, same version 0 files, stale or missing files.json all files, Aqua beside Terra ${downloaded.length} of ${aquaAll.length}, unfinished installs ignored.`);
