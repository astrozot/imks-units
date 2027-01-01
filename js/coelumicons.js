// The symbols of the sky explorer (coelumui.js), and its layers.
export const icon = (d, extra = '') => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}${extra}</svg>`;
export const ICONS = {
  search: icon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/>'),
  chart: icon('<circle cx="12" cy="12" r="9"/><path d="M7 15l4-6 3 4 3-5"/><circle cx="7" cy="15" r=".6" fill="currentColor"/><circle cx="11" cy="9" r=".6" fill="currentColor"/><circle cx="14" cy="13" r=".6" fill="currentColor"/><circle cx="17" cy="8" r=".6" fill="currentColor"/>'),
  sky: icon('<path d="M2 19l5.5-6.5 3.5 4 3-3 8 5.5"/><path d="M2 19h20"/><path d="M16.5 4.5a3.2 3.2 0 1 0 3 4.6 2.6 2.6 0 0 1-3-4.6z"/><path d="M7 5.5v2M6 6.5h2"/>'),
  expand: icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  shrink: icon('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  plus: icon('<path d="M12 5v14M5 12h14"/>'),
  minus: icon('<path d="M5 12h14"/>'),
  layers: icon('<path d="M12 3 2.5 8 12 13l9.5-5z"/><path d="m2.5 12.5 9.5 5 9.5-5"/><path d="m2.5 16.5 9.5 5 9.5-5"/>'),
  legend: icon('<circle cx="5" cy="6" r="1.6"/><path d="M10 6h10"/><path d="M3.4 12h3.2"/><path d="M10 12h10"/><rect x="3.4" y="16.4" width="3.2" height="3.2"/><path d="M10 18h10"/>'),
  play: icon('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
  globe: icon('<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>'),
  keyboard: icon('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M8 15h8"/>'),
  clock: icon('<circle cx="12" cy="12" r="8.5"/><path d="M12 6.5V12l3.5 2"/>'),
  pause: icon('<path d="M8 5v14M16 5v14" stroke-width="3.2"/>'),
  back: icon('<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3 3.5V8h4.5"/><path d="M12 8v4l2.5 2"/>'),
  forward: icon('<path d="M20.5 12a8.5 8.5 0 1 1-2.5-6"/><path d="M21 3.5V8h-4.5"/><path d="M12 8v4l2.5 2"/>'),
  reverse: icon('<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>'),
  reset: icon('<path d="M4 12a8 8 0 1 0 2.3-5.6"/><path d="M4 4v4h4"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>'),
  close: icon('<path d="M6 6l12 12M18 6 6 18"/>'),
  orient: icon('<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M10.5 18.5h3"/><path d="M12 6.5l2 4.5h-4z" fill="currentColor"/>'),
  lock: icon('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.3" fill="currentColor"/>'),
  unlock: icon('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.8"/><circle cx="12" cy="15.5" r="1.3" fill="currentColor"/>'),
};
export const LAYERS = [
  ['ground', 'Ground', 'chart sky'], ['atmosphere', 'Atmosphere', 'sky'], ['milkyway', 'Milky Way', 'chart sky'],
  ['constellations', 'Constellations', 'chart sky'], ['boundaries', 'Boundaries', 'chart sky'], ['ecliptic', 'Ecliptic', 'chart sky'],
  ['horizontal', 'Alt / Az grid', 'chart sky'], ['equatorial', 'RA / Dec grid', 'chart sky'], ['galactic', 'Galactic l / b grid', 'chart sky'], ['deep', 'Deep sky', 'chart sky'], ['minor', 'Minor planets', 'chart sky'], ['comets', 'Bright comets', 'chart sky'], ['satellites', 'Satellites', 'chart sky'], ['framing', 'Framing', 'chart sky'], ['labels', 'Labels', 'chart sky'], ['peakNames', 'Peaks', 'sky'], ['townLights', 'Town lights', 'sky'],
];
// Layer controls use the approved 24-unit drawings at the rail’s 22 px size.
const gridIcon = (label, tilt) => icon(`<g transform="translate(-0.5 4.5) scale(0.76)" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><g transform="rotate(${tilt} 12 12)"><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M5 6.5q7 4 14 0M5 17.5q7-4 14 0"/></g></g><text x="25" y="5.5" text-anchor="end" fill="currentColor" stroke="none" font-family="system-ui, sans-serif" font-size="8.5" font-weight="700">${label}</text>`);
export const LAYER_ICONS = {
  ground: icon('<path d="M3 14h18M5 18h14"/>'),
  terrain: icon('<path d="m2 18 6-10 4 6 3-4 7 8H2Z"/>'),
  atmosphere: icon('<path d="M3 19h18M4 15a8 8 0 0 1 16 0M7 15a5 5 0 0 1 10 0"/>'),
  atmosphereClouds: icon('<path d="M3 21h18M4 17a8 8 0 0 1 5.5-7.6M7 17a5 5 0 0 1 2.6-4.4"/><path d="M12.5 13h7a2.5 2.5 0 0 0 .2-5 3.6 3.6 0 0 0-6.9-.6 2.8 2.8 0 0 0-.3 5.6Z"/>'),
  atmosphereOff: icon('<path d="M3 19h18M4 15a8 8 0 0 1 16 0M7 15a5 5 0 0 1 10 0" stroke-dasharray="2 2.5"/><path d="m4 4 16 16"/>'),
  milkyway: icon('<g fill="currentColor" stroke="none"><circle cx="4" cy="20" r="0.8"/><circle cx="7" cy="20" r="0.65"/><circle cx="5" cy="16" r="1"/><circle cx="8" cy="17" r="0.85"/><circle cx="8" cy="13" r="1.1"/><circle cx="11" cy="15" r="0.7"/><circle cx="11" cy="11" r="1.1"/><circle cx="14" cy="12" r="0.85"/><circle cx="14" cy="8" r="1.1"/><circle cx="17" cy="9" r="0.9"/><circle cx="16" cy="5" r="0.8"/><circle cx="19" cy="6" r="0.75"/><circle cx="20" cy="3" r="0.65"/></g><path d="M4 5v4M2 7h4M20 16v4M18 18h4" stroke-width="1.4"/>'),
  constellations: icon('<path d="M13.755 8.450 L13.897 3.500 L17.491 5.471 L13.755 8.450 L8.982 10.172 L6.509 20.500 L11.119 18.905 L13.755 8.450" stroke-width="1.15"/><circle cx="13.755241445928794" cy="8.450244173188208" r="1.05" fill="currentColor" stroke="none"/><circle cx="13.89700424885961" cy="3.5" r="1.05" fill="currentColor" stroke="none"/><circle cx="17.49112298124157" cy="5.470524749194598" r="1.55" fill="currentColor" stroke="none"/><circle cx="8.981994998729107" cy="10.172223208699972" r="1.05" fill="currentColor" stroke="none"/><circle cx="6.50887701875843" cy="20.5" r="1.05" fill="currentColor" stroke="none"/><circle cx="11.118642905905341" cy="18.90516538031108" r="1.05" fill="currentColor" stroke="none"/>'),
  boundaries: icon('<path d="M4 4h9v4h7v12H8v-5H4Z" stroke-dasharray="3 3"/>'),
  ecliptic: icon('<ellipse cx="12" cy="12" rx="10" ry="5" transform="rotate(-28 12 12)"/><circle cx="12" cy="12" r="2"/>'),
  deep: icon('<g transform="rotate(-17 12 12)"><path d="M13.153 11.566 L13.731 11.518 L14.055 11.607 L14.303 11.746 L14.642 12.145 L14.726 12.376 L14.761 12.733 L14.618 13.356 L14.294 13.925 L13.773 14.507 L13.058 15.064 L12.356 15.467 L11.553 15.809 L10.668 16.073 L9.964 16.209 L8.994 16.294 L8.258 16.279 L7.531 16.193 L6.599 15.96 L5.54 15.475 L4.986 15.083 L4.66 14.78 L4.243 14.266 L4.019 13.887 L3.716 13.046 L3.625 12.354 L3.634 11.868 L3.827 10.849 L4.258 9.79 L4.906 8.712 L4.142 9.776 L3.624 10.85 L3.35 11.902 L3.304 12.412 L3.344 13.145 L3.594 14.051 L3.798 14.467 L4.196 15.038 L4.693 15.54 L5.075 15.833 L6.176 16.414 L7.437 16.771 L8.791 16.901 L10.172 16.815 L11.516 16.533 L12.279 16.28 L13.224 15.859 L13.865 15.492 L14.614 14.948 L15.227 14.362 L15.591 13.907 L15.945 13.296 L16.146 12.7 L16.197 12.137 L16.106 11.623 L15.884 11.174 L15.446 10.721 L14.99 10.457 L14.322 10.26 L13.739 10.213 L12.989 10.293Z" fill="currentColor" stroke="none"/><path d="M10.847 12.434 L10.269 12.482 L9.945 12.393 L9.697 12.254 L9.358 11.855 L9.274 11.624 L9.239 11.267 L9.382 10.644 L9.706 10.075 L10.227 9.493 L10.942 8.936 L11.644 8.533 L12.447 8.191 L13.332 7.927 L14.036 7.791 L15.006 7.706 L15.742 7.721 L16.469 7.807 L17.401 8.04 L18.46 8.525 L19.014 8.917 L19.34 9.22 L19.757 9.734 L19.981 10.113 L20.284 10.954 L20.375 11.646 L20.366 12.132 L20.173 13.151 L19.742 14.21 L19.094 15.288 L19.858 14.224 L20.376 13.15 L20.65 12.098 L20.696 11.588 L20.656 10.855 L20.406 9.949 L20.202 9.533 L19.804 8.962 L19.307 8.46 L18.925 8.167 L17.824 7.586 L16.563 7.229 L15.209 7.099 L13.828 7.185 L12.484 7.467 L11.721 7.72 L10.776 8.141 L10.135 8.508 L9.386 9.052 L8.773 9.638 L8.409 10.093 L8.055 10.704 L7.854 11.3 L7.803 11.863 L7.894 12.377 L8.116 12.826 L8.554 13.279 L9.01 13.543 L9.678 13.74 L10.261 13.787 L11.011 13.707Z" fill="currentColor" stroke="none"/><ellipse cx="12" cy="12" rx="2.7" ry="1.9" transform="rotate(-18.3 12 12)" fill="currentColor" stroke="none"/></g>'),
  minor: icon('<path d="M2.6 7.7C1.7 6.4 2.4 5.1 3.5 4.6L4.7 4.2C5.4 4.1 6.1 4.9 7.1 4.8L9.4 4.1C10.1 3.9 10.9 5 11.7 5.5L14.4 7.7C16.2 8.7 17.7 9 19.6 10.3 20.5 10.9 20.8 11.9 21.2 12.7L21.4 15.6 21.8 16.8C21 17.9 20.3 18.9 18.9 19.4L17.6 19.6 16.5 18.8C14.7 19.1 13.7 17.7 12.4 18.1L10 17.8C9 17.5 8.5 16.9 8.4 15.8L6.9 15C5.3 14.8 5.3 13.9 5 12.8L4.2 11.1C3.6 9.9 3.1 9.2 2.6 7.7Z" fill="currentColor" fill-opacity=".1" stroke-width="1.5"/><path d="M4.3 8.2 7 9.3 9 8.7M17.7 11.9 18.6 14.3 18 16.9" stroke-width="1.05"/>'),
  satellites: icon('<g transform="rotate(-35 12 12)"><rect x="9" y="8" width="6" height="8" rx="1"/><path d="M3 9h6v6H3ZM15 9h6v6h-6M12 8V4m-2 0h4M12 16v4"/></g>'),
  // Lucide CaseSensitive and Settings (ISC); see data/lucide-LICENSE.txt.
  labels: icon('<path d="m2 16 4.039-9.69a.5.5 0 0 1 .923 0L11 16"/><path d="M22 9v7"/><path d="M3.304 13h6.392"/><circle cx="18.5" cy="12.5" r="3.5"/>'),
  peakNames: icon('<path d="m2 21 7-10 5 7 3-5 5 8H2Z"/><circle cx="9" cy="11" r="2.7" fill="currentColor" stroke="none"/><text x="12" y="6" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui, sans-serif" font-size="7.5" font-weight="600">Mont</text>'),
  peakPositions: icon('<path d="m2 21 7-10 5 7 3-5 5 8H2Z"/><circle cx="9" cy="11" r="2.7" fill="currentColor" stroke="none"/>'),
  peaksOff: icon('<path d="m2 21 7-10 5 7 3-5 5 8H2Z"/>'),
  townLights: icon('<path d="M7 21V8.5A4.5 4.5 0 0 1 11.5 4H14M4.5 21h5"/><path d="M13 6.5a3 3 0 0 1 6 0Z" fill="currentColor"/><path d="M12.5 10l-1.5 3M16 10.5V14M19.5 10l1.5 3"/>'),
  horizontal: gridIcon('AZ', 0),
  equatorial: gridIcon('EQ', -25),
  galactic: gridIcon('GA', -60),
  comets: icon('<circle cx="7.5" cy="16.5" r="3.5" fill="currentColor" stroke="none"/><path d="M7.5 10.5 18 3M11 13 21 4M13.5 16.5 21 10"/>'),
  framing: icon('<path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4"/><circle cx="12" cy="12" r="4.5"/>'),
  measure: icon('<circle cx="4.5" cy="17.5" r="2.5"/><circle cx="19.5" cy="8.5" r="2.5"/><path d="M5.8 15.2C8.2 11 12 8.6 17 8.3"/>'),
  red: icon('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><path d="M14.8 13.6A3.3 3.3 0 1 1 11 9a2.7 2.7 0 0 0 3.8 4.6Z" fill="currentColor"/>'),
  configure: icon('<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>'),
};
export const LAYER_COLORS = [['White', '#e6edf7'], ['Gold', '#e3b45c'], ['Red', '#ed8585'], ['Green', '#7fbf8f'], ['Blue', '#6f95e6'], ['Violet', '#c2a0d7'], ['Cyan', '#7ccbd1']];
export const CONFIGURABLE_LAYERS = ['ground', 'atmosphere', 'milkyway', 'ecliptic', 'horizontal', 'equatorial', 'galactic', 'deep', 'comets', 'satellites', 'framing', 'labels', 'peakNames', 'townLights'];

export const MODES = { chart: 'Chart', sky: 'Sky' };

export const TYPE_ORDER = { 'terrain feature': 'Terrain feature', 'lunar feature': 'Moon feature', 'Mars feature': 'Mars feature', star: 'Star', planet: 'Planet', moon: 'Moon', constellation: 'Constellation' };
// Search status symbols share their shapes with the key and tap/hover hints.
const searchIcon = (body) => `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export const SEARCH_ICONS = {
  moon: searchIcon('<path fill="currentColor" stroke="none" d="M10 2A8 8 0 0 1 10 18A4.5 8 0 0 0 10 2Z"/>'),
  mars: searchIcon('<circle cx="8" cy="12" r="5"/><path d="m11.5 8.5 6-6M12 2h6v6"/>'),
  unlit: searchIcon('<circle cx="10" cy="10" r="4"/><path d="M10 1v2m0 14v2M1 10h2m14 0h2M3 3l2 2m10 10 2 2M3 17 17 3"/>'),
  far: searchIcon('<circle cx="10" cy="10" r="8"/><path fill="currentColor" stroke="none" d="M10 2a8 8 0 0 0 0 16Z"/>'),
  hidden: searchIcon('<path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6Z"/><circle cx="10" cy="10" r="2.5"/><path d="M2 18 18 2"/>'),
  below: searchIcon('<path d="M2 14h16M10 2v9m-4-4 4 4 4-4m-7 11h6"/>'),
};
export const searchStatus = (m) => [
  ...(m.key?.startsWith('lunar:') ? [['moon', 'Moon feature']] : m.key?.startsWith('mars:') ? [['mars', 'Mars feature']] : []),
  ...(m.availability ? [[m.availability === 'not sunlit' ? 'unlit' : 'far', m.availability === 'not sunlit' ? 'Not sunlit' : m.availability === 'beyond limb' ? 'Beyond limb' : 'Far side']] : []),
  ...(m.alt < 0 ? [['below', 'Below horizon']] : []),
];
