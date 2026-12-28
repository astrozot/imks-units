import { snapTerrainSummits, visibleTerrainFeatures, terrainFeatureGroup } from './terrainfeatures.js';
import { fetchTerrainNames } from './terrainnames.js';
import { meshHorizon } from './terrainmesh.js';
self.onmessage = async ({ data }) => {
  try {
    // Which of the `features` given are visible (Terra's panorama search), or
    // else the names of the catalogue's `groups`.
    const wanted = data.features ? [...new Set(data.features.map(terrainFeatureGroup))] : data.groups;
    if (!data.features) self.postMessage({ progress: data.offlineRegion ? 'Reading saved ground labels…' : 'Downloading ground labels…' });
    const store = data.offlineRegion && !data.features ? await (await import('../terra/terrain-source.js')).offlineTerrainStore(data.offlineRegion) : null;
    const names = data.features ? { features: data.features } : await fetchTerrainNames(data.surface.place, { groups: data.groups, ...(store ? { fetchImpl: store.fetch, cacheStorage: null } : {}) });
    self.postMessage({ progress: 'Computing ground label visibility…' });
    // A raised eye (lift, m above the surface's own): the positions (this
    // worker's copies) move down by it, and the skyline is traced again.
    const lift = data.lift || 0;
    if (lift) {
      for (const m of data.surface.meshes) for (let i = 2; i < m.positions.length; i += 3) m.positions[i] -= lift;
      data.surface.eye += lift;
      data.surface.profile = meshHorizon(data.surface.meshes, { nearField: data.surface.metrics?.nearField });
    }
    const candidates = snapTerrainSummits(data.surface, names.features);
    const features = visibleTerrainFeatures(data.surface, candidates);
    const groups = Object.fromEntries(wanted.map(group => [group, { total: 0, features: [] }]));
    for (const f of names.features) groups[terrainFeatureGroup(f)].total++;
    for (const f of features) groups[terrainFeatureGroup(f)].features.push(f);
    self.postMessage({ groups, persisted: names.persisted, ...(lift ? { profile: data.surface.profile } : {}) });
  } catch (e) { self.postMessage({ error: e.message }); }
};
