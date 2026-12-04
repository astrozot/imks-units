// Device heading from DeviceOrientation events, for the map's direction cone
// and the panorama compass. Works with the phone flat (the screen's top edge
// points the way) or upright (the back camera points the way): both
// directions are projected on the horizon and added, so the result turns
// smoothly between the two poses. Screen rotation is taken into account.
const RAD = Math.PI / 180;
export function orientationVectors(alpha, beta, gamma, screenAngle = 0) {
  // W3C intrinsic Z-X'-Y'' rotation, earth frame x = east, y = north, z = up.
  const a = alpha * RAD, b = beta * RAD, g = gamma * RAD, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
  const x = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
  const y = [-sa * cb, ca * cb, sb];
  const back = [-(ca * sg + sa * sb * cg), -(sa * sg - ca * sb * cg), -cb * cg];
  const t = screenAngle * RAD, up = [0, 1, 2].map(i => Math.sin(t) * x[i] + Math.cos(t) * y[i]);
  return { up, back };
}
// Heading (degrees from north) and pitch of the line of sight.
export function headingFrom(alpha, beta, gamma, screenAngle = 0) {
  const { up, back } = orientationVectors(alpha, beta, gamma, screenAngle);
  const east = up[0] + back[0], north = up[1] + back[1];
  return { heading: (Math.atan2(east, north) / RAD + 360) % 360, pitch: Math.asin(Math.max(-1, Math.min(1, back[2]))) / RAD };
}
const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;

// Ask permission (iOS: must run inside a tap) and start listening.
// Returns a stop function, or throws if orientation is unavailable.
export async function watchHeading(callback) {
  if (!('DeviceOrientationEvent' in window)) throw new Error('Orientation sensors are unavailable.');
  if (typeof DeviceOrientationEvent.requestPermission === 'function' && await DeviceOrientationEvent.requestPermission() !== 'granted') throw new Error('Motion & orientation access was not allowed.');
  // iOS reports a relative alpha plus webkitCompassHeading (true when the
  // phone is not upright); learn the offset when the reading is reliable.
  let offset = null;
  const absolute = 'ondeviceorientationabsolute' in window, type = absolute ? 'deviceorientationabsolute' : 'deviceorientation';
  const handler = event => {
    if (!Number.isFinite(event.alpha) || !Number.isFinite(event.beta)) return;
    let alpha = event.alpha;
    if (Number.isFinite(event.webkitCompassHeading)) {
      const flat = Math.abs(event.beta) < 55 && Math.abs(event.gamma || 0) < 55;
      const estimate = ((event.alpha + event.webkitCompassHeading) % 360 + 360) % 360;
      if (offset === null || flat) offset = offset === null ? estimate : offset + ((((estimate - offset) % 360) + 540) % 360 - 180) * .2;
      alpha = event.alpha - offset;
    } else if (!absolute && !event.absolute) return;
    callback({ ...headingFrom(alpha, event.beta, event.gamma || 0, screenAngle()), accuracy: event.webkitCompassAccuracy });
  };
  window.addEventListener(type, handler);
  return () => window.removeEventListener(type, handler);
}
