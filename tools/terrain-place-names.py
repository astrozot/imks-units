#!/usr/bin/env python3
"""Build settlement, water and mountain-cabin tiles from GeoNames allCountries.zip.

python3 tools/terrain-place-names.py /tmp/allCountries.zip data/terrain-names

Uses populated-place points, never administrative territory centres. Historical,
abandoned and grouped settlements are excluded. Water uses representative
catalog points (not the full course or shoreline). HUT records supply cabins.
Raw inputs and the temporary SQLite index stay outside the repository.
"""
import argparse
import collections
import datetime
import gzip
import hashlib
import itertools
import json
import math
from pathlib import Path
import sqlite3
import tempfile
import zipfile

SETTLEMENTS = {'PPL', 'PPLA', 'PPLA2', 'PPLA3', 'PPLA4', 'PPLA5', 'PPLC', 'PPLCD', 'PPLF', 'PPLG', 'PPLL', 'PPLR', 'STLMT'}
LAKES = {'LK', 'LKC', 'LKI', 'LKN', 'LKNI', 'LKO', 'LKOI', 'LKX', 'RSV', 'RSVI'}
RIVERS = {'STM', 'STMA', 'STMC', 'STMD', 'STMI', 'STMIX', 'STMM', 'STMX'}
SEAS = {'SEA', 'OCN', 'GULF', 'BAY'}


def classify(feature_class, code):
    if feature_class == 'P' and code in SETTLEMENTS:
        return 'settlements', 'PPL'
    if feature_class == 'H':
        if code in LAKES:
            return 'water', 'LK'
        if code in RIVERS:
            return 'water', 'STM'
        if code in SEAS:
            return 'water', 'SEA'
    if feature_class == 'S' and code == 'HUT':
        return 'cabins', 'HUT'
    return None


def build(source, destination):
    counts = {g: collections.Counter() for g in ('settlements', 'water', 'cabins')}
    digest = hashlib.sha256()
    with tempfile.TemporaryDirectory(prefix='imks-terrain-names-') as tmp, zipfile.ZipFile(source) as archive:
        members = [n for n in archive.namelist() if n.endswith('.txt') and '/' not in n]
        if len(members) != 1:
            raise ValueError('Expected a single GeoNames gazetteer TXT')
        date = datetime.date(*archive.getinfo(members[0]).date_time[:3]).isoformat()
        db = sqlite3.connect(Path(tmp) / 'names.sqlite')
        db.execute('CREATE TABLE names (category TEXT, tile TEXT, id INTEGER, row TEXT)')
        batch = []
        with archive.open(members[0]) as stream:
            for raw in stream:
                digest.update(raw)
                f = raw.decode('utf-8').rstrip('\r\n').split('\t')
                kind = classify(f[6], f[7]) if len(f) >= 19 else None
                if not kind or not f[1].strip():
                    continue
                group, code = kind
                lat, lon = float(f[4]), float(f[5])
                if not math.isfinite(lat) or not math.isfinite(lon) or abs(lat) > 90 or abs(lon) > 180:
                    continue
                lon = (lon + 180) % 360 - 180
                # Preserve the gazetteer's settlement/cabin coordinates exactly.
                row = [int(f[0]), f[1], lat, round(lon, 7), int(f[15]) if f[15].strip() else None, code, 'G']
                tile = f'{min(35, math.floor((lat + 90) / 5))}-{math.floor((lon + 180) / 5)}'
                batch.append((group, tile, row[0], json.dumps(row, ensure_ascii=False, separators=(',', ':'))))
                counts[group][code] += 1
                if len(batch) >= 10000:
                    db.executemany('INSERT INTO names VALUES (?,?,?,?)', batch)
                    batch.clear()
        db.executemany('INSERT INTO names VALUES (?,?,?,?)', batch)
        db.execute('CREATE INDEX tiles ON names(category,tile,id)')
        for group, codes in counts.items():
            target = destination / group
            target.mkdir(parents=True, exist_ok=True)
            manifest = dict(version=2, tileDegrees=5, columns=['id', 'name', 'lat', 'lon', 'elevation', 'code', 'source'],
                            sources={'GeoNames': dict(license='CC BY 4.0', url='https://download.geonames.org/export/dump/',
                                                     sourceSHA256=digest.hexdigest(), sourceDate=date)},
                            count=sum(codes.values()), codes=dict(codes), tiles={})
            rows = db.execute('SELECT tile,row FROM names WHERE category=? ORDER BY tile,id', (group,))
            for key, records in itertools.groupby(rows, key=lambda r: r[0]):
                records = [r[1] for r in records]
                data = ('[' + ','.join(records) + ']\n').encode()
                packed = gzip.compress(data, compresslevel=9, mtime=0)
                (target / f'{key}.json.gz').write_bytes(packed)
                manifest['tiles'][key] = dict(count=len(records), bytes=len(packed), sha256=hashlib.sha256(data).hexdigest())
            for old in target.glob('*.json.gz'):
                if old.name.removesuffix('.json.gz') not in manifest['tiles']:
                    old.unlink()
            (target / 'index.json').write_text(json.dumps(manifest, ensure_ascii=False, separators=(',', ':')) + '\n')
            print(f'{group}: {manifest["count"]:,} names in {len(manifest["tiles"])} tiles', flush=True)
        db.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    build(args.source, args.destination)
