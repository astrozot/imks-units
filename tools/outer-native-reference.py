"""Independent Skyfield apparent positions of Mars to Neptune and their moons.

python tools/outer-native-reference.py kernel-directory
The directory holds NAIF's de440.bsp, mar099.bsp, jup365.bsp, sat441.bsp,
ura184_part-3.bsp and nep097.bsp (about 3.5 GB; development only:
pip install skyfield jplephem pyerfa). Writes tests/fixtures/outer-native/,
small excerpts of the original records around each date for the app's native
path, and tests/fixtures/outer-native-positions.json. The excerpts are
development fixtures, never production uploads: each segment keeps the
original Chebyshev records, but claims only the dates written here.

The reference shares the app's clock (its ΔT, UT1 = UTC, no polar motion,
as for dates without Earth-orientation data) and, through ERFA, the IAU
2006/2000A frame of date. States, light time, deflection, aberration and the
observer are Skyfield's, read from the complete kernels.
"""
import json
import pathlib
import subprocess
import sys

import erfa
import jplephem
import numpy as np
import skyfield
from jplephem.daf import DAF
from jplephem.spk import SPK
from skyfield.api import load, load_file, wgs84
from skyfield.earthlib import compute_limb_angle
from skyfield.relativity import _compute_deflection, rmasses

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / 'tests/fixtures/outer-native'
DAY = 86400.
# system: (kernel id, file, centre, {NAIF id: the planet, then its moons in js/moons.js})
SYSTEMS = {
    'mars': ('mar099', 'mar099.bsp', 4, {499: 'mars', 401: 'Phobos', 402: 'Deimos'}),
    'jupiter': ('jup365', 'jup365.bsp', 5, {599: 'jupiter', 501: 'Io', 502: 'Europa', 503: 'Ganymede', 504: 'Callisto'}),
    'saturn': ('sat441', 'sat441.bsp', 6, {699: 'saturn', 601: 'Mimas', 602: 'Enceladus', 603: 'Tethys', 604: 'Dione', 605: 'Rhea', 606: 'Titan', 607: 'Hyperion', 608: 'Iapetus'}),
    'uranus': ('ura184', 'ura184_part-3.bsp', 7, {799: 'uranus', 705: 'Miranda', 701: 'Ariel', 702: 'Umbriel', 703: 'Titania', 704: 'Oberon'}),
    'neptune': ('nep097', 'nep097.bsp', 8, {899: 'neptune', 801: 'Triton'}),
}
# UTC instants across the satellite kernels: MAR099 1600-2600, JUP365
# 1600-2200, SAT441 from 30 December 1749 to 2250, URA184 (part 3) and
# NEP097 1600-2399. All are within 500 years of J2000, where the app uses
# IAU 2006/2000 frames without the long-term blend. 1989-02-18 crosses the
# MAR099 solution boundary. Saturn was 6' from Jupiter on 2020-12-21, where
# Jupiter deflects the light of Saturn and its moons by 0.3-0.4 mas.
DATES = ['1610-01-10T18:00:00', '1690-12-23T21:00:00', '1781-03-13T22:00:00', '1846-09-23T22:00:00',
         '1900-06-01T00:00:00', '1989-02-18T03:00:00', '2020-12-21T18:00:00', '2024-04-08T18:42:00', '2100-12-31T23:59:00',
         '2190-06-15T06:00:00', '2245-07-01T12:00:00', '2390-03-01T00:00:00', '2490-06-01T00:00:00']
PLACES = [None, [45.4642, 9.19, 120], [-33.8688, 151.2093, 50]]
WINDOW = 1.5  # days either side of each date's TDB; the app's playback reads -1.1 to +0.5

clock_js = ("import {precisionClock} from './js/precisionephem.js';"
            "console.log(JSON.stringify(JSON.parse(process.argv[1]).map(t=>{const c=precisionClock({orientation:()=>null},t);return {tt:c.ttJD,ut1:c.ut1JD};})));")


def seconds(stamp):
    return (np.datetime64(stamp) - np.datetime64('1970-01-01T00:00:00')) / np.timedelta64(1, 's')


def write_excerpt(source, output, windows, pairs, note):
    """Copy the original records of each pair over each window into a new
    SPK file. Coverage is clipped to the source segment too, so a solution
    boundary (MAR099 in 1989) keeps SPICE's later-segment precedence."""
    old = source.daf
    text = (note + '\n').encode('ascii').replace(b'\n', b'\0') + b'\004'
    comment = b''.join(text[i:i+1000].ljust(1024, b' ') for i in range(0, len(text), 1000))
    with output.open('w+b') as f:
        f.write(old.read_record(1))
        f.write(comment)
        f.write(b'\0' * 1024)
        f.write(b' ' * 1024)
        f.seek(0)
        d = DAF(f)
        d.fward = d.bward = 2 + len(comment) // 1024
        d.free = (d.fward + 1) * 128 + 1
        d.write_file_record()
        for lo, hi in windows:
            for name, values in old.summaries():
                start_s, end_s, target, center = values[:4]
                start, end = int(values[-2]), int(values[-1])
                a, b = max(lo, start_s), min(hi, end_s)
                if (int(center), int(target)) not in pairs or a >= b:
                    continue
                init, step, size, count = old.read_array(end - 3, end)
                size = int(size)
                i = int(max(0, (a - init) // step))
                j = int(min(count, (b - init) // step + 1))
                data = np.concatenate([old.read_array(start + size * i, start + size * j - 1), [init + i * step, step, size, j - i]])
                d.add_array(name, (a, b) + tuple(values[2:]), data)


def main():
    kernels = pathlib.Path(sys.argv[1])
    times = [seconds(s) for s in DATES]
    clocks = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', clock_js, json.dumps(times)], cwd=ROOT))
    ts = load.timescale(builtin=True)
    de = load_file(str(kernels / 'de440.bsp'))
    tdb = [ts.tt_jd(c['tt']).tdb for c in clocks]

    def windows(span):
        return [((jd - 2451545 - WINDOW) * DAY, (jd - 2451545 + WINDOW) * DAY) for jd in tdb if span(jd)]

    OUT.mkdir(exist_ok=True)
    notes = 'Excerpt for tests/precision-outer.mjs by tools/outer-native-reference.py (jplephem {}): original records near {}. Development fixture, not for production use.'
    full = SPK.open(str(kernels / 'de440.bsp'))
    write_excerpt(full, OUT / 'de440.bsp', windows(lambda jd: True), {(0, 3), (0, 10), (3, 399), (0, 4), (0, 5), (0, 6), (0, 7), (0, 8)},
                  notes.format(jplephem.__version__, ', '.join(DATES)))
    checks = [(full, SPK.open(str(OUT / 'de440.bsp')), [(0, 3), (0, 10), (3, 399), (0, 4), (0, 5), (0, 6), (0, 7), (0, 8)], tdb)]
    satellites, spans = {}, {}
    for system, (kid, file, center, bodies) in SYSTEMS.items():
        spk = SPK.open(str(kernels / file))
        segments = [s for s in spk.segments if s.center == center]
        first, last = min(s.start_jd for s in segments), max(s.end_jd for s in segments)
        spans[system] = (first, last)
        inside = lambda jd: first + WINDOW <= jd <= last - WINDOW
        pairs = {(center, t) for t in bodies}
        write_excerpt(spk, OUT / (kid + '.bsp'), windows(inside), pairs,
                      notes.format(jplephem.__version__, ', '.join(d for d, jd in zip(DATES, tdb) if inside(jd))))
        checks.append((spk, SPK.open(str(OUT / (kid + '.bsp'))), sorted(pairs), [jd for jd in tdb if inside(jd)]))
        satellites[system] = load_file(str(kernels / file))
    # The excerpts must reproduce the complete kernels exactly over the dates.
    for source, excerpt, pairs, dates in checks:
        for jd in dates:
            for offset in np.linspace(-1.25, 1.25, 11):
                day, fraction = divmod(jd + offset, 1)
                for pair in pairs:
                    pick = lambda k: next(s for s in reversed(k.segments) if (s.center, s.target) == pair and s.start_jd <= jd + offset <= s.end_jd)
                    a, b = pick(source).compute(day, fraction), pick(excerpt).compute(day, fraction)
                    assert np.abs(a - b).max() < 1e-9, (pair, jd, a - b)
        excerpt.close()

    positions = []
    for stamp, t, c, jd in zip(DATES, times, clocks, tdb):
        delta = (c['tt'] - c['ut1']) * DAY
        ts.delta_t_function = lambda x, delta=delta: x * 0 + delta
        clock = ts.tt_jd(c['tt'])
        # Standardise the frame with ERFA, independently of the app's series.
        clock.M = erfa.pnm06a(2451545., c['tt'] - 2451545.)
        clock.MT = clock.M.T
        clock.gast = float(erfa.gst06a(2451545., c['ut1'] - 2451545., 2451545., c['tt'] - 2451545.)) * 12 / np.pi
        for system, (kid, file, center, bodies) in SYSTEMS.items():
            first, last = spans[system]
            if not first + WINDOW <= jd <= last - WINDOW:
                continue
            for target, body in bodies.items():
                # SPICE precedence: the last segment covering the epoch.
                segment = next(s for s in reversed(satellites[system].segments) if s.center == center and s.target == target and s.spk_segment.start_jd <= jd <= s.spk_segment.end_jd)
                source = de[center] + segment
                for place in PLACES:
                    observer = de['earth'] if place is None else de['earth'] + wgs84.latlon(*place[:2], elevation_m=place[2])
                    astrometric = observer.at(clock).observe(source)
                    apparent = astrometric.apparent()
                    ra, dec, _ = apparent.radec(epoch='date')
                    # The share of Jupiter's and Saturn's deflection, which
                    # Skyfield adds to the Sun's (and the Earth's, locally).
                    solar = astrometric.apparent(deflectors=(10,)).xyz.au
                    full_xyz = apparent.xyz.au
                    planetary = np.arctan2(np.linalg.norm(np.cross(full_xyz, solar)), np.dot(full_xyz, solar)) * 206264.80624709636
                    row = dict(t=t, body=body, place=place, ra=round(float(ra.degrees), 10), dec=round(float(dec.degrees), 10),
                               dist=round(float(astrometric.distance().km), 6), planetaryDeflectionArcsec=round(float(planetary), 7))
                    gcrs = astrometric.center_barycentric._observer_gcrs_au
                    if gcrs is not None:
                        # Skyfield (as NOVAS) adds the Earth's deflection only
                        # above about -18° altitude (nadir angle 0.8).
                        target = astrometric.xyz.au
                        earth = np.linalg.norm(_compute_deflection(target.copy(), gcrs, rmasses[399])) / np.linalg.norm(target) * 206264.80624709636
                        row.update(earthDeflectionArcsec=round(float(earth), 7), earthDeflectionApplied=bool(compute_limb_angle(target, gcrs)[1] >= .8))
                    positions.append(row)
        print(stamp, len(positions), flush=True)
    result = dict(source=dict(
        evaluator='Skyfield ' + skyfield.__version__ + ' with ERFA ' + erfa.__version__ + ' pnm06a/gst06a; excerpts by jplephem ' + jplephem.__version__,
        kernels='JPL DE440 with MAR099, JUP365, SAT441, URA184 (part 3) and NEP097; planet centres from the satellite kernels',
        meaning='App ΔT clock (UT1 = UTC, no polar motion); apparent RA/Dec of date with Skyfield light time, deflection (Sun, Jupiter, Saturn; the Earth above -18° altitude) and aberration; astrometric distance; WGS84 observer without refraction',
        spansJD={k: list(v) for k, v in spans.items()}), positions=positions)
    (ROOT / 'tests/fixtures/outer-native-positions.json').write_text(json.dumps(result, separators=(',', ':')) + '\n')
    print(f'{len(positions)} positions; excerpts {sum(p.stat().st_size for p in OUT.glob("*.bsp"))} bytes')


main()
