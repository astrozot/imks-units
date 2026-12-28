// The marker that leads to an object while the view follows the phone: a ring
// on the object, or as near to it as the screen allows, with an arrow toward
// it. (dx, dy): the object from the screen's centre, in pixels, however far
// off screen; angle: degrees from the line of sight; ahead: it is in front.
// insets: what covers the screen's top and bottom. Shared by Coelum's sky
// (followguide.js) and Terra's panorama.
export function guideMarker(dx, dy, { angle, ahead, width, height, insets = { top: 0, bottom: 0 } }) {
  const ring = Math.min(64, Math.min(width, height) * 0.16, 22 + angle * 1.4);
  const margin = ring + 30, room = side => Math.max(0, side - margin);
  const maxX = room(width / 2), maxY = room(height / 2 - (dy < 0 ? insets.top : insets.bottom));
  // Clamp along the bearing so the arrow and the target remain collinear.
  const k = Math.min(1, maxX / (Math.abs(dx) || 1), maxY / (Math.abs(dy) || 1));
  const onScreen = ahead && Math.abs(dx) < width / 2 && Math.abs(dy) < height / 2;
  return { x: width / 2 + dx * k, y: height / 2 + dy * k, ring, bearing: Math.atan2(dy, dx) * 180 / Math.PI, angle, onScreen,
    // Keep guiding at large zooms even when the angular error is small.
    acquired: onScreen && Math.hypot(dx, dy) < ring };
}
