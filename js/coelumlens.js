// The magnifier of the sky explorer (coelumui.js) over the terrain: the point
// under the finger, with buttons to share it, go there or align with it.
import { skyRadius } from './coelumsky.js';
import { projectVector } from './coelum.js';
import { drawTerrainLens, terrainLensLayout, terrainPointCoordinates } from './terrainlens.js';
import { t as translate } from './i18n.js';

export function createTerrainLens(ui) {
  const {
    viewport, canvas,
  } = ui;
  const terrainLens = document.createElement('canvas');
  terrainLens.className = 'coelum-terrain-lens'; terrainLens.hidden = true;
  terrainLens.setAttribute('role', 'img'); viewport.append(terrainLens);
  const terrainShare = document.createElement('button');
  terrainShare.type = 'button'; terrainShare.className = 'coelum-terrain-action coelum-terrain-share'; terrainShare.hidden = true;
  viewport.append(terrainShare);
  const terrainMove = document.createElement('button');
  terrainMove.type = 'button'; terrainMove.className = 'coelum-terrain-action coelum-terrain-move'; terrainMove.hidden = true;
  viewport.append(terrainMove);
  // What aligned with the lens' point of the horizon (alignment.js)
  const terrainAlign = document.createElement('button');
  terrainAlign.type = 'button'; terrainAlign.className = 'coelum-chip coelum-terrain-align'; terrainAlign.hidden = true;
  viewport.append(terrainAlign);
  let lensPoint = null, lensRotation = null, lensHit = null, lensRay = null, lensSurface = null;
  const hideTerrainLens = () => { lensPoint = lensHit = lensRay = lensSurface = null; terrainLens.hidden = terrainShare.hidden = terrainMove.hidden = terrainAlign.hidden = true; delete terrainShare.dataset.copyCoordinates; };
  const updateTerrainLens = () => {
    if (!lensRay) return;
    if (ui.mode !== 'sky' || ui.moons || !ui.drawn.terrainSurface || lensSurface !== ui.terrainSurface) { hideTerrainLens(); return; }
    const radius = skyRadius(ui.size, ui.height, ui.currentView().scale);
    // The chosen terrain ray is fixed in the observer's horizon frame.
    // Reproject it after camera changes; never pick a new geographic point.
    const q = projectVector(lensRay, lensRotation, true);
    lensPoint = { x: ui.size / 2 + q.x * radius, y: ui.height / 2 + q.y * radius };
    if (q.z < -.95 || !Number.isFinite(lensPoint.x + lensPoint.y) || lensPoint.x < 0 || lensPoint.x > ui.size || lensPoint.y < 0 || lensPoint.y > ui.height) {
      // Keep the anchor so it reappears when the camera returns.
      terrainLens.hidden = terrainShare.hidden = terrainMove.hidden = terrainAlign.hidden = true; return;
    }
    const hit = lensHit;
    const { shareX, shareY, moveX, moveY } = drawTerrainLens(terrainLens, canvas, lensPoint, ui.size, ui.height, hit, { elevation: translate('Elevation'), distance: translate('Distance') });
    terrainShare.style.left = `${shareX / ui.size * 100}%`; terrainShare.style.top = `${shareY / ui.height * 100}%`;
    terrainShare.title = translate('Copy coordinates'); terrainShare.setAttribute('aria-label', translate('Copy coordinates'));
    terrainMove.style.left = `${moveX / ui.size * 100}%`; terrainMove.style.top = `${moveY / ui.height * 100}%`;
    terrainMove.title = translate('Move here'); terrainMove.setAttribute('aria-label', translate('Move here'));
    terrainShare.hidden = terrainMove.hidden = terrainAlign.hidden = !hit || ui.pointers.size > 0;
    // above the lens (away from the point measured), or below the readings
    // where there is no room
    const lens = terrainLensLayout(lensPoint, ui.size, ui.height), above = lens.y - lens.radius - 40;
    terrainAlign.textContent = translate('What aligned here?');
    terrainAlign.style.left = `${Math.max(80, Math.min(ui.size - 80, lens.x)) / ui.size * 100}%`;
    terrainAlign.style.top = `${(above >= 4 ? above : shareY + 42) / ui.height * 100}%`;
    if (hit) terrainShare.dataset.copyCoordinates = terrainPointCoordinates(hit);
    else delete terrainShare.dataset.copyCoordinates;
    terrainLens.hidden = false;
  };
  return {
    terrainShare, terrainMove, terrainAlign, hideTerrainLens, updateTerrainLens,
    get lensPoint() { return lensPoint; },
    get lensRotation() { return lensRotation; }, set lensRotation(value) { lensRotation = value; },
    get lensHit() { return lensHit; }, set lensHit(value) { lensHit = value; },
    get lensRay() { return lensRay; }, set lensRay(value) { lensRay = value; },
    get lensSurface() { return lensSurface; }, set lensSurface(value) { lensSurface = value; },
  };
}
