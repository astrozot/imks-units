"""OSM names complete the GeoNames catalogs without touching their records."""
import gzip
import importlib.util
import json
from pathlib import Path
import tempfile

root = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('osm_names', root / 'tools/terrain-osm-names.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
G = lambda i, name, lat, lon, code='PPL': [i, name, lat, lon, None, code, 'G']
with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    lines = [
        ('settlements', 'PPL', 'n', 1, 45.89, 10.85, '', 0, 'Riva', ''),                          # same name, 500 m away
        ('settlements', 'PPL', 'n', 2, 46.501, 11.351, '', 0, 'Bolzano - Bozen', ''),             # one half known
        ('settlements', 'PPL', 'n', 3, 45.80, 10.90, '900 m', 0, 'Nuova', ''),                    # missing
        ('settlements', 'PPL', 'n', 4, 45.95, 10.85, '', 0, 'Riva', ''),                          # another Riva, 7 km away
        ('settlements', 'PPL', 'w', 3, 45.80, 10.90, '', 0, 'Altra', ''),                         # way 3 is not node 3
        ('water', 'LK', 'r', 5, 45.70, 10.72, '65', 28000, 'Lago Grande', 'Big Lake'),            # known, 15 km from its GeoNames point
        ('water', 'LK', 'w', 6, 45.81, 10.91, '', 50, 'Laghetto', ''),
        ('water', 'LK', 'w', 7, 45.811, 10.911, '', 20, 'Laghetto', ''),                          # its second half
        ('passes', 'PASS', 'n', 8, 45.7986, 10.8937, '1617', 0, 'Bocca del Creer', ''),
        ('localities', 'LOC', 'n', 30, 45.885, 10.847, '', 0, 'Riva', ''),                        # the town itself
        ('localities', 'LOC', 'n', 31, 45.80, 10.901, '', 0, 'Nuova', ''),                        # an OSM settlement
        ('localities', 'LOC', 'n', 32, 46.2138, 10.8064, '', 0, 'Malga Ritorto', ''),
        ('localities', 'FARM', 'w', 33, 46.2139, 10.8063, '', 18, 'Malga Ritorto', ''),           # its building
    ]
    tsv = tmp / 'names.tsv'
    tsv.write_text(''.join('\t'.join(map(str, line)) + '\n' for line in lines))
    known = {'settlements': [G(10, 'Riva', 45.886, 10.846), G(11, 'Bozen', 46.5, 11.35), G(12, 'Far', 1, 1)], 'water': [G(13, 'Big Lake', 45.56, 10.68, 'LK'), G(14, 'Laghetto', 45.81, 10.91, 'STM')]}
    for group, rows in known.items():
        folder = tmp / 'out' / group
        folder.mkdir(parents=True)
        index = dict(version=2, tileDegrees=5, sources={'GeoNames': {}}, count=len(rows), codes={}, tiles={})
        tiles = {}
        for r in rows:
            tiles.setdefault(module.tile_key(r), []).append(r)
        for key, part in tiles.items():
            data = ('[' + ','.join(json.dumps(r, separators=(',', ':')) for r in part) + ']\n').encode()
            (folder / f'{key}.json.gz').write_bytes(gzip.compress(data, mtime=0))
            index['tiles'][key] = dict(count=len(part), bytes=0, sha256=module.hashlib.sha256(data).hexdigest())
        (folder / 'index.json').write_text(json.dumps(index))
    far = (tmp / 'out/settlements/18-36.json.gz').read_bytes()
    extra = [G(20, 'Bocca del Creer', 45.80, 10.895, 'PASS'), G(21, 'Khyber Pass', 34.09, 71.16, 'PASS')]
    for _ in range(2):  # running it again changes nothing
        found = module.read_osm([tsv, tsv])
        for group in ('settlements', 'water', 'passes', 'localities'):
            module.merge(tmp / 'out', group, found[group], 'test', extra if group == 'passes' else None)
        read = lambda group: [r for f in sorted((tmp / 'out' / group).glob('*.json.gz')) for r in json.loads(gzip.decompress(f.read_bytes()))]
        assert sorted(r[0] for r in read('settlements')) == [3, 4, 10, 11, 12, 10 ** 11 + 3]
        assert [r for r in read('settlements') if r[6] == 'G'] == [known['settlements'][2], *known['settlements'][:2]]
        assert next(r for r in read('settlements') if r[0] == 3)[4] == 900
        assert sorted(r[0] for r in read('water')) == [13, 14, 10 ** 11 + 6]
        assert sorted(r[0] for r in read('passes')) == [8, 21]
        assert [r[0] for r in read('localities')] == [10 ** 11 + 33]
        for group in ('settlements', 'water', 'passes', 'localities'):
            index = json.loads((tmp / 'out' / group / 'index.json').read_text())
            assert index['count'] == len(read(group)) == sum(t['count'] for t in index['tiles'].values())
    assert (tmp / 'out/settlements/18-36.json.gz').read_bytes() == far, 'a tile without additions is not rewritten'
print('OSM names: only missing places added, GeoNames records kept, passes merged, repeatable')
