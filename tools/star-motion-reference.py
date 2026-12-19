"""Long-term space motion of chart stars from ERFA, for tests/star-motion.mjs.

python tools/star-motion-reference.py (development dependency: pyerfa).
For the chart stars with a parallax and a radial velocity (not the modelled
binaries) that move most, or are brightest, ERFA's pmsafe propagates the
catalog position (ICRS, J2000) to the years -13000 and 16999 with the full
space motion, including the radial velocity and its light-time effect.
"""
import json
import pathlib
import subprocess

import erfa
import numpy as np

root = pathlib.Path(__file__).resolve().parents[1]
script = ("import {CHART_STARS} from './js/stardata.js';"
          "console.log(JSON.stringify(CHART_STARS.filter(r=>Number.isFinite(r[12])&&r[8]>0&&!r[13])"
          ".map(r=>({name:r[9]||r[10].split('|')[0],ra:r[1],dec:r[2],mag:r[3],pmra:r[6],pmdec:r[7],plx:r[8],rv:r[12]}))))")
stars = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', script], cwd=root))
fast = sorted(stars, key=lambda s: -np.hypot(s['pmra'], s['pmdec']))[:12]
bright = sorted(stars, key=lambda s: s['mag'])[:12]
chosen = list({s['name']: s for s in fast + bright}.values())
rows = []
for s in chosen:
    for years in (-15000, 14999):
        ra, dec, *_ = erfa.pmsafe(np.radians(s['ra']), np.radians(s['dec']), np.radians(s['pmra'] / 3.6e6) / np.cos(np.radians(s['dec'])),
                                  np.radians(s['pmdec'] / 3.6e6), s['plx'] / 1000, s['rv'], 2451545, 0, 2451545 + years * 365.25, 0)
        rows.append(dict(**s, years=years, ra2=float(np.degrees(ra)), dec2=float(np.degrees(dec))))
out = dict(source=f'ERFA {erfa.__version__} pmsafe, catalog epoch J2000.0 (TDB), by tools/star-motion-reference.py', rows=rows)
(root / 'tests/fixtures/star-motion-erfa.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')
print(len(rows), 'star positions written')
