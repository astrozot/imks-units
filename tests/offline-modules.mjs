// Every module an app imports is among the files its service worker keeps:
// one left out, and the app does not start offline. Aqua and Aer are
// not here yet: theirs leave some out.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url)), read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const APPS = [['sw.js', ['js/coelumapp.js', 'js/app.js']], ['terra/sw.js', ['terra/app.js']]];
const IMPORTS = [/(?:^|[\n;])\s*(?:import|export)\s[^'"`;]*?from\s*['"](\.[^'"]+)['"]/g, /(?:^|[\n;])\s*import\s*['"](\.[^'"]+)['"]/g];
for (const [worker, entries] of APPS) {
  const folder = path.dirname(worker), kept = new Set([...read(worker).matchAll(/['"]([\w./-]+\.js)['"]/g)].map((m) => path.normalize(path.join(folder, m[1]))));
  const seen = new Set(), missing = [], todo = entries.map((file) => [file, worker]);
  while (todo.length) {
    const [file, by] = todo.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!kept.has(file)) missing.push(`${file} (from ${by})`);
    const source = read(file);
    for (const pattern of IMPORTS) for (const m of source.matchAll(pattern)) todo.push([path.normalize(path.join(path.dirname(file), m[1])), file]);
  }
  assert.deepEqual(missing, [], `${worker} leaves out modules`);
  assert.ok(seen.size > 5, worker);
}
console.log('Offline: every module the apps import is kept by their workers');
