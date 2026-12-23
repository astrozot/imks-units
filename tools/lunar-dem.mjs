// The lunar elevation map (img/planets/moon-heights-16.png, from
// tools/lunarmaps.py) for Node: half-metres above -10 km, packed in R (high
// byte) and G (low byte), decoded into the field of js/lunarlimb.js. A
// minimal PNG reader: 8-bit RGB or RGBA, not interlaced.
import fs from 'node:fs';
import zlib from 'node:zlib';

export function readLunarDEM(file = new URL('../img/planets/moon-heights-16.png', import.meta.url)) {
  const png = fs.readFileSync(file);
  if (png.readUInt32BE(0) !== 0x89504e47) throw Error('Not a PNG');
  let width = 0, height = 0, channels = 0;
  const idat = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at), type = png.toString('latin1', at + 4, at + 8), body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      const depth = body[8], color = body[9], interlace = body[12];
      if (depth !== 8 || (color !== 2 && color !== 6) || interlace) throw Error('Unsupported PNG');
      channels = color === 2 ? 3 : 4;
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    at += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = width * channels;
  const data = new Uint16Array(width * height);
  let prior = new Uint8Array(stride), row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1), filter = raw[at];
    for (let i = 0; i < stride; i++) {
      const x = raw[at + 1 + i], a = i >= channels ? row[i - channels] : 0, b = prior[i], c = i >= channels ? prior[i - channels] : 0;
      let v;
      if (filter === 0) v = x;
      else if (filter === 1) v = x + a;
      else if (filter === 2) v = x + b;
      else if (filter === 3) v = x + ((a + b) >> 1);
      else {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      row[i] = v;
    }
    for (let i = 0; i < width; i++) data[y * width + i] = row[i * channels] * 256 + row[i * channels + 1];
    [prior, row] = [row, prior];
  }
  return { width, height, data };
}
