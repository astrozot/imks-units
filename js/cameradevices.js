// Phone and tablet cameras by model: the 35 mm-equivalent focal length of
// each back lens (mm, from the makers' specifications), and the screen each
// model reports (CSS pixels, portrait, and pixel ratio), which narrows the
// models a browser can be on: iOS Safari never names the model; Android
// Chrome does through client hints. Pure data and functions (no DOM).
//
// An equivalent focal length is for the photo's full 4:3 frame, whose long
// side is 0.8 of the 35 mm diagonal (34.6 mm). Video frames may use a
// smaller part of the sensor (cropped formats, stabilisation): the
// alignment on two peaks measures the video itself. Values are rounded by
// the makers (26 mm may be 25.6 or 26.4: ±2%); `approx` marks values
// estimated from published fields of view or sensor data, not stated by
// the maker.

export const FRAME_LONG_MM = .8 * Math.hypot(36, 24);
// Focal length in units of the frame's long side (phonecamera.js's unit).
export const focalFromEquivalent = mm => mm / FRAME_LONG_MM;

// [id, name, [width, height, ratio], main, ultra, tele, extra]
const IPHONES = [
  ['iphone-se1', 'iPhone SE (1st generation)', [320, 568, 2], 29],
  ['iphone-6s', 'iPhone 6s', [375, 667, 2], 29],
  ['iphone-6s-plus', 'iPhone 6s Plus', [414, 736, 3], 29],
  ['iphone-7', 'iPhone 7', [375, 667, 2], 28],
  ['iphone-7-plus', 'iPhone 7 Plus', [414, 736, 3], 28, null, 56],
  ['iphone-8', 'iPhone 8', [375, 667, 2], 28],
  ['iphone-8-plus', 'iPhone 8 Plus', [414, 736, 3], 28, null, 56],
  ['iphone-x', 'iPhone X', [375, 812, 3], 28, null, 52],
  ['iphone-xr', 'iPhone XR', [414, 896, 2], 26],
  ['iphone-xs', 'iPhone XS', [375, 812, 3], 26, null, 52],
  ['iphone-xs-max', 'iPhone XS Max', [414, 896, 3], 26, null, 52],
  ['iphone-11', 'iPhone 11', [414, 896, 2], 26, 13],
  ['iphone-11-pro', 'iPhone 11 Pro', [375, 812, 3], 26, 13, 52],
  ['iphone-11-pro-max', 'iPhone 11 Pro Max', [414, 896, 3], 26, 13, 52],
  ['iphone-se2', 'iPhone SE (2nd generation)', [375, 667, 2], 28],
  ['iphone-12-mini', 'iPhone 12 mini', [375, 812, 3], 26, 13],
  ['iphone-12', 'iPhone 12', [390, 844, 3], 26, 13],
  ['iphone-12-pro', 'iPhone 12 Pro', [390, 844, 3], 26, 13, 52],
  ['iphone-12-pro-max', 'iPhone 12 Pro Max', [428, 926, 3], 26, 13, 65],
  ['iphone-13-mini', 'iPhone 13 mini', [375, 812, 3], 26, 13],
  ['iphone-13', 'iPhone 13', [390, 844, 3], 26, 13],
  ['iphone-13-pro', 'iPhone 13 Pro', [390, 844, 3], 26, 13, 77],
  ['iphone-13-pro-max', 'iPhone 13 Pro Max', [428, 926, 3], 26, 13, 77],
  ['iphone-se3', 'iPhone SE (3rd generation)', [375, 667, 2], 28],
  ['iphone-14', 'iPhone 14', [390, 844, 3], 26, 13],
  ['iphone-14-plus', 'iPhone 14 Plus', [428, 926, 3], 26, 13],
  ['iphone-14-pro', 'iPhone 14 Pro', [393, 852, 3], 24, 13, 77],
  ['iphone-14-pro-max', 'iPhone 14 Pro Max', [430, 932, 3], 24, 13, 77],
  ['iphone-15', 'iPhone 15', [393, 852, 3], 26, 13],
  ['iphone-15-plus', 'iPhone 15 Plus', [430, 932, 3], 26, 13],
  ['iphone-15-pro', 'iPhone 15 Pro', [393, 852, 3], 24, 13, 77],
  ['iphone-15-pro-max', 'iPhone 15 Pro Max', [430, 932, 3], 24, 13, 120],
  ['iphone-16', 'iPhone 16', [393, 852, 3], 26, 13],
  ['iphone-16-plus', 'iPhone 16 Plus', [430, 932, 3], 26, 13],
  ['iphone-16-pro', 'iPhone 16 Pro', [402, 874, 3], 24, 13, 120],
  ['iphone-16-pro-max', 'iPhone 16 Pro Max', [440, 956, 3], 24, 13, 120],
  ['iphone-16e', 'iPhone 16e', [390, 844, 3], 26],
  ['iphone-17', 'iPhone 17', [402, 874, 3], 26, 13],
  ['iphone-air', 'iPhone Air', [420, 912, 3], 26],
  ['iphone-17-pro', 'iPhone 17 Pro', [402, 874, 3], 24, 13, 100],
  ['iphone-17-pro-max', 'iPhone 17 Pro Max', [440, 956, 3], 24, 13, 100],
];
// Apple gives no equivalent focal lengths for iPads: from their fields of
// view (8 MP cameras about 31 mm, 12 MP wide about 29 mm; the Pro's
// 125° ultra-wide about 14 mm once corrected).
const IPADS = [
  ['ipad-9.7', 'iPad (5th–6th gen), iPad Air 2, iPad mini 4–5', [768, 1024, 2], 31],
  ['ipad-10.2', 'iPad (7th–9th generation)', [810, 1080, 2], 31],
  ['ipad-10', 'iPad (10th generation), iPad (A16)', [820, 1180, 2], 29],
  ['ipad-air-11', 'iPad Air (4th–5th gen), iPad Air 11″', [820, 1180, 2], 29],
  ['ipad-air-10.5', 'iPad Air (3rd generation), iPad Pro 10.5″', [834, 1112, 2], 29],
  ['ipad-air-13', 'iPad Air 13″', [1024, 1366, 2], 29],
  ['ipad-mini-6', 'iPad mini (6th generation and later)', [744, 1133, 2], 29],
  ['ipad-pro-11-2018', 'iPad Pro 11″ (2018)', [834, 1194, 2], 29],
  ['ipad-pro-11-2020', 'iPad Pro 11″ (2020–2022)', [834, 1194, 2], 29, 14],
  ['ipad-pro-12.9-2018', 'iPad Pro 12.9″ (2018)', [1024, 1366, 2], 29],
  ['ipad-pro-12.9-2020', 'iPad Pro 12.9″ (2020–2022)', [1024, 1366, 2], 29, 14],
  ['ipad-pro-11-m4', 'iPad Pro 11″ (M4 and later)', [834, 1210, 2], 29],
  ['ipad-pro-13-m4', 'iPad Pro 13″ (M4 and later)', [1032, 1376, 2], 29],
];
// Android: the model as Chrome's client hints give it (a pattern), and the
// main camera only (browsers rarely list the others apart).
const ANDROID = [
  ['pixel-6', 'Google Pixel 6 / 6 Pro', /^Pixel 6( Pro)?$/, 25],
  ['pixel-6a', 'Google Pixel 6a', /^Pixel 6a$/, 27],
  ['pixel-7', 'Google Pixel 7 / 7 Pro', /^Pixel 7( Pro)?$/, 25],
  ['pixel-7a', 'Google Pixel 7a', /^Pixel 7a$/, 26],
  ['pixel-8', 'Google Pixel 8 / 8 Pro', /^Pixel 8( Pro)?$/, 25],
  ['pixel-8a', 'Google Pixel 8a', /^Pixel 8a$/, 26],
  ['pixel-9', 'Google Pixel 9 / 9 Pro / 9 Pro XL', /^Pixel 9( Pro( XL)?)?$/, 25],
  ['pixel-9a', 'Google Pixel 9a', /^Pixel 9a$/, 26],
  ['pixel-10', 'Google Pixel 10 / 10 Pro / 10 Pro XL', /^Pixel 10( Pro( XL)?)?$/, 25],
  ['galaxy-s21', 'Samsung Galaxy S21 / S21+', /^SM-G99[16]/, 26],
  ['galaxy-s21-ultra', 'Samsung Galaxy S21 Ultra', /^SM-G998/, 24],
  ['galaxy-s22', 'Samsung Galaxy S22 / S22+ / S22 Ultra', /^SM-S90[168]/, 23],
  ['galaxy-s23', 'Samsung Galaxy S23 / S23+ / S23 Ultra', /^SM-S91[168]/, 24],
  ['galaxy-s23-fe', 'Samsung Galaxy S23 FE', /^SM-S711/, 24],
  ['galaxy-s24', 'Samsung Galaxy S24 / S24+ / S24 Ultra', /^SM-S92[168]/, 24],
  ['galaxy-s24-fe', 'Samsung Galaxy S24 FE', /^SM-S721/, 24],
  ['galaxy-s25', 'Samsung Galaxy S25 / S25+ / S25 Ultra', /^SM-S93[168]/, 24],
  ['galaxy-a5x', 'Samsung Galaxy A52–A56', /^SM-A5[2-6]\d/, 26],
  ['galaxy-a3x', 'Samsung Galaxy A33–A36', /^SM-A3[3-6]\d/, 26],
];

const lens = mm => mm ? focalFromEquivalent(mm) : null;
export const DEVICES = [
  ...IPHONES.map(([id, name, screen, main, ultra, tele]) => ({ id, name, family: 'iPhone', screen, focal: { main: lens(main), ultra: lens(ultra), tele: lens(tele) }, mm: { main, ultra, tele } })),
  ...IPADS.map(([id, name, screen, main, ultra]) => ({ id, name, family: 'iPad', screen, approx: true, focal: { main: lens(main), ultra: lens(ultra), tele: null }, mm: { main, ultra } })),
  ...ANDROID.map(([id, name, model, main]) => ({ id, name, family: 'Android', model, approx: true, focal: { main: lens(main), ultra: null, tele: null }, mm: { main } })),
];
export const deviceById = id => DEVICES.find(d => d.id === id) || null;

// What the page knows of the device: { platform: 'ios'|'ipados'|'android'|
// null, width, height (CSS pixels, either orientation), ratio, model }.
export function deviceHints(nav = globalThis.navigator, scr = globalThis.screen, ratio = globalThis.devicePixelRatio) {
  const ua = nav?.userAgent || '';
  // iPadOS Safari asks for desktop pages as a Mac; Macs have no touch.
  const platform = /iPhone|iPod/.test(ua) ? 'ios' : /iPad/.test(ua) || (/Macintosh/.test(ua) && nav?.maxTouchPoints > 1) ? 'ipados' : /Android/.test(ua) ? 'android' : null;
  return { platform, width: scr?.width, height: scr?.height, ratio, model: null };
}
// Android Chrome names the model when asked (a promise; null elsewhere).
export async function deviceModel(nav = globalThis.navigator) {
  try { return (await nav?.userAgentData?.getHighEntropyValues?.(['model']))?.model || null; } catch { return null; }
}

// The models the device may be: by model name on Android, by screen on
// iOS and iPadOS (Display Zoom changes the screen: then none match).
export function candidates({ platform, width, height, ratio, model } = {}) {
  if (model) {
    const found = DEVICES.filter(d => d.model?.test(model));
    if (found.length) return found;
  }
  if (platform !== 'ios' && platform !== 'ipados') return [];
  const family = platform === 'ios' ? 'iPhone' : 'iPad', short = Math.min(width, height), long = Math.max(width, height);
  return DEVICES.filter(d => d.family === family && d.screen[0] === short && d.screen[1] === long && Math.abs(d.screen[2] - ratio) < .01);
}

// The focal length (units of the frame's long side) of a kind of lens:
// the chosen model's, else the one all candidates share; null if unknown.
// { focal, device, shared }: device when chosen, shared when inferred.
export function lensFocal(kind, chosen, possible = []) {
  if (chosen) return chosen.focal[kind] ? { focal: chosen.focal[kind], device: chosen } : null;
  const values = possible.map(d => d.focal[kind]);
  if (!values.length || values.some(v => !v || Math.abs(v / values[0] - 1) > .01)) return null;
  return { focal: values[0], shared: possible };
}
