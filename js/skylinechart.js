// The skyline's declination chart (alignment.js): for half the horizon
// (east, the risings, azimuths 0 to 180°; or west, the settings, 180 to
// 360°) the declination each point of the skyline marks, against the lines
// of reference of a year: the Sun's center at the solstices, the equinoxes
// and the cross-quarter days (solid), and the Moon's center at its
// standstill limits (dashed: the Moon's declination at the skyline differs
// from a point's by its parallax, so its lines follow the skyline's
// altitude). SVG markup; the azimuth of a point x of the chart is
// az0 + (x - LEFT) / (WIDTH - LEFT - RIGHT) * 180.

const W = 440, H = 220, LEFT = 30, RIGHT = 30, TOP = 8, BOTTOM = 22;
export const SKYLINE_CHART = { width: W, height: H, left: LEFT, right: RIGHT };
const LABELS = { june: 'Jun', may: 'May', equinox: 'Eq', november: 'Nov', december: 'Dec', 'major-north': 'Maj', 'minor-north': 'Min', 'minor-south': 'Min', 'major-south': 'Maj' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// s: skylineDeclinations; lines: referenceLines; west: the setting half;
// marker: an azimuth to mark, or null
export function skylineChart(s, lines, { west = false, marker = null, title = '' } = {}) {
  const az0 = west ? 180 : 0, range = Math.ceil((Math.max(...lines.map((l) => Math.abs(l.dec))) + 3) / 5) * 5;
  const x = (az) => LEFT + (az - az0) / 180 * (W - LEFT - RIGHT), y = (d) => TOP + (range - d) / (2 * range) * (H - TOP - BOTTOM);
  const inside = (d) => Math.abs(d) <= range;
  const n = s.az.length, first = Math.round(az0 / s.step), count = Math.round(180 / s.step);
  // a curve over the half, broken where it leaves the chart
  const curve = (value) => {
    let d = '', open = false;
    for (let k = 0; k <= count; k++) {
      const i = (first + k) % n, v = value(i);
      if (!Number.isFinite(v) || !inside(v)) { open = false; continue; }
      d += `${open ? 'L' : 'M'}${x(az0 + k * s.step).toFixed(1)},${y(v).toFixed(1)}`;
      open = true;
    }
    return d;
  };
  let svg = `<svg class="coelum-skyline-chart" viewBox="0 0 ${W} ${H}" data-az0="${az0}" role="img" aria-label="${esc(title)}">`;
  // the grid: azimuths every 30°, declinations every 10°
  for (let a = az0; a <= az0 + 180; a += 30) svg += `<line class="grid" x1="${x(a)}" x2="${x(a)}" y1="${TOP}" y2="${H - BOTTOM}"/><text class="tick" x="${x(a)}" y="${H - 6}" text-anchor="middle">${a}°</text>`;
  for (let d = -range + (range % 10); d <= range; d += 10) svg += `<line class="grid" x1="${LEFT}" x2="${W - RIGHT}" y1="${y(d)}" y2="${y(d)}"/>`;
  // the lines of reference, the Sun's labelled on the left, the Moon's on
  // the right
  for (const l of lines) {
    const label = LABELS[l.key] || '';
    if (l.moon) {
      svg += `<path class="moon" d="${curve((i) => l.dec - (s.moon[i] - s.dec[i]))}"/>`;
      const i = (first + count) % n, v = l.dec - (s.moon[i] - s.dec[i]);
      svg += `<text class="label moon" x="${W - RIGHT + 3}" y="${y(Math.max(-range, Math.min(range, v))) + 3}">${label}</text>`;
    } else {
      svg += `<line class="sun" x1="${LEFT}" x2="${W - RIGHT}" y1="${y(l.dec)}" y2="${y(l.dec)}"/><text class="label sun" x="${LEFT - 3}" y="${y(l.dec) + 3}" text-anchor="end">${label}</text>`;
    }
  }
  // the skyline's declination, and the azimuth chosen
  svg += `<path class="skyline" d="${curve((i) => s.dec[i])}"/>`;
  if (marker !== null && marker >= az0 && marker <= az0 + 180) svg += `<line class="marker" x1="${x(marker)}" x2="${x(marker)}" y1="${TOP}" y2="${H - BOTTOM}"/>`;
  svg += `<rect class="frame" x="${LEFT}" y="${TOP}" width="${W - LEFT - RIGHT}" height="${H - TOP - BOTTOM}"/>`;
  return svg + '</svg>';
}

// The azimuth (degrees) at a point x of a chart's viewBox, or null outside
export function skylineChartAzimuth(az0, vx) {
  const u = (vx - LEFT) / (W - LEFT - RIGHT);
  return u < 0 || u > 1 ? null : az0 + u * 180;
}

// The profile as CSV: azimuth, the skyline's altitude, the declination it
// marks, the Moon's (its center, with its parallax)
export function skylineCSV(s) {
  let out = 'azimuth (deg),skyline altitude (deg),declination (deg),Moon declination (deg)\n';
  for (let i = 0; i < s.az.length; i++) out += `${s.az[i].toFixed(2)},${s.alt[i].toFixed(3)},${s.dec[i].toFixed(3)},${s.moon[i].toFixed(3)}\n`;
  return out;
}
