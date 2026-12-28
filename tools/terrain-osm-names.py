#!/usr/bin/env python3
"""Add OpenStreetMap's passes, settlements, lakes and localities to the terrain names.

python3 tools/terrain-osm-names.py [--geonames allCountries.zip] [--regions LABEL] \\
    data/terrain-names names.tsv ...

The TSV files come from tools/osm-names/build.sh, which runs this. Settlements
and lakes complete the GeoNames catalogs of tools/terrain-place-names.py: every
GeoNames record stays as it is, and an OSM place is added only where GeoNames
has none of the same name (in any of its languages) nearby. Passes are a
catalog of their own, for Terra's search: OSM's, plus GeoNames' (--geonames)
where OSM has none. Localities (with farms, quarters and alpine pastures) are
another, OSM's only, without those the settlements already hold. Running it again replaces the OSM records; tiles without
changes are not rewritten.
"""
import argparse
import collections
import gzip
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import re
import zipfile

spec = importlib.util.spec_from_file_location('terrain_names', Path(__file__).resolve().parent / 'terrain-names.py')
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
norm, metres, osm_elevation = base.norm, base.metres, base.osm_elevation

# Unique across node, way and relation numbers, and still safe integers.
ID_OFFSET = {'n': 0, 'w': 10 ** 11, 'r': 2 * 10 ** 11}
NEAR = {'settlements': 3000, 'water': 2000, 'passes': 2000, 'localities': 1000}
OSM_SAME = {'settlements': 1000, 'water': 500, 'passes': 500, 'localities': 500}
# Catalogs of their own, built anew each time: Terra's search only.
SEARCH_ONLY = ('passes', 'localities')
COLUMNS = ['id', 'name', 'lat', 'lon', 'elevation', 'code', 'source']


def names_of(name, others=()):
    """Comparable forms: every language, and both halves of 'Bolzano - Bozen'."""
    found = set()
    for text in (name, *others):
        for part in (text, *re.split(r'\s+[-–]\s+|\s*/\s*', text)):
            key = norm(part) or part.strip().lower()
            if key:
                found.add(key)
    return found


class Nearby:
    """Points by name, in 0.1 degree cells."""
    def __init__(self):
        self.cells = collections.defaultdict(list)

    def add(self, names, lat, lon):
        for name in names:
            self.cells[(name, math.floor(lat * 10), math.floor(lon * 10))].append((lat, lon))

    def has(self, names, lat, lon, reach):
        di = math.ceil(reach / 11119.5)
        dj = math.ceil(reach / 11119.5 / max(.05, math.cos(math.radians(lat))))
        i, j = math.floor(lat * 10), math.floor(lon * 10)
        return any(metres((lat, lon), p) < reach for name in names
                   for a in range(i - di, i + di + 1) for b in range(j - dj, j + dj + 1) for p in self.cells.get((name, a, b), ()))


def read_osm(files):
    groups = {g: {} for g in NEAR}
    for path in files:
        with open(path, encoding='utf-8') as stream:
            for line in stream:
                group, code, kind, ident, lat, lon, ele, radius, name, others = line.rstrip('\n').split('\t')
                ident = int(ident) + ID_OFFSET[kind]
                if base.valid(float(lat), float(lon)):
                    # A place in two extracts is one record.
                    groups[group][ident] = ([ident, name, float(lat), (float(lon) + 180) % 360 - 180, osm_elevation(ele), code, 'O'],
                                            float(radius), [o for o in others.split('|') if o])
    return groups


def read_passes(source):
    with zipfile.ZipFile(source) as archive:
        member = next(n for n in archive.namelist() if n.endswith('.txt') and '/' not in n)
        with archive.open(member) as stream:
            for raw in stream:
                if b'\tT\tPASS\t' not in raw and b'\tT\tSDL\t' not in raw:
                    continue
                f = raw.decode('utf-8').rstrip('\r\n').split('\t')
                if f[6] == 'T' and f[7] in ('PASS', 'SDL') and f[1].strip():
                    yield [int(f[0]), f[1], float(f[4]), round((float(f[5]) + 180) % 360 - 180, 7), int(f[15]) if f[15].strip() else None, 'PASS', 'G']


def tile_key(row):
    return f'{min(35, math.floor((row[2] + 90) / 5))}-{math.floor((row[3] + 180) / 5)}'


def merge(folder, group, osm, regions, geonames=None):
    target = folder / group
    index_file = target / 'index.json'
    index = json.loads(index_file.read_text()) if index_file.exists() else dict(version=2, tileDegrees=5, columns=COLUMNS, sources={}, count=0, codes={}, tiles={})
    if index['tileDegrees'] != 5:
        raise ValueError(f'{group}: expected 5 degree tiles')
    tiles = {} if group in SEARCH_ONLY else {key: [r for r in json.loads(gzip.decompress((target / f'{key}.json.gz').read_bytes())) if r[6] != 'O'] for key in index['tiles']}
    known = Nearby()
    # Only records in reach of an extract matter for the comparison.
    touched = {tile_key(r) for r, _, _ in osm.values()}
    around = {f'{int(a) + i}-{(int(b) + j) % 72}' for a, b in (k.split('-') for k in touched) for i in (-1, 0, 1) for j in (-1, 0, 1)}
    for key in around & tiles.keys():
        for r in tiles[key]:
            if r[5] == ('LK' if group == 'water' else r[5]):
                known.add(names_of(r[1]), r[2], r[3])
    if group == 'localities':
        places = folder / 'settlements'
        for key in around & json.loads((places / 'index.json').read_text())['tiles'].keys():
            for r in json.loads(gzip.decompress((places / f'{key}.json.gz').read_bytes())):
                known.add(names_of(r[1]), r[2], r[3])
    added, own = [], Nearby()
    # Nodes first, then larger lakes: of the same place mapped twice, one stays.
    for row, radius, others in sorted(osm.values(), key=lambda v: (-v[1], v[0][0])):
        names = names_of(row[1], others)
        if known.has(names, row[2], row[3], max(NEAR[group], 1.5 * radius)) or own.has(names_of(row[1]), row[2], row[3], OSM_SAME[group]):
            continue
        own.add(names, row[2], row[3])
        added.append(row)
    kept = 0
    for row in geonames or ():
        if not own.has(names_of(row[1]), row[2], row[3], NEAR[group]):
            tiles.setdefault(tile_key(row), []).append(row)
            kept += 1
    for row in added:
        tiles.setdefault(tile_key(row), []).append(row)
    target.mkdir(parents=True, exist_ok=True)
    old, written, codes = index['tiles'], 0, collections.Counter()
    index['tiles'] = {}
    for key, rows in sorted(tiles.items()):
        if not rows:
            continue
        rows.sort(key=lambda r: (r[6], r[0]))
        codes.update(r[5] for r in rows)
        # The same layout as terrain-place-names.py, so unchanged tiles stay byte for byte.
        data = ('[' + ','.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in rows) + ']\n').encode()
        digest = hashlib.sha256(data).hexdigest()
        if old.get(key, {}).get('sha256') == digest:
            index['tiles'][key] = old[key]
            continue
        packed = gzip.compress(data, compresslevel=9, mtime=0)
        (target / f'{key}.json.gz').write_bytes(packed)
        index['tiles'][key] = dict(count=len(rows), bytes=len(packed), sha256=digest)
        written += 1
    for file in target.glob('*.json.gz'):
        if file.name.removesuffix('.json.gz') not in index['tiles']:
            file.unlink()
    index['count'], index['codes'] = sum(codes.values()), dict(codes)
    index['sources']['OpenStreetMap'] = dict(license='ODbL 1.0', url='https://www.openstreetmap.org/copyright', regions=regions, found=len(osm), added=len(added))
    if geonames is not None:
        index['sources']['GeoNames'] = dict(license='CC BY 4.0', url='https://download.geonames.org/export/dump/', count=kept)
    index_file.write_text(json.dumps(index, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f'{group}: {len(added):,} of {len(osm):,} OSM names added{f", {kept:,} from GeoNames" if geonames is not None else ""}; {index["count"]:,} in all, {written} of {len(index["tiles"])} tiles written', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--geonames', type=Path, help='allCountries.zip, for passes outside the OSM extracts')
    parser.add_argument('--regions', default='', help='the extracts, for the index')
    parser.add_argument('destination', type=Path)
    parser.add_argument('osm', type=Path, nargs='+')
    args = parser.parse_args()
    found = read_osm(args.osm)
    # Settlements first: the localities are compared with them.
    for name in ('settlements', 'water', 'passes', 'localities'):
        merge(args.destination, name, found[name], args.regions, list(read_passes(args.geonames)) if name == 'passes' and args.geonames else None)
