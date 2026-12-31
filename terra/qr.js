// QR codes for invitations: drawn here, and read from the camera with jsQR
// (vendor/jsqr.js, fetched only when scanning). qrCode() is pure; tested in Node.

// Versions 1 to 6 at error correction M (15 %), bytes only: up to 106 of them.
// [data codewords per block, blocks, correction codewords per block]
const VERSIONS = [[16, 1, 10], [28, 1, 16], [44, 1, 26], [32, 2, 18], [43, 2, 24], [27, 4, 16]];
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11d; }
const times = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;
// The Reed–Solomon remainder of a block.
function correction(data, count) {
  let generator = [1];
  for (let i = 0; i < count; i++) {
    const next = [...generator, 0];
    generator.forEach((g, j) => { next[j + 1] ^= times(g, EXP[i]); });
    generator = next;
  }
  const rest = [...data, ...new Array(count).fill(0)];
  for (let i = 0; i < data.length; i++) { const lead = rest[i]; if (lead) generator.forEach((g, j) => { rest[i + j] ^= times(g, lead); }); }
  return rest.slice(data.length);
}
const MASKS = [(r, c) => (r + c) % 2, r => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => (r * c) % 2 + (r * c) % 3, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2];

// Rows of booleans, true: dark. Throws when the text is too long.
export function qrCode(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const version = VERSIONS.findIndex(([data, blocks]) => bytes.length <= data * blocks - 2) + 1;
  if (!version) throw new Error('Too long for a QR code');
  const [size, blocks, extra] = VERSIONS[version - 1], n = 17 + 4 * version;
  // Mode 4 (bytes), their number, the bytes, the end; then the usual filling.
  const nibbles = [4, bytes.length >> 4, bytes.length & 15, ...bytes.flatMap(b => [b >> 4, b & 15]), 0], words = [];
  for (let i = 0; i < nibbles.length; i += 2) words.push(nibbles[i] << 4 | nibbles[i + 1]);
  for (let i = 0; words.length < size * blocks; i++) words.push(i % 2 ? 0x11 : 0xec);
  const parts = Array.from({ length: blocks }, (_, i) => words.slice(i * size, (i + 1) * size)), checks = parts.map(p => correction(p, extra));
  const weave = (lists, length) => Array.from({ length }, (_, i) => lists.map(l => l[i])).flat();
  const bits = [...weave(parts, size), ...weave(checks, extra)].flatMap(w => [7, 6, 5, 4, 3, 2, 1, 0].map(k => w >> k & 1));

  // The fixed patterns: three corners, the timing lines, the small square.
  const grid = Array.from({ length: n }, () => new Array(n).fill(null)), set = (r, c, dark) => { if (r >= 0 && c >= 0 && r < n && c < n) grid[r][c] = !!dark; };
  for (const [r, c] of [[3, 3], [3, n - 4], [n - 4, 3]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(r + y, c + x, d !== 2 && d !== 4); }
  if (version > 1) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(n - 7 + y, n - 7 + x, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const format = (grid, mask) => {
    let rest = mask << 10; // (Level M is 00.)
    for (let i = 14; i >= 10; i--) if (rest >> i & 1) rest ^= 0x537 << (i - 10);
    const code = (mask << 10 | rest) ^ 0x5412, bit = i => !!(code >> i & 1);
    for (let i = 0; i < 15; i++) {
      grid[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i][8] = bit(i);
      grid[8][i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i] = bit(i);
    }
    grid[n - 8][8] = true;
  };
  format(grid, 0); // (Its place is taken before the data goes in.)
  // The data, up and down in pairs of columns from the right.
  const places = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < n; i++) for (const c of [right, right - 1]) { const r = up ? n - 1 - i : i; if (grid[r][c] === null) places.push([r, c]); }
  }
  let best = null;
  MASKS.forEach((mask, number) => {
    const g = grid.map(row => [...row]);
    places.forEach(([r, c], i) => { g[r][c] = !!(bits[i] ?? 0) !== (mask(r, c) === 0); });
    format(g, number);
    const cost = penalty(g); if (!best || cost < best.cost) best = { cost, g };
  });
  return best.g;
}
// How hard a pattern is to read, by the standard's four rules.
function penalty(g) {
  const n = g.length; let cost = 0, dark = 0;
  for (const line of [...g, ...g.map((_, c) => g.map(row => row[c]))]) {
    const text = line.map(Number).join('');
    for (const [run] of text.matchAll(/0{5,}|1{5,}/g)) cost += run.length - 2;
    cost += 40 * [...text.matchAll(/(?=10111010000|00001011101)/g)].length;
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    dark += g[r][c];
    if (r && c && g[r][c] === g[r - 1][c] && g[r][c] === g[r][c - 1] && g[r][c] === g[r - 1][c - 1]) cost += 3;
  }
  return cost + 10 * Math.floor(Math.abs(dark / (n * n) - .5) * 20);
}
// Dark on white with its margin, whatever the theme: readers need both.
export function qrDrawing(text) {
  const g = qrCode(text), n = g.length + 8, path = g.flatMap((row, r) => row.map((dark, c) => dark ? `M${c + 4} ${r + 4}h1v1h-1z` : '')).join('');
  return `<svg class="qr" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" aria-hidden="true"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${path}"/></svg>`;
}

let reader = null;
const loadReader = () => reader ??= new Promise((resolve, reject) => {
  const script = document.createElement('script');
  script.src = new URL('vendor/jsqr.js', import.meta.url).href;
  script.onload = () => resolve(globalThis.jsQR); script.onerror = () => { reader = null; script.remove(); reject(new Error('No reader')); };
  document.head.append(script);
});
// Shows the back camera in `video` and gives each text read to `found`, until
// it returns true, or stop() is called. Rejects when there is no camera.
export function scanner(video, found) {
  let stream = null, timer = null, over = false;
  const stop = () => { over = true; clearTimeout(timer); stream?.getTracks().forEach(track => track.stop()); stream = null; video.srcObject = null; };
  const started = (async () => {
    try {
      const reading = loadReader(); reading.catch(() => {});
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (over) { stop(); return; }
      video.srcObject = stream; await video.play();
      const read = await reading, canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true });
      const look = () => {
        if (over) return;
        // The middle square, as shown: small enough to read several times a second.
        const { videoWidth: w, videoHeight: h } = video, side = Math.min(w, h), size = Math.min(side, 480);
        if (side) {
          canvas.width = canvas.height = size; pen.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
          const result = read(pen.getImageData(0, 0, size, size).data, size, size, { inversionAttempts: 'dontInvert' });
          if (result?.data && found(result.data)) { stop(); return; }
        }
        timer = setTimeout(look, 150);
      };
      look();
    } catch (error) { const late = over; stop(); if (!late) throw error; }
  })();
  return { stop, started };
}
