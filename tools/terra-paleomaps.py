"""Terra's paleogeographic maps (terra/paleo/, terra/paleo-maps.js).

Up to 540 million years ago: elevations and plate model of the PALEOMAP
project (Scotese & Wright 2018, https://zenodo.org/records/5460860; Scotese
2016, https://zenodo.org/records/10596610). Before: the plate model of Cao et
al. 2024 (https://zenodo.org/records/11536686), continental crust only, as
nobody knows its coasts. All CC BY 4.0. Rotations from the GPlates Web Service.

Writes, for each time: a map in Mollweide's projection (<time>.webp, and three
times larger in large/, for zooming), the
places of the names on it, and the plates' rotations; and, for each model, the
plate under every quarter degree of today's Earth, with the age of its crust.

Usage: python tools/terra-paleomaps.py FOLDER [sheet]
  FOLDER holds dem6.zip (Scotese_Wright_2018_Maps_1-88_6minX6min_PaleoDEMS_nc.zip)
  and paleomap.gpml, cao.gpml (static polygons from https://repo.gplates.org/webdav/pmm/,
  unzipped); answers of the web service are kept there too.
  sheet: also sheet.png, all maps with their names, to check them by eye.
Needs numpy, h5py, pillow.
"""
import io, json, math, re, struct, subprocess, sys, tempfile, urllib.request, zipfile
from functools import lru_cache
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
import h5py, numpy as np
from PIL import Image, ImageDraw, ImageFont

FOLDER, ROOT = Path(sys.argv[1]), Path(__file__).resolve().parent.parent
OUT = ROOT / 'terra' / 'paleo'
WIDTH, HEIGHT, STEP = 720, 360, .25
SERVICE = 'https://gws.gplates.org'

# --- Times: for each unit of the time scale but the eons, the map nearest to its middle.
units = json.loads(subprocess.run([sys.argv[3] if len(sys.argv) > 3 else 'node', '--input-type=module', '-e',
    f"import {{UNITS}} from '{ROOT}/terra/time-scale.js'; console.log(JSON.stringify(UNITS.filter(u=>u.rank!=='eon').map(u=>[u.from,u.to])))"], capture_output=True, check=True, text=True).stdout)
def nearest(old, young):
    middle = (old + young) / 2
    if old <= 5.4: return 0 if old < 3 else 5
    if middle <= 540: return round(middle / 5) * 5
    return round(middle / 20) * 20 if middle <= 1800 and old <= 1801 else None
TIMES = sorted({t for u in units if (t := nearest(*u)) is not None})
MODEL = {t: 'PALEOMAP' if t <= 540 else 'cao2024' for t in TIMES}

# --- Projection
def forward(lat, lon):
    lat, lon = math.radians(lat), math.radians(lon); a = lat
    for _ in range(60):
        d = 2 + 2 * math.cos(2 * a)
        if d < 1e-9: break
        a -= (2 * a + math.sin(2 * a) - math.pi * math.sin(lat)) / d
    return WIDTH / 2 * (1 + lon / math.pi * math.cos(a)), HEIGHT / 2 * (1 - math.sin(a))
LARGE = 3
# Each size (1 or LARGE) is drawn S times larger, then reduced.
@lru_cache
def earth(size):
    """Which points of the picture are on the Earth, their latitudes and longitudes."""
    S = size * (3 if size == 1 else 2)
    yy, xx = np.mgrid[0:HEIGHT * S, 0:WIDTH * S]
    sy, sx = 1 - 2 * (yy + .5) / (HEIGHT * S), 2 * (xx + .5) / (WIDTH * S) - 1
    a = np.arcsin(np.clip(sy, -1, 1))
    return sx ** 2 + sy ** 2 < 1, np.degrees(np.arcsin(np.clip((2 * a + np.sin(2 * a)) / math.pi, -1, 1))), np.clip(180 * sx / np.maximum(np.cos(a), 1e-6), -180, 180)

LEVELS = [(-99999, '#7fb2d6'), (-3000, '#8fbfdf'), (-200, '#bfe0ee'), (0, '#a9c690'), (400, '#cdcf9a'), (1200, '#c9a878'), (2500, '#a98769')]
CRUST, SEA = '#c9bfa8', '#9cc3dc'
rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
def save(picture, time, size):
    alpha = (earth(size)[0] * 255).astype(np.uint8)
    image = Image.fromarray(np.dstack([picture, alpha]), 'RGBA').resize((WIDTH * size, HEIGHT * size), Image.LANCZOS)
    image.save((OUT if size == 1 else OUT / 'large') / f'{time}.webp', quality=62, alpha_quality=60, method=6)

def elevations(time):
    with zipfile.ZipFile(FOLDER / 'dem6.zip') as z:
        name = next(n for n in z.namelist() if n.endswith(f'_{time}Ma.nc'))
        with h5py.File(io.BytesIO(z.read(name))) as f: grid, lat = f['z'][:], f['lat' if 'lat' in f else 'latitude'][:]
    return grid if lat[0] < lat[-1] else grid[::-1]
def draw_elevations(time):
    grid = elevations(time)
    for size in (1, LARGE): paint_elevations(grid, time, size)
def paint_elevations(grid, time, size):
    rows, cols = grid.shape; _, LAT, LON = earth(size)
    r = np.clip(np.rint((LAT + 90) / 180 * (rows - 1)), 0, rows - 1).astype(int); c = np.clip(np.rint((LON + 180) / 360 * (cols - 1)), 0, cols - 1).astype(int)
    z = grid[r, c]; picture = np.zeros((*z.shape, 3), np.uint8)
    for least, color in LEVELS: picture[z >= least] = rgb(color)
    save(picture, time, size)

# --- Polygons on a grid of longitudes and latitudes
def fill(draw, ring, value, size):
    """ring: [(lat, lon)]; `size` cells per degree. Across 180° and round the poles."""
    lons, last = [], None
    for _, lon in ring:
        if last is not None: lon += 360 * round((last - lon) / 360)
        lons.append(lon); last = lon
    points = [(lon, lat) for (lat, _), lon in zip(ring, lons)]
    turn = lons[-1] - lons[0]
    if abs(turn) > 180:  # round a pole
        pole = 90 if sum(lat for lat, _ in ring) > 0 else -90
        points += [(lons[-1], pole), (lons[0], pole)]
    for shift in (-720, -360, 0, 360, 720):
        xy = [((lon + shift + 180) * size, (90 - lat) * size) for lon, lat in points]
        if max(x for x, _ in xy) >= 0 and min(x for x, _ in xy) <= 360 * size: draw.polygon(xy, fill=value)

def service(name, path):
    file = FOLDER / f'{name}.json'
    if not file.exists():
        with urllib.request.urlopen(urllib.request.Request(f'{SERVICE}/{path}', headers={'User-Agent': 'map-build/1.0'}), timeout=120) as r: file.write_bytes(r.read())
    return json.loads(file.read_text())
def draw_crust(time):
    cells = 12; image = Image.new('L', (360 * cells, 180 * cells)); draw = ImageDraw.Draw(image)
    for f in service(f'cao-{time}', f'reconstruct/static_polygons/?time={time}&model=cao2024')['features']:
        g = f['geometry']
        for polygon in g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]: fill(draw, [(lat, lon) for lon, lat in polygon[0]], 1, cells)
    for size in (1, LARGE):
        _, LAT, LON = earth(size)
        land = np.asarray(image)[np.clip(((90 - LAT) * cells).astype(int), 0, 180 * cells - 1), np.clip(((LON + 180) * cells).astype(int), 0, 360 * cells - 1)]
        picture = np.empty((*land.shape, 3), np.uint8); picture[:] = rgb(SEA); picture[land > 0] = rgb(CRUST)
        save(picture, time, size)

def draw_map(time): (draw_elevations if MODEL[time] == 'PALEOMAP' else draw_crust)(time)

# --- Plates of today's Earth
def plates(file):
    """[(plate, appears, ring)], oldest crust last (drawn on top)."""
    out = []
    for member in re.split(r'<gml:featureMember>|<gpml:featureMember>', Path(file).read_text())[1:]:
        plate = re.search(r'<gpml:reconstructionPlateId>.*?<gpml:value>(\d+)<', member, re.S)
        begin = re.search(r'<gml:begin>.*?<gml:timePosition[^>]*>([^<]+)<', member, re.S)
        if not plate: continue
        age = begin.group(1).strip() if begin else '0'
        age = 9999 if 'distantPast' in age else float(age)
        for ring in re.findall(r'<gml:exterior>.*?<gml:posList[^>]*>([^<]+)<', member, re.S):
            v = [float(x) for x in ring.split()]
            if len(v) >= 8: out.append((int(plate.group(1)), age, list(zip(v[::2], v[1::2]))))
    return sorted(out, key=lambda p: p[1])  # (0: too young)
def plate_grid(name, file):
    # Before 540 million years ago only older crust counts; and all of it alike.
    first = 541 if name == 'cao2024' else 5
    size = round(1 / STEP); found = [(p, 9999 if age > 540 else 5 * round(age / 5) if age >= first else 0, ring) for p, age, ring in plates(file)]; kinds = sorted({(p, age) for p, age, _ in found if age}); index = {k: i + 1 for i, k in enumerate(kinds)}
    image = Image.new('I', (360 * size, 180 * size)); draw = ImageDraw.Draw(image)
    for plate, age, ring in found:
        fill(draw, ring, index.get((plate, age), 0), size)
    return np.asarray(image).astype(np.uint16), kinds

def rotate(q, lat, lon):
    la, lo = math.radians(lat), math.radians(lon); v = (math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la)); w, x, y, z = q
    t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])]
    r = [v[0] + w * t[0] + y * t[2] - z * t[1], v[1] + w * t[1] + z * t[0] - x * t[2], v[2] + w * t[2] + x * t[1] - y * t[0]]
    return math.degrees(math.asin(max(-1, min(1, r[2])))), math.degrees(math.atan2(r[1], r[0]))

# --- Names: [name, latitude and longitude today, youngest and oldest time it is written].
# They travel with their plate. (Names in five languages: geology-page.js.)
NAMES = [
  ('North America', 48, -102, 0, 140), ('South America', -10, -62, 0, 90), ('Africa', 8, 22, 0, 90), ('Europe', 52, 22, 0, 60), ('Asia', 60, 98, 0, 60), ('Eurasia', 62, 80, 65, 140),
  ('India', 21, 78, 35, 130), ('Australia', -25, 134, 0, 100), ('Antarctica', -80, 60, 0, 100),
  ('Laurasia', 72, -40, 145, 195), ('Gondwana', -8, 14, 95, 195), ('Pangaea', 14, -12, 200, 325), ('Cimmeria', 33, 88, 230, 245),
  ('North China', 38, 112, 225, 350), ('North China', 38, 112, 360, 540), ('South China', 27, 110, 225, 540), ('Siberia', 64, 105, 300, 700),
  ('Laurussia', 66, -46, 330, 415), ('Gondwana', -2, 18, 330, 600), ('Laurentia', 52, -96, 420, 700), ('Baltica', 59, 32, 420, 700), ('Avalonia', 52.5, -1.5, 440, 480),
  ('Congo', -3, 22, 620, 740), ('Australia', -25, 134, 620, 740), ('India', 21, 78, 620, 740), ('West Africa', 22, -6, 620, 740),
  ('Rodinia', 52, -96, 741, 1000), ('Siberia', 64, 105, 741, 1000), ('Baltica', 59, 32, 741, 1000), ('Australia', -25, 134, 741, 1000), ('Congo', -3, 22, 741, 1000),
  ('Laurentia', 52, -96, 1001, 1400), ('Siberia', 64, 105, 1001, 1400), ('Baltica', 59, 32, 1001, 1400), ('Amazonia', -5, -60, 1001, 1400), ('Congo', -3, 22, 1001, 1400), ('Australia', -25, 134, 1001, 1400),
  ('Nuna (Columbia)', 52, -96, 1401, 1800), ('Siberia', 64, 105, 1401, 1800), ('Baltica', 59, 32, 1550, 1800), ('Amazonia', -5, -60, 1401, 1800), ('Congo', -3, 22, 1401, 1800),
]
# Seas: [name, youngest, oldest, latitude and longitude then].
SEAS = [('Pacific Ocean', 0, 140, 5, -140), ('Atlantic Ocean', 0, 60, 28, -45), ('Indian Ocean', 0, 50, -24, 64), ('Tethys', 65, 195, 12, 70), ('Tethys', 200, 250, -14, 76), ('Panthalassa', 145, 540, 10, -140), ('Paleo-Tethys', 270, 305, 8, 62), ('Iapetus', 480, 540, -52, -92)]

# Names keep inside the map (letters about 11 wide, 21 high).
def settle(names, time):
    for n in names:
        half = len(n[0]) * 5.6; n[2] = max(16, min(HEIGHT - 16, n[2])); edge = WIDTH / 2 * math.sqrt(max(0, 1 - (n[2] / (HEIGHT / 2) - 1) ** 2))
        n[1] = round(max(half + 2, min(WIDTH - half - 2, max(WIDTH / 2 - edge + min(half, edge) * .8, min(WIDTH / 2 + edge - min(half, edge) * .8, n[1])))))
    for i, a in enumerate(names):
        for b in names[:i]:
            if abs(a[2] - b[2]) < 19 and abs(a[1] - b[1]) < (len(a[0]) + len(b[0])) * 5.4: print(f'{time} Ma: {a[0]} and {b[0]} overlap')
def main():
    (OUT / 'large').mkdir(parents=True, exist_ok=True)
    grids, kinds, rotations = {}, {}, {}
    for name, file in (('PALEOMAP', 'paleomap.gpml'), ('cao2024', 'cao.gpml')):
        grids[name], kinds[name] = plate_grid(name, FOLDER / file)
        times = [t for t in TIMES if MODEL[t] == name and t]
        used = sorted({p for i, (p, _) in enumerate(kinds[name]) if (grids[name] == i + 1).any()})
        for i in range(0, len(times), 12):
            part = times[i:i + 12]; rotations.update({(name, float(t)): v for t, v in service(f'q-{name}-{part[0]}-{part[-1]}', f'rotation/get_quaternions/?times={",".join(map(str, part))}&pids={",".join(map(str, used))}&model={name}').items()})
    names = {}
    for t in TIMES:
        model = MODEL[t]; names[t] = []
        for name, lat, lon, young, old in NAMES:
            if not young <= t <= old: continue
            i = grids[model][int((90 - lat) / STEP), int((lon + 180) / STEP)]; plate = kinds[model][i - 1][0]
            la, lo = rotate(rotations[model, float(t)][str(plate)], lat, lon) if t else (lat, lon)
            names[t].append([name, *map(round, forward(la, lo))])
        names[t] += [[name, *map(round, forward(la, lo)), 1] for name, young, old, la, lo in SEAS if young <= t <= old]
        settle(names[t], t)
    with ProcessPoolExecutor(4) as pool: list(pool.map(draw_map, TIMES))
    # plates.bin: for each model, its kinds of crust (plate, appearance) and the
    # grid, row by row from the north, as runs (length, kind); then the rotations
    # (4 × Int16) of each plate at each time. Little-endian; see paleo.js.
    out = bytearray()
    for name in ('PALEOMAP', 'cao2024'):
        runs = []; flat = grids[name].ravel(); cut = np.flatnonzero(np.diff(flat)) + 1; starts = np.concatenate([[0], cut]); lengths = np.diff(np.concatenate([starts, [flat.size]]))
        for s, n in zip(starts, lengths):
            while n: k = min(int(n), 65535); runs += [k, int(flat[s])]; n -= k
        ids = sorted({p for p, _ in kinds[name] if any(str(p) in v for (m, _), v in rotations.items() if m == name)}); times = [t for t in TIMES if MODEL[t] == name and t]
        out += struct.pack('<4H', len(kinds[name]), len(ids), len(times), 0) + struct.pack('<I', len(runs) // 2)
        for p, age in kinds[name]: out += struct.pack('<2H', ids.index(p) if p in ids else 65535, age)
        out += struct.pack(f'<{len(times)}H', *times) + struct.pack(f'<{len(runs)}H', *runs)
        for t in times:
            for p in ids: out += struct.pack('<4h', *(round(v * 32767) for v in rotations[name, float(t)][str(p)]))
    (OUT / 'plates.bin').write_bytes(out)
    text = '// Generated by tools/terra-paleomaps.py: the maps of terra/paleo/, by time\n// (millions of years ago), with the names written on each: [name, x, y, 1 for seas]\n// on a map 720 × 360.\nexport const PALEO_NAMES = {\n' + ''.join(f'  {t}: {json.dumps(v, ensure_ascii=False)},\n' for t, v in names.items()) + '};\n'
    (ROOT / 'terra' / 'paleo-maps.js').write_text(text)
    print(len(TIMES), 'maps,', sum(f.stat().st_size for f in OUT.glob('*.webp')) // 1000, 'kB; large', sum(f.stat().st_size for f in (OUT / 'large').glob('*.webp')) // 1000, 'kB; plates', len(out) // 1000, 'kB')
    if len(sys.argv) > 2 and sys.argv[2] == 'sheet':
        shown = TIMES; cols = 5; sheet = Image.new('RGB', (cols * 380, (len(shown) + cols - 1) // cols * 210), 'white')
        for i, t in enumerate(shown):
            m = Image.open(OUT / f'{t}.webp').convert('RGBA'); d = ImageDraw.Draw(m); font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 24)
            for n, x, y, *sea in names[t]: d.text((x, y), n, fill='#1d4f7a' if sea else '#111', font=font, anchor='mm')
            i0 = i % cols * 380, i // cols * 210; m = m.resize((370, 185)); sheet.paste(m, (i0[0], i0[1] + 18), m); ImageDraw.Draw(sheet).text((i0[0] + 4, i0[1] + 2), f'{t} Ma', fill='red', font=ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 15))
        sheet.save(FOLDER / 'sheet.png')
if __name__ == '__main__': main()
