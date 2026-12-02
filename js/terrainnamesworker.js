import { snapTerrainSummits, visibleTerrainFeatures, terrainFeatureGroup } from './terrainfeatures.js';
import { fetchTerrainNames } from './terrainnames.js';
self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ progress: data.offlineRegion ? 'Reading saved ground labels…' : 'Downloading ground labels…' });
    const store = data.offlineRegion ? await (await import('../terra/terrain-source.js')).offlineTerrainStore(data.offlineRegion) : null;
    const names = await fetchTerrainNames(data.surface.place, { groups: data.groups, ...(store ? { fetchImpl: store.fetch, cacheStorage: null } : {}) });
    self.postMessage({ progress: 'Computing ground label visibility…' });
    const candidates = snapTerrainSummits(data.surface, names.features);
    const features = visibleTerrainFeatures(data.surface, candidates);
    const groups = Object.fromEntries(data.groups.map(group => [group, { total: 0, features: [] }]));
    for (const f of names.features) groups[terrainFeatureGroup(f)].total++;
    for (const f of features) groups[terrainFeatureGroup(f)].features.push(f);
    self.postMessage({ groups, persisted: names.persisted });
  } catch (e) { self.postMessage({ error: e.message }); }
};
