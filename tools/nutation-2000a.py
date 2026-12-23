"""Writes js/precision-nutation.js, the IAU 2000A nutation series.

python3 tools/nutation-2000a.py path/to/nut00a.c [--reference]

nut00a.c is ERFA's (https://github.com/liberfa/erfa, src/nut00a.c; the
module was written from release v2.0.1): its tables of 678 luni-solar
terms (multipliers of l, l', F, D, Ω; longitude sin, t sin and cos,
obliquity cos, t cos and sin coefficients) and 687 planetary terms
(multipliers of l, F, D, Ω, the longitudes of Mercury to Neptune and the
general precession; longitude sin and cos, obliquity sin and cos), all in
0.1 µas, are copied as they are, in ERFA's order. Only the standard
library is needed, except for --reference, which also writes
tests/fixtures/nutation-erfa.json from pyerfa for tests/nutation.mjs.
"""
import pathlib
import re
import sys

root = pathlib.Path(__file__).resolve().parents[1]
source = pathlib.Path(sys.argv[1]).read_text()


def table(name, width):
    start = source.index(f'}} {name}[] = {{')
    body = source[start:source.index('};', start)]
    body = re.sub(r'/\*.*?\*/', '', body, flags=re.S)
    rows = re.findall(r'\{([^{}]*)\}', body)
    out = []
    for row in rows:
        values = [float(x) for x in row.split(',') if x.strip()]
        assert len(values) == width and all(v == int(v) for v in values), row
        out.extend(int(v) for v in values)
    return len(rows), out


nls, lunisolar = table('xls', 11)
npl, planetary = table('xpl', 17)
assert (nls, npl) == (678, 687), (nls, npl)
text = f"""// IAU 2000A nutation series (MHB2000), adapted from ERFA nut00a.c.
// Copyright (C) 2013–2023 NumFOCUS Foundation. BSD-3-Clause.
// See data/precision/ERFA-LICENSE.txt for the complete license.
// Written by tools/nutation-2000a.py; units of 0.1 µas.
// Luni-solar: l, l′, F, D, Ω multipliers; longitude sin, t·sin, cos;
// obliquity cos, t·cos, sin ({nls} terms).
export const NUTATION_LUNISOLAR = [{','.join(map(str, lunisolar))}];
// Planetary: l, F, D, Ω, Mercury … Neptune, general precession
// multipliers; longitude sin, cos; obliquity sin, cos ({npl} terms).
export const NUTATION_PLANETARY = [{','.join(map(str, planetary))}];
"""
(root / 'js/precision-nutation.js').write_text(text)
print(f'{nls} luni-solar and {npl} planetary terms, {len(text)} bytes')

if '--reference' in sys.argv:
    # The references: ERFA nut00a and nut06a (pyerfa, numpy), TT Julian
    # dates every 61.3 days from 1990 to 2060 and every 211.7 years from
    # −13000 to 17000, in µas; and from 1990 to 2060 ERFA gst06a, the
    # Greenwich apparent sidereal time, taking UT1 equal to TT
    import erfa
    import json
    import numpy as np
    near = 2447892.5 + np.arange(0, 70 * 365.25, 61.3)
    far = 2451545 + (np.arange(-13000, 17000, 211.7) - 2000) * 365.25
    rows, MUAS = [], 180 / np.pi * 3600e6
    for i, jd in enumerate(np.concatenate([near, far])):
        a = erfa.nut00a(2451545., jd - 2451545.)
        b = erfa.nut06a(2451545., jd - 2451545.)
        gst = erfa.gst06a(2451545., jd - 2451545., 2451545., jd - 2451545.) if i < len(near) else None
        rows.append([round(float(jd), 6), *(round(float(x) * MUAS, 4) for x in (*a, *b)), None if gst is None else round(float(gst) * MUAS, 4)])
    out = dict(source=f'pyerfa {erfa.__version__} (ERFA {erfa.version.erfa_version}) nut00a, nut06a, gst06a by tools/nutation-2000a.py',
               columns=['ttJD', 'dpsi00a', 'deps00a', 'dpsi06a', 'deps06a', 'gst06a'], rows=rows)
    (root / 'tests/fixtures/nutation-erfa.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')
    print(f'{len(rows)} reference dates')
