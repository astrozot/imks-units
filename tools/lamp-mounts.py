"""What carries the street lamps, by kind of street and by the room between its
houses, where OpenStreetMap says so: the shares in js/nightlights.js MOUNTS.

python tools/lamp-mounts.py <directory>   keeps the downloads there

1.6 km square of cities that map it well, read from Overpass one after another.
A lamp belongs to the nearest street within 14 m; the room is measured across
that street, where the lamp stands, to the first house on either side (25 m).
Data: OpenStreetMap contributors, ODbL.
"""
import collections, json, math, pathlib, statistics as st, sys, time, urllib.parse, urllib.request
D = pathlib.Path(sys.argv[1])
CITIES = dict(Bologna=(44.494, 11.343), Bolzano=(46.498, 11.354), Grenoble=(45.187, 5.727), Madrid=(40.418, -3.70), Ljubljana=(46.051, 14.506))
MOUNT = {'wire': 'hung', 'suspended': 'hung', 'catenary': 'hung', 'wall': 'wall', 'wall_mounted': 'wall', 'wall_mount': 'wall', 'straight_mast': 'mast', 'bent_mast': 'mast', 'angled_mast': 'mast', 'pole': 'mast', 'mast': 'mast'}
CLASS = {'primary': 'large', 'trunk': 'large', 'secondary': 'large', 'tertiary': 'tertiary', 'unclassified': 'minor', 'residential': 'minor', 'living_street': 'minor', 'service': 'service', 'pedestrian': 'pedestrian'}
def elements(name):
    f = D / f'mount-{name}.json'
    if not f.exists():
        a, o = CITIES[name]; dy = 800 / 110574; dx = dy / math.cos(math.radians(a)); b = f'({a-dy:.5f},{o-dx:.5f},{a+dy:.5f},{o+dx:.5f})'
        q = f'[out:json][timeout:60];node[highway=street_lamp]{b};out;way[highway~"^({"|".join(CLASS)})$"]{b};out tags geom;way[building]{b};out tags geom;'
        f.write_bytes(urllib.request.urlopen(urllib.request.Request('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': q}).encode(), {'User-Agent': 'lamp-spacing-study'}), timeout=90).read()); time.sleep(5)
    return json.loads(f.read_text())['elements']
def near(grid, x, y):
    return {s for i in (-1, 0, 1) for j in (-1, 0, 1) for s in grid.get((int(x // 30) + i, int(y // 30) + j), ())}
def put(grid, s):
    x, y, u, v = s[:4]; m = max(1, int(math.hypot(u - x, v - y) / 15))
    for q in {(int((x + (u - x) * r / m) // 30), int((y + (v - y) * r / m) // 30)) for r in range(m + 1)}: grid[q].append(s)
table = collections.defaultdict(collections.Counter); off = collections.defaultdict(list); high = collections.defaultdict(list)
for name in CITIES:
    E = elements(name); a, o = CITIES[name]; kx = 111320 * math.cos(math.radians(a)); xy = lambda p: ((p['lon'] - o) * kx, (p['lat'] - a) * 110574); streets, walls = collections.defaultdict(list), collections.defaultdict(list)
    for w in E:
        if w['type'] != 'way' or not w.get('geometry'): continue
        t, P = w['tags'], [xy(p) for p in w['geometry']]
        if 'building' in t:
            if t['building'] != 'roof': [put(walls, (*p, *q)) for p, q in zip(P, P[1:]) if p != q]
        elif t.get('area') != 'yes' and t.get('tunnel') not in ('yes', 'building_passage') and t.get('service') not in ('driveway', 'parking_aisle'):
            [put(streets, (*p, *q, CLASS[t['highway']])) for p, q in zip(P, P[1:]) if p != q]
    here = collections.Counter()
    for e in E:
        if e['type'] != 'node': continue
        t = e['tags']; mount = MOUNT.get(t.get('support') or t.get('lamp_mount') or t.get('mount'))
        if not mount: continue
        x, y = xy(e); best = None
        for s in near(streets, x, y):
            l = math.hypot(s[2] - s[0], s[3] - s[1]); k = max(0, min(1, ((x - s[0]) * (s[2] - s[0]) + (y - s[1]) * (s[3] - s[1])) / l / l)); px, py = s[0] + k * (s[2] - s[0]), s[1] + k * (s[3] - s[1]); r = (math.hypot(px - x, py - y), px, py, (s[3] - s[1]) / l, -(s[2] - s[0]) / l, s[4])
            best = min(best or r, r)
        if not best or best[0] > 14: continue
        d, px, py, nx, ny, c = best; room = [25, 25]
        for s in near(walls, px, py):
            ux, uy = s[2] - s[0], s[3] - s[1]; across = nx * uy - ny * ux
            if abs(across) < 1e-9: continue
            far, t2 = ((s[0] - px) * uy - (s[1] - py) * ux) / across, ((s[0] - px) * ny - (s[1] - py) * nx) / across
            if 0 <= t2 <= 1: room[far < 0] = min(room[far < 0], abs(far))
        both, wide = max(room) < 25, sum(room); b = 'open' if min(room) >= 12 else 'one side' if not both else next(f'<{w}' for w in (5, 7, 9, 12, 16, 99) if wide < w)
        table[c, b][mount] += 1; here[c, mount] += 1; off[c, mount].append(d)
        try: high[c, mount].append(float(t['height'].replace('m', '').strip()))
        except Exception: pass
    print(name, dict(here))
print()
for (c, b), n in sorted(table.items()):
    N = sum(n.values())
    if N >= 15: print(f'{c:11}{b:9}n{N:5}', ' '.join(f'{m} {n[m]/N:4.0%}' for m in ('mast', 'wall', 'hung')))
for k, v in sorted(off.items()): print(*k, 'off the middle %.1f m' % st.median(v), 'height', '%.1f n%d' % (st.median(high[k]), len(high[k])) if high[k] else '-')
