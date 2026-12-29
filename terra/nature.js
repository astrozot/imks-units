// Plants and animals often seen around a point, and the protected area it is
// in, for the place sheet's "Nature here". Asked only when that is opened.
//   iNaturalist: observations its community has confirmed ("research grade")
//   within RADIUS km, in the month before to the month after. They carry no
//   altitude, so Terra takes each one's from its own terrain model and keeps
//   those within 200 m of the place's height (see TRIES for where few remain).
//   Species whose exact places are hidden, being at risk, are left out: their
//   height would be wrong. The position sent is rounded to 0.01° (about 1 km),
//   the height is not sent. Counts show what people photograph and where they
//   walk, not how common a species is: "often seen", never "common".
//   Only photos with an open licence are used, with their author's name.
//   Overpass (OpenStreetMap): the park or reserve around the point.
// Answers are kept on the device for a while, so they also show offline.
export const INATURALIST_URL = 'https://api.inaturalist.org/v2/';
export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
export const RADIUS = 5;
const FEW = 4, SHOWN = 6, PER_CLASS = 2, MAX_AGE = 14 * 864e5, VERSION = 2, KEEP = { s: 30, a: 60, d: 150 };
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

// Observations with their coordinates → { id, iconic, lat, lon, who }; a
// subspecies counts as its species.
export function parseObservations(json) {
  return (json?.results || []).flatMap(({ taxon, location, user }) => {
    const [lat, lon] = String(location || '').split(',').map(Number), above = taxon?.ancestor_ids;
    const id = taxon?.rank === 'species' ? taxon.id : /^(subspecies|variety|form)$/.test(taxon?.rank) ? above?.[above.length - (above.at(-1) === taxon.id ? 2 : 1)] : null;
    return id && Number.isFinite(lat) && Number.isFinite(lon) ? [{ id, kind: taxon.iconic_taxon_name || '', lat, lon, who: user?.id }] : [];
  });
}
// Species by how many different people saw them within the band of heights
// (one person's thirty photos of a flower count once), then by observations.
// low, high: where most sightings of it around lie, whatever the band.
export function rankSpecies(observations, band) {
  const all = new Map();
  for (const o of observations) {
    if (band && !Number.isFinite(o.height)) continue;
    const s = all.get(o.id) || all.set(o.id, { id: o.id, kind: o.kind, who: new Set(), count: 0, heights: [] }).get(o.id);
    if (Number.isFinite(o.height)) s.heights.push(o.height);
    if (band && (o.height < band[0] || o.height > band[1])) continue;
    s.who.add(o.who); s.count++;
  }
  return [...all.values()].filter(s => s.count).sort((a, b) => b.who.size - a.who.size || b.count - a.count).map(({ id, kind, who, count, heights }) => {
    heights.sort((a, b) => a - b);
    const at = q => Math.round(heights[Math.round(q * (heights.length - 1))] / 50) * 50, many = heights.length >= 5;
    return { id, kind, people: who.size, count, low: many ? at(.1) : null, high: many ? at(.9) : null };
  });
}
// Where to look, in turn, until FEW species are found: close by, then farther
// away, then in the whole year, then in a wider band: never at another altitude.
const TRIES = [{ radius: RADIUS, half: 200 }, { radius: 20, half: 200 }, { radius: 20, half: 200, year: true }, { radius: 20, half: 400, year: true }];
const ENOUGH = 60, PAGES = 3;
const text = html => String(html || '').replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': '\'' })[e]).replace(/\s+/g, ' ').trim();
const RED_LIST = { 10: 'Least concern', 20: 'Near threatened', 30: 'Vulnerable', 40: 'Endangered', 50: 'Critically endangered', 60: 'Extinct in the wild' };
// The months (1–12) holding a fair part of what a month histogram counts.
export const monthsOf = (histogram, least = 10) => {
  const counts = Array.from({ length: 12 }, (_, i) => +histogram?.[i + 1] || 0), most = Math.max(...counts);
  return counts.reduce((a, b) => a + b) >= least ? counts.flatMap((n, i) => n >= most * .15 ? [i + 1] : []) : [];
};
export function parseDetails(json, seen, bloom) {
  const taxon = json?.results?.[0]; if (!taxon) return null;
  const rank = name => { const a = taxon.ancestors?.find(x => x.rank === name); return a ? { name: a.preferred_common_name ? capital(a.preferred_common_name) : a.name, latin: a.name } : null; };
  const global = (taxon.conservation_statuses || []).find(s => !s.place && /iucn/i.test(s.authority || '')) || (taxon.conservation_status && !taxon.conservation_status.place ? taxon.conservation_status : null);
  let summary = text(taxon.wikipedia_summary);
  if (summary.length > 500) summary = summary.slice(0, 500).replace(/\s\S*$/, '…');
  const months = Array.from({ length: 12 }, (_, i) => +seen?.results?.month_of_year?.[i + 1] || 0);
  return { class: rank('class'), order: rank('order'), family: rank('family'), status: RED_LIST[global?.iucn] || null, summary: summary || null, months: months.some(Boolean) ? months : null, bloom: monthsOf(bloom?.results?.month_of_year) };
}

// `heightAt(lat, lon)`: the terrain model's height (m), null when unknown.
export function createNature({ load, save, heightAt = async () => null, fetchImpl = (...args) => fetch(...args), now = Date.now }) {
  const pending = new Map();
  // Version 2 of the API answers only the fields asked for.
  const get = async (path, params) => {
    const url = new URL(path, INATURALIST_URL);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error(`iNaturalist: HTTP ${response.status}`);
    return response.json();
  };
  const PHOTO = '(url:!t,license_code:!t,attribution:!t,attribution_name:!t)';
  // One search's observations with their heights, as many as needed.
  function sampler(at, taxa, months, known) {
    const kept = new Map();
    return async ({ radius, year }, enough) => {
      const key = `${radius}${year ? 'y' : ''}`, sample = kept.get(key) || kept.set(key, { list: [], pages: 0, done: false }).get(key);
      const page = async number => {
        const json = await get('observations', {
          ...at, radius, iconic_taxa: taxa, quality_grade: 'research', hrank: 'species', geoprivacy: 'open', taxon_geoprivacy: 'open', acc_below: 200, ...(year ? {} : { month: months.join(',') }),
          per_page: 200, page: number, fields: '(location:!t,user:(id:!t),taxon:(id:!t,rank:!t,ancestor_ids:!t,iconic_taxon_name:!t))',
        });
        sample.pages = Math.min(PAGES, Math.ceil((json.total_results || 0) / 200));
        return Promise.all(parseObservations(json).map(async o => ({ ...o, height: await heightAt(o.lat, o.lon) })));
      };
      // The newest 200 first; if they are not enough, the others together.
      if (!sample.pages) sample.list = await page(1);
      if (!sample.done && !enough(sample.list)) {
        sample.done = true;
        sample.list.push(...(await Promise.all(Array.from({ length: Math.max(0, sample.pages - 1) }, (_, i) => page(i + 2)))).flat());
      }
      // Without the terrain model nothing can be said (nor kept as an answer).
      if (known && sample.list.length && sample.list.filter(o => Number.isFinite(o.height)).length < sample.list.length / 2) throw new Error('Terrain heights are missing');
      return sample.list;
    };
  }
  async function group(at, taxa, months, elevation, order) {
    const known = Number.isFinite(elevation), sample = sampler(at, taxa, months, known);
    let best = null;
    for (const { half, ...where } of known ? TRIES : [TRIES[0], TRIES[2]]) {
      const band = known ? [Math.max(0, elevation - half), elevation + half] : null, inside = o => !band || (o.height >= band[0] && o.height <= band[1]);
      const ranked = rankSpecies(await sample(where, list => list.filter(inside).length >= ENOUGH), band);
      if (!best || ranked.length > best.species.length) best = { species: ranked, radius: where.radius, year: !!where.year, band };
      if (best.species.length >= FEW) break;
    }
    return { ...best, species: order(best.species) };
  }
  // Names and photos, in the user's language.
  async function named(species, language) {
    if (!species.length) return [];
    const { results = [] } = await get(`taxa/${species.map(s => s.id).join(',')}`, { locale: language, per_page: 30, fields: `(id:!t,name:!t,preferred_common_name:!t,iconic_taxon_name:!t,default_photo:${PHOTO})` });
    const found = new Map(parseSpecies({ results: results.map(taxon => ({ count: 0, taxon })) }).map(s => [s.id, s]));
    const list = species.filter(s => found.has(s.id)).map(s => ({ ...found.get(s.id), ...s })), missing = list.filter(s => !s.photo);
    // The usual photo of some species is not free, but another one may be.
    if (missing.length) try {
      const { results: more = [] } = await get(`taxa/${missing.map(s => s.id).join(',')}`, { fields: `(id:!t,taxon_photos:(photo:${PHOTO}))` });
      for (const s of missing) for (const p of more.find(r => r.id === s.id)?.taxon_photos || []) if ((s.photo = photoOf(p.photo))) break;
    } catch { /* shown without a photo */ }
    return list;
  }
  // Store entries under `key`, the oldest of its kind dropped; an expired one
  // still answers when the network does not.
  async function kept(key, ask) {
    const old = load()?.[key];
    if (old?.v === VERSION && now() - old.at < MAX_AGE) return old.data;
    if (!pending.has(key)) pending.set(key, ask().then(data => {
      const count = {}, entries = Object.entries({ ...load(), [key]: { v: VERSION, at: now(), data } }).filter(e => e[1].v === VERSION).sort((a, b) => b[1].at - a[1].at)
        .filter(([k]) => (count[k[0]] = (count[k[0]] || 0) + 1) <= KEEP[k[0]]);
      save(Object.fromEntries(entries));
      return data;
    }).finally(() => pending.delete(key)));
    try { return await pending.get(key); } catch (error) { if (old?.v === VERSION) return old.data; throw error; }
  }
  return {
    // → { plants, animals }, each { species, radius (km), year, band ([m, m] or
    // null when the height is not known) }; throws when unreachable.
    species({ lat, lon, elevation = null, language = 'en', month = new Date(now()).getMonth() }) {
      const at = { lat: lat.toFixed(2), lng: lon.toFixed(2) }, height = Number.isFinite(elevation) ? Math.max(0, Math.round(elevation / 50) * 50) : null;
      return kept(`s,${at.lat},${at.lng},${height},${month},${language}`, async () => {
        const months = seasonMonths(month);
        const [plants, animals] = await Promise.all([
          group(at, 'Plantae', months, height, s => s.slice(0, 2 * SHOWN)),
          group(at, ANIMALS, months, height, s => { const first = varied(s); return [...first, ...varied(s.filter(x => !first.includes(x)))]; }),
        ]);
        const names = new Map((await named([...plants.species, ...animals.species], language)).map(s => [s.id, s]));
        for (const g of [plants, animals]) g.species = g.species.map(s => names.get(s.id)).filter(Boolean);
        return { plants, animals };
      });
    },
    // More on one species: classification, status, the months it is seen (and,
    // for plants, in flower) within 100 and 300 km, and Wikipedia's summary.
    details({ id, kind, lat, lon, language = 'en' }) {
      const at = { lat: lat.toFixed(0), lng: lon.toFixed(0) };
      return kept(`d,${id},${at.lat},${at.lng},${language}`, async () => {
        const months = { taxon_id: id, ...at, date_field: 'observed', interval: 'month_of_year', quality_grade: 'research' };
        const [taxon, seen, bloom] = await Promise.all([
          get(`taxa/${id}`, { locale: language, fields: '(name:!t,ancestors:(name:!t,rank:!t,preferred_common_name:!t),conservation_status:(iucn:!t,place:(id:!t)),conservation_statuses:(iucn:!t,authority:!t,place:(id:!t)),wikipedia_summary:!t)' }),
          get('observations/histogram', { ...months, radius: 100 }).catch(() => null),
          kind === 'Plantae' ? get('observations/histogram', { ...months, radius: 300, term_id: 12, term_value_id: 13 }).catch(() => null) : null,
        ]);
        return parseDetails(taxon, seen, bloom);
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
