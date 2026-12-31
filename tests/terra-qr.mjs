// The QR codes Terra draws (terra/qr.js), read back with the reader it scans
// with (terra/vendor/jsqr.js). Run with: node tests/terra-qr.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { qrCode, qrDrawing } from '../terra/qr.js';
import { joinLink, readLink } from '../terra/share.js';
import { newCode } from '../terra/groups.js';
const self = {}; vm.runInNewContext(fs.readFileSync(new URL('../terra/vendor/jsqr.js', import.meta.url), 'utf8'), { self, Uint8ClampedArray, console });
const read = (g, damage = []) => {
  const scale = 4, n = (g.length + 8) * scale, data = new Uint8ClampedArray(n * n * 4).fill(255);
  g.forEach((row, r) => row.forEach((dark, c) => { if (dark !== damage.some(([y, x]) => y === r && x === c)) for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) data.fill(0, (((r + 4) * scale + y) * n + (c + 4) * scale + x) * 4, (((r + 4) * scale + y) * n + (c + 4) * scale + x) * 4 + 3); }));
  return self.jsQR(data, n, n, { inversionAttempts: 'dontInvert' });
};
// Every length, so every version, full and nearly empty.
for (let length = 1; length <= 106; length++) {
  const text = Array.from({ length }, (_, i) => String.fromCharCode(33 + (i * 37 + length * 11) % 90)).join(''), g = qrCode(text), result = read(g);
  assert.equal(result?.data, text, `${length} bytes`); assert.equal(g.length, 17 + 4 * result.version);
}
assert.throws(() => qrCode('x'.repeat(107)));
for (let i = 0; i < 40; i++) { const code = newCode(), link = joinLink('https://astrozot.github.io/imks-units/terra/', code); assert.deepEqual(readLink(read(qrCode(link)).data), { kind: 'join', code }); }
// Dirt or a reflection: some squares wrong.
const link = joinLink('https://astrozot.github.io/imks-units/terra/', 'KTRM4829'); assert.equal(read(qrCode(link), [[12, 14], [13, 14], [20, 20], [21, 20], [15, 25]])?.data, link);
assert.match(qrDrawing(link), /^<svg /);
console.log('QR codes: every size, invitations and a damaged code read back.');
