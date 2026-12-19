"""Sample JPL DE441 for the long-term fit (tools/longterm-fit.py).

python tools/de441-samples.py de441.bsp out.npz [count | grid]
python tools/de441-samples.py de441.bsp tests/fixtures/de441-longterm.json astrometric
(development dependencies: jplephem, numpy; de441.bsp from
https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/, 3.3 GB, years -13200 to 17191).

Writes random epochs, uniform in TDB over the years -13000 to 17000 (T within
±150 Julian centuries of J2000) plus a regular grid, or with "grid" 2^20
equally spaced epochs (about 10.4 days apart) for frequency analysis, and at
each epoch the
heliocentric positions of the planets (system barycentres beyond Venus, as in
VSOP87; the Earth's centre) and the geocentric Moon, in km in the ICRF.
The seed is fixed, so the samples are reproducible.

With "astrometric", writes instead the geocentric astrometric RA/Dec (ICRF,
light time, no aberration or deflection, as Horizons gives them) of the Sun,
Moon and planets at six dates in each of the years beyond Horizons' observer
tables (-9999 to 9999), and at -9500 and 9500 to check against
tests/fixtures/horizons-longterm.json, for tests/longterm-positions.mjs.
"""
import json
import sys

import numpy as np
from jplephem.spk import SPK

path, out = sys.argv[1], sys.argv[2]
mode = sys.argv[3] if len(sys.argv) > 3 else '200000'
YEARS = [-13000, -12000, -11000, -10000, -9500, 9500, 10000, 11000, 12000, 13000, 14000, 15000, 16000, 16999]
OFFSETS = [0, 47, 113, 181, 250, 318]   # days, as tools/horizons-longterm-reference.py
if mode == 'astrometric':
    T = np.array([(y - 2000) * 365.25 + d + 0.3 for y in YEARS for d in OFFSETS]) / 36525
elif mode == 'grid':
    T = np.linspace(-150, 150, 2 ** 20, endpoint=False)
else:
    rng = np.random.default_rng(20261219)
    T = np.concatenate([rng.uniform(-150, 150, int(mode)), np.linspace(-150, 150, 3001)])
jd = 2451545.0 + T * 36525

kernel = SPK.open(path)


def position(center, target, jd=jd):
    """target - center (km), choosing for every epoch the segment that holds it"""
    result = np.full((3, jd.size), np.nan)
    for segment in kernel.segments:
        if segment.center == center and segment.target == target:
            inside = (jd >= segment.start_jd) & (jd <= segment.end_jd) & np.isnan(result[0])
            if inside.any():
                result[:, inside] = segment.compute(jd[inside])
    assert not np.isnan(result).any(), (center, target)
    return result


if mode == 'astrometric':
    C = 299792.458 * 86400   # km per day
    earth = position(0, 3) + position(3, 399)
    paths = {'sun': [(0, 10)], 'moon': [(0, 3), (3, 301)], 'mercury': [(0, 1), (1, 199)], 'venus': [(0, 2), (2, 299)],
             'mars': [(0, 4)], 'jupiter': [(0, 5)], 'saturn': [(0, 6)], 'uranus': [(0, 7)], 'neptune': [(0, 8)]}
    out_rows = {}
    for name, path in paths.items():
        tau = np.zeros(jd.size)
        for _ in range(4):
            v = sum(position(c, t, jd - tau) for c, t in path) - earth
            tau = np.linalg.norm(v, axis=0) / C
        ra = np.degrees(np.arctan2(v[1], v[0])) % 360
        dec = np.degrees(np.arctan2(v[2], np.hypot(v[0], v[1])))
        out_rows[name] = [[round(float(j), 6), round(float(a), 9), round(float(d), 9)] for j, a, d in zip(jd, ra, dec)]
    with open(out, 'w') as f:
        json.dump(dict(source='JPL DE441 (de441.bsp) by tools/de441-samples.py, geocentric astrometric RA/Dec, ICRF, TDB',
                       columns='[TDB Julian date, RA deg, Dec deg]', positions=out_rows), f, separators=(',', ':'))
        f.write('\n')
    print(f'{jd.size} epochs written to {out}')
    sys.exit()

sun = position(0, 10)
emb = position(0, 3)
earth = emb + position(3, 399)
moon = position(3, 301) - position(3, 399)
bodies = {'mercury': position(0, 1), 'venus': position(0, 2), 'earth': earth}
for k, name in enumerate(['mars', 'jupiter', 'saturn', 'uranus', 'neptune'], 4):
    bodies[name] = position(0, k)
np.savez(out, T=T, moon=moon.T, **{name: (p - sun).T for name, p in bodies.items()})
print(f'{jd.size} epochs written to {out}')
