// Map templates: complete, pre-packaged colour sets and line patterns for the
// map, the 3D sky and the app panels. Users pick one; only the four path colours can be
// changed on top (an unset colour follows the template).

// Line patterns (MapLibre dash arrays, in line widths). Solid is a dash with
// no gap, so every template keeps the same paint properties and the map
// restyles in place.
export const SOLID = [1, 0];
export const isSolid = dashes => dashes[1] === 0;

const CLASSIC = {
  name: 'Classic', ui: 'light',
  lines: { hiking: '#d0312d', cycling: '#6a3fc1', track: '#8b6a3e', footway: '#857f74' },
  dashes: { hiking: [2.2, 1.2], track: [4, 2], footway: [1.5, 1.5], steps: [.4, .4] },
  paper: '#f4f2ea', wood: '#bcd7a3', scrub: '#cfe0b0', grass: '#e2edc9', farmland: '#efeed6', wetland: '#cde6dc', ice: '#f4fafc', sand: '#efe6c8', rock: '#e6e2da',
  landcoverOpacity: { wood: .9, ice: .95, rock: .7, other: .6 },
  settlement: '#ebe5dc', industrial: '#e4dde0', cemetery: '#d3e0c8', quarry: '#ddd8cf', pitch: '#d9ebc4', landuseOpacity: [.5, .85],
  park: '#7aa36a', iceEdge: '#7fb4d6', boundary: '#9a7aa6',
  // Hypsometric tint: green valleys, buff slopes, grey-white summits.
  relief: [-50, '#dfeee0', 0, '#e9f1df', 300, '#eef2dc', 800, '#f2f0d9', 1400, '#efe8d4', 2000, '#e9e1d4', 2600, '#e6e3e0', 3200, '#f1f1f3', 4500, '#ffffff'], reliefOpacity: [.55, .4],
  hillshade: {
    exaggeration: [.45, .34, .24],
    highlight: ['rgba(255,253,244,.55)', 'rgba(255,250,240,.5)', 'rgba(255,254,248,.45)', 'rgba(255,255,255,.4)'],
    shadow: ['rgba(92,84,66,.75)', 'rgba(74,78,66,.7)', 'rgba(96,90,74,.6)', 'rgba(60,66,56,.7)'], accent: 'rgba(70,70,55,.6)',
  },
  water: '#a7d2ec', waterLine: '#6faed6', contour: '#a5845d', contourOpacity: [.75, .45], contourWidth: 0,
  building: '#d6cdc3', buildingLine: '#c3b8ab',
  road: { motorway: '#f1a95e', trunk: '#f5c26b', primary: '#f9d98a', secondary: '#fcebab', minor: '#ffffff' },
  casing: { major: '#c37a35', primary: '#c9a05a', secondary: '#c8b27a', minor: '#b9ad9c' },
  tunnel: '#9f9686', trailHalo: '#ffffff', trailHaloOpacity: .75, trailWidth: 0, bridge: '#5d6158', rail: '#7c7f78', aerialway: '#4f4a5a', ferry: '#4f86b6',
  halo: '#fbfaf5', contourHalo: '#f6f3ea', haloScale: 1,
  text: { contour: '#8a6a45', water: '#2f6f9f', road: '#5b5547', path: '#7a3a2a', poi: '#2c4f46', parking: '#2f62a8', peak: '#3d3428', place: '#2a312d', country: '#6b4f73' },
  sky: { 'sky-color': '#9cc3e4', 'horizon-color': '#e8eef0', 'fog-color': '#f2f2ee' },
  overlay: { saved: '#1f6fb5', frame: '#1f4a3f', routeCasing: '#ffffff', placeText: '#1d2b26', placeHalo: '#fbfaf5' },
};

// Stronger, more saturated colours in the tradition of printed hiking maps:
// deep greens, firm relief, dense brown contours, yellow roads with dark
// casings, dark labels on white halos. Readable in bright sun.
const CONTRAST = {
  ...CLASSIC, name: 'Contrast',
  lines: { hiking: '#c8102e', cycling: '#5b2bc0', track: '#5e3d17', footway: '#5f584c' },
  // Printed-map convention: trails solid red.
  dashes: { ...CLASSIC.dashes, hiking: SOLID },
  paper: '#eef0de', wood: '#9cc879', scrub: '#bcd993', grass: '#d4e6ad', farmland: '#ecebc4', wetland: '#bfe0d2', ice: '#f2f9fd', sand: '#ebdcaa', rock: '#ded7c9',
  landcoverOpacity: { wood: .95, ice: .95, rock: .8, other: .75 },
  relief: [-50, '#d5ebcf', 0, '#dcebc6', 300, '#e2ecc2', 800, '#ebe9c2', 1400, '#e9dcbc', 2000, '#e2d4c0', 2600, '#e0dcd8', 3200, '#eff0f2', 4500, '#ffffff'], reliefOpacity: [.6, .45],
  hillshade: {
    exaggeration: [.62, .5, .36],
    highlight: ['rgba(255,252,236,.6)', 'rgba(255,250,232,.55)', 'rgba(255,253,240,.5)', 'rgba(255,255,255,.45)'],
    shadow: ['rgba(62,58,40,.85)', 'rgba(46,54,40,.82)', 'rgba(70,64,46,.72)', 'rgba(36,44,34,.82)'], accent: 'rgba(48,50,34,.7)',
  },
  water: '#86c1e6', waterLine: '#2f8ccc', contour: '#8f5f2c', contourOpacity: [.95, .65], contourWidth: .15,
  road: { motorway: '#f08a2c', trunk: '#f4b43c', primary: '#f7d23a', secondary: '#f9e67a', minor: '#fff6c2' },
  casing: { major: '#6e3a10', primary: '#7a5a14', secondary: '#7d6a2a', minor: '#5e5443' },
  trailHaloOpacity: .9, trailWidth: .35, bridge: '#2e302b', rail: '#3d3f3a', aerialway: '#2a2533', ferry: '#2a6ea8',
  halo: '#ffffff', contourHalo: '#ffffff', haloScale: 1.3,
  text: { contour: '#6d4517', water: '#14598e', road: '#2d2a22', path: '#7a1f12', poi: '#163a31', parking: '#1d4f96', peak: '#1e160c', place: '#0e1110', country: '#55355f' },
  sky: { 'sky-color': '#86b8e6', 'horizon-color': '#e2ebf0', 'fog-color': '#eef0e6' },
};

// A pale, quiet base: the relief stays, everything else steps back so your
// routes, tracks and markers stand out.
const MUTED = {
  ...CLASSIC, name: 'Muted',
  lines: { hiking: '#d0312d', cycling: '#6a3fc1', track: '#9c8a70', footway: '#9a958c' },
  paper: '#f3f2ef', wood: '#d3dbca', scrub: '#dce1d2', grass: '#e5e8dc', farmland: '#eeede6', wetland: '#d9e3e0', ice: '#f7f9fa', sand: '#ebe7dc', rock: '#e5e3df',
  settlement: '#e8e5e1', industrial: '#e3e0e0', cemetery: '#dbe0d5', quarry: '#e0ddd8', pitch: '#dfe5d6', park: '#a7b69f', iceEdge: '#a3bccb', boundary: '#aa9db1',
  relief: [-50, '#e6ebe6', 0, '#ebede6', 300, '#eeeee6', 800, '#efede6', 1400, '#ece8e2', 2000, '#e8e5e1', 2600, '#e7e6e5', 3200, '#f1f1f2', 4500, '#ffffff'], reliefOpacity: [.5, .35],
  hillshade: {
    exaggeration: [.4, .3, .2],
    highlight: ['rgba(255,255,255,.5)', 'rgba(255,255,255,.45)', 'rgba(255,255,255,.4)', 'rgba(255,255,255,.35)'],
    shadow: ['rgba(80,80,78,.65)', 'rgba(70,72,72,.6)', 'rgba(86,86,82,.5)', 'rgba(60,62,62,.6)'], accent: 'rgba(70,70,68,.5)',
  },
  water: '#c6d7e1', waterLine: '#98b4c6', contour: '#b9a891', contourOpacity: [.6, .35],
  building: '#dad6d0', buildingLine: '#cac4bc',
  road: { motorway: '#e8d2ba', trunk: '#ecdbc2', primary: '#f0e4ca', secondary: '#f5eddb', minor: '#ffffff' },
  casing: { major: '#c4b4a2', primary: '#cbbea8', secondary: '#cec5b2', minor: '#c6bfb5' },
  tunnel: '#b3ada4', bridge: '#8c8e88', rail: '#9a9c97', aerialway: '#7d7984', ferry: '#7c9db8',
  text: { contour: '#978670', water: '#5e7e94', road: '#77726a', path: '#7d5c50', poi: '#4b5f58', parking: '#56739a', peak: '#4e4840', place: '#3c3f3d', country: '#7d7381' },
  sky: { 'sky-color': '#b5c8d6', 'horizon-color': '#eceeef', 'fog-color': '#f2f2f0' },
};

// Dark and dim with warm light colours, for dusk and night: keeps your eyes
// adapted to the dark. The app panels turn dark with it.
const NIGHT = {
  ...CLASSIC, name: 'Night', ui: 'dark',
  lines: { hiking: '#d9483a', cycling: '#9677d9', track: '#a1814f', footway: '#857d70' },
  paper: '#1b1d1b', wood: '#223020', scrub: '#252c20', grass: '#22281f', farmland: '#262620', wetland: '#1d2826', ice: '#2b3034', sand: '#2c2921', rock: '#292725',
  landcoverOpacity: { wood: .95, ice: .9, rock: .8, other: .8 },
  settlement: '#292623', industrial: '#292528', cemetery: '#232b22', quarry: '#2a2826', pitch: '#232c20', landuseOpacity: [.6, .9],
  park: '#4f6a46', iceEdge: '#46708e', boundary: '#7b6386',
  relief: [-50, '#1c241f', 0, '#1e251e', 300, '#21261e', 800, '#25251f', 1400, '#272420', 2000, '#282522', 2600, '#2a2a2a', 3200, '#313234', 4500, '#3a3b3e'], reliefOpacity: [.5, .4],
  hillshade: {
    exaggeration: [.5, .4, .3],
    highlight: ['rgba(255,236,210,.08)', 'rgba(255,236,210,.07)', 'rgba(255,236,210,.06)', 'rgba(255,236,210,.06)'],
    shadow: ['rgba(0,0,0,.7)', 'rgba(0,0,0,.65)', 'rgba(0,0,0,.55)', 'rgba(0,0,0,.65)'], accent: 'rgba(0,0,0,.5)',
  },
  water: '#14283a', waterLine: '#2c5676', contour: '#7a5c3c', contourOpacity: [.85, .5],
  building: '#35302b', buildingLine: '#433d37',
  road: { motorway: '#7a4a22', trunk: '#6d5126', primary: '#5d4f2f', secondary: '#4a4535', minor: '#3a3833' },
  casing: { major: '#100f0d', primary: '#12110e', secondary: '#141310', minor: '#151513' },
  tunnel: '#4a463f', trailHalo: '#000000', trailHaloOpacity: .45, bridge: '#8a877d', rail: '#68695f', aerialway: '#8a8294', ferry: '#3f6f97',
  halo: '#1b1d1b', contourHalo: '#1b1d1b',
  text: { contour: '#a08262', water: '#6f9cc0', road: '#a59c8b', path: '#d38a70', poi: '#9dbcab', parking: '#7d9fd0', peak: '#cfbb9d', place: '#dccfb9', country: '#b7a0c0' },
  sky: { 'sky-color': '#0f1722', 'horizon-color': '#2a2c2f', 'fog-color': '#1b1d1b' },
  overlay: { saved: '#5b9bd5', frame: '#d9b98a', routeCasing: '#1b1d1b', placeText: '#dccfb9', placeHalo: '#1b1d1b' },
};

export const THEMES = Object.freeze({ classic: CLASSIC, contrast: CONTRAST, muted: MUTED, night: NIGHT });
export const THEME_IDS = Object.keys(THEMES);
export const DEFAULT_THEME = 'classic';
export const theme = id => THEMES[id] || THEMES[DEFAULT_THEME];
// A path colour: the user's own, or the template's.
export const lineColor = (settings, key) => settings[key] || theme(settings.template).lines[key];
// Paint of the layers other modules add on top of the base map.
export const overlayPaint = id => {
  const o = theme(id).overlay;
  return {
    'saved-areas': { 'line-color': o.saved },
    'download-preview': { 'line-color': o.frame },
    'download-preview-fill': { 'fill-color': o.frame },
    'route-casing': { 'line-color': o.routeCasing },
    'saved-places': { 'text-color': o.placeText, 'text-halo-color': o.placeHalo },
  };
};
