#!/usr/bin/env python3
"""Phone numbers of hotels and restaurants from Overture Maps, for terra/place-phones.bin.

OpenStreetMap has a number for about 40 % of the hotels and restaurants on
Terra's map. This matches them to Overture's places by name and distance, with
the rules of hut-phones.py made stricter (in towns another business is a few
metres away), and keeps the valid numbers. Terra shows them apart from
OpenStreetMap's, with their source.

  python3 tools/trails/place-phones.py --release 2026-12-16.0 --out terra/place-phones.bin "$TERRA_TRAILS_WORK"/osm/{italy,switzerland,liechtenstein,austria,norway,new-zealand}.osm.pbf

Needs duckdb, osmium and phonenumbers (pip install). Overture's places are read
as in hut-phones.py, with the same --places and --keep; --report FILE.tsv lists
the matches.

Output (read by openPlacePhones in terra/contacts.js), gzipped: "TPP1", then blocks, one per
z14 tile that has places, by row: varints of the row's step from the block
before, the column (its step in the same row) and the block's length in bytes;
then per place x and y in the tile (12 bits each, 3 bytes), the hash of its name
(12 bits) with how many numbers follow (4 bits), and each number's digits,
country code first, as a varint.
"""
import argparse
import collections
import functools
import gzip
import importlib.util
import json
import math
import re
import unicodedata
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import duckdb
import osmium
import phonenumbers

spec = importlib.util.spec_from_file_location('hut_phones', Path(__file__).with_name('hut-phones.py'))
huts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(huts)
alike = functools.lru_cache(None)(huts.alike)

LODGING = {'hotel', 'motel', 'hostel', 'guest_house', 'bed_and_breakfast', 'chalet'}
OVERTURE_LODGING = {'hotel', 'private_lodging', 'bed_and_breakfast', 'lodging', 'resort', 'campground', 'inn'}
OVERTURE = OVERTURE_LODGING | {'restaurant', 'bar', 'casual_eatery', 'cafe', 'coffee_shop', 'fast_food_restaurant', 'food_and_drink', 'food_service', 'farm', 'food_court'}
FAR, NEAR, CLOSE = 200, 100, 50    # metres, see score()
GRID = 500                         # cells per degree: more than FAR wide up to 71° north


def read_places(path):
    """The extract's named hotels and restaurants: [kind, name, lon, lat, phones]."""
    found = []
    for o in osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.KeyFilter('tourism', 'amenity')):
        kind = o.tags.get('tourism') if o.tags.get('tourism') in LODGING else 'restaurant' if o.tags.get('amenity') == 'restaurant' else None
        name = o.tags.get('name')
        if not kind or not name:
            continue
        points = [(o.location.lon, o.location.lat)] if o.is_node() else [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if not points:
            continue
        lon, lat = ((min(p[i] for p in points) + max(p[i] for p in points)) / 2 for i in (0, 1))
        found.append([kind, name, lon, lat, ';'.join(filter(None, (o.tags.get(k) for k in ('phone', 'contact:phone', 'mobile', 'contact:mobile'))))])
    return path.name.split('.')[0], found


def score(a, b, kind, category, metres):
    """How good a match is (smaller is better), None when it is none. `a`, `b`: the names' distinct words."""
    common = sum(any(alike(x, y) for y in b) for x in a)
    same_kind = (kind in LODGING) == (category in OVERTURE_LODGING)
    if common and common == len(a) == len(b):
        return (0, not same_kind, metres) if metres <= (FAR if same_kind else CLOSE) else None
    if common and common == min(len(a), len(b)) and same_kind and metres <= (NEAR if common > 1 else CLOSE):
        longer, shorter = (a, b) if len(a) > len(b) else (b, a)
        if not {y for y in longer if not any(alike(x, y) for x in shorter)} & huts.AROUND:
            return (1, 0, metres)
    return None


def valid(phone):
    try:
        number = phonenumbers.parse(phone)
    except phonenumbers.NumberParseException:
        return None
    return phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164)[1:] if phonenumbers.is_valid_number(number) else None


def match(region, places, files):
    grid = collections.defaultdict(list)
    cell = lambda lat, lon: (math.floor(lat * GRID), math.floor(lon * GRID))
    for i, p in enumerate(places):
        w = huts.words(p[1])
        if w:
            grid[cell(p[3], p[2])].append((i, w))
    box = [f([p[k] for p in places]) + pad for k in (2, 3) for f, pad in ((min, -.01), (max, .01))]
    names = ', '.join("'" + str(f).replace("'", "''") + "'" for f in files)
    kinds = ', '.join(f"'{c}'" for c in sorted(OVERTURE))
    db = duckdb.connect()
    db.execute('set threads=2')
    rows = db.execute(f"""select distinct p."name", lon, lat, cat, conf, phones from read_parquet([{names}]) p where conf >= {huts.MIN_CONFIDENCE}
      and (st is null or st <> 'permanently_closed') and p."name" is not null and cat in ({kinds})
      and lon between {box[0]} and {box[1]} and lat between {box[2]} and {box[3]}""").fetchall()
    found = collections.defaultdict(list)
    for name, lon, lat, cat, conf, phones in rows:
        w, (ci, cj), shrink = None, cell(lat, lon), math.cos(math.radians(lat))
        for i, a in (q for di in (-1, 0, 1) for dj in (-1, 0, 1) for q in grid.get((ci + di, cj + dj), ())):
            p = places[i]
            metres = math.hypot((lon - p[2]) * shrink, lat - p[3]) * 111195
            if metres > FAR:
                continue
            w = w if w is not None else huts.words(name)
            s = score(a, w, p[0], cat, metres)
            if s:
                found[i].append((*s, -conf, name, phones))
    out, count = [], collections.Counter(places=len(places), osm=sum(bool(p[4]) for p in places))
    for i, matches in found.items():
        # The best match's numbers: a second match may be the business next door.
        *_, name, phones = min(matches, key=lambda m: m[:5])
        numbers = list(dict.fromkeys(filter(None, map(valid, phones))))[:2]
        if not numbers:
            continue
        kind, own, lon, lat, osm = places[i]
        tails = {huts.digits(p)[-7:] for p in re.split('[;,]', osm) if p.strip()}
        count['overture'] += 1
        count['new'] += not tails
        count['agree'] += bool(tails & {n[-7:] for n in numbers})
        count['differ'] += bool(tails) and not tails & {n[-7:] for n in numbers}
        out.append((own, lon, lat, numbers, '\t'.join((region, kind, own, name, str(round(matches[0][2])), osm, ';'.join(numbers)))))
    return region, dict(count), out


def name_hash(name):
    """As nameHash in terra/contacts.js."""
    h = 0
    for c in unicodedata.normalize('NFKD', name).lower():
        if c.isalnum() and ord(c) < 0x10000:
            h = (h * 31 + ord(c)) % 65521
    return h % 4096


def varint(value):
    out = bytearray()
    while True:
        value, low = divmod(value, 128)
        out.append(low | (128 if value else 0))
        if not value:
            return bytes(out)


def pack(places):
    blocks = collections.defaultdict(set)
    for name, lon, lat, numbers in places:
        x = int((lon + 180) / 360 * huts.UNITS)
        y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * huts.UNITS)
        at = (x % 4096) << 12 | y % 4096
        blocks[y >> 12, x >> 12].add(at.to_bytes(3, 'big') + (name_hash(name) << 4 | len(numbers)).to_bytes(2, 'big') + b''.join(varint(int(n)) for n in numbers))
    out, row, column = bytearray(b'TPP1'), 0, 0
    for (y, x), records in sorted(blocks.items()):
        body = b''.join(sorted(records))
        out += varint(y - row) + varint(x - (column if y == row else 0)) + varint(len(body)) + body
        row, column = y, x
    return bytes(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('extracts', nargs='+', type=Path)
    parser.add_argument('--release', required=True)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--places', nargs='*')
    parser.add_argument('--keep', type=Path)
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    if not re.fullmatch(r'\d{4}-\d\d-\d\d\.\d+', args.release):
        parser.error('--release looks like 2026-12-16.0')
    with ProcessPoolExecutor(min(6, len(args.extracts))) as pool:
        regions = list(pool.map(read_places, args.extracts))
        files = args.places
        if not files:
            boxes = collections.defaultdict(list)
            for region, places in regions:
                for p in places:
                    boxes[region, p[2] // 60].append(p)
            groups = [(min(p[2] for p in b) - .01, min(p[3] for p in b) - .01, max(p[2] for p in b) + .01, max(p[3] for p in b) + .01) for b in boxes.values()]
            keep = args.keep or Path(__import__('tempfile').mkdtemp())
            keep.mkdir(parents=True, exist_ok=True)
            files = huts.fetch(duckdb.connect(), args.release, groups, keep)
        results = [job.result() for job in [pool.submit(match, region, places, files) for region, places in regions if places]]
    # A place near a border is in two extracts: the set in pack() keeps one.
    args.out.write_bytes(gzip.compress(pack([p[:4] for *_, out in results for p in out]), 9, mtime=0))
    if args.report:
        args.report.write_text('\n'.join(p[4] for *_, out in results for p in out) + '\n')
    for region, count, _ in results:
        print(region, json.dumps(count))
    print(sum(len(out) for *_, out in results), 'places,', args.out.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
