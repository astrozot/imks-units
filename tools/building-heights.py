#!/usr/bin/env python3
"""Prepare data/building-heights/ (js/buildingheights.js) from EUBUCCO v0.2.

    python3 -m venv /tmp/venv && /tmp/venv/bin/pip install duckdb shapely pyproj
    /tmp/venv/bin/python tools/building-heights.py ITH2.parquet --osm osm.json

The regional files (NUTS 2) come from
https://s3.eubucco.com/eubucco/v0.2/buildings/parquet/nuts_id=ITH2/ITH2.parquet
(https://eubucco.com/data). Give all regions of one run together: the output
is made anew. EUBUCCO is under the ODbL, and so is what this writes. Regions
under other terms are left out (docs.eubucco.com/v0.2/license/).

osm.json is what OpenStreetMap (ODbL as well) has of their storeys and kinds,
from https://overpass-api.de/api/interpreter:

    [out:json][timeout:170];area["ISO3166-2"="IT-TN"]->.a;
    (way(area.a)["building"]["building:levels"];
     way(area.a)["building"]["building"!="yes"];);out tags center;

Kept of each building: a point inside it (of a large one, often a whole block
that OpenStreetMap divides, a point every SPACING m), its height, the size
that the point stands for, its kind and storeys if known, and whether the height is a survey's or EUBUCCO's
estimate. Left out: heights from
OpenStreetMap (the map tiles have them) and from Microsoft (far too low in
the Alps: a median of 2 m), and those over MOST m, which are errors.
A tile (Web Mercator, ZOOM) is all x, all y (uint16, from its north-west
corner), all heights (uint8, HEIGHT_STEP m), then all sizes (uint8: the radius
of a circle as large, m / 2, and 128 for a survey's height), then what they are
(uint8: KINDS, and 8 times the storeys without the roof's, 0 if not known).
"""
import argparse, hashlib, json, math, pathlib, struct
import duckdb, numpy as np, shapely
from pyproj import Transformer

ZOOM, HEIGHT_STEP, MOST, SPACING = 11, .25, 63.5, 12
# As js/buildingheights.js KINDS: 1 a civil building of any use, 2 flats, 3
# works, stores and shops, 4 churches, 5 sheds, barns and garages, 6
# greenhouses, 7 schools, offices, hotels and the like.
KINDS = {kind: number for number, kinds in enumerate((
    'Civile residential house detached semidetached_house terrace bungalow farm',
    'apartments dormitory',
    'Industriale industrial warehouse commercial retail supermarket manufacture',
    'Luoghi_di_culto church cathedral chapel monastery',
    'Baracca Stalla/Fienile Tettoia Centrale-Cabina roof shed hut cabin garage garages carport barn farm_auxiliary service stable sty cowshed',
    'Serra greenhouse',
    'school university college kindergarten hospital office public civic government hotel train_station'), 1) for kind in kinds.split()}
OTHER_TERMS = ('gov-italy-abruzzo', 'gov-czechia-prague')
OUT = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'building-heights'

def points(shape, area):
    """Points inside a building, each for a like part of it."""
    if area > 1.5 * SPACING ** 2:
        x0, y0, x1, y1 = shape.bounds
        x, y = np.meshgrid(np.arange(x0 + SPACING / 2, x1, SPACING), np.arange(y0 + SPACING / 2, y1, SPACING))
        kept = shapely.contains_xy(shape, x, y)
        if kept.sum() > 1: return list(zip(x[kept], y[kept]))
    p = shapely.point_on_surface(shape)
    return [(p.x, p.y)]

def main():
    args = argparse.ArgumentParser(); args.add_argument('regions', nargs='+'); args.add_argument('--osm', nargs='*', default=[]); args.add_argument('--out', default=OUT, type=pathlib.Path)
    args = args.parse_args()
    db = duckdb.connect(); db.execute('install spatial; load spatial')
    degrees = Transformer.from_crs(3035, 4326, always_xy=True)
    tiles, sources, known, told = {}, {}, {}, 0
    for name in args.osm:
        for e in json.load(open(name))['elements']:
            t, levels = e['tags'], e['tags'].get('building:levels', '')
            what = KINDS.get(t['building'], 0), min(31, int(levels)) if levels.isdigit() else 0
            if any(what): known[e['id']] = (e['center']['lon'], e['center']['lat'], *what)
    known = list(known.values())
    middles = shapely.STRtree(shapely.points(*Transformer.from_crs(4326, 3035, always_xy=True).transform([k[0] for k in known], [k[1] for k in known])) if known else [])
    for region in args.regions:
        rows = db.execute(f"""select ST_AsWKB(geometry), height::double, height_source, subtype_raw from read_parquet(?)
            where height > 2 and height <= {MOST} and (height_source like 'gov-%' or height_source = 'estimated')
            and geometry_source not in {OTHER_TERMS} and height_source not in {OTHER_TERMS} order by id""", [region]).fetchall()
        for shape, (_, height, source, raw) in zip(shapely.make_valid(shapely.from_wkb([bytes(r[0]) for r in rows])), rows):
            area = shape.area
            if area < 10: continue
            at = points(shape, area); size = min(127, max(1, round(math.sqrt(area / len(at) / math.pi) * 2)))
            sources[source] = sources.get(source, 0) + 1
            # Each point takes what the nearest building of OpenStreetMap in
            # this one is: a block may hold several.
            own, others, whats = KINDS.get((raw or '').replace(' ', '_'), 0), middles.query(shape, predicate='contains'), []
            for x, y in at:
                near = min(others, key=lambda k: shapely.distance(middles.geometries[k], shapely.Point(x, y)), default=None)
                if near is not None and len(others) > 1 and shapely.distance(middles.geometries[near], shapely.Point(x, y)) > 25: near = None
                whats.append(own if near is None else (known[near][2] or own) | known[near][3] << 3); told += near is not None and known[near][3] > 0
            for lon, lat, what in zip(*degrees.transform(*zip(*at)), whats):
                n = 2 ** ZOOM; x = (lon + 180) / 360 * n; y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
                tiles.setdefault((int(x), int(y)), []).append((int(x % 1 * 65536), int(y % 1 * 65536), round(height / HEIGHT_STEP), size | (0 if source == 'estimated' else 128), what))
    args.out.mkdir(parents=True, exist_ok=True)
    for old in args.out.glob('*_*.bin'): old.unlink()
    index = {}
    for (x, y), found in sorted(tiles.items()):
        found.sort(); xs, ys, hs, ss, ws = zip(*found); n = len(found)
        data = struct.pack(f'<{n}H{n}H{n}B{n}B{n}B', *xs, *ys, *hs, *ss, *ws)
        (args.out / f'{x}_{y}.bin').write_bytes(data)
        index[f'{x}_{y}'] = hashlib.sha256(data).hexdigest()[:12]
    (args.out / 'index.json').write_text(json.dumps({'version': 2, 'zoom': ZOOM, 'source': 'EUBUCCO v0.2 (https://eubucco.com) and OpenStreetMap contributors, ODbL 1.0', 'heights': sources, 'tiles': index}, indent=0) + '\n')
    print(len(tiles), 'tiles', sum(map(len, tiles.values())) * 7, 'bytes', told, 'with storeys', sources)

main()
