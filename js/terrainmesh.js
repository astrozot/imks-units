// Terrain surface geometry and height grids; ENU metres, azimuth north through east.
import { EARTH, RAD, destination } from './terrainmodel.js';
// [Mapterhorn zoom, ring half-size in metres]. Each zoom is the coarsest
// whose pixels (3.3 / 13 / 53 / 106 m at 46° N) are still finer than the
// ring's height grid (3.9 / 3.9 / 15.6 / 62.5 / 146 m): finer tiles were
// downsampled away. z11/z10 for the two outer rings cost 325 instead of 145
// tiles (38 vs 20 MB at Riva) for the same skyline within 0.05°.
export const PANORAMA_RINGS = [[14, 1000], [14, 4000], [12, 16000], [10, 64000], [9, 150000]];
// Surfaces built by this code; the UI offers a rebuild for older ones.
export const TERRAIN_GEOMETRY_REVISION = 9;
// Stored-surface format, checked by the page against what the worker sends.
export const TERRAIN_SURFACE_VERSION = 9;
// The eye is this far above the place's ground elevation.
export const EYE_HEIGHT = 2;
// Dense mesh cells per ring side (powers of two for the RTIN simplifier):
// 2 m to 1 km (the ground at your feet), 7.8 m to 4 km, then 31 / 125 / 586 m, so a cell subtends at most about 0.5°
// at each ring's inner edge. Adaptive triangulation keeps what the view needs.
export const TERRAIN_DIVISIONS = [1024, 1024, 1024, 1024, 512];
// Height-texture resolution per ring, matched to the downloaded data rather
// than the mesh: 3.9 m out to 4 km, then 15.6 / 62.5 / 146 m. Shading normals
// and terrain shadows come from these grids, never from triangle vertices.
export const TERRAIN_GRID_SIZES = [512, 2048, 2048, 2048, 2048];
export const GRID_MISSING = 65535;

// Heights relative to the eye at texel centres (-extent+(i+0.5)*2*extent/size),
// with no Earth-curvature term: shaders add it from the horizontal position.
// Each grid gets its own linear 16-bit quantisation, typically a few cm.
export function packGrid(values, extent, size) {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!Number.isFinite(lo)) lo = hi = 0;
  const scale = Math.max((hi - lo) / 65534, 1 / 1024), heights = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) heights[i] = Number.isFinite(values[i]) ? Math.round((values[i] - lo) / scale) : GRID_MISSING;
  return { size, extent, heights, scale, offset: lo, max: hi };
}
// Exact (slow) grid construction for arbitrary samplers; the worker uses the
// interpolated tile resampler in terrainmodel.js for full-size grids.
export function makeGrid({ place, sample, extent, size, zoom }) {
  const values = new Float32Array(size * size), step = extent * 2 / size;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = -extent + (i + 0.5) * step, y = -extent + (j + 0.5) * step;
    const h = sample(...destination(place[0], place[1], Math.atan2(x, y) / RAD, Math.hypot(x, y)), zoom);
    values[j * size + i] = h === null || !Number.isFinite(h) ? NaN : h - place[2];
  }
  return packGrid(values, extent, size);
}

// Height of the existing regular grid's actual triangle, not a bilinear patch.
export function meshHeightAt(mesh,x,y) {
  const n=Math.sqrt(mesh.positions.length/3),cx=(x+mesh.extent)/mesh.step,cy=(y+mesh.extent)/mesh.step;
  const i=Math.max(0,Math.min(n-2,Math.floor(cx))),j=Math.max(0,Math.min(n-2,Math.floor(cy))),u=cx-i,v=cy-j;
  const a=j*n+i,h=k=>mesh.positions[k*3+2];
  return u+v<=1?h(a)*(1-u-v)+h(a+1)*u+h(a+n)*v:h(a+1)*(1-v)+h(a+n)*(1-u)+h(a+n+1)*(u+v-1);
}

// The terrain is drawn from this distance to the eye (the bare-earth DEM has
// no buildings or trees). If the eye lies below the nearby model ground (a
// wrong place elevation), the start moves out, up to 100 m, rather than
// burying the view; the eye itself is never raised.
export const NEAR_FIELD = 2;
// x, y, lift: for an eye moved there (shiftedLift).
export function nearFieldFor(grid, x = 0, y = 0, lift = 0) {
  for (const r of [NEAR_FIELD, 5, 10, 20, 50]) {
    let clear = true;
    for (let a = 0; a < 64 && clear; a++) { const h = gridHeightAt(grid, x + Math.sin(a * Math.PI / 32) * r, y + Math.cos(a * Math.PI / 32) * r) - lift; if (!(h < -0.5)) clear = false; }
    if (clear) return r;
  }
  return 100;
}
// Bilinear height of a ring grid (relative to the eye, with curvature).
export function gridHeightAt(grid,x,y) {
  const n=grid.size,s=grid.extent*2/n,cx=(x+grid.extent)/s-.5,cy=(y+grid.extent)/s-.5;
  const i=Math.max(0,Math.min(n-2,Math.floor(cx))),j=Math.max(0,Math.min(n-2,Math.floor(cy))),u=Math.max(0,Math.min(1,cx-i)),v=Math.max(0,Math.min(1,cy-j));
  const h=k=>{const r=grid.heights[k];return r===GRID_MISSING?NaN:r*grid.scale+grid.offset;},a=j*n+i;
  return (h(a)*(1-u)+h(a+1)*u)*(1-v)+(h(a+n)*(1-u)+h(a+n+1)*u)*v-(x*x+y*y)*0.87/(2*EARTH);
}
// For drawing a surface from an eye moved x, y metres (east, north) without
// rebuilding it (the renderer's shift): the lift that keeps the eye
// EYE_HEIGHT above the ground there (NaN outside the innermost ring).
export function shiftedLift(surface,x,y) {
  const grid=surface.meshes[0].grid;
  if(!grid||Math.max(Math.abs(x),Math.abs(y))>=grid.extent)return NaN;
  return gridHeightAt(grid,x,y)+(x*x+y*y)*0.87/(2*EARTH)+EYE_HEIGHT;
}

// The shaded surface supplies the mountain silhouette. Only the omitted near
// field needs a neutral fill: never paint an independently traced distant hill
// behind the mesh, where it can protrude as a black band when zoomed.
const foregrounds=new WeakMap();
export function terrainForeground(surface) {
  if(!foregrounds.has(surface)) {
    const mesh=surface.meshes[0],distance=surface.metrics?.nearField??NEAR_FIELD;
    // Stored meshes are compacted, so use the ring's height grid when present.
    const height=mesh.grid?(x,y)=>gridHeightAt(mesh.grid,x,y):(x,y)=>meshHeightAt(mesh,x,y);
    // The fill is drawn under the terrain, whose near edge starts at this
    // distance. Overlap them (highest point over the next 30 m, plus 0.05°)
    // so their anti-aliased edges never leave a seam where the sky shows.
    foregrounds.set(surface,az=>{
      const a=az*RAD,sin=Math.sin(a),cos=Math.cos(a);
      let top=-90;
      for(let d=distance;d<=distance*1.3+1e-6;d+=distance*0.05)top=Math.max(top,Math.atan2(height(sin*d,cos*d),d)/RAD);
      return top+0.05;
    });
  }
  return foregrounds.get(surface);
}

// Trace the *rendered triangles* in horizontal ray planes. This includes the
// exact 100 m cutoff and ring seams and avoids a second, expensive geodetic DEM
// march whose peaks do not necessarily exist in the displayed mesh.
// lift: the eye raised this far (m) above the one the mesh was built for.
export function meshHorizon(meshes,{step=.1,nearField=NEAR_FIELD,radius=150000,lift=0}={}) {
  const count=Math.round(360/step),slopes=new Float64Array(count).fill(-Infinity);
  const directions=Array.from({length:count},(_,i)=>[Math.sin(i*2*Math.PI/count),Math.cos(i*2*Math.PI/count)]);
  for(const {positions:p,indices} of meshes){
   const bearings=new Float64Array(p.length/3),distances=new Float64Array(p.length/3);
   for(let k=0;k<bearings.length;k++){bearings[k]=(Math.atan2(p[k*3],p[k*3+1])/RAD+360)%360;distances[k]=Math.hypot(p[k*3],p[k*3+1]);}
   for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
    const ax=p[a],ay=p[a+1],az=p[a+2],bx=p[b],by=p[b+1],cx=p[c],cy=p[c+1];
    if(Math.max(distances[indices[i]],distances[indices[i+1]],distances[indices[i+2]])<nearField)continue;
    const ux=bx-ax,uy=by-ay,vx=cx-ax,vy=cy-ay,uz=p[b+2]-az,vz=p[c+2]-az,det=ux*vy-uy*vx;
    if(!det)continue;
    const u0=(-ax*vy+ay*vx)/det,v0=(-ux*ay+uy*ax)/det,w0=1-u0-v0,z0=az-lift+u0*uz+v0*vz;
    let first=0,last=count-1;
    if(Math.min(u0,v0,w0)<-1e-9){
      let aa=bearings[indices[i]],ab=bearings[indices[i+1]],ac=bearings[indices[i+2]],swap;
      if(aa>ab){swap=aa;aa=ab;ab=swap;}if(ab>ac){swap=ab;ab=ac;ac=swap;}if(aa>ab){swap=aa;aa=ab;ab=swap;}
      const gap0=ab-aa,gap1=ac-ab,gap2=aa+360-ac;let start,end;
      if(gap0>=gap1&&gap0>=gap2){start=ab;end=aa;}else if(gap1>=gap2){start=ac;end=ab;}else{start=aa;end=ac;}
      if(end<start)end+=360;
      first=Math.ceil(start/step-1e-8);last=Math.floor(end/step+1e-8);
    }
    for(let bin=first;bin<=last;bin++){
      const k=bin%count,[dx,dy]=directions[k],us=(dx*vy-dy*vx)/det,vs=(ux*dy-uy*dx)/det;
      let lo=nearField,hi=radius;
      const ws=-us-vs;
      if(Math.abs(us)<1e-15){if(u0< -1e-9)continue;}else if(us>0)lo=Math.max(lo,-u0/us);else hi=Math.min(hi,-u0/us);
      if(Math.abs(vs)<1e-15){if(v0< -1e-9)continue;}else if(vs>0)lo=Math.max(lo,-v0/vs);else hi=Math.min(hi,-v0/vs);
      if(Math.abs(ws)<1e-15){if(w0< -1e-9)continue;}else if(ws>0)lo=Math.max(lo,-w0/ws);else hi=Math.min(hi,-w0/ws);
      if(hi+1e-7<lo)continue;
      const slope=us*uz+vs*vz+z0/(z0>=0?lo:hi);
      slopes[k]=Math.max(slopes[k],slope);
    }
  }
  }
  return Float32Array.from(slopes,s=>Number.isFinite(s)?Math.atan(s)/RAD:-90);
}
export const lightVector = (az, alt) => [Math.sin(az * RAD) * Math.cos(alt * RAD), Math.cos(az * RAD) * Math.cos(alt * RAD), Math.sin(alt * RAD)];
// Krisciunas & Schaefer (1991) phase law, normalised at full Moon.
// This is direct source brightness, not their scattered-sky model.
export function moonFlux(phase, distance = 384400) {
  const a = Math.abs(phase);
  return 2.5e-6 * 10 ** (-0.4 * (0.026 * a + 4e-9 * a ** 4)) * (384400 / distance) ** 2;
}
// A regular ring grid. `values` (heights relative to the eye on the vertex
// lattice, NaN = missing) replaces per-vertex `sample` calls when given.
// The builder supplies a reusable `positions` buffer, and skips the dense
// triangle list (`triangles: false`): the RTIN simplifier rebuilds triangles
// from the lattice, so a gap-free ring only needs `missing` counted.
export function makeRing({ place, sample, extent, inner = 0, divisions = 512, zoom, values = null, gridSize = 0, positions: scratch = null, triangles = true }) {
  const n = divisions + 1, step = extent * 2 / divisions, valid = new Uint8Array(n * n);
  const positions = scratch && scratch.length >= n * n * 3 ? scratch.subarray(0, n * n * 3) : new Float32Array(n * n * 3);
  let missing = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -extent + i * step, y = -extent + j * step, k = j * n + i, d = Math.hypot(x, y);
    let h;
    if (values) h = values[k];
    else { const raw = sample(...destination(place[0], place[1], Math.atan2(x, y) / RAD, d), zoom); h = raw === null ? NaN : raw - place[2]; }
    valid[k] = Number.isFinite(h) ? 1 : 0;
    if (!valid[k] && Math.max(Math.abs(x), Math.abs(y)) >= inner) missing++;
    positions[k * 3] = x; positions[k * 3 + 1] = y; positions[k * 3 + 2] = valid[k] ? h - d * d * 0.87 / (2 * EARTH) : -10000;
  }
  // Holes keep their full triangle list (the simplifiers leave them as is).
  if (!triangles && !missing) return { positions, indices: new Uint32Array(0), missing, step, extent, inner };
  const indices = new Uint32Array(divisions * divisions * 6);
  let count = 0;
  for (let j = 0; j < divisions; j++) for (let i = 0; i < divisions; i++) {
    const x = -extent + (i + 0.5) * step, y = -extent + (j + 0.5) * step;
    if (Math.max(Math.abs(x), Math.abs(y)) < inner) continue;
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    if (valid[a] && valid[b] && valid[c]) { indices[count++] = a; indices[count++] = b; indices[count++] = c; }
    if (valid[b] && valid[d] && valid[c]) { indices[count++] = b; indices[count++] = d; indices[count++] = c; }
  }
  const mesh = { positions, indices: indices.slice(0, count), missing, step, extent, inner };
  if (gridSize) mesh.grid = makeGrid({ place, sample, extent, size: gridSize, zoom });
  return mesh;
}
// Keep only referenced vertices (after simplification): dense lattices are
// needed while building, not for drawing, horizons or storage.
// `remap` may lend a reusable Int32Array (at least one entry per vertex).
export function compactMesh(mesh, { remap: scratch = null } = {}) {
  const { positions: p, indices: source } = mesh, indices = new Uint32Array(source.length);
  const remap = scratch?.length >= p.length / 3 ? scratch.subarray(0, p.length / 3).fill(-1) : new Int32Array(p.length / 3).fill(-1);
  let used = 0;
  for (let i = 0; i < source.length; i++) { const k = source[i]; if (remap[k] < 0) remap[k] = used++; indices[i] = remap[k]; }
  const positions = new Float32Array(used * 3);
  for (let k = 0; k < remap.length; k++) if (remap[k] >= 0) {
    const at = remap[k] * 3, source = k * 3;
    positions[at] = p[source]; positions[at + 1] = p[source + 1]; positions[at + 2] = p[source + 2];
  }
  return { ...mesh, positions, indices, compact: true };
}
// OSM multipolygon: islands remain land. Bounds avoid testing distant vertices.
export function waterSampler(data) {
  const points = data.outer.flat(), xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const inside = (lat, lon, ring) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x, y] = ring[i], [a, b] = ring[j];
      if ((y > lat) !== (b > lat) && lon < (a - x) * (lat - y) / (b - y) + x) hit = !hit;
    }
    return hit;
  };
  return { elevation: data.elevation, contains(lat, lon) {
    return lon >= bounds[0] && lon <= bounds[2] && lat >= bounds[1] && lat <= bounds[3] && data.outer.some(r => inside(lat, lon, r)) && !data.inner.some(r => inside(lat, lon, r));
  } };
}
// Match each fine outer edge to the next ring's piecewise-linear inner edge.
// Without this, different grid spacings leave cracks at shared boundaries.
export function stitchRings(meshes) {
  for (let r = 0; r + 1 < meshes.length; r++) {
    const coarse = meshes[r + 1], p = coarse.positions;
    stitchRing(meshes[r], { extent: coarse.extent, step: coarse.step, n: Math.sqrt(p.length / 3), height: k => p[k * 3 + 2] });
  }
}
// One seam: the fine ring's perimeter heights from the coarse lattice
// ({ extent, step, n, height(vertex index) }), which may be just a band of it.
export function stitchRing(fine, coarse) {
  const fn = Math.sqrt(fine.positions.length / 3), cn = coarse.n, height = coarse.height;
  // Visit only the perimeter, rather than scanning a million interior
  // vertices that cannot participate in a seam.
  const stitch = (i, j) => {
    const k = j * fn + i, x = fine.positions[k * 3], y = fine.positions[k * 3 + 1], cx = (x + coarse.extent) / coarse.step, cy = (y + coarse.extent) / coarse.step;
    const a = Math.floor(cx + 1e-7), b = Math.floor(cy + 1e-7), u = Math.max(0, cx - a), v = Math.max(0, cy - b);
    const points = [b * cn + a, b * cn + Math.min(cn - 1, a + 1), Math.min(cn - 1, b + 1) * cn + a, Math.min(cn - 1, b + 1) * cn + Math.min(cn - 1, a + 1)], weights = [(1-u)*(1-v), u*(1-v), (1-u)*v, u*v];
    fine.positions[k * 3 + 2] = points.reduce((s, p, t) => s + height(p) * weights[t], 0);
  };
  for (let i = 0; i < fn; i++) { stitch(i, 0); stitch(i, fn - 1); }
  for (let j = 1; j < fn - 1; j++) { stitch(0, j); stitch(fn - 1, j); }
}
// The part of a (dense, unsimplified) ring lattice that the next finer ring's
// seam reads: vertices around the square of half-size `extent`, as a band
// for stitchRing (built in separate workers, rings travel as compact meshes).
export function ringBand(mesh, extent) {
  const p = mesh.positions, n = Math.round(Math.sqrt(p.length / 3)), step = mesh.step;
  const lo = Math.max(0, Math.floor((mesh.extent - extent) / step) - 2), hi = Math.min(n - 1, Math.ceil((mesh.extent + extent) / step) + 2), w = hi - lo + 1;
  const z = new Float32Array(w * w);
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) z[j * w + i] = p[((lo + j) * n + lo + i) * 3 + 2];
  return { extent: mesh.extent, step, n, lo, w, z };
}
export const bandLattice = band => ({ extent: band.extent, step: band.step, n: band.n,
  height: k => { const j = Math.floor(k / band.n) - band.lo, i = k % band.n - band.lo; return band.z[j * band.w + i]; } });
