"""Audit of the built-in stars' radial velocities (js/stardata.js) against
independent sources: the Gaia radial-velocity standards of
Soubiran et al. 2018 (J/A+A/616/A7, ground-based, 0.1 km/s) and the systemic
velocities of the orbits in SB9 (B/sb9), which correct those over 5 km/s
off, and against the XHIP compilation
(V/137D, not independent: it shares Pulkovo's sources). SIMBAD was to be used;
its servers were down (December 2026).

  python3 tools/stellar-velocity-audit.py <source folder>

The folder is that of tools/stellar-uncertainty.py, run first (its SB9 files
are read here); rv-standards.tsv and xhip.tsv are downloaded if missing.
Writes data/stellar-velocity-audit.json, which tests/star-uncertainty.mjs
checks.
"""
import collections
import json
import math
import pathlib
import re
import statistics
import sys
import urllib.request

ROOT, SOURCE = pathlib.Path(__file__).resolve().parents[1], pathlib.Path(sys.argv[1])
VIZIER = 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-out.max=unlimited&-source='


def table(name, query):
    file = SOURCE / name
    if not file.exists():
        with urllib.request.urlopen(urllib.request.Request(VIZIER + query, headers={'User-Agent': 'Mozilla/5.0 (compatible; catalog-tool)'}), timeout=600) as r: file.write_bytes(r.read())
    rows = [l.split('\t') for l in file.read_text('latin1').splitlines() if l and not l.startswith('#')]
    return [dict(zip(rows[0], [x.strip() for x in r])) for r in rows[3:] if len(r) == len(rows[0])]


text = (ROOT / 'js/stardata.js').read_text()
stars = [r for r in json.loads(text[text.index('[\n'):text.rfind(']') + 1]) if r[12] is not None]
name = lambda r: r[9] or r[10].split('|')[0]

standards = []
for s in table('rv-standards.tsv', 'J/A%2BA/616/A7/rvstdcat&-out=*'):
    if not s['Vmag'] or float(s['Vmag']) > 7: continue
    ra, dec, v = float(s['RA_ICRS']), float(s['DE_ICRS']), float(s['Vmag'])
    near = [r for r in stars if abs(r[2] - dec) < 0.01 and abs((r[1] - ra + 180) % 360 - 180) * math.cos(math.radians(dec)) < 0.01 and abs(r[3] - v) < 0.5]
    if len(near) == 1: standards.append([near[0][0], name(near[0]), near[0][12], float(s['RV'])])

hip_of, component = {}, {}
for r in table('sb9-alias.tsv', 'B/sb9/alias&-out=*') + table('sb9-main.tsv', 'B/sb9/main&-out=*'):
    m = re.match(r'HIP\s*(\d+)', r['Name'])
    if m: hip_of.setdefault(r['Seq'], int(m[1]))
for r in table('sb9-main.tsv', ''): component[r['Seq']] = r['Comp']
best = {}
for r in table('sb9-orbits.tsv', 'B/sb9/orbits&-out=*'):
    grade = float(r['Grade'] or 0)
    if r['Seq'] in hip_of and r['V0'] and grade >= 4 and component.get(r['Seq'], '') in ('', 'A', 'AB') and grade > best.get(hip_of[r['Seq']], (0,))[0]:
        best[hip_of[r['Seq']]] = (grade, float(r['V0']), r['Ref'])
orbits = [[r[0], name(r), r[12], r[14][2], best[r[0]][1], best[r[0]][2]] for r in stars if r[0] in best]

xhip = {int(r['HIP']): float(r['RV']) for r in table('xhip.tsv', 'V/137D/XHIP&-out=HIP,Plx,e_Plx,pmRA,pmDE,RV,e_RV,q_RV,r_RV') if r['RV']}
compiled = [(abs(r[12] - xhip[r[0]]), r) for r in stars if r[0] in xhip]


def summary(d):
    d = sorted(d)
    return dict(stars=len(d), median=round(statistics.median(d), 3), within1=sum(x < 1 for x in d), within5=sum(x < 5 for x in d), over10=sum(x > 10 for x in d), over20=sum(x > 20 for x in d))


result = dict(
    note='Written by tools/stellar-velocity-audit.py. Radial velocities, km/s. standards: [HIP, star, ours, standard]; orbits: SB9 of grades 4 and 5, [HIP, star, ours, our error, systemic, reference].',
    summary=dict(standards=summary(abs(a - b) for *_, a, b in standards), sb9=summary(abs(o[2] - o[4]) for o in orbits), xhip=summary(d for d, _ in compiled)),
    # over 10 km/s and three of our errors from XHIP's
    open=[dict(star=name(r), hip=r[0], rv=r[12], error=r[14][2], source=r[15][1], xhip=xhip[r[0]]) for d, r in sorted(compiled, key=lambda c: -c[0]) if d > max(10, 3 * r[14][2])],
    standards=standards, orbits=orbits)
out = json.dumps(result, ensure_ascii=False, indent=1)
out = re.sub(r'\[\n\s+(\d+),\n\s+(.*?)\n\s+\]', lambda m: '[' + m[1] + ', ' + re.sub(r'\n\s+', ' ', m[2]) + ']', out, flags=re.S)
(ROOT / 'data/stellar-velocity-audit.json').write_text(out + '\n')
print(json.dumps(result['summary']))
for o in result['open']: print(o)
for o in orbits:
    if abs(o[2] - o[4]) > 5: print(o)
