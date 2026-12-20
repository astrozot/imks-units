"""The Moon's monthly declination extremes around its standstills, from
JPL DE441, for tests/standstills.mjs.

python tools/standstill-reference.py de441.bsp
(development dependencies: jplephem, numpy, pyerfa; de441.bsp from
https://ssd.jpl.nasa.gov/ftp/eph/planets/bsp/, 3.3 GB).

Around the major (mean ascending node at the equinox) and minor (node at
180 degrees) standstills near the years below, the northern maxima and the
southern minima of the Moon's apparent geocentric declination, month by
month for 1.5 years either side: the Moon and the Earth from DE441 with
light time, aberration (ERFA ab), the long-term bias-precession of Vondrak
et al. (2011) and IAU 2006/2000A nutation (tools/longterm_frames.py). The
node from the mean longitude of Chapront et al. (2002), independent of the
app's.
"""
import json
import pathlib
import sys

import erfa
import numpy as np
from jplephem.spk import SPK

from longterm_frames import long_term_npb

root = pathlib.Path(__file__).resolve().parents[1]
kernel = SPK.open(sys.argv[1])
C = 299792.458 * 86400 / 149597870.7   # au per day
YEARS = [-12000, -8000, -3000, -2500, 1, 1500, 2006, 2025, 3000, 8000, 16000]


def state(center, target, jd):
    for s in kernel.segments:
        if s.center == center and s.target == target and s.start_jd <= jd <= s.end_jd:
            p, v = s.compute_and_differentiate(jd)
            return p / 149597870.7, v / 149597870.7   # au, au per day
    raise ValueError((center, target, jd))


def barycentric(target, jd):
    """Earth (399) or Moon (301) from the solar-system barycentre."""
    emb, emb_v = state(0, 3, jd)
    p, v = state(3, target, jd)
    return emb + p, emb_v + v


def declination(jd):
    earth, earth_v = barycentric(399, jd)
    tau = 0
    for _ in range(3):
        moon = barycentric(301, jd - tau)[0] - earth
        tau = np.linalg.norm(moon) / C
    dist = np.linalg.norm(moon)
    v = earth_v / C
    sun = np.linalg.norm(state(0, 10, jd)[0] - earth)
    p = erfa.ab(moon / dist, v, sun, np.sqrt(1 - v @ v))
    q = long_term_npb(jd) @ p
    return np.degrees(np.arcsin(q[2]))


def node(jd):
    T = (jd - 2451545) / 36525
    return (125.0445479 - 1934.1362891 * T + 0.0020754 * T**2 + T**3 / 467441 - T**4 / 60616000) % 360


def node_crossing(jd, target):
    """The time near jd when the mean node reaches target (degrees)."""
    for _ in range(20):
        step = ((node(jd) - target + 540) % 360 - 180) / -0.0529539
        jd -= step
        if abs(step) < 1e-6:
            break
    return jd


def extreme(jd, sign):
    """The extreme of sign * declination near jd, by golden sections."""
    a, b = jd - 0.3, jd + 0.3
    f = lambda x: sign * declination(x)
    for _ in range(40):
        m1, m2 = b - 0.618034 * (b - a), a + 0.618034 * (b - a)
        if f(m1) > f(m2):
            b = m2
        else:
            a = m1
    x = (a + b) / 2
    return [round(x, 5), round(declination(x), 7)]


def monthly(centre):
    grid = centre + np.arange(-550, 550.01, 0.25)
    dec = np.array([declination(x) for x in grid])
    north = [extreme(grid[i], 1) for i in range(1, len(grid) - 1) if dec[i] >= dec[i - 1] and dec[i] > dec[i + 1]]
    south = [extreme(grid[i], -1) for i in range(1, len(grid) - 1) if dec[i] <= dec[i - 1] and dec[i] < dec[i + 1]]
    return north, south


windows = []
for year in YEARS:
    guess = 2451545 + (year - 2000) * 365.25
    for kind, target in (('major', 0), ('minor', 180)):
        jd = node_crossing(guess, target)
        # the crossing nearest the year, within half a cycle
        if abs(jd - guess) > 9.3 * 365.25 / 2:
            jd = node_crossing(guess + np.sign(guess - jd) * 18.6 * 365.25, target)
        if any(abs(w['node'] - jd) < 1 for w in windows):
            continue
        north, south = monthly(jd)
        windows.append(dict(year=year, kind=kind, node=round(jd, 5), north=north, south=south))
        print(year, kind, round(jd, 2), max(d for _, d in north), min(d for _, d in south))
out = dict(source='JPL DE441 (de441.bsp), ERFA ab, ltpb, nut06a by tools/standstill-reference.py',
           columns='node: TT Julian date of the mean node at 0 (major) or 180 (minor) degrees; north, south: [TT Julian date, declination (degrees)] of the monthly extremes within 550 days',
           windows=windows)
(root / 'tests/fixtures/standstills-de441.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')
print(len(windows), 'windows written')
