import { snapTerrainSummits, visibleTerrainFeatures, terrainFeatureGroup } from './terrainfeatures.js';
import { fetchTerrainNames } from './terrainnames.js';
self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ progress: 'Downloading ground labels…' });
    const names = await fetchTerrainNames(data.surface.place, { groups: data.groups });
    self.postMessage({ progress: 'Computing ground label visibility…' });
    const candidates = snapTerrainSummits(data.surface, names.features);
    const features = visibleTerrainFeatures(data.surface, candidates);
    const groups = Object.fromEntries(data.groups.map(group => [group, { total: 0, features: [] }]));
    for (const f of names.features) groups[terrainFeatureGroup(f)].total++;
    for (const f of features) groups[terrainFeatureGroup(f)].features.push(f);
    self.postMessage({ groups, persisted: names.persisted });
  } catch (e) { self.postMessage({ error: e.message }); }
};
