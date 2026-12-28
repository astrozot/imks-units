// Keep vector geometry, labels and path colors; bound GPU fill cost on
// high-density phones (3x would shade nine pixels per CSS pixel).
export const mapPixelRatio = (ratio = globalThis.devicePixelRatio || 1) => Math.min(ratio, 1.5);
export const contourCacheSize = (width = globalThis.innerWidth || 1024) => width <= 900 ? 16 : 32;

// Reuse already rendered contour tiles during gestures. New extraction waits
// until movement ends, so intermediate pinch zooms don't compete with panning.
export function whenMapSettles(map, signal, delay = 80) {
  signal.throwIfAborted();
  if (!map?.isMoving()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => { clearTimeout(timer); map.off('moveend', ended); signal.removeEventListener('abort', aborted); };
    const aborted = () => { cleanup(); reject(signal.reason || new DOMException('Canceled', 'AbortError')); };
    const ended = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!map.isMoving()) { cleanup(); resolve(); } }, delay);
    };
    map.on('moveend', ended); signal.addEventListener('abort', aborted, { once: true });
    if (!map.isMoving()) ended();
  });
}

// 3D terrain workarounds for MapLibre 5.14, applied after each setTerrain. Fast
// 3D movement on phones used to grow GPU memory until iOS closed the page.
export function patchTerrain(map, pixelRatio = map.getPixelRatio()) {
  const terrain = map.terrain, proto = terrain && Object.getPrototypeOf(terrain);
  if (!proto) return;
  // 1. Leak: getTerrainData re-uploads a DEM tile that needsTerrainPrepare (as
  // its neighbours load) into a new texture, dropping the old one (~1 MB each).
  // Return the old one to the painter's pool first, so it is reused instead.
  if (!proto.getTerrainData.recycles) {
    const getTerrainData = proto.getTerrainData;
    proto.getTerrainData = function (tileID) {
      const tile = this.tileManager.getSourceTile(tileID, true);
      if (tile?.dem && tile.demTexture && tile.needsTerrainPrepare) { this.painter.saveTileTexture(tile.demTexture); tile.demTexture = null; }
      return getTerrainData.call(this, tileID);
    };
    proto.getTerrainData.recycles = true;
  }
  // 2. Size: terrain tiles are drawn into render targets of tileSize × qualityFactor
  // (1024 × 2 = 2048 px: 16 MB of colour + 16 MB of depth each, up to 30 of them),
  // made for 2x screens. Our map renders at most at 1.5x: match that.
  const quality = Math.max(1, Math.min(2, pixelRatio)), rtt = map.painter?.renderToTexture, pool = rtt?.pool;
  if (pool && terrain.qualityFactor !== quality) {
    terrain.qualityFactor = quality;
    const size = Math.round(terrain.tileManager.tileSize * quality);
    if (pool._tileSize !== size) { pool.destruct(); rtt.pool = new pool.constructor(pool._context, pool._size, size); }
  }
  fixTerrainDepthReadback(terrain);
}

// MapLibre (5.14) bug: an animated move over 3D terrain holds the height of the
// map's centre, and only a gesture lets it go. Heights that load after the move
// (always so when 3D is switched on) are then ignored: the map stays centred at
// sea level under the ground, showing another place, and the next gesture jumps
// to it (over 1 km at Pinzolo). Let go when the move ends; the next frame puts
// the centre on the ground.
export function keepCenterOnGround(map) {
  map.on('moveend', () => {
    if (!map.terrain || !map._elevationFreeze || map.isMoving()) return;
    map._elevationFreeze = false; map.triggerRepaint();
  });
}

// MapLibre (5.14) bug: Terrain.depthAtPoint reads its depth buffer at CSS pixels,
// but that buffer is sized painter.width / devicePixelRatio, i.e. scaled by
// pixelRatio / devicePixelRatio (pointCoordinate scales; depthAtPoint doesn't).
// With our capped pixelRatio it reads the wrong pixel, so markers on 3D terrain
// (your position, the pin) count as hidden and fade to opacityWhenCovered.
function fixTerrainDepthReadback(terrain) {
  const proto = terrain && Object.getPrototypeOf(terrain);
  if (!proto?.depthAtPoint || proto.depthAtPoint.scaled) return;
  const depthAtPoint = proto.depthAtPoint;
  proto.depthAtPoint = function (point) {
    const k = this.painter.pixelRatio / (globalThis.devicePixelRatio || 1);
    return depthAtPoint.call(this, k === 1 ? point : { x: Math.round(point.x * k), y: Math.round(point.y * k) });
  };
  proto.depthAtPoint.scaled = true;
}
