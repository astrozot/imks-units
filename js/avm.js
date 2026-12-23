// Sky coordinates for a solved photo: a FITS world coordinate system
// (gnomonic, TAN, with SIP polynomials for the lens distortion) and its
// Astronomy Visualization Metadata (AVM 1.2: XMP in the JPEG or PNG), as
// read by WorldWide Telescope, Aladin, PyAVM and other astronomy tools.
// Pure functions (no DOM), so Node can test them.
//
// Pixels: the solver's are continuous, pixel i spanning [i, i + 1) from the
// top left (platesolve.js); FITS (and AVM) count from 1 at the first pixel's
// centre, from the bottom left: X = x + 0.5, Y = height − y + 0.5, in the
// pixels as stored in the file (EXIF orientation is a display rotation:
// orientationMap gives the stored ↔ displayed positions).
import { project, unproject } from './platesolve.js';

const RAD = Math.PI / 180;

// Stored pixels ↔ displayed ones for an EXIF orientation (1 to 8), the
// stored image being width × height.
export function orientationMap(orientation, width, height) {
  const W = width, H = height;
  const maps = {
    1: [(x, y) => [x, y], (x, y) => [x, y]],
    2: [(x, y) => [W - x, y], (x, y) => [W - x, y]],
    3: [(x, y) => [W - x, H - y], (x, y) => [W - x, H - y]],
    4: [(x, y) => [x, H - y], (x, y) => [x, H - y]],
    5: [(x, y) => [y, x], (x, y) => [y, x]],
    6: [(x, y) => [H - y, x], (x, y) => [y, H - x]],
    7: [(x, y) => [H - y, W - x], (x, y) => [W - y, H - x]],
    8: [(x, y) => [y, W - x], (x, y) => [W - y, x]],
  };
  const [toPhoto, fromPhoto] = maps[orientation] || maps[1];
  return { toPhoto, fromPhoto, swapped: orientation >= 5 && orientation <= 8 };
}

// Gnomonic (TAN) standard coordinates of a direction about (ra0, dec0), in
// degrees: ξ towards the east, η towards the north.
function tan(e, ra0, dec0) {
  const a0 = ra0 * RAD, d0 = dec0 * RAD;
  const ca = Math.cos(a0), sa = Math.sin(a0), cd = Math.cos(d0), sd = Math.sin(d0);
  const east = [-sa, ca, 0], north = [-sd * ca, -sd * sa, cd], axis = [cd * ca, cd * sa, sd];
  const z = e[0] * axis[0] + e[1] * axis[1] + e[2] * axis[2];
  if (z <= 1e-9) return null;
  return [(e[0] * east[0] + e[1] * east[1] + e[2] * east[2]) / z / RAD, (e[0] * north[0] + e[1] * north[1] + e[2] * north[2]) / z / RAD];
}
function untan(xi, eta, ra0, dec0) {
  const a0 = ra0 * RAD, d0 = dec0 * RAD, x = xi * RAD, y = eta * RAD;
  const ca = Math.cos(a0), sa = Math.sin(a0), cd = Math.cos(d0), sd = Math.sin(d0);
  const v = [0, 1, 2].map(k => [cd * ca, cd * sa, sd][k] + x * [-sa, ca, 0][k] + y * [-sd * ca, -sd * sa, cd][k]);
  const n = Math.hypot(...v);
  return v.map(c => c / n);
}

// Least squares: rows of terms, values; the coefficients.
function solve(rows, values) {
  const n = rows[0].length, A = Array.from({ length: n }, () => new Float64Array(n + 1));
  rows.forEach((r, k) => { for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += r[i] * r[j]; A[i][n] += r[i] * values[k]; } });
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < n; r++) if (r !== c && A[c][c]) { const k = A[r][c] / A[c][c]; for (let j = c; j <= n; j++) A[r][j] -= k * A[c][j]; }
  }
  return A.map((row, i) => row[i] ? row[n] / row[i] : 0);
}
const powers = (lo, order) => { const out = []; for (let d = lo; d <= order; d++) for (let p = d; p >= 0; p--) out.push([p, d - p]); return out; };
const poly = (terms, u, v) => terms.reduce((s, [p, q, c]) => s + c * u ** p * v ** q, 0);

// The WCS of a solved camera (platesolve.js; in the displayed photo's
// pixels) for the file's stored pixels, width × height, toPhoto and
// fromPhoto mapping them (a scale, an orientation): the tangent point at the
// lens axis, so that TAN alone is the pinhole and SIP only the distortion.
// { crval [ra, dec], crpix [X, Y], cd [[1_1, 1_2], [2_1, 2_2]] (degrees per
// pixel), sip: null | { order, a, b, ap, bp } ([p, q, coefficient] lists),
// error (the largest misfit of the polynomials, pixels), plain (the largest
// error of TAN alone, pixels), width, height }.
export function skyWcs(cam, { width, height, toPhoto = (x, y) => [x, y], fromPhoto = (x, y) => [x, y] }) {
  const axis = unproject(cam, cam.cx, cam.cy);
  const crval = [(Math.atan2(axis[1], axis[0]) / RAD + 360) % 360, Math.asin(Math.max(-1, Math.min(1, axis[2]))) / RAD];
  const [ox, oy] = fromPhoto(cam.cx, cam.cy), crpix = [ox + 0.5, height - oy + 0.5];
  // The stored image sampled on a grid: pixel offsets from CRPIX → the
  // standard coordinates the camera gives them.
  const N = 31, L = Math.max(width, height) / 2, pts = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = width * i / (N - 1), y = height * j / (N - 1), s = tan(unproject(cam, ...toPhoto(x, y)), ...crval);
    if (s) pts.push({ u: x + 0.5 - crpix[0], v: height - y + 0.5 - crpix[1], s });
  }
  // Distortion within 0.02 px everywhere: TAN alone.
  const pinhole = { ...cam, k1: 0, k2: 0 };
  let plain = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = width * i / (N - 1), y = height * j / (N - 1), q = project(pinhole, unproject(cam, ...toPhoto(x, y)));
    const [qx, qy] = q ? fromPhoto(...q) : [Infinity, Infinity];
    plain = Math.max(plain, Math.hypot(qx - x, qy - y));
  }
  // ξ, η as polynomials in u, v (normalised by L): the linear part is CD,
  // the rest, through CD⁻¹, SIP's A and B. The lowest order within 0.05 px
  // (else the best): 3 for most phone lenses, up to 7 for strong fisheyes.
  const fitted = order => {
    const terms = powers(1, order), rows = pts.map(p => terms.map(([a, b]) => (p.u / L) ** a * (p.v / L) ** b));
    const cx = solve(rows, pts.map(p => p.s[0])), cy = solve(rows, pts.map(p => p.s[1]));
    const cd = [[cx[0] / L, cx[1] / L], [cy[0] / L, cy[1] / L]];
    const det = cd[0][0] * cd[1][1] - cd[0][1] * cd[1][0], inv = [[cd[1][1] / det, -cd[0][1] / det], [-cd[1][0] / det, cd[0][0] / det]];
    let sip = null;
    if (order > 1) {
      const a = [], b = [];
      terms.forEach(([p, q], k) => {
        if (p + q < 2) return;
        const sx = cx[k] / L ** (p + q), sy = cy[k] / L ** (p + q);
        a.push([p, q, inv[0][0] * sx + inv[0][1] * sy]); b.push([p, q, inv[1][0] * sx + inv[1][1] * sy]);
      });
      // The inverse (sky → pixels): u = U + AP(U, V), from the same points.
      const und = pts.map(p => [inv[0][0] * p.s[0] + inv[0][1] * p.s[1], inv[1][0] * p.s[0] + inv[1][1] * p.s[1]]);
      const rows2 = und.map(([U, V]) => terms.map(([a, b]) => (U / L) ** a * (V / L) ** b));
      const pu = solve(rows2, pts.map((p, k) => p.u - und[k][0])), pv = solve(rows2, pts.map((p, k) => p.v - und[k][1]));
      sip = { order, a, b, ap: terms.map(([p, q], k) => [p, q, pu[k] / L ** (p + q)]), bp: terms.map(([p, q], k) => [p, q, pv[k] / L ** (p + q)]) };
    }
    const wcs = { crval, crpix, cd, sip, plain, width, height, error: 0 };
    // The misfit, both ways, at points between the grid's.
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < N - 1; j++) {
      const x = width * (i + 0.5) / (N - 1), y = height * (j + 0.5) / (N - 1), X = x + 0.5, Y = height - y + 0.5;
      const e = unproject(cam, ...toPhoto(x, y)), p = wcsPixel(wcs, e), q = wcsSky(wcs, X, Y);
      const back = q && project(cam, q), [bx, by] = back ? fromPhoto(...back) : [Infinity, Infinity];
      wcs.error = Math.max(wcs.error, p ? Math.hypot(p[0] - X, p[1] - Y) : Infinity, Math.hypot(bx - x, by - y));
    }
    return wcs;
  };
  let wcs = null;
  for (const order of plain < 0.02 ? [1] : [3, 5, 7]) {
    const w = fitted(order);
    if (!wcs || w.error < wcs.error) wcs = w;
    if (wcs.error < 0.05) break;
  }
  return wcs;
}
// A direction → FITS pixel [X, Y] (or null, behind the tangent plane), and
// back: the TAN-SIP standard.
export function wcsPixel(wcs, e) {
  const s = tan(e, ...wcs.crval);
  if (!s) return null;
  const { cd } = wcs, det = cd[0][0] * cd[1][1] - cd[0][1] * cd[1][0];
  const U = (cd[1][1] * s[0] - cd[0][1] * s[1]) / det, V = (-cd[1][0] * s[0] + cd[0][0] * s[1]) / det;
  const u = U + (wcs.sip ? poly(wcs.sip.ap, U, V) : 0), v = V + (wcs.sip ? poly(wcs.sip.bp, U, V) : 0);
  return [u + wcs.crpix[0], v + wcs.crpix[1]];
}
export function wcsSky(wcs, X, Y) {
  const u0 = X - wcs.crpix[0], v0 = Y - wcs.crpix[1];
  const u = u0 + (wcs.sip ? poly(wcs.sip.a, u0, v0) : 0), v = v0 + (wcs.sip ? poly(wcs.sip.b, u0, v0) : 0);
  return untan(wcs.cd[0][0] * u + wcs.cd[0][1] * v, wcs.cd[1][0] * u + wcs.cd[1][1] * v, ...wcs.crval);
}

// AVM's scale and rotation (CDELT1, CDELT2, CROTA2) from CD: a mirrored
// picture (det > 0, east to the right) has a positive CDELT1.
export function scaleRotation(cd) {
  const rho = Math.atan2(-cd[0][1], cd[1][1]), c = Math.cos(rho), s = Math.sin(rho);
  const cdelt2 = Math.hypot(cd[0][1], cd[1][1]), cdelt1 = cd[0][0] * c + cd[1][0] * s;
  return { scale: [cdelt1, cdelt2], rotation: rho / RAD };
}

// The WCS as a FITS header (80-character cards, as AVM's Spatial.FITSheader
// keeps it).
export function fitsHeader(wcs) {
  const cards = [];
  const num = v => (Number.isInteger(v) ? String(v) : v.toExponential(15).replace('e', 'E')).padStart(20);
  const card = (key, value, comment = '') => cards.push(`${key.padEnd(8)}= ${typeof value === 'string' ? `'${value.padEnd(8)}'`.padEnd(20) : num(value)}${comment ? ` / ${comment}` : ''}`.slice(0, 80).padEnd(80));
  const sip = wcs.sip ? '-SIP' : '';
  card('NAXIS', 2); card('NAXIS1', wcs.width); card('NAXIS2', wcs.height);
  card('WCSAXES', 2);
  card('CTYPE1', `RA---TAN${sip}`); card('CTYPE2', `DEC--TAN${sip}`);
  card('CUNIT1', 'deg'); card('CUNIT2', 'deg');
  card('RADESYS', 'ICRS');
  card('CRVAL1', wcs.crval[0], 'RA of the lens axis'); card('CRVAL2', wcs.crval[1], 'Dec of the lens axis');
  card('CRPIX1', wcs.crpix[0]); card('CRPIX2', wcs.crpix[1]);
  card('CD1_1', wcs.cd[0][0]); card('CD1_2', wcs.cd[0][1]); card('CD2_1', wcs.cd[1][0]); card('CD2_2', wcs.cd[1][1]);
  if (wcs.sip) {
    for (const [name, list] of [['A', wcs.sip.a], ['B', wcs.sip.b], ['AP', wcs.sip.ap], ['BP', wcs.sip.bp]]) {
      card(`${name}_ORDER`, wcs.sip.order);
      for (const [p, q, c] of list) card(`${name}_${p}_${q}`, c);
    }
  }
  cards.push('END'.padEnd(80));
  return cards.join('');
}

// The AVM XMP packet. info: { taken (ms), notes, software }.
export function avmPacket(wcs, { taken = null, notes = '', software = 'Coelum' } = {}) {
  const x = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const seq = list => `<rdf:Seq>${list.map(v => `<rdf:li>${x(v)}</rdf:li>`).join('')}</rdf:Seq>`;
  const n = v => +v.toPrecision(12);
  const { scale, rotation } = scaleRotation(wcs.cd);
  const fields = [
    ['MetadataVersion', '1.2'],
    ['Type', 'Observation'],
    ['Spatial.CoordinateFrame', 'ICRS'],
    ['Spatial.Equinox', 'J2000'],
    ['Spatial.ReferenceValue', [n(wcs.crval[0]), n(wcs.crval[1])]],
    ['Spatial.ReferenceDimension', [wcs.width, wcs.height]],
    ['Spatial.ReferencePixel', [n(wcs.crpix[0]), n(wcs.crpix[1])]],
    ['Spatial.Scale', [n(scale[0]), n(scale[1])]],
    ['Spatial.Rotation', n(rotation)],
    // A mirrored picture: AVM's scale and rotation cannot say it (its readers
    // take CDELT1 < 0), its older CD matrix can.
    scale[0] > 0 && ['Spatial.CDMatrix', [n(wcs.cd[0][0]), n(wcs.cd[0][1]), n(wcs.cd[1][0]), n(wcs.cd[1][1])]],
    ['Spatial.CoordsystemProjection', 'TAN'],
    ['Spatial.Quality', wcs.plain <= 1 || (wcs.sip && wcs.error <= 1) ? 'Full' : 'Position'],
    notes && ['Spatial.Notes', notes],
    ['Spatial.FITSheader', fitsHeader(wcs)],
    Number.isFinite(taken) && ['Temporal.StartTime', [new Date(taken).toISOString().replace(/\.\d+Z$/, 'Z')]],
  ].filter(Boolean);
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="${x(software)}">
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:avm="${AVM_NS}">
${fields.map(([k, v]) => `<avm:${k}>${Array.isArray(v) ? seq(v) : x(v)}</avm:${k}>`).join('\n')}
</rdf:Description>
</rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}
const AVM_NS = 'http://www.communicatingastronomy.org/avm/1.0/';

// The packet in an existing one (a file's XMP): our description replaces
// any earlier AVM one; other XMP stays. Where AVM is mixed into another
// description, or the old packet cannot be read, the new one replaces it.
export function mergeXmp(old, packet) {
  if (!old) return packet;
  const mine = packet.match(/<rdf:Description[\s\S]*?<\/rdf:Description>/)[0];
  const rest = old.replace(/<rdf:Description\b[^>]*xmlns:avm=[\s\S]*?<\/rdf:Description>\s*/g, '');
  if (rest.includes(AVM_NS) || !/<\/rdf:RDF>/.test(rest)) return packet;
  return rest.replace(/<\/rdf:RDF>/, `${mine}\n</rdf:RDF>`);
}

const utf8 = s => new TextEncoder().encode(s), text = b => new TextDecoder().decode(b);
const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const concat = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const XMP_ID = 'http://ns.adobe.com/xap/1.0/\0';

// A JPEG or PNG with the packet in its XMP (merged as mergeXmp); every other
// byte kept. Throws for other formats.
export function withXmp(bytes, packet) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] === 0xFF && b[1] === 0xD8) return jpegWithXmp(b, packet);
  if (ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n') return pngWithXmp(b, packet);
  throw new Error('Not a JPEG or PNG');
}
function jpegWithXmp(b, packet) {
  // The segments before the image data: the XMP one, and where the leading
  // APP0/APP1 (JFIF, Exif) end, after which it goes when new.
  let i = 2, old = null, lead = 2;
  while (i + 4 <= b.length && b[i] === 0xFF && b[i + 1] !== 0xDA) {
    const length = (b[i + 2] << 8) | b[i + 3];
    if (b[i + 1] === 0xE1 && ascii(b, i + 4, XMP_ID.length) === XMP_ID) old = [i, i + 2 + length];
    if ((b[i + 1] === 0xE0 || b[i + 1] === 0xE1) && lead === i) lead = i + 2 + length;
    i += 2 + length;
  }
  let body = utf8(mergeXmp(old && text(b.subarray(old[0] + 4 + XMP_ID.length, old[1])), packet));
  // One segment holds 65 533 bytes: without the old XMP if need be.
  if (body.length + XMP_ID.length + 2 > 0xFFFF) body = utf8(packet);
  if (body.length + XMP_ID.length + 2 > 0xFFFF) throw new Error('XMP too large');
  const length = body.length + XMP_ID.length + 2;
  const segment = concat([new Uint8Array([0xFF, 0xE1, length >> 8, length & 255]), utf8(XMP_ID), body]);
  return old ? concat([b.subarray(0, old[0]), segment, b.subarray(old[1])]) : concat([b.subarray(0, lead), segment, b.subarray(lead)]);
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const be32 = v => new Uint8Array([v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
const XMP_KEY = 'XML:com.adobe.xmp';
function pngWithXmp(b, packet) {
  // Chunks: an iTXt XML:com.adobe.xmp (uncompressed) is the XMP; the new one
  // goes before the first IDAT.
  const chunks = [];
  let i = 8, old = null;
  while (i + 12 <= b.length) {
    const length = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0, type = ascii(b, i + 4, 4);
    const chunk = { type, at: i, end: i + 12 + length };
    if (type === 'iTXt' && ascii(b, i + 8, XMP_KEY.length + 1) === `${XMP_KEY}\0`) {
      const data = b.subarray(i + 8, i + 8 + length);
      let k = XMP_KEY.length + 1;
      const compressed = data[k];
      k += 2;
      while (data[k]) k++; k++; // language tag
      while (data[k]) k++; k++; // translated keyword
      chunk.xmp = true;
      if (!compressed) old = text(data.subarray(k));
    }
    chunks.push(chunk);
    i = chunk.end;
    if (type === 'IEND') break;
  }
  const data = concat([utf8(`${XMP_KEY}\0\0\0\0\0`), utf8(mergeXmp(old, packet))]);
  const typed = concat([utf8('iTXt'), data]);
  const xmp = concat([be32(data.length), typed, be32(crc32(typed))]);
  const parts = [b.subarray(0, 8)];
  let placed = false;
  for (const c of chunks) {
    if (c.xmp) continue;
    if (!placed && (c.type === 'IDAT' || c.type === 'IEND')) { parts.push(xmp); placed = true; }
    parts.push(b.subarray(c.at, c.end));
  }
  return concat(parts);
}
// The XMP packet of a JPEG or PNG (for the tests and the check on save).
export function readXmp(bytes) {
  const s = text(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)), a = s.indexOf('<x:xmpmeta'), z = s.indexOf('</x:xmpmeta>');
  return a >= 0 && z > a ? s.slice(a, z + 12) : null;
}
// The stored size of a JPEG (its frame header) or PNG (IHDR), [width,
// height], or null: with the displayed size, it tells whether the browser
// turned the picture by its EXIF orientation.
export function storedSize(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n' && ascii(b, 12, 4) === 'IHDR') return [((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0, ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0];
  if (b[0] !== 0xFF || b[1] !== 0xD8) return null;
  let i = 2;
  while (i + 9 <= b.length && b[i] === 0xFF) {
    const m = b[i + 1];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return [(b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]];
    if (m === 0xDA) return null;
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return null;
}
