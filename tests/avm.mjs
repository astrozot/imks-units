// AVM for solved photos (js/avm.js): the TAN-SIP coordinates against the
// solver's camera, every orientation and a saved scale, and the XMP written
// into JPEG and PNG files without disturbing the rest.
import assert from 'node:assert/strict';
import { project } from '../js/platesolve.js';
import { skyWcs, wcsPixel, wcsSky, orientationMap, scaleRotation, fitsHeader, avmPacket, withXmp, readXmp, mergeXmp, storedSize } from '../js/avm.js';

const RAD = Math.PI / 180;
// A camera looking at (ra, dec), rolled: R's rows are the camera's axes.
function camera({ ra, dec, roll = 0, W = 4000, H = 3000, f = 3200, cx = W / 2, cy = H / 2, k1 = 0, k2 = 0, mirror = false }) {
  const a = ra * RAD, d = dec * RAD, z = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  const east = [-Math.sin(a), Math.cos(a), 0], north = [-Math.sin(d) * Math.cos(a), -Math.sin(d) * Math.sin(a), Math.cos(d)];
  const c = Math.cos(roll * RAD), s = Math.sin(roll * RAD);
  const x = [0, 1, 2].map(k => c * east[k] + s * north[k]), y = [0, 1, 2].map(k => -s * east[k] + c * north[k]);
  return { W, H, cx, cy, f, k1, k2, mirror, R: [...x, ...y, ...z] };
}
const unit = (ra, dec) => [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];

// The WCS against the camera, at stars spread over the stored picture.
function check(name, cam, { orientation = 1, scale = 1, tol = 0.05 } = {}) {
  const swapped = orientation >= 5;
  const width = Math.round((swapped ? cam.H : cam.W) * scale), height = Math.round((swapped ? cam.W : cam.H) * scale);
  const o = orientationMap(orientation, width / scale, height / scale);
  const toPhoto = (x, y) => o.toPhoto(x / scale, y / scale), fromPhoto = (x, y) => o.fromPhoto(x, y).map(v => v * scale);
  const wcs = skyWcs(cam, { width, height, toPhoto, fromPhoto });
  assert.ok(wcs.error < tol, `${name}: polynomial misfit ${wcs.error}`);
  let worst = 0, n = 0;
  for (let i = 0; i < 400; i++) {
    const x = Math.random() * width, y = Math.random() * height;
    // The direction at that stored pixel, as the camera sees it.
    const [px, py] = toPhoto(x, y);
    const e = (() => { for (let k = 0; k < 1; k++) { const s = wcsSky(wcs, x + 0.5, height - y + 0.5); return s; } })();
    const p = project(cam, e);
    const [bx, by] = fromPhoto(...p);
    worst = Math.max(worst, Math.hypot(bx - x, by - y));
    const q = wcsPixel(wcs, e);
    worst = Math.max(worst, Math.hypot(q[0] - (x + 0.5), q[1] - (height - y + 0.5)));
    n++;
    void px; void py;
  }
  assert.ok(worst < tol, `${name}: worst ${worst.toFixed(3)} px`);
  return wcs;
}

// A plain camera: TAN alone, exact; north up and east to the left (seen
// from inside the sphere), as in any unmirrored sky photo: det(CD) < 0.
{
  const cam = camera({ ra: 83.8, dec: -5.4, roll: 0 });
  // The camera's x axis is east: project puts x = cx − f·X, so east is to
  // the left of the picture, and y = cy − f·Y puts north at the top.
  const w = check('plain', cam);
  assert.equal(w.sip, null);
  assert.ok(Math.abs(w.crval[0] - 83.8) < 1e-9 && Math.abs(w.crval[1] + 5.4) < 1e-9);
  const det = w.cd[0][0] * w.cd[1][1] - w.cd[0][1] * w.cd[1][0];
  assert.ok(det < 0 && w.cd[0][0] < 0 && w.cd[1][1] > 0, 'east left, north up');
  const { scale, rotation } = scaleRotation(w.cd);
  assert.ok(Math.abs(scale[0] + 1 / 3200 / RAD) < 1e-9 && Math.abs(scale[1] - 1 / 3200 / RAD) < 1e-9 && Math.abs(rotation) < 1e-6);
  // A star north of the centre is above it: a larger FITS Y.
  const p = wcsPixel(w, unit(83.8, -4.4));
  assert.ok(p[1] > w.crpix[1] + 50 && Math.abs(p[0] - w.crpix[0]) < 1);
}
// Rolled, mirrored: the rotation comes back; a mirror flips CDELT1.
{
  const w = check('rolled', camera({ ra: 10, dec: 60, roll: 30 }));
  assert.ok(Math.abs(scaleRotation(w.cd).rotation - 30) < 1e-6 || Math.abs(scaleRotation(w.cd).rotation + 30) < 1e-6);
  const m = check('mirror', camera({ ra: 10, dec: 60, roll: 30, mirror: true }));
  assert.ok(m.cd[0][0] * m.cd[1][1] - m.cd[0][1] * m.cd[1][0] > 0 && scaleRotation(m.cd).scale[0] > 0);
  assert.ok(avmPacket(m).includes('<avm:Spatial.CDMatrix>') && !avmPacket(w).includes('CDMatrix'));
}
// Wide phone lens, distorted, off-centre axis (a cropped photo), near the
// pole: SIP within 0.05 px.
{
  const cam = camera({ ra: 280, dec: 85, roll: -12, W: 4032, H: 3024, f: 2900, cx: 2200, cy: 1400, k1: -0.08, k2: 0.02 });
  const w = check('distorted', cam);
  assert.ok(w.sip && w.sip.order >= 3 && w.plain > 1);
  // Its crpix is the lens axis.
  assert.ok(Math.abs(w.crpix[0] - 2200.5) < 1e-9 && Math.abs(w.crpix[1] - (3024 - 1400 + 0.5)) < 1e-9);
  // Every orientation, and a picture saved at a smaller size.
  for (let o = 2; o <= 8; o++) check(`orientation ${o}`, cam, { orientation: o });
  check('scaled', cam, { scale: 0.37, orientation: 6, tol: 0.02 });
}

// A camera seeing through the air (platesolve.js, cam.atm; here the horizon
// frame is J2000's own): SIP takes the refraction's change across the field
// with the lens's distortion. 40° up, its lower edge at 15°, within 0.05 px;
// 25° up, its lower edge on the horizon, where the refraction bends
// fastest, about a pixel off at the bottom edge even at order 7.
for (const [alt, tol] of [[40, 0.05], [25, 1.5]]) {
  const cam = { ...camera({ ra: 30, dec: alt, k1: -0.02 }), atm: { M: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: 1 } };
  const w = skyWcs(cam, { width: 4000, height: 3000 });
  assert.ok(w.plain > 2 && w.sip, `through the air at ${alt}°: TAN alone off by ${w.plain} px`);
  check(`through the air at ${alt}°`, cam, { tol });
}

// The header: 80-character cards, END last, SIP keywords.
{
  const w = skyWcs(camera({ ra: 280, dec: 40, f: 2000, k1: -0.05 }), { width: 4000, height: 3000 });
  const h = fitsHeader(w);
  assert.equal(h.length % 80, 0);
  assert.ok(h.endsWith('END'.padEnd(80)));
  for (const k of ["CTYPE1  = 'RA---TAN-SIP'", "CTYPE2  = 'DEC--TAN-SIP'", 'A_ORDER =', 'BP_ORDER=', 'A_3_0   =', 'CD1_1   =']) assert.ok(h.includes(k), k);
  // Values read back (FITS cards: key, "= ", value right-aligned to column 30).
  const value = key => Number(h.match(new RegExp(`${key.padEnd(8)}= +(\\S+)`))[1]);
  assert.ok(Math.abs(value('CRVAL1') - w.crval[0]) < 1e-9 && Math.abs(value('CD2_2') - w.cd[1][1]) < 1e-15);
}

// The packet: the AVM fields; then into files.
const wcs = skyWcs(camera({ ra: 83.8, dec: -5.4, f: 2000, k1: -0.05 }), { width: 4000, height: 3000 });
const packet = avmPacket(wcs, { taken: Date.UTC(2026, 11, 20, 21, 30, 5), notes: 'Coelum & test <ok>' });
{
  const field = k => packet.match(new RegExp(`<avm:${k.replace('.', '\\.')}>([\\s\\S]*?)</avm:`))[1];
  assert.equal(field('MetadataVersion'), '1.2');
  assert.equal(field('Spatial.CoordinateFrame'), 'ICRS');
  assert.equal(field('Spatial.CoordsystemProjection'), 'TAN');
  assert.ok(field('Spatial.ReferenceDimension').includes('<rdf:li>4000</rdf:li><rdf:li>3000</rdf:li>'));
  assert.equal(field('Spatial.Notes'), 'Coelum &amp; test &lt;ok&gt;');
  assert.ok(field('Temporal.StartTime').includes('2026-12-20T21:30:05Z'));
  assert.equal(field('Spatial.Quality'), 'Full');
}

// A JPEG: SOI, JFIF, Exif, a table, the scan; the XMP after the Exif, the
// rest byte for byte; again, still one AVM description.
const seg = (marker, body) => new Uint8Array([0xFF, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]);
const ascii = s => [...s].map(c => c.charCodeAt(0));
const cat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
{
  const head = cat(new Uint8Array([0xFF, 0xD8]), seg(0xE0, ascii('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')), seg(0xE1, ascii('Exif\0\0MM\0*\0\0\0\x08\0\0')));
  // (a baseline frame header: 8 bits, 3000 high, 4000 wide)
  const tail = cat(seg(0xDB, new Array(65).fill(1)), seg(0xC0, [8, 0x0B, 0xB8, 0x0F, 0xA0, 1, 1, 0x11, 0]), new Uint8Array([0xFF, 0xDA, 0, 2, 9, 8, 7, 0xFF, 0xD9]));
  const jpeg = cat(head, tail);
  assert.deepEqual(storedSize(jpeg), [4000, 3000]);
  const out = withXmp(jpeg, packet);
  assert.deepEqual(out.subarray(0, head.length), head);
  assert.deepEqual(out.subarray(out.length - tail.length), tail);
  assert.equal(String.fromCharCode(...out.subarray(head.length + 4, head.length + 33)), 'http://ns.adobe.com/xap/1.0/\0');
  const again = withXmp(out, avmPacket(wcs, { notes: 'second' }));
  const xmp = readXmp(again);
  assert.equal(xmp.match(/xmlns:avm=/g).length, 1);
  assert.ok(xmp.includes('second') && !xmp.includes('Coelum &amp; test'));
  assert.equal(again.length - out.length, new TextEncoder().encode(avmPacket(wcs, { notes: 'second' })).length - new TextEncoder().encode(packet).length);
  // Someone else's XMP stays, ours beside it.
  const theirs = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="Phone"/></rdf:RDF></x:xmpmeta>';
  const withTheirs = cat(head, seg(0xE1, [...ascii('http://ns.adobe.com/xap/1.0/\0'), ...new TextEncoder().encode(theirs)]), tail);
  const merged = readXmp(withXmp(withTheirs, packet));
  assert.ok(merged.includes('xmp:CreatorTool="Phone"') && merged.includes('avm:Spatial.ReferencePixel'));
  assert.equal(mergeXmp(null, packet), packet);
}

// A PNG: the iTXt before the first IDAT, every chunk's CRC right.
{
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const u32 = v => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (type, data) => { const t = new Uint8Array([...ascii(type), ...data]); return new Uint8Array([...u32(data.length), ...t, ...u32(crc(t))]); };
  const png = cat(new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]), chunk('IDAT', [1, 2, 3]), chunk('IEND', []));
  const twice = withXmp(withXmp(png, packet), packet);
  const types = [];
  for (let i = 8; i < twice.length;) {
    const n = ((twice[i] << 24) | (twice[i + 1] << 16) | (twice[i + 2] << 8) | twice[i + 3]) >>> 0;
    types.push(String.fromCharCode(...twice.subarray(i + 4, i + 8)));
    assert.equal(((twice[i + 8 + n] << 24) | (twice[i + 9 + n] << 16) | (twice[i + 10 + n] << 8) | twice[i + 11 + n]) >>> 0, crc(twice.subarray(i + 4, i + 8 + n)));
    i += 12 + n;
  }
  assert.deepEqual(types, ['IHDR', 'iTXt', 'IDAT', 'IEND']);
  assert.deepEqual(storedSize(twice), [1, 1]);
  assert.ok(readXmp(twice).includes('avm:Spatial.FITSheader'));
}
assert.throws(() => withXmp(new Uint8Array([0x47, 0x49, 0x46]), packet));
console.log('avm: ok');
