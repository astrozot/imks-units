"""Fetch long-range JPL Horizons (DE441) positions for tests/longterm-positions.mjs.

python tools/horizons-longterm-reference.py (no dependencies; network access).
Geocentric astrometric RA/Dec in the ICRF for the Sun, Moon and planets at six
dates in each of 28 years from -9500 to 9500 (TT, 0.3 day past the J2000
offsets). Horizons serves DE441 observer tables from -9999 to 9999;
tests/fixtures/de441-longterm.json (tools/de441-samples.py) covers the rest, so these test the
compact series, the long-term frame and their truncation, not ΔT or the clock.
"""
import json
import pathlib
import sys
import urllib.parse
import urllib.request

root = pathlib.Path(__file__).resolve().parents[1]
years = [-9500, -8000, -7000, -6000, -5000, -4000, -3000, -2500, -2000, -1500, -1000, -500, 0, 500, 1000, 1500, 1800, 2000, 2200, 2500, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 9500]
offsets = [0, 47, 113, 181, 250, 318]
jds = [2451545 + (y - 2000) * 365.25 + d + 0.3 for y in years for d in offsets]
bodies = {'sun': '10', 'moon': '301', 'mercury': '199', 'venus': '299', 'mars': '4', 'jupiter': '5', 'saturn': '6', 'uranus': '7', 'neptune': '8'}
out = dict(source='JPL Horizons API (DE441), geocentric astrometric RA/Dec, ICRF, TT',
           columns='[TT Julian date, RA deg, Dec deg, delta-dot km/s]', positions={})
for name, command in bodies.items():
    rows = []
    for i in range(0, len(jds), 60):
        chunk = jds[i:i + 60]
        query = {'format': 'text', 'COMMAND': f"'{command}'", 'CENTER': "'500@399'", 'MAKE_EPHEM': 'YES', 'EPHEM_TYPE': 'OBSERVER',
                 'QUANTITIES': "'1,20'", 'TLIST': ' '.join(f"'{j:.6f}'" for j in chunk), 'TLIST_TYPE': 'JD', 'TIME_TYPE': 'TT',
                 'ANG_FORMAT': 'DEG', 'EXTRA_PREC': 'YES', 'CSV_FORMAT': 'YES', 'REF_SYSTEM': 'ICRF', 'CAL_FORMAT': 'JD', 'OBJ_DATA': 'NO'}
        text = urllib.request.urlopen('https://ssd.jpl.nasa.gov/api/horizons.api?' + urllib.parse.urlencode(query), timeout=120).read().decode()
        for line in text.split('$$SOE')[1].split('$$EOE')[0].strip().splitlines():
            f = [x.strip() for x in line.split(',')]
            rows.append([float(f[0]), float(f[3]), float(f[4]), float(f[5])])
    out['positions'][name] = rows
    print(name, len(rows), file=sys.stderr)
(root / 'tests/fixtures/horizons-longterm.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')
