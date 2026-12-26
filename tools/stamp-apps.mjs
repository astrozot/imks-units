// Stamps the apps for release: run before committing changed app files.
//
//   node tools/stamp-apps.mjs           update files.json, bump versions
//   node tools/stamp-apps.mjs --check   only report; exit 1 if out of date
//   node tools/stamp-apps.mjs --staged  the same check on the files staged
//                                       for commit (the pre-commit hook)
//
// files.json lists the content hash of every file the service workers keep
// offline (their FILES), and the version each worker was stamped for. With
// it, an update downloads only the files that changed (see installShell in
// the workers). A worker whose files changed gets its version bumped (and,
// the APP_SHELL_VERSION its page compares with it, in config.js or, for
// iMKS and Coelum, js/shellversion.js), unless the version was already changed by hand.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const MANIFEST = path.join(ROOT, 'files.json');
const WORKERS = {
  'sw.js': { pattern: /^const VERSION = '([^']+)'/m, config: 'js/shellversion.js' },
  'terra/sw.js': { pattern: /^const VERSION = '([^']+)';/m, config: 'terra/config.js' },
  'aqua/sw.js': { pattern: /^const VERSION = '([^']+)';/m, config: 'aqua/config.js' },
  'aer/sw.js': { pattern: /^const VERSION = '([^']+)';/m, config: 'aer/config.js' },
};
const CONFIG_PATTERN = /^export const APP_SHELL_VERSION = '([^']+)';/m;
const staged = process.argv.includes('--staged'), check = staged || process.argv.includes('--check');

// Files from the working tree, or (--staged) as staged for commit: what the
// commit will hold. Paths from the site root; null when absent.
const indexCache = new Map();
function stagedFiles(paths) {
  const wanted = paths.filter(p => !indexCache.has(p));
  if (!wanted.length) return;
  const run = spawnSync('git', ['cat-file', '--batch'], { cwd: ROOT, input: wanted.map(p => `:${p}\n`).join(''), maxBuffer: 1 << 30 });
  if (run.status !== 0) throw new Error(`git cat-file: ${run.stderr}`);
  const out = run.stdout;
  let at = 0;
  for (const p of wanted) {
    const end = out.indexOf(10, at), header = out.subarray(at, end).toString();
    at = end + 1;
    if (header.endsWith(' missing')) { indexCache.set(p, null); continue; }
    const size = Number(header.split(' ')[2]);
    indexCache.set(p, out.subarray(at, at + size));
    at += size + 1;
  }
}
async function read(file) {
  if (!staged) return readFile(path.join(ROOT, file)).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  stagedFiles([file]);
  return indexCache.get(file);
}
const fileOf = p => (p === '' || p.endsWith('/') ? `${p}index.html` : p);
const missing = new Set();

// Any global the worker's top level touches beyond these is a harmless stub.
const stub = new Proxy(function () {}, { get: (_, key) => key === Symbol.toPrimitive ? () => '' : stub, apply: () => stub, construct: () => stub });
// The worker's FILES, as paths from the site root ('' and 'terra/' are folder indexes).
function workerFiles(worker, source) {
  const scope = new URL(path.posix.dirname(worker) === '.' ? '' : `${path.posix.dirname(worker)}/`, 'https://site.invalid/');
  const globals = { URL, Map, Set, console, location: new URL(worker, 'https://site.invalid/'), importScripts() {}, addEventListener() {} };
  globals.self = { ...globals, registration: { scope: scope.href }, addEventListener() {} };
  for (let attempt = 0; attempt < 50; attempt++) {
    const context = vm.createContext({ ...globals });
    try {
      vm.runInContext(source, context, { filename: worker });
      return vm.runInContext('FILES', context).map(file => new URL(file, scope).pathname.slice(1));
    } catch (error) {
      const missing = /^(\w+) is not defined$/.exec(error.message)?.[1];
      if (!missing) throw new Error(`${worker}: ${error.message}`);
      globals[missing] = stub;
    }
  }
  throw new Error(`${worker}: too many unknown globals`);
}
const hashOf = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
async function hashFiles(paths) {
  if (staged) stagedFiles(paths.map(fileOf));
  const files = {};
  for (const file of paths) {
    const bytes = await read(fileOf(file));
    if (bytes === null) { missing.add(fileOf(file)); continue; }
    files[file] = hashOf(bytes);
  }
  return files;
}
const digestOf = (paths, files) => hashOf([...paths].sort().map(p => `${p} ${files[p]}`).join('\n'));
const bump = version => version.replace(/(\d+)$/, n => String(Number(n) + 1));

const listed = await read('files.json');
const previous = listed ? JSON.parse(listed.toString()) : { workers: {}, files: {} };
const plan = [];
for (const [worker, { pattern }] of Object.entries(WORKERS)) {
  const source = (await read(worker)).toString();
  const version = pattern.exec(source)?.[1];
  if (!version) throw new Error(`${worker}: no VERSION`);
  plan.push({ worker, version, paths: workerFiles(worker, source) });
}

// Bump the versions of workers whose files changed (not already bumped by hand).
const problems = [];
for (const item of plan) {
  const { worker, version, paths } = item, before = previous.workers?.[worker];
  const digest = digestOf(paths, await hashFiles(paths));
  if (before && before.digest === digest && before.version === version) { item.digest = digest; continue; }
  const next = before && before.version === version ? bump(version) : version;
  if (check) { problems.push(`${worker}: files.json is out of date${next !== version ? ` (and its version must become ${next})` : ''}`); continue; }
  if (next !== version) {
    const file = path.join(ROOT, worker), source = await readFile(file, 'utf8');
    await writeFile(file, source.replace(WORKERS[worker].pattern, match => match.replace(version, next)));
    item.version = next;
    console.log(`${worker}: ${version} → ${next}`);
  } else console.log(`${worker}: ${version} (set by hand)`);
}
// The version each page was made for: Terra's and Aqua's wait for it at the
// start, and all offer an update when their worker has another.
for (const { worker, version } of plan) {
  const config = WORKERS[worker].config;
  if (!config) continue;
  const file = path.join(ROOT, config), source = (await read(config)).toString(), current = CONFIG_PATTERN.exec(source)?.[1];
  if (current === version) continue;
  if (check) { problems.push(`${config}: APP_SHELL_VERSION is ${current}, ${worker} is ${version}`); continue; }
  await writeFile(file, source.replace(CONFIG_PATTERN, match => match.replace(current, version)));
  console.log(`${config}: ${current} → ${version}`);
}
// A file the apps keep offline must exist (and be staged): else installing fails.
if (missing.size) {
  console.error(`${[...missing].sort().map(f => `${f}: listed in a service worker's FILES but ${staged ? 'not staged for commit (git add it)' : 'missing'}`).join('\n')}`);
  process.exit(1);
}
if (check) {
  if (problems.length) { console.error(`${problems.join('\n')}\nRun: node tools/stamp-apps.mjs${staged ? ', then git add files.json and the bumped files' : ''}`); process.exit(1); }
  console.log(`files.json is up to date${staged ? ' in the files staged for commit' : ''}.`);
  process.exit(0);
}

// Hashes after the bumps (config.js is itself an app file).
const files = {}, workers = {};
for (const { worker, version, paths } of plan) {
  const hashes = await hashFiles(paths);
  Object.assign(files, hashes);
  workers[worker] = { version, digest: digestOf(paths, hashes) };
}
const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
await writeFile(MANIFEST, `${JSON.stringify({ about: 'Written by tools/stamp-apps.mjs: content hashes of the files the apps keep offline.', workers, files: sorted }, null, 1)}\n`);
console.log(`files.json: ${Object.keys(sorted).length} files, ${Object.keys(workers).length} workers.`);
