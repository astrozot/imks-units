// Plants and animals often seen around a point, and the protected area it is
// in, for the place sheet's "Nature here". Asked only when that is opened.
//   iNaturalist (species_counts): observations its community has confirmed
//   ("research grade"), within RADIUS km, in the month before to the month
//   after; the whole year where that gives little. The position sent is
//   rounded to 0.01° (about 1 km). Counts show what people photograph and
//   where they walk, not how common a species is: "often seen", never "common".
//   Only photos with an open licence are used, with their author's name.
//   Overpass (OpenStreetMap): the park or reserve around the point.
// Answers are kept on the device for a while, so they also show offline.
export const INATURALIST_URL = 'https://api.inaturalist.org/v1/';
export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
export const RADIUS = 5;
const FEW = 4, SHOWN = 6, PER_CLASS = 2, MAX_AGE = 14 * 864e5, KEEP = 40, VERSION = 1;
const ANIMALS = 'Aves,Mammalia,Reptilia,Amphibia,Insecta,Arachnida,Mollusca,Actinopterygii';
export const LICENCES = { 'cc0': 'CC0', 'pd': 'public domain', 'cc-by': 'CC BY', 'cc-by-sa': 'CC BY-SA', 'cc-by-nc': 'CC BY-NC', 'cc-by-nc-sa': 'CC BY-NC-SA', 'cc-by-nd': 'CC BY-ND', 'cc-by-nc-nd': 'CC BY-NC-ND' };

// The month (0–11) with its neighbours, as iNaturalist wants them (1–12).
export const seasonMonths = month => [month + 11, month, month + 1].map(m => m % 12 + 1);

const capital = text => text[0].toUpperCase() + text.slice(1);
const photoOf = photo => {
  if (!photo || !Object.hasOwn(LICENCES, photo.license_code ?? '')) return null;
  const url = /^https:\/\/(inaturalist-open-data\.s3\.amazonaws\.com|static\.inaturalist\.org)\/photos\/\d+\/[a-z]+\.\w+$/.exec(photo.url || '') && photo.url;
  if (!url) return null;
  const sized = size => url.replace(/\/[a-z]+(\.\w+)$/, `/${size}$1`);
  return { small: sized('small'), medium: sized('medium'), author: String(photo.attribution_name || /^\(c\) (.+?), (?:some|no) rights/.exec(photo.attribution || '')?.[1] || 'iNaturalist').slice(0, 80), licence: LICENCES[photo.license_code] };
};
export function parseSpecies(json) {
  return (json?.results || []).filter(r => r.taxon?.name && Number.isInteger(r.taxon.id)).map(({ count, taxon }) => ({
    id: taxon.id, name: capital(taxon.preferred_common_name || taxon.name), latin: taxon.name, kind: taxon.iconic_taxon_name || '', count, photo: photoOf(taxon.default_photo),
  }));
}
// The most seen, but not all birds: at most PER_CLASS of a class, then the
// others in turn if places are left.
export function varied(species, shown = SHOWN, perClass = PER_CLASS) {
  const taken = new Map(), first = [], rest = [];
  for (const s of species) { const n = taken.get(s.kind) || 0; (n < perClass ? first : rest).push(s); taken.set(s.kind, n + 1); }
  return [...first, ...rest].slice(0, shown).sort((a, b) => b.count - a.count);
}
// The innermost named area would be ideal; Overpass gives no sizes, so a
// national park first, then the strictest protection class.
export function parseAreas(json, language = 'en') {
  const rank = tags => tags.boundary === 'national_park' || tags.protect_class === '2' ? 0 : /^\d/.test(tags.protect_class || '') ? 1 + parseInt(tags.protect_class, 10) : 50;
  const seen = new Set();
  return (json?.elements || []).map(e => e.tags || {}).filter(tags => tags.name).sort((a, b) => rank(a) - rank(b)).map(tags => {
    const wiki = /^([a-z-]+):(.+)$/.exec(tags.wikipedia || ''), site = /^https?:\/\/[^\s]+$/.test(tags.website || '') ? tags.website : null;
    return { name: String(tags[`name:${language}`] || tags.name).slice(0, 120), link: wiki ? `https://${wiki[1]}.wikipedia.org/wiki/${encodeURIComponent(wiki[2].replace(/ /g, '_'))}` : site };
  }).filter(a => !seen.has(a.name) && seen.add(a.name)).slice(0, 2);
}

// Automated browsers (tests) stay offline unless they ask, like the geology.
export const natureAvailable = () => typeof navigator === 'undefined' || navigator.webdriver !== true || !!globalThis.IMKS_NATURE_ONLINE;

export function createNature({ load, save, fetchImpl = (...args) => fetch(...args), now = Date.now }) {
  const pending = new Map();
  const get = async (path, params) => {
    const url = new URL(path, INATURALIST_URL);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error(`iNaturalist: HTTP ${response.status}`);
    return response.json();
  };
  async function group(at, taxa, months, language, pick) {
    const params = { ...at, radius: RADIUS, iconic_taxa: taxa, quality_grade: 'research', locale: language, per_page: 40 };
    const season = parseSpecies(await get('observations/species_counts', { ...params, month: months.join(',') }));
    if (season.length >= FEW) return { species: pick(season), year: false };
    return { species: pick(parseSpecies(await get('observations/species_counts', params))), year: true };
  }
  // The usual photo of some species is not free, but another one may be.
  async function morePhotos(species) {
    const missing = species.filter(s => !s.photo);
    if (!missing.length) return;
    try {
      const { results = [] } = await get(`taxa/${missing.map(s => s.id).join(',')}`, {});
      for (const s of missing) for (const p of results.find(r => r.id === s.id)?.taxon_photos || []) if ((s.photo = photoOf(p.photo))) break;
    } catch { /* shown without a photo */ }
  }
  // Store entries under `key`, the oldest dropped; an expired one still
  // answers when the network does not.
  async function kept(key, ask) {
    const old = load()?.[key];
    if (old?.v === VERSION && now() - old.at < MAX_AGE) return old.data;
    if (!pending.has(key)) pending.set(key, ask().then(data => {
      const entries = Object.entries({ ...load(), [key]: { v: VERSION, at: now(), data } }).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP);
      save(Object.fromEntries(entries));
      return data;
    }).finally(() => pending.delete(key)));
    try { return await pending.get(key); } catch (error) { if (old?.v === VERSION) return old.data; throw error; }
  }
  return {
    // → { plants, animals }, each { species, year }; throws when unreachable.
    species({ lat, lon, language = 'en', month = new Date(now()).getMonth() }) {
      const at = { lat: lat.toFixed(2), lng: lon.toFixed(2) };
      return kept(`s,${at.lat},${at.lng},${month},${language}`, async () => {
        const months = seasonMonths(month);
        const [plants, animals] = await Promise.all([group(at, 'Plantae', months, language, s => s.slice(0, SHOWN)), group(at, ANIMALS, months, language, s => varied(s))]);
        await morePhotos([...plants.species, ...animals.species]);
        return { plants, animals };
      });
    },
    // → [{ name, link }], to about 100 m; throws when unreachable.
    areas({ lat, lon, language = 'en' }) {
      const at = `${lat.toFixed(3)},${lon.toFixed(3)}`;
      return kept(`a,${at},${language}`, async () => {
        const query = `[out:json][timeout:10];is_in(${at})->.a;area.a[~"^(boundary|leisure)$"~"^(protected_area|national_park|nature_reserve)$"];out tags;`;
        const response = await fetchImpl(OVERPASS_URL, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(12000) });
        if (!response.ok) throw new Error(`Overpass: HTTP ${response.status}`);
        return parseAreas(await response.json(), language);
      });
    },
  };
}
// iNaturalist's own page of everything seen there, and of one species.
export const allSpeciesLink = ({ lat, lon, language = 'en' }) => `https://www.inaturalist.org/observations?lat=${lat.toFixed(2)}&lng=${lon.toFixed(2)}&radius=${RADIUS}&quality_grade=research&view=species&locale=${language}`;
export const speciesLink = (id, language = 'en') => `https://www.inaturalist.org/taxa/${id}?locale=${language}`;
