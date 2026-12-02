import { createTerrainRenderer } from '../js/terrainrender.js';
import { TERRAIN_SURFACE_VERSION } from '../js/terrainmesh.js';
import { read, saveMountainView, removeRegion } from './storage.js';
import { containsPosition, TERRAIN_PACKAGE_VERSION } from './terrain-source.js';
import { WalkingView } from './walking.js';

const $ = id => document.getElementById(id);
export const cameraRotation = (azimuth, altitude) => {
  const a = azimuth * Math.PI / 180, b = altitude * Math.PI / 180;
  // Same zenith-up ENU camera as Coelum's lookAt(), without the sky catalogue.
  return [-Math.cos(a), Math.sin(a), 0, -Math.sin(b) * Math.sin(a), -Math.sin(b) * Math.cos(a), Math.cos(b), Math.cos(b) * Math.sin(a), Math.cos(b) * Math.cos(a), Math.sin(b)];
};
function workerJob(url, payload, signal, progress) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(url, { type: 'module' });
    const finish = (fn, value) => { signal.removeEventListener('abort', abort); worker.terminate(); fn(value); };
    const abort = () => finish(reject, signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = event => finish(reject, new Error(event.message || 'Mountain preparation failed'));
    worker.onmessage = ({ data }) => {
      if (data.type === 'error' || data.error) finish(reject, new Error(data.text || data.error));
      else if (data.type === 'ready') finish(resolve, data.surface);
      else if (data.groups) finish(resolve, Object.values(data.groups).flatMap(group => group.features));
      else progress(data.text || data.progress || 'Preparing mountain view…');
    };
    worker.postMessage(payload);
  });
}
export function validMountainView(data) {
  const s = data?.surface;
  return s?.version === TERRAIN_SURFACE_VERSION && s.profile instanceof Float32Array && s.profile.length === 3600 && s.profile.every(Number.isFinite) && s.meshes?.length === 5 && s.metrics?.missingVertices === 0 && !s.metrics?.errors?.length && s.metrics?.water?.available && s.metrics?.landCover?.available && !s.metrics?.landCover?.failed && s.meshes.every(m => m.positions instanceof Float32Array && m.indices instanceof Uint32Array && m.grid?.heights instanceof Uint16Array && !m.grid.heights.some(v => v === 65535) && m.cover?.classes instanceof Uint8Array && m.water?.levels instanceof Float32Array) && Array.isArray(data.labels);
}
function buffersOf(surface) {
  return [surface.profile, ...surface.meshes.flatMap(m => [m.positions, m.indices, m.grid.heights, m.cover.classes, m.water.levels])];
}
async function signature(data) {
  const hashes = [];
  for (const array of buffersOf(data.surface)) hashes.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', array)), v => v.toString(16).padStart(2, '0')).join(''));
  return JSON.stringify([data.surface.place, data.surface.eye, data.labels, hashes]);
}
export async function buildMountainView({ name, place, signal, progress }) {
  const surface = await workerJob(new URL('./mountain-worker.js', import.meta.url), { place, options: { strictOffline: true, retainTiles: false } }, signal, progress);
  signal.throwIfAborted();
  progress('Downloading and checking mountain names…');
  const nameSurface = { place: surface.place, eye: surface.eye, profile: surface.profile, meshes: surface.meshes.map(({ positions, indices, grid }) => ({ positions, indices, grid })) };
  const labels = await workerJob(new URL('./mountain-names-worker.js', import.meta.url), { surface: nameSurface, groups: ['peaks', 'settlements', 'water', 'cabins'] }, signal, progress);
  const data = { surface, labels };
  if (!validMountainView(data)) throw new Error('The mountain view is incomplete. It has not been saved.');
  const bytes = buffersOf(surface).reduce((sum, array) => sum + array.byteLength, 0) + JSON.stringify(labels).length * 2;
  const estimate = await navigator.storage?.estimate?.();
  if (estimate?.quota && bytes > estimate.quota - (estimate.usage || 0)) throw new Error('Not enough device storage for this mountain view. Remove a saved area and try again.');
  await navigator.storage?.persist?.();
  const record = { id: crypto.randomUUID(), type: 'panorama', name, place, created: Date.now(), bytes, version: TERRAIN_SURFACE_VERSION };
  const expected = await signature(data);
  signal.throwIfAborted();
  progress('Saving and verifying the complete mountain view…');
  await saveMountainView(record, data);
  try {
    const restored = await read('archives', `${record.id}:view`);
    if (!validMountainView(restored) || await signature(restored) !== expected) throw new Error('The saved mountain view could not be verified.');
    signal.throwIfAborted();
  } catch (error) { await removeRegion(record.id); throw error; }
  return record;
}

export async function computeWalkingView(region, place, { signal, progress = () => {} }) {
  if (region.terrain?.version !== TERRAIN_PACKAGE_VERSION || !containsPosition(region.terrain.bounds, place)) throw new Error('This position is outside downloaded walking terrain.');
  const offlineRegion = region.terrain.id;
  // Keep the five Coelum rings and renderer, with a smaller moving-view mesh
  // budget. The viewpoint/eye height, relief, water and names are recomputed.
  const surface = await workerJob(new URL('./mountain-worker.js', import.meta.url), { place, options: { strictOffline: true, retainTiles: false, offlineRegion, divisions: [256, 512, 512, 512, 256], gridSizes: [256, 1024, 1024, 1024, 1024] } }, signal, progress);
  const nameSurface = { place: surface.place, eye: surface.eye, profile: surface.profile, meshes: surface.meshes.map(({ positions, indices, grid }) => ({ positions, indices, grid })) };
  const labels = await workerJob(new URL('./mountain-names-worker.js', import.meta.url), { surface: nameSurface, groups: ['peaks', 'settlements', 'water', 'cabins'], offlineRegion }, signal, progress);
  const data = { surface, labels };
  if (!validMountainView(data)) throw new Error('This offline landscape could not be completed. Download walking terrain for the area again.');
  return data;
}

export function mountainViewer({ resolveArea = () => null, onPosition = () => {}, onVisibility = () => {} } = {}) {
  const dialog = $('mountain-dialog'), canvas = $('mountain-canvas'), labels = $('mountain-labels');
  let renderer, current, frame = 0, az = 0, alt = 8, fov = 90;
  const pointers = new Map(); let lastDistance = null;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const drawLabels = (W, H, radius, rotation) => {
    const scale = Math.min(devicePixelRatio || 1, 2);
    labels.width = Math.round(W * scale); labels.height = Math.round(H * scale);
    const ctx = labels.getContext('2d'); ctx.scale(scale, scale); ctx.font = '12px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = '#fafff0'; ctx.fillStyle = '#1d473b';
    const placed = [];
    for (const feature of [...current.labels].sort((a, b) => b.skyline - a.skyline || a.distance - b.distance)) {
      const v = feature.vector, dot = start => v.reduce((sum, value, i) => sum + value * rotation[start + i], 0), forward = dot(6);
      if (forward < .1) continue;
      const x = W / 2 - radius * dot(0) / (1 + forward), y = H / 2 - radius * dot(3) / (1 + forward), width = ctx.measureText(feature.name).width;
      if (x < 10 || x + width > W - 10 || y < 24 || y > H - 12 || placed.some(p => Math.abs(p.y - y) < 24 && x < p.x + p.width + 12 && x + width + 12 > p.x)) continue;
      ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeText(feature.name, x + 5, y - 6); ctx.fillText(feature.name, x + 5, y - 6); placed.push({ x, y, width });
      if (placed.length >= 50) break;
    }
  };
  const draw = () => {
    frame = 0; if (!current || !dialog.open || !renderer) return;
    const { width: W, height: H } = canvas.getBoundingClientRect(), rotation = cameraRotation(az, alt), radius = W / (2 * Math.tan(fov * Math.PI / 720));
    const s = current.surface;
    try {
      const result = renderer.draw({ W, H, radius, rotation, moving: pointers.size > 0, sun: { az: 225, alt: 45 }, moon: { az: 0, alt: -90 }, flux: 0, exposure: 2 ** .7, nearField: s.metrics.nearField, eyeElevation: s.eye, landCover: true, waterColor: true, shadows: true, progressive: true, atmosphere: true, noiseOrigin: [(s.place[1] * 111320 * Math.cos(s.place[0] * Math.PI / 180)) % 100000, (s.place[0] * 110574) % 100000] });
      drawLabels(W, H, radius, rotation);
      $('mountain-bearing').textContent = `${Math.round((az % 360 + 360) % 360)}° · ${Math.round(fov)}° field of view`;
      canvas.dataset.ready = 'true';
      if (result?.shadowsPending) requestDraw();
    } catch (error) { $('mountain-note').textContent = error.message; }
  };
  const requestDraw = () => { if (!frame) frame = requestAnimationFrame(draw); };
  const zoom = factor => { fov = clamp(fov * factor, 20, 120); requestDraw(); };
  canvas.addEventListener('pointerdown', event => { canvas.setPointerCapture(event.pointerId); pointers.set(event.pointerId, [event.clientX, event.clientY]); });
  canvas.addEventListener('pointermove', event => {
    const previous = pointers.get(event.pointerId); if (!previous) return;
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
    if (pointers.size === 1) { az -= (event.clientX - previous[0]) * fov / canvas.clientWidth; alt = clamp(alt + (event.clientY - previous[1]) * fov / canvas.clientWidth, -45, 70); }
    else { const [a, b] = [...pointers.values()]; const distance = Math.hypot(a[0] - b[0], a[1] - b[1]); if (lastDistance && distance) fov = clamp(fov * lastDistance / distance, 20, 120); lastDistance = distance; }
    requestDraw();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, event => { pointers.delete(event.pointerId); lastDistance = null; requestDraw(); });
  canvas.addEventListener('wheel', event => { event.preventDefault(); zoom(Math.exp(event.deltaY * .001)); }, { passive: false });
  canvas.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '-', '='].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'ArrowLeft') az -= 5; else if (event.key === 'ArrowRight') az += 5;
    else if (event.key === 'ArrowUp') alt = clamp(alt + 5, -45, 70); else if (event.key === 'ArrowDown') alt = clamp(alt - 5, -45, 70);
    else zoom(event.key === '-' ? 1.15 : 1 / 1.15); requestDraw();
  });
  $('mountain-zoom-in').onclick = () => zoom(1 / 1.25);
  $('mountain-zoom-out').onclick = () => zoom(1.25);
  $('mountain-north').onclick = () => { az = 0; alt = 8; fov = 90; requestDraw(); };
  const walking = new WalkingView({
    resolveArea, build: computeWalkingView, onPosition,
    onFollowing: following => { $('mountain-follow').textContent = following ? 'Stop GPS' : 'Follow GPS'; $('mountain-follow').setAttribute('aria-pressed', String(following)); },
    onStatus: ({ kind, message }) => { $('mountain-progress').textContent = message; canvas.dataset.state = kind; $('mountain-progress').classList.toggle('error', ['outside', 'error', 'accuracy'].includes(kind)); },
    onView: (data, place, area) => {
      if (!dialog.open) return;
      renderer ||= createTerrainRenderer(canvas); renderer.setMeshes(data.surface.meshes); current = data;
      canvas.hidden = labels.hidden = false; canvas.dataset.ready = 'false'; canvas.dataset.place = JSON.stringify(place);
      canvas.dataset.eye = String(data.surface.eye);
      $('mountain-title').textContent = area.name;
      $('mountain-note').textContent = `Offline walking landscape · view at ${place[0].toFixed(5)}, ${place[1].toFixed(5)} · eye ${data.surface.eye.toFixed(0)} m · daylight terrain preview`;
      requestDraw();
    },
  });
  $('mountain-follow').onclick = () => walking.follow();
  $('mountain-refresh').onclick = () => walking.retry();
  new ResizeObserver(requestDraw).observe(canvas);
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); $('mountain-note').textContent = 'Graphics paused. The mountain view remains saved.'; });
  canvas.addEventListener('webglcontextrestored', () => { renderer?.destroy(); renderer = createTerrainRenderer(canvas); if (current) renderer.setMeshes(current.surface.meshes); requestDraw(); });
  dialog.addEventListener('close', () => { walking.close(); onVisibility(false); cancelAnimationFrame(frame); frame = 0; renderer?.destroy(); renderer = null; current = null; pointers.clear(); canvas.dataset.ready = 'false'; });
  return {
    openArea(area, place) {
      if (area.terrain?.version !== TERRAIN_PACKAGE_VERSION || !containsPosition(area.terrain.bounds, place)) throw new Error('Download walking terrain covering this position first.');
      walking.close(); renderer?.destroy(); renderer = null; current = null;
      canvas.hidden = labels.hidden = true; canvas.dataset.ready = 'false'; az = 0; alt = 8; fov = 90;
      $('mountain-title').textContent = area.name; $('mountain-note').textContent = 'Preparing a landscape from saved regional terrain…';
      $('mountain-follow').disabled = $('mountain-refresh').disabled = false;
      if (!dialog.open) dialog.showModal(); onVisibility(true); walking.open(area, place);
    },
    async open(record) {
      const data = await read('archives', `${record.id}:view`);
      if (!validMountainView(data)) throw new Error('This mountain view is missing or needs an update. Download the viewpoint again.');
      canvas.dataset.ready = 'false';
      canvas.hidden = labels.hidden = false; walking.close();
      canvas.dataset.state = 'ready'; $('mountain-progress').classList.remove('error');
      renderer?.destroy(); renderer = createTerrainRenderer(canvas); renderer.setMeshes(data.surface.meshes); current = data;
      az = 0; alt = 8; fov = 90;
      $('mountain-title').textContent = record.name;
      $('mountain-note').textContent = `Saved offline · ${record.place[0].toFixed(5)}, ${record.place[1].toFixed(5)} · eye ${data.surface.eye.toFixed(0)} m · daylight terrain preview`;
      const area = resolveArea(record.place);
      $('mountain-follow').disabled = $('mountain-refresh').disabled = !area;
      $('mountain-progress').textContent = area ? 'Walking terrain is available. Follow GPS to update this view as you move.' : 'Fixed snapshot. Download walking terrain for this area to follow your position.';
      canvas.dataset.place = JSON.stringify(record.place);
      if (!dialog.open) dialog.showModal(); onVisibility(true);
      if (area) walking.open(area, record.place, true);
      requestDraw();
    }
  };
}
