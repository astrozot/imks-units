"""Independent Skyfield and ERFA references for planetary light deflection.

python tools/planetary-deflection-reference.py de440.bsp jup365.bsp sat441.bsp
Development only: pip install skyfield pyerfa. No runtime dependency.

Real close approaches of chart stars (V <= 6.5) to Jupiter and Saturn
from 1900 to 2100 (occultations included), stars placed at the limbs of
Saturn, Uranus and Neptune, moons near their planet's limb, and the
Earth's deflection for a local observer. Each case stores the shift of
the apparent place of date (mas, RA x cos Dec and Dec) from adding the
planets (and the Earth for a local observer) to the Sun's deflection:
- Skyfield 1.55 apparent(), deflectors (599, 699, 799, 899, 10), Jupiter
  to Neptune at their system barycentres, at the time the light passed;
  the Earth's term by removing the observer's geocentric offset. The
  planets come first, as in the app and ERFA's examples: the light passes
  them before the Sun, and Skyfield's default order (the Sun first) bends
  the ray before measuring its distance from the planet, which near a
  solar conjunction changes a grazing star's planetary term by a few %;
- ERFA ld/ldn on the same astrometric directions, each deflector backed
  up to the light's closest approach (ldn), with the source vector from
  the deflector for moons (ld): ldn's star-at-infinity form would give a
  moon behind its planet's limb the full stellar deflection.
The shared input is the app's TT and UT1 for each instant (as in
tools/precision-reference.py); the deflection model is not shared.
"""
import json
import pathlib
import subprocess
import sys

import erfa
import numpy as np
from skyfield.api import load, load_file, wgs84, Star

ROOT = pathlib.Path(__file__).resolve().parents[1]
eph = load_file(sys.argv[1])
moons = {5: load_file(sys.argv[2]), 6: load_file(sys.argv[3])}
ts = load.timescale(builtin=True)
earth = eph['earth']
AU = 149597870.7
GM_SUN = 132712440041.279419
GM = dict(json.loads(subprocess.check_output(['node', '--input-type=module', '-e', "import {SYSTEM_GM} from './js/precision-gm.js';console.log(JSON.stringify(SYSTEM_GM))"], cwd=ROOT)))
BODIES = [(5, 'jupiter', 71492), (6, 'saturn', 60268), (7, 'uranus', 25559), (8, 'neptune', 24764)]
STARS = {s[0]: s for s in json.loads(subprocess.check_output(['node', '--input-type=module', '-e', "import {CHART_STARS} from './js/stardata.js';console.log(JSON.stringify(CHART_STARS.filter(s=>s[3]<=6.5&&s[0])))"], cwd=ROOT))}

clock_js = """
import fs from 'node:fs';
import {precisionClock} from './js/precisionephem.js';
import {readPrecisionPack} from './js/precisionpack.js';
const times=JSON.parse(fs.readFileSync(0,'utf8'));
console.log(JSON.stringify(times.map(t=>{let y=new Date(t*1000).getUTCFullYear(),b=fs.readFileSync(`data/precision/${y}.bin`),p=readPrecisionPack(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));let c=precisionClock(p,t);return {tt:c.ttJD,ut1:c.ut1JD};})));
"""


def clock(t):
    c = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', clock_js], input=json.dumps([t]).encode(), cwd=ROOT))[0]
    delta = (c['tt']-c['ut1'])*86400
    ts.delta_t_function = lambda jd: np.zeros_like(jd)+delta
    return ts.tt_jd(c['tt'])


def unix(jd_tt):
    return round(float((ts.tt_jd(jd_tt).utc_datetime().timestamp())))


def of_date(t, v):
    v = t.M @ (v/np.linalg.norm(v))
    return v


def shift(t, a, b):
    """b - a of two directions of date, mas: RA x cos Dec and Dec."""
    ra, dec = np.arctan2(a[1], a[0]), np.arcsin(a[2])
    east, north = np.array([-np.sin(ra), np.cos(ra), 0]), np.array([-np.sin(dec)*np.cos(ra), -np.sin(dec)*np.sin(ra), np.cos(dec)])
    d = b-a
    return [float(d @ east*206264806.247), float(d @ north*206264806.247)]


def erfa_shift(t, observer, astrometric, source=None, local=None):
    """ERFA deflection by the four planets (and the Earth) only."""
    tdb = t.tdb
    ob = observer.at(t).position.au if hasattr(observer, 'at') else observer
    sc = astrometric/np.linalg.norm(astrometric)
    sn = sc.copy()
    lt = np.linalg.norm(astrometric)*AU/299792.458/86400
    for code, name, radius in BODIES+([(399, 'earth', 6378.137)] if local is not None else []):
        body = earth if code == 399 else eph[code]
        pv = body.at(ts.tdb_jd(tdb))
        p, v = pv.position.au, pv.velocity.au_per_d
        bm = (398600.435507 if code == 399 else GM[name]['gm'])/GM_SUN
        rel = ob-p
        dt = min(float(sn @ rel)*erfa.AULT/erfa.DAYSEC, 0.0)
        if source is not None:
            dt = max(dt, -lt)
        ev = rel-dt*v
        em = np.linalg.norm(ev)
        e = ev/em
        dl = (radius/AU/em)**2/2
        if source is None:
            sn = erfa.ld(bm, sn, sn, e, em, dl)
        else:
            q = source-(ob-ev)
            sn = erfa.ld(bm, sn, q/np.linalg.norm(q), e, em, dl)
    return shift(t, of_date(t, sc), of_date(t, sn))


def skyfield_shift(t, observer, target, local):
    a = observer.at(t).observe(target)
    full = a.apparent(deflectors=(599, 699, 799, 899, 10))
    if local:
        a.center_barycentric._observer_gcrs_au = None
    sun = a.apparent(deflectors=(10,))
    return shift(t, of_date(t, sun.position.au), of_date(t, full.position.au))


cases = []


def star_case(label, t, star_row, place=None, planet=None, ratio=None, extra=None):
    ra, dec, pmra, pmdec, plx, rv = star_row
    t0 = clock(t)
    star = Star(ra_hours=ra/15, dec_degrees=dec, ra_mas_per_year=pmra, dec_mas_per_year=pmdec, parallax_mas=plx, radial_km_per_s=rv)
    observer = earth if place is None else earth+wgs84.latlon(place[0], place[1], elevation_m=place[2])
    sky = skyfield_shift(t0, observer, star, place is not None)
    astrometric = observer.at(t0).observe(star).position.au
    ref = erfa_shift(t0, observer, astrometric, local=place)
    cases.append(dict(kind='star', label=label, t=t, place=place, star=dict(ra=ra, dec=dec, pmra=pmra, pmdec=pmdec, plx=plx, rv=rv), planet=planet, ratio=ratio, skyfield=sky, erfa=ref, **(extra or {})))
    print(label, ratio, sky, ref, flush=True)


def separation_ratio(jd, code, target, radius):
    t = ts.tt_jd(jd)
    p = earth.at(t).observe(eph[code])
    q = earth.at(t).observe(target)
    return p.separation_from(q).radians/(radius/AU/p.distance().au)


# Real close approaches, found by a daily scan with Skyfield (geocentric),
# each refined to the minute: the times at the given limb distances on the
# way in, the 1.2 radii case seen from a place.
PLACES = [[45.4642, 9.19, 120], [-33.8688, 151.2093, 50], [40.7128, -74.006, 10], [19.8207, -155.4681, 4205], [-29.2563, -70.7380, 2400], [35.6762, 139.6503, 40], [28.6139, 77.209, 216], [-26.2041, 28.0473, 1753]]
APPROACHES = [
    ('jupiter', 29225, 2417426.5), ('jupiter', 80975, 2419661.5), ('jupiter', 107232, 2424624.5), ('saturn', 75730, 2424517.0),
    ('jupiter', 13327, 2434336.5), ('saturn', 103226, 2437774.5), ('jupiter', 78820, 2441085.5), ('jupiter', 80975, 2449985.5),
    ('jupiter', 92845, 2450149.0), ('jupiter', 92761, 2454510.5), ('jupiter', 107302, 2455047.5), ('jupiter', 107232, 2459307.0),
    ('saturn', 80343, 2468264.5), ('jupiter', 34182, 2469639.5),
]
for planet, hip, jd0 in APPROACHES:
    code, radius = (5, 71492) if planet == 'jupiter' else (6, 60268)
    s = STARS[hip]
    row = [s[1], s[2], s[6], s[7], s[8], s[12] or 0]
    star = Star(ra_hours=row[0]/15, dec_degrees=row[1], ra_mas_per_year=row[2], dec_mas_per_year=row[3], parallax_mas=row[4], radial_km_per_s=row[5])
    jd = np.arange(jd0-1.5, jd0+1.5, 1/1440)
    t = ts.tt_jd(jd)
    p = earth.at(t).observe(eph[code])
    ratio = p.separation_from(earth.at(t).observe(star)).radians/(radius/AU/p.distance().au)
    j = int(np.argmin(ratio))
    name = s[9] or s[10].split('|')[0]
    for target in [1.02, 1.2, 2, 5, 20]:
        k = np.where(ratio[:j] > target)[0]
        if ratio[j] < target and len(k):
            # Jupiter's parallax (up to 2.4") can hide a grazing star locally.
            # Seen from the first place where it is above 15°: Skyfield omits
            # the Earth's term well below the horizon, ERFA limits it.
            place = None
            if target == 1.2:
                when = clock(unix(jd[k[-1]]))
                place = next(p for p in PLACES if (earth+wgs84.latlon(p[0], p[1], elevation_m=p[2])).at(when).observe(star).apparent().altaz()[0].degrees > 15)
            star_case(f'{planet} HIP {hip} {name}', unix(jd[k[-1]]), row, place, planet, target, dict(hip=hip, minimumRatio=float(ratio[j])))

# Stars at 1.02 equatorial radii from Saturn, Uranus and Neptune
for code, planet, radius, stamp in [(6, 'saturn', 60268, '2003-01-01T00:00:00'), (7, 'uranus', 25559, '2026-06-01T00:00:00'), (8, 'neptune', 24764, '2040-09-01T00:00:00'), (5, 'jupiter', 71492, '2060-03-01T00:00:00')]:
    t = unix(ts.utc(*map(int, stamp[:10].split('-'))).tt)
    t0 = clock(t)
    p = earth.at(t0).observe(eph[code])
    ra, dec, distance = p.radec()
    offset = 1.02*radius/distance.km/np.pi*180
    star_case(f'{planet} limb', t, [ra._degrees, dec.degrees+offset, 0, 0, 0, 0], None, planet, 1.02)

# The Earth for a local observer, Jupiter well away
for alt_place, stamp in [([45.4642, 9.19, 120], '2024-04-08T18:42:00'), ([-33.8688, 151.2093, 50], '2024-04-08T18:42:00')]:
    t = unix(ts.utc(2024, 4, 8, 18, 42).tt)
    t0 = clock(t)
    observer = earth+wgs84.latlon(alt_place[0], alt_place[1], elevation_m=alt_place[2])
    for alt in [3, 30, 80]:
        ra, dec, _ = observer.at(t0).from_altaz(alt_degrees=alt, az_degrees=120).radec()
        star_case(f'Earth altitude {alt}', t, [ra._degrees, dec.degrees, 0, 0, 0, 0], alt_place, 'earth', None, dict(altitude=alt))

# Moons near their planet's limb (projected 1.05-1.3 equatorial radii),
# in the window of the native test kernels (tests/fixtures/*-native.bsp).
NAMES = {501: 'Io', 502: 'Europa', 503: 'Ganymede', 504: 'Callisto', 606: 'Titan', 608: 'Iapetus'}
for code, radius, ids in [(5, 71492, [501, 502, 503, 504]), (6, 60268, [606, 608])]:
    for target_id in ids:
        # The satellite kernels' barycentres are DE440's.
        moon = moons[code][target_id]
        jd = np.arange(2460406.75, 2460411.25, 1/288)
        t = ts.tt_jd(jd)
        p = earth.at(t).observe(eph[code])
        m = earth.at(t).observe(moon)
        ratio = p.separation_from(m).radians/(radius/AU/p.distance().au)
        behind = m.distance().au > p.distance().au
        for kind, mask in [('behind', behind), ('in front', ~behind)]:
            k = np.where(mask & (ratio > 1.05) & (ratio < 1.3))[0]
            if not len(k):
                continue
            i = k[np.argmin(ratio[k])]
            tt = unix(jd[i])
            t0 = clock(tt)
            for place in [None, [45.4642, 9.19, 120]]:
                observer = earth if place is None else earth+wgs84.latlon(place[0], place[1], elevation_m=place[2])
                sky = skyfield_shift(t0, observer, moon, place is not None)
                a = observer.at(t0).observe(moon)
                source = moon.at(ts.tdb_jd(t0.tdb-a.light_time)).position.au
                ref = erfa_shift(t0, observer, a.position.au, source=source, local=place)
                star = erfa_shift(t0, observer, a.position.au, local=place)
                cases.append(dict(kind='moon', label=f'{NAMES[target_id]} {kind} the limb', body=NAMES[target_id].lower(), t=tt, place=place, planet='jupiter' if code == 5 else 'saturn', ratio=float(ratio[i]), skyfield=sky, erfa=ref, erfaInfinite=star))
                print(NAMES[target_id], kind, float(ratio[i]), sky, ref, star, flush=True)

out = dict(source='Skyfield 1.55 apparent() and ERFA ld/ldn: tools/planetary-deflection-reference.py', units='mas, RA x cos Dec and Dec of date', cases=cases)
(ROOT/'tests/fixtures/planetary-deflection.json').write_text(json.dumps(out, separators=(',', ':'))+'\n')
