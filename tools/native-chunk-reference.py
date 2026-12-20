"""Independent jplephem native-state references from staged exact chunks.

python tools/native-chunk-reference.py staged-directory manifest-path output-json
python tools/native-chunk-reference.py --positions de441.bsp fixture-json
(the second form recomputes only the apparent positions of an existing
fixture, from a complete DE441 kernel, keeping its native states)
Sparse files made here are development fixtures, NEVER production uploads.
Only the advertised original records are reconstructed; holes are unreadable
for scientific purposes. The code evaluates each selected state with
jplephem, independently of the browser SPK parser or Chebyshev evaluator.
"""
import json
import pathlib
import sys
import tempfile
import subprocess

import jplephem
import skyfield
import erfa
import numpy as np
from jplephem.spk import SPK
from skyfield.timelib import julian_date
from skyfield.api import load, load_file, wgs84

from longterm_frames import long_term_npb, long_term_s

ROOT = pathlib.Path(__file__).resolve().parents[1]


def apparent_positions(eph, dates):
    """Skyfield apparent RA/Dec and astrometric distance of the Sun, Moon,
    Mercury and Venus, with the app's clock and its frames: IAU 2006/2000A
    within 500 years of J2000, the long-term precession with IAU 2000A
    nutation and an integrated CIO locator at least 1000 years away (the app
    blends the two between, which is not checked here). Beyond 4000 years the
    app holds the higher terms of the nutation arguments while ERFA extends
    its polynomials; neither is known there, so the app's nutation angles
    are shared too, like its clock."""
    out = []
    for year, month, day in dates:
        t = (float(julian_date(year, month, day)) - 2440587.5) * 86400
        # Share only the declared ancient/future clock assumption;
        # all state, observer and apparent-position work is Skyfield.
        script = ("import {precisionClock} from './js/precisionephem.js';import {precisionFrame} from './js/precisionframes.js';"
                  "const c=precisionClock({orientation:()=>null},Number(process.argv[1])),f=precisionFrame(c.ttJD,true);"
                  "console.log(JSON.stringify({...c,dpsi:f.dpsi,deps:f.deps}));")
        c = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', script, '--', str(t)], cwd=ROOT))
        years = abs(c['ttJD'] - 2451545) / 365.25
        if 500 < years < 1000:
            continue
        ts = load.timescale(builtin=True)
        delta = (c['ttJD']-c['ut1JD'])*86400
        ts.delta_t_function = lambda jd: jd*0+delta
        clock = ts.tt_jd(c['ttJD'])
        # Skyfield uses a different precession parameterisation; standardise
        # the comparison with ERFA, independently of the app's series.
        if years <= 500:
            clock.M = erfa.pnm06a(2451545., c['ttJD']-2451545.)
            clock.gast = float(erfa.gst06a(2451545., c['ut1JD']-2451545., 2451545., c['ttJD']-2451545.))*12/np.pi
        else:
            clock.M = long_term_npb(c['ttJD'], (c['dpsi'], c['deps']) if years > 4000 else None)
            era = erfa.era00(2451545., c['ut1JD']-2451545.)
            clock.gast = float(erfa.anp(era - erfa.eors(clock.M, long_term_s(c['ttJD']))))*12/np.pi
        clock.MT = clock.M.T
        for place in [None, [45.4642, 9.19, 120]]:
            observer = eph['earth'] if place is None else eph['earth']+wgs84.latlon(*place[:2], elevation_m=place[2])
            for body in ['sun', 'moon', 'mercury', 'venus']:
                astrometric = observer.at(clock).observe(eph[body])
                apparent = astrometric.apparent()
                ra, dec, distance = apparent.radec(epoch='date')
                out.append(dict(t=t, body=body, place=place, ra=float(ra.degrees), dec=float(dec.degrees), dist=float(astrometric.distance().km)))
    return out


EVALUATOR = 'Skyfield ' + skyfield.__version__ + ' with ERFA ' + erfa.__version__ + ' pnm06a/gst06a within 500 years of J2000, ltpb/nut06a with an integrated CIO locator from 1000 years (the app\'s nutation angles beyond 4000 years)'
DE441_DATES = {'de441-part1': [(-13000, 1, 15), (-8000, 6, 1), (-4000, 6, 1), (-1000, 1, 2), (-653, 6, 1), (1, 6, 1), (1500, 6, 1)],
               'de441-part2': [(2800, 6, 1), (3000, 12, 30), (6000, 6, 1), (12000, 6, 1), (16999, 12, 15)]}

if sys.argv[1] == '--positions':
    kernel, fixture = map(pathlib.Path, sys.argv[2:4])
    result = json.loads(fixture.read_text())
    eph = load_file(str(kernel))
    result['positions'] = apparent_positions(eph, [d for name in DE441_DATES if name in result['source']['kernels'] for d in DE441_DATES[name]])
    eph.close()
    result['source']['apparentEvaluator'] = EVALUATOR
    fixture.write_text(json.dumps(result, separators=(',', ':')) + '\n')
    print(f'Wrote {len(result["positions"])} apparent positions to {fixture}')
    sys.exit()

directory, catalogue, output = map(pathlib.Path, sys.argv[1:])
manifest = json.loads(catalogue.read_text())
systems = {
    'mar099': (4, [499, 401, 402]),
    'jup365': (5, [599, 501, 502, 503, 504]),
    'sat441': (6, [699, 601, 602, 603, 604, 605, 606, 607, 608]),
    'ura184': (7, [799, 705, 701, 702, 703, 704]),
    'nep097': (8, [899, 801]),
}
states, positions = [], []
with tempfile.TemporaryDirectory(prefix='astrolabium-native-reference-') as temporary:
    for name, descriptor in manifest['kernels'].items():
        file = pathlib.Path(temporary) / (name + '.bsp')
        size = descriptor.get('chunkBytes', manifest['chunkBytes'])
        with file.open('wb') as handle:
            handle.truncate(descriptor['bytes'])
            for chunk in (directory / descriptor['path']).glob('[0-9]*.bin'):
                handle.seek(int(chunk.stem) * size)
                handle.write(chunk.read_bytes())
        if name in systems:
            center, targets = systems[name]
            pairs = [(center, target) for target in targets]
            dates = [(1900, 6, 1), (2024, 4, 8), (2099, 6, 1)]
            if name == 'mar099':
                # Native solution epochs meet here; check both sides and
                # the inclusive SPICE-precedence boundary itself.
                dates += [(1989, 2, 17.875), (1989, 2, 18), (1989, 2, 18.125)]
        else:
            pairs = [(0, t) for t in [1, 2, 3, 4, 5, 6, 7, 8, 10]] + [(3, 301), (3, 399)]
            dates = DE441_DATES.get(name, [(2024, 4, 8)])
        with SPK.open(file) as kernel:
            for year, month, day in dates:
                jd = float(julian_date(year, month, day))
                for center, target in pairs:
                    segment = next(s for s in reversed(kernel.segments) if s.center == center and s.target == target and s.start_jd <= jd <= s.end_jd)
                    position, velocity = segment.compute_and_differentiate(jd)
                    states.append([name, center, target, jd, *position.tolist(), *velocity.tolist()])
        if name.startswith('de441'):
            eph = load_file(str(file))
            positions += apparent_positions(eph, dates)
            eph.close()
result = {'source': {'evaluator': 'jplephem ' + jplephem.__version__,
                     'apparentEvaluator': EVALUATOR,
                     'apparentMeaning': 'App DeltaT clock assumption; independently computed apparent RA/Dec and astrometric distance; WGS84 observer without refraction',
                     'meaning': 'Native ICRF km and km/day; not an event-accuracy claim',
                     'catalogueCreated': manifest.get('created'),
                     'kernels': {name: {'source': d.get('source'), 'publishedMd5': d.get('publishedMd5'), 'indexSha256': d['indexSha256']} for name, d in manifest['kernels'].items()}},
          'states': states, 'positions': positions}
output.write_text(json.dumps(result, separators=(',', ':')) + '\n')
print(f'Wrote {len(states)} independent native states to {output}')
