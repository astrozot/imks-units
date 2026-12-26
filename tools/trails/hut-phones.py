#!/usr/bin/env python3
"""Phone numbers of staffed huts from Overture Maps, for terra/hut-phones.json.

OpenStreetMap has a number for about half of the staffed huts. This matches
Overture's places (Meta, Microsoft, Foursquare and others; CDLA Permissive 2.0
and Apache 2.0) to the huts TrailsProfile wrote, by name and distance. Terra
shows them apart from OpenStreetMap's, with their source: they may be older, or
of a former warden.

  python3 tools/trails/hut-phones.py --release 2026-12-16.0 --out terra/hut-phones.json "$TERRA_TRAILS_WORK"/*.huts

Needs duckdb (pip install duckdb). The places are read from Overture's public
bucket, a few minutes; --places FILE.parquet ... uses extracts made before
(--keep DIR keeps them). --report FILE.tsv lists the matches, to look through.

Output: {source, release, built, huts: [[x, y, "+39…;+39…"], …]}, the huts'
positions in z14 units (2^26 around the world), as in the hut files.
"""
import argparse
import collections
import datetime
import difflib
import json
import math
import re
import struct
import unicodedata
from pathlib import Path

import duckdb

UNITS = 2 ** 26
BUCKET = 's3://overturemaps-us-west-2/release/{}/theme=places/type=place/*'
NEAR, FAR = 150, 300       # metres: a similar name, exactly the same name
MIN_CONFIDENCE = .5
# Words that say what a place is, not which one.
GENERIC = set('''rifugio rif rifugi alpino alpina albergo hotel ristorante restaurant ristoro locanda osteria trattoria pizzeria bar
baita malga agriturismo agritur chalet capanna cabane cabana refuge gite auberge hutte huette hutten huetta huts hut haus schutzhaus schutzhutte
berghaus berggasthaus berggasthof gasthof gasthaus alpengasthof alpengasthaus jausenstation alm alpe alp almgasthof utia ucia dom koca
hytte hytta turisthytte turisthytta turiststasjon lodge club cai sat sac oav dav avs dnt cas section sektion sezione snc srl gmbh
il lo la i gli le l al allo alla ai agli alle dal dalla del dello della dei degli delle di da de du des d der die das am im in an auf zum zur the of and und e ed et
'''.split())
# Names of the surroundings: "Val Nambrone" is not "Rifugio Nambrone".
AROUND = set('val valle valley valico passo pass col colle monte mount mt lago lake see tal piana cima cascate cascata sentiero via parco park parking parcheggio'.split())
LODGING_WORD = re.compile(r'rifug|h[uü]tt|hut\b|haus\b|capanna|cabane|refuge|berg|alm\b|gast|chalet|baita|malga|albergo|hotel|lodge|hytt|utia', re.I)
SERVES = re.compile(r'lodg|hotel|inn$|bed_and|hostel|resort|cabin|hut|restaurant|eatery|bar$|cafe|pub$|camp|farm|food|accommodation|mountain', re.I)


def read_huts(path):
    data, at, huts = path.read_bytes(), 0, []
    def text():
        nonlocal at
        n = struct.unpack_from('>H', data, at)[0]
        at += 2 + n
        return data[at - n:at].decode()
    while at < len(data):
        kind_of, ident, kind, _ = struct.unpack_from('>BqBi', data, at)
        at += 14
        name, phone = text(), text()
        x, y = struct.unpack_from('>ii', data, at)
        at += 8
        if kind == 1 and name:
            huts.append((f'{kind_of}/{ident}', name, phone, x, y))
    return huts


def words(name):
    plain = unicodedata.normalize('NFKD', name.replace('ß', 'ss')).encode('ascii', 'ignore').decode().lower()
    found = []
    for word in re.findall(r'[a-z0-9]+', plain):
        # German compounds: "Kesselberghütte" → "kesselberg".
        word = re.sub(r'(?<=...)(schutzhutte|schutzhaus|hutte|huette|hutten|haus|hytta|hytte|alm)$', '', word)
        if len(word) > 1 and word not in GENERIC:
            found.append(word)
    return set(found)


def alike(a, b):
    return a == b or (min(len(a), len(b)) > 4 and difflib.SequenceMatcher(None, a, b).ratio() > .87)


def same_place(hut_names, place, category, metres):
    b = words(place)
    if not b:
        return False
    for a in hut_names:
        if not a:
            continue
        common = sum(any(alike(x, y) for y in b) for x in a)
        if common == len(a) == len(b):
            return bool(metres <= FAR)
        extra = {y for y in b if not any(alike(x, y) for x in a)}
        if metres <= NEAR and common == min(len(a), len(b)) and not extra & AROUND and (LODGING_WORD.search(place) or SERVES.search(category or '')):
            return True
    return False


def digits(phone):
    return re.sub(r'\D', '', phone)


def fetch(db, release, groups, keep):
    """Overture's places with a phone in the boxes around the huts."""
    files = []
    db.execute("install httpfs; load httpfs; set s3_region='us-west-2'")
    for i, (west, south, east, north) in enumerate(groups):
        out = keep / f'overture-{release}-{i}.parquet'
        db.execute(f"""copy (select names.primary as "name", bbox.xmin as lon, bbox.ymin as lat, basic_category as cat, confidence as conf,
          phones, sources[1].dataset as src, operating_status as st from read_parquet('{BUCKET.format(release)}')
          where bbox.xmin between {west} and {east} and bbox.ymin between {south} and {north} and len(phones) > 0) to '{out}' (format parquet)""")
        files.append(str(out))
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('huts', nargs='+', type=Path)
    parser.add_argument('--release', required=True)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--places', nargs='*')
    parser.add_argument('--keep', type=Path)
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    if not re.fullmatch(r'\d{4}-\d\d-\d\d\.\d+', args.release):
        parser.error('--release looks like 2026-12-16.0')
    huts = {}
    for path in args.huts:
        for ident, name, phone, x, y in read_huts(path):
            lon, lat = x / UNITS * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / UNITS))))
            huts[ident] = dict(name=name, phone=phone, x=x, y=y, lat=lat, lon=lon, region=path.stem)
    db = duckdb.connect()
    files = args.places
    if not files:
        boxes = collections.defaultdict(list)
        for h in huts.values():
            boxes[h['region'], h['lon'] // 60].append(h)
        groups = [(min(h['lon'] for h in b) - .01, min(h['lat'] for h in b) - .01, max(h['lon'] for h in b) + .01, max(h['lat'] for h in b) + .01) for b in boxes.values()]
        keep = args.keep or Path(__import__('tempfile').mkdtemp())
        keep.mkdir(parents=True, exist_ok=True)
        files = fetch(db, args.release, groups, keep)
    # Only the places in a hut's grid square (about 1 km) or one beside it.
    cell = lambda lat, lon: (math.floor(lat * 100), math.floor(lon * 100))
    around = collections.defaultdict(list)
    for h in huts.values():
        i, j = cell(h['lat'], h['lon'])
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                around[i + di, j + dj].append(h)
    db.execute('create table cells (i integer, j integer)')
    db.executemany('insert into cells values (?, ?)', [list(k) for k in around])
    names = ', '.join("'" + str(f).replace("'", "''") + "'" for f in files)
    rows = db.execute(f"""select distinct p."name", lon, lat, cat, conf, phones, src from read_parquet([{names}]) p
      join cells on cells.i = floor(lat * 100) and cells.j = floor(lon * 100)
      where conf >= {MIN_CONFIDENCE} and (st is null or st <> 'permanently_closed') and p."name" is not null""").fetchall()
    for h in huts.values():
        # "Kesselberghütte - Rifugio Valcanova": either name will do.
        h['names'] = [words(h['name'])] + [words(part) for part in re.split(r'\s[-–/|]\s|[()]|/', h['name'])]
        h['found'] = []
    for name, lon, lat, cat, conf, phones, src in rows:
        for h in around[cell(lat, lon)]:
            metres = math.hypot((lon - h['lon']) * math.cos(math.radians(lat)), lat - h['lat']) * 111195
            if metres <= FAR and same_place(h['names'], name, cat, metres):
                h['found'].append((metres, -conf, name, cat, src, phones))
    out, report, counts = [], [], collections.defaultdict(collections.Counter)
    for h in huts.values():
        count = counts[h['region']]
        count['huts'] += 1
        count['osm'] += bool(h['phone'])
        numbers = {}
        for metres, conf, name, cat, src, phones in sorted(h['found'], key=lambda f: f[:3]):
            for phone in phones:
                if 7 <= len(digits(phone)) <= 15 and digits(phone)[-7:] not in numbers and len(numbers) < 2:
                    numbers[digits(phone)[-7:]] = '+' + digits(phone) if phone.strip().startswith('+') else phone.strip()
                    report.append('\t'.join(map(str, (h['region'], h['name'], name, cat, src, round(metres), -conf, h['phone'], phone))))
        if not numbers:
            continue
        osm = {digits(p)[-7:] for p in h['phone'].split(';') if p}
        count['overture'] += 1
        count['new'] += not osm
        count['agree'] += bool(osm & set(numbers))
        count['differ'] += bool(osm) and not osm & set(numbers)
        out.append([h['x'], h['y'], ';'.join(numbers.values())])
    out.sort(key=lambda r: (r[1], r[0]))
    result = {'source': 'Overture Maps Foundation, overturemaps.org', 'release': args.release, 'built': datetime.date.today().isoformat(), 'huts': out}
    args.out.write_text(json.dumps(result, separators=(',', ':')) + '\n')
    if args.report:
        args.report.write_text('\n'.join(report) + '\n')
    for region, count in counts.items():
        print(region, dict(count))
    print(len(out), 'huts,', args.out.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
