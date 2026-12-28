import { projectVector, R } from './coelum.js';
import { guideMarker } from './guidemarker.js';

// Use the rendered camera, including roll, rather than azimuth differences:
// the arrow must still point the right way in landscape and near the zenith.
export function followGuide(direction, rotation, width, height, radius, stereographic) {
  const p = projectVector(direction, rotation, stereographic);
  const angle = Math.acos(Math.max(-1, Math.min(1, p.z))) / R;
  return guideMarker(p.x * radius, p.y * radius, { angle, ahead: p.z > 0, width, height });
}
