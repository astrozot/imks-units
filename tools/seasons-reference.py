"""Equinoxes and solstices from JPL DE441, for tests/seasons.mjs.

python tools/seasons-reference.py de441.bsp
(development dependencies: jplephem, numpy, pyerfa; de441.bsp from
https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/, 3.3 GB).

The moments (TT Julian dates) when the Sun's apparent geocentric longitude
reaches 0, 90, 180 and 270 degrees, in years from -13000 to 16999: the Sun
and the Earth from DE441 with light time, relativistic aberration (ERFA ab),
the long-term mean ecliptic and equinox of date of Vondrak et al. (2011)
(ERFA ltecm) and the IAU 2006/2000A nutation in longitude (ERFA nut06a, its
polynomial arguments as they are, also far from J2000).
"""
import json
import pathlib
import sys

import erfa
import numpy as np
from jplephem.spk import SPK

root = pathlib.Path(__file__).resolve().parents[1]
kernel = SPK.open(sys.argv[1])
C = 299792.458 * 86400 / 149597870.7   # au per day
YEARS = [-13000, -12000, -10000, -8000, -6000, -4000, -3000, -2000, -1000, -500, 0, 500, 1000, 1500,
         1900, 2000, 2027, 2100, 2500, 3000, 4000, 6000, 8000, 10000, 12000, 14000, 16000, 16999]
DATES = [(3, 20), (6, 21), (9, 22), (12, 21)]


def state(center, target, jd):
    for s in kernel.segments:
        if s.center == center and s.target == target and s.start_jd <= jd <= s.end_jd:
            p, v = s.compute_and_differentiate(jd)
            return p / 149597870.7, v / 149597870.7   # au, au per day
    raise ValueError((center, target, jd))


def add(*states):
    return sum(s[0] for s in states), sum(s[1] for s in states)


def longitude(jd):
    earth, earth_v = add(state(0, 3, jd), state(3, 399, jd))
    tau = 0
    for _ in range(3):
        sun = state(0, 10, jd - tau)[0] - earth
        tau = np.linalg.norm(sun) / C
    dist = np.linalg.norm(sun)
    v = earth_v / C
    p = erfa.ab(sun / dist, v, dist, np.sqrt(1 - v @ v))
    epj = 2000 + (jd - 2451545) / 365.25
    q = erfa.ltecm(epj) @ p
    dpsi = erfa.nut06a(jd, 0)[0]
    return np.degrees(np.arctan2(q[1], q[0]) + dpsi) % 360


def season(year, k):
    month, day = DATES[k]
    # noon of the nominal proleptic Gregorian date
    jd = 2451545.0 + (np.datetime64(f'{year:+06d}-{month:02d}-{day:02d}') - np.datetime64('2000-01-01')).astype(int)
    for _ in range(30):
        step = ((longitude(jd) - 90 * k + 540) % 360 - 180) / 0.9856
        jd -= step
        if abs(step) < 1e-8:
            break
    return jd


rows = [[year, k, round(season(year, k), 7)] for year in YEARS for k in range(4)]
out = dict(source='JPL DE441 (de441.bsp), ERFA ab, ltecm, nut06a by tools/seasons-reference.py',
           columns='[year, k (0 March equinox ... 3 December solstice), TT Julian date]', rows=rows)
(root / 'tests/fixtures/seasons-de441.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')
print(len(rows), 'seasons written')
