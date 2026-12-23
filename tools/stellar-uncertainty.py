"""Catalog uncertainties of the built-in stars, and their missing radial
velocities from independent catalogues.

python tools/stellar-uncertainty.py SOURCE_DIRECTORY
Run after tools/stellar-catalogs.py (which rewrites the radial velocities and
js/binarydata.js).
Downloads into SOURCE_DIRECTORY the files it lacks (public, no key):
  hip2.dat.gz   Hipparcos new reduction (van Leeuwen 2007, I/311)
  pulkovo.tsv   Pulkovo compilation of radial velocities (Gontcharov 2006,
                III/252), from VizieR
  gcrv.tsv      General Catalogue of mean radial velocities (Barbier-Brossat
                and Figon 2000, III/213), from VizieR
  gaia-hip.csv  Gaia DR3 astrometry and radial velocities of the chart's HIP
                stars (hipparcos2_best_neighbour), from the Gaia archive
  gaia-cone.csv Gaia DR3 near the stars without a HIP number, or without
                one in that table (most of the brightest), from GAVO
Writes, in js/stardata.js (CHART_STARS) and js/catalog.js (STARS), the
errors [σ proper motion (mas/yr, the larger component), σ parallax (mas),
σ radial velocity (km/s; null unknown)] and two source letters: of the
astrometry, G Gaia DR3 (epoch 2016.0), H Hipparcos 2007 (1991.25), A the
catalog's own values, matching neither (their difference from the nearer
is taken as the error); of the radial velocity, G Gaia DR3, P Pulkovo,
R GCRV, S SB9 (systemic), C the primary of the system, A the catalog's
own, matching none (the same), - unknown; lower case, filled or replaced
here: a velocity the catalog lacks, or one 20 km/s and 10σ from a value
two catalogues agree on, one over 5 km/s from the systemic velocity of a
spectroscopic binary's orbit (S, SB9), or Gaia's of a hot star over
10 km/s and 4σ from Pulkovo's or XHIP's (X). Barnard's Star in js/catalog.js, at its place of
1991.25, is given the chart's of 2000, and its stars of unknown parallax
the chart's, or Gaia's. In js/binarydata.js the same for
each barycentre (errors, sources; rvSource for a filled velocity).
Details: data/stellar-uncertainty.json; summary: data/stellar-motion.json
(catalogUncertainty). Re-running is idempotent; after
tools/stellar-catalogs.py, run this again.
"""
import csv
import gzip
import hashlib
import io
import json
import math
import pathlib
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
SOURCE = pathlib.Path(sys.argv[1])
SOURCE.mkdir(parents=True, exist_ok=True)
R = math.pi / 180
VIZIER = 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?'
GAIA = 'https://gea.esac.esa.int/tap-server/tap/sync'
AGENT = {'User-Agent': 'Mozilla/5.0 (compatible; catalog-tool)'}


def get(url, data=None):
    for attempt in range(4):
        try:
            body = urllib.parse.urlencode(data).encode() if data else None
            with urllib.request.urlopen(urllib.request.Request(url, body, AGENT), timeout=600) as r:
                return r.read()
        except OSError:
            if attempt == 3: raise
            time.sleep(10)


def gaia(query):
    return get(GAIA, dict(REQUEST='doQuery', LANG='ADQL', FORMAT='csv', QUERY=query)).decode()


COLUMNS = ('g.source_id, g.ra, g.dec, g.parallax, g.parallax_error, g.pmra, g.pmra_error, g.pmdec, g.pmdec_error, '
           'g.radial_velocity, g.radial_velocity_error, g.phot_g_mean_mag, g.ruwe')

# The stars: the chart's (without the modelled binaries' components, made
# at load), the calculator's named stars and the binaries' barycentres
stardata = (ROOT / 'js/stardata.js').read_text()
chart = json.loads(stardata[stardata.index('[\n'):stardata.rfind(']') + 1])
catalog = (ROOT / 'js/catalog.js').read_text()
first = catalog.index('[\n', catalog.index('const STARS =')); last = catalog.index('\n];', first) + 2
named = json.loads(re.sub(r',\s*\]', ']', catalog[first:last]))
binarydata = (ROOT / 'js/binarydata.js').read_text()
systems = json.loads(binarydata[binarydata.index('['):binarydata.rindex(';')])
# The radial velocities as the catalogs give them: those this tool filled
# (lower-case source letters) are taken out again, and those it replaced
# put back, so a re-run is the same
previous = ROOT / 'data/stellar-uncertainty.json'
previous = json.loads(previous.read_text()) if previous.exists() else dict(replaced=[], positionEpoch=[])
replaced = {(r['star'], bool(r.get('calculator'))): r['catalog'] for r in previous['replaced']}
for row in chart:
    if len(row) > 15 and row[15][1].islower(): row[12] = replaced.get((row[9] or row[10].split('|')[0], False))
    del row[13:]
for row in named:
    if len(row) > 9 and row[9][1].islower(): row[6] = replaced.get((row[0], True))
    del row[8:]
for s in systems:
    b = s['barycentre']
    if b.pop('rvSource', None): b['rv'] = None
    b.pop('errors', None); b.pop('sources', None)


def separation(a, b, c, d):
    return math.hypot(((a - c + 540) % 360 - 180) * math.cos(b * R), b - d)


def chart_row(ra, dec, tolerance=0.003):
    best = min(chart, key=lambda r: separation(r[1], r[2], ra, dec))
    return best if separation(best[1], best[2], ra, dec) < tolerance else None


# Sources
if not (SOURCE / 'hip2.dat.gz').exists():
    (SOURCE / 'hip2.dat.gz').write_bytes(get('https://vizier.cfa.harvard.edu/ftp/cats/I/311/hip2.dat.gz'))
if not (SOURCE / 'pulkovo.tsv').exists():
    (SOURCE / 'pulkovo.tsv').write_bytes(get(VIZIER + '-source=III/252/table8&-out=HIP,HD,RV,e_RV,o_RV,eRV,n_HIP&-out.max=unlimited'))
if not (SOURCE / 'gcrv.tsv').exists():
    (SOURCE / 'gcrv.tsv').write_bytes(get(VIZIER + '-source=III/213&-out=HD,m_HD,HIC,Names,RA2000,DE2000,Vmag,RV,n_RV,u_RV,e_RV,o_RV&-out.max=unlimited'))
# SB9, the ninth catalogue of spectroscopic binary orbits
for name, table in [('sb9-main.tsv', 'main'), ('sb9-orbits.tsv', 'orbits'), ('sb9-alias.tsv', 'alias')]:
    if not (SOURCE / name).exists(): (SOURCE / name).write_bytes(get(VIZIER + f'-source=B/sb9/{table}&-out=*&-out.max=unlimited'))
if not (SOURCE / 'xhip.tsv').exists():
    (SOURCE / 'xhip.tsv').write_bytes(get(VIZIER + '-source=V/137D/XHIP&-out=HIP,Plx,e_Plx,pmRA,pmDE,RV,e_RV,q_RV,r_RV&-out.max=unlimited'))
if not (SOURCE / 'rv-standards.tsv').exists():
    (SOURCE / 'rv-standards.tsv').write_bytes(get(VIZIER + '-source=J/A%2BA/616/A7/rvstdcat&-out=*&-out.max=unlimited'))
hips = sorted({r[0] for r in chart if r[0]} | {c['hip'] for s in systems for c in s['components'] if c['hip']})
if not (SOURCE / 'gaia-hip.csv').exists():
    parts = []
    for i in range(0, len(hips), 800):
        text = gaia(f'SELECT x.original_ext_source_id AS hip, {COLUMNS} FROM gaiadr3.hipparcos2_best_neighbour AS x '
                    f'JOIN gaiadr3.gaia_source AS g ON g.source_id = x.source_id WHERE x.original_ext_source_id IN ({",".join(map(str, hips[i:i + 800]))})')
        parts.append(text if not parts else text.split('\n', 1)[1])
    (SOURCE / 'gaia-hip.csv').write_text(''.join(parts))


number = lambda s: float(s) if s.strip() else None


def gaia_rows(name):
    out = []
    for r in csv.DictReader(io.StringIO((SOURCE / name).read_text())):
        g = {k: number(v) if k != 'source_id' else v for k, v in r.items()}
        if g['pmra'] is None or g['parallax'] is None: continue
        scale = max(1, g['ruwe'] or 1)
        out.append(dict(hip=int(g['hip']) if g.get('hip') else 0, source_id=g['source_id'], ra=g['ra'], dec=g['dec'], mag=g['phot_g_mean_mag'],
                        plx=g['parallax'], pmra=g['pmra'], pmdec=g['pmdec'], e_plx=g['parallax_error'] * scale,
                        e_pm=max(g['pmra_error'], g['pmdec_error']) * scale, epoch=2016.0,
                        rv=g['radial_velocity'], e_rv=g['radial_velocity_error']))
    return out


gaia_hip = {g['hip']: g for g in gaia_rows('gaia-hip.csv')}
# the others (no HIP number, or none matched by Gaia, as many of the
# brightest), found by place: within 5″ of their J2000 position moved by
# their proper motion to 2016
cones = [(r[1], r[2], r[6], r[7]) for r in chart if r[0] not in gaia_hip]
cones += [(s[1], s[2], s[3], s[4]) for s in named if not chart_row(s[1], s[2])]
cones += [(s['barycentre']['ra'], s['barycentre']['dec'], s['barycentre']['pmra'], s['barycentre']['pmdec']) for s in systems if s['components'][0]['hip'] not in gaia_hip]
cones = [((a + pa * 16 / 3.6e6 / math.cos(d * R)) % 360, d + pd * 16 / 3.6e6) for a, d, pa, pd in cones]
if not (SOURCE / 'gaia-cone.csv').exists():
    # an upload joined by place: GAVO's copy of Gaia DR3 (gaia.dr3lite), as
    # the Gaia archive does not index such a join
    rows = ''.join(f'<TR><TD>{a}</TD><TD>{d}</TD></TR>' for a, d in cones)
    table = ('<?xml version="1.0"?><VOTABLE version="1.3" xmlns="http://www.ivoa.net/xml/VOTable/v1.3"><RESOURCE><TABLE>'
             '<FIELD name="ra" datatype="double"/><FIELD name="dec" datatype="double"/>'
             f'<DATA><TABLEDATA>{rows}</TABLEDATA></DATA></TABLE></RESOURCE></VOTABLE>')
    fields = dict(REQUEST='doQuery', LANG='ADQL', FORMAT='csv', UPLOAD='t,param:t', QUERY=(
        f'SELECT {COLUMNS} FROM tap_upload.t AS t JOIN gaia.dr3lite AS g '
        "ON 1=CONTAINS(POINT('ICRS', t.ra, t.dec), CIRCLE('ICRS', g.ra, g.dec, 0.0014))"))
    body = b''.join(f'--b0undary\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items())
    body += f'--b0undary\r\nContent-Disposition: form-data; name="t"; filename="t.xml"\r\nContent-Type: application/x-votable+xml\r\n\r\n{table}\r\n--b0undary--\r\n'.encode()
    request = urllib.request.Request('https://dc.zah.uni-heidelberg.de/tap/sync', body, dict(AGENT, **{'Content-Type': 'multipart/form-data; boundary=b0undary'}))
    try:
        with urllib.request.urlopen(request, timeout=600) as r: (SOURCE / "gaia-cone.csv").write_bytes(r.read())
    except urllib.error.HTTPError as e: sys.exit(e.read().decode()[:2000])

hip2 = {}
for l in gzip.decompress((SOURCE / 'hip2.dat.gz').read_bytes()).decode('latin1').splitlines():
    if len(l) < 100: continue
    f = l.split()
    # HIP Sn So Nc RA Dec Plx pmRA pmDE e_RA e_DE e_Plx e_pmRA e_pmDE
    hip2[int(f[0])] = dict(plx=float(f[6]), pmra=float(f[7]), pmdec=float(f[8]), e_plx=float(f[11]), e_pm=max(float(f[12]), float(f[13])), epoch=1991.25)


def vizier(name):
    rows = [l.split('\t') for l in (SOURCE / name).read_text('latin1').splitlines() if l and not l.startswith('#')]
    head = rows[0]
    return [dict(zip(head, r)) for r in rows[3:] if len(r) == len(head)]


pulkovo = {}
for r in vizier('pulkovo.tsv'):
    if r['RV'].strip() and r['HIP'].strip(): pulkovo[int(r['HIP'])] = (float(r['RV']), max(0.1, number(r['e_RV']) or 2))
# GCRV: a zero is taken as unknown, as for HYG's (they are many and mostly
# missing values); without an error, 5 km/s
gcrv = {}
for r in vizier('gcrv.tsv'):
    if r['RV'].strip() and float(r['RV']) != 0 and r['HD'].strip() and not r['m_HD'].strip():
        gcrv[int(r['HD'])] = (float(r['RV']), number(r['e_RV']) or 5)
# SB9 (Pourbaix et al. 2004, B/sb9): systemic velocities of the binaries
# with none, from their spectroscopic orbits
SB9 = {'β Coronae Borealis': (-18.0, 2.0, 'SB9 846, Neubauer 1944 (grade 4); error adopted')}


gaia_cone = gaia_rows('gaia-cone.csv')


def gaia_near(ra, dec, pmra, pmdec, mag):
    # the Gaia star at the place in 2016 that moves the same way
    best, score = None, 3
    for g in gaia_cone:
        a, d = ra + pmra * 16 / 3.6e6 / math.cos(dec * R), dec + pmdec * 16 / 3.6e6
        s = separation(g['ra'], g['dec'], a, d) * 3600 / 2 + math.hypot(g['pmra'] - pmra, g['pmdec'] - pmdec) / max(5, 0.05 * math.hypot(pmra, pmdec))
        if mag is not None and g['mag'] is not None and abs(g['mag'] - mag) > 2.5: continue
        if s < score: best, score = g, s
    return best


def errors(pmra, pmdec, plx, rv, sources, binary=False):
    """[σ pm, σ plx, σ rv], astrometry and RV letters"""
    pm = lambda s: math.hypot(s['pmra'] - pmra, s['pmdec'] - pmdec)
    match = [s for s in sources if s.get('pmra') is not None and pm(s) < 0.0151 and abs(s['plx'] - plx) < 0.0151]
    best = min((s for s in sources if s.get('pmra') is not None), key=lambda s: s['e_pm'], default=None)
    if match:
        s = match[0]
        astrometry = [s['e_pm'], s['e_plx'], 'G' if s['epoch'] == 2016 else 'H']
    elif best and binary:
        # a barycentre: its motion is not either star's; their errors
        astrometry = [best['e_pm'], best['e_plx'], 'A']
    elif best:
        # the catalog's own values: as good as their agreement with the
        # nearest of the catalogues
        given = [s for s in sources if s.get('pmra') is not None]
        astrometry = [min(max(s['e_pm'], pm(s)) for s in given), min(max(s['e_plx'], abs(s['plx'] - plx)) for s in given), 'A']
    else:
        astrometry = [2.0, max(1.0, 0.1 * plx), 'A']
    return astrometry


def velocity(rv, candidates, binary=False):
    """the radial velocity, its error and source letter; candidates [(rv, σ, letter)] by preference"""
    if rv is not None:
        for v, e, letter in candidates:
            if abs(v - rv) < (0.051 if letter == 'P' else 0.0051): return rv, max(e, 0.5 if binary else 0), letter
        if candidates:
            v, e, letter = min(candidates, key=lambda c: c[1])
            # far (20 km/s and 10σ) from a velocity that another catalogue
            # confirms: an error of the catalog (τ Sco at −650 km/s, 26 Dra
            # of the wrong sign), replaced
            if not binary and abs(v - rv) > max(20, 10 * e) and any(c[2] != letter and abs(c[0] - v) < max(3, 3 * math.hypot(c[1], e)) for c in candidates):
                return v, e, letter.lower()
            return rv, max(min(max(c[1], abs(c[0] - rv)) for c in candidates), 0.5 if binary else 0), 'A'
        return rv, 5.0, 'A'
    if candidates:
        v, e, letter = candidates[0]
        return v, e, letter.lower()
    return None, None, '-'


def sources_of(hip, hd_list, place):
    """astrometric sources and RV candidates of a star"""
    astro, rvs = [], []
    g = gaia_hip.get(hip) if hip else None
    if not g and place: g = gaia_near(*place)
    if hip in pulkovo: rvs.append((*pulkovo[hip], 'P'))
    if g:
        astro.append(g)
        if g['rv'] is not None: rvs.append((g['rv'], g['e_rv'], 'G'))
    if hip in hip2: astro.append(hip2[hip])
    for hd in hd_list:
        if hd in gcrv: rvs.append((*gcrv[hd], 'R'))
    return astro, rvs


# The systemic velocities of the spectroscopic binaries (SB9): a catalogue's
# mean of a few epochs may be off by the orbital velocity, and Gaia's of hot
# or double-lined stars by much more. By HIP number, the orbits of the
# primary or of the whole system (not of a component B, C…).
hip_of = {}
for r in vizier('sb9-alias.tsv') + vizier('sb9-main.tsv'):
    m = re.match(r'HIP\s*(\d+)', r['Name'])
    if m: hip_of.setdefault(r['Seq'].strip(), int(m[1]))
component = {r['Seq'].strip(): r['Comp'].strip() for r in vizier('sb9-main.tsv')}
sb9 = {}
for r in vizier('sb9-orbits.tsv'):
    hip, comp = hip_of.get(r['Seq'].strip()), component.get(r['Seq'].strip(), '')
    if not hip or not r['V0'].strip() or comp[:1] in ('B', 'C', 'D') or comp in ('Ab', 'Ac'): continue
    year = re.match(r'\d{4}', r['Ref'].strip())
    # recent orbits have no grade yet
    grade = number(r['Grade']) or (4 if year and int(year[0]) >= 1990 else 1)
    sb9.setdefault(hip, []).append((len(comp) == 2 and comp.isupper(), grade, float(r['V0']), number(r['K1']) or 0, r['Ref'].strip()))


# XHIP (Anderson & Francis 2012), its best qualities (A, B)
xhip = {int(r['HIP']): (float(r['RV']), number(r['e_RV']) or 5, 'X') for r in vizier('xhip.tsv') if r['RV'].strip() and r['q_RV'].strip() in ('A', 'B')}


# The Gaia radial-velocity standards of Soubiran et al. 2018 to V = 7
standards = {}
for r in vizier('rv-standards.tsv'):
    if not r['Vmag'].strip() or float(r['Vmag']) > 7: continue
    c = chart_row(float(r['RA_ICRS']), float(r['DE_ICRS']), 0.01)
    if c and c[0] and abs(c[3] - float(r['Vmag'])) < 0.5: standards[c[0]] = float(r['RV'])


def systemic(hip, rv, others):
    """(γ, σ, reference) from SB9 where rv is over 5 km/s from it, else None"""
    orbits = sorted(sb9.get(hip, []), key=lambda o: o[:2], reverse=True)
    if not orbits: return None
    _, grade, v, k, ref = orbits[0]
    if rv is None or abs(v - rv) <= 5: return None
    confirmed = any(abs(v - x) < 5 for x, _, _ in others) or any(abs(v - o[2]) < 5 for o in orbits[1:])
    poor = any(letter == 'G' and e > 1 and abs(x - rv) < 0.0051 for x, e, letter in others)
    # ours is a ground-based standard's, or Gaia's and another's: the orbit
    # is of a subsystem (HD 41742)
    if hip in standards and abs(standards[hip] - rv) < 2: return None
    known = [letter for x, _, letter in others + ([xhip[hip]] if hip in xhip else []) if abs(x - rv) < 2]
    if 'G' in known and len(known) > 1 and not confirmed: return None
    # Not taken: the opposite sign of a catalogue's (HD 169981); without a
    # second source, farther than the orbit explains (HD 43587); orbits of
    # grades 1 and 2 (Atlas and Electra, −0.4 and −0.3 km/s, would leave the
    # Pleiades at 5.7), unless Gaia's value is a poor one and theirs is
    # confirmed.
    if any(abs(v + x) < 1 for x, _, _ in others) or not confirmed and not poor and abs(v - rv) > 1.5 * k + 10: return None
    if grade < 3 and not (confirmed and poor): return None
    return v, max(1, 5 - grade, *(abs(v - o[2]) for o in orbits if abs(v - o[2]) < 15)), ref


# Gaia's velocity of a hot star or with a large error, over 10 km/s and 4σ
# from Pulkovo's: SB9 sides with Pulkovo in 28 of the 30 such binaries.
# Cool stars, and precise values of A stars, keep Gaia's (some old values
# have the wrong sign). Without Pulkovo's, XHIP's.


def ground_based(rv, rvs, bv, hip):
    g, p = next((c for c in rvs if c[2] == 'G'), None), next((c for c in rvs if c[2] == 'P'), None) or xhip.get(hip)
    if not g or not p or abs(g[0] - rv) > 0.0051 or not (g[1] > 1 or g[1] > 0.5 and bv is not None and bv < 0.3): return None
    return p if abs(g[0] - p[0]) > max(10, 4 * math.hypot(g[1], p[1])) else None


round2 = lambda x: None if x is None else float(f'{x:.2g}') if x < 10 else round(x, 1)
stats = dict(astrometry={}, radialVelocity={}, filled=[], replaced=[], parallaxChecks=[], positionEpoch=previous.get('positionEpoch', []),
             parallaxFilled=previous.get('parallaxFilled', []))


def annotate(hip, hds, place, pmra, pmdec, plx, rv, name, binary=False, calculator={}, bv=None):
    astro, rvs = sources_of(hip, hds, place)
    e_pm, e_plx, a = errors(pmra, pmdec, plx, rv, astro, binary)
    value, e_rv, letter = velocity(rv, rvs, binary)
    gamma, better, note = systemic(hip, value, rvs), rv is not None and ground_based(rv, rvs, bv, hip), {}
    if gamma: value, e_rv, letter, note = gamma[0], gamma[1], 's', dict(orbit=gamma[2])
    elif better: value, e_rv, letter = better[0], better[1], better[2].lower()
    elif letter in 'GPA':
        # another catalogue disagrees: its difference is the error
        e_rv = max([e_rv] + [abs(v - value) for v, e, k in rvs if k in 'GP' and abs(v - value) > max(5, 5 * math.hypot(e, e_rv))]
                   + [abs(o[2] - value) for o in sb9.get(hip, []) if o[1] >= 3 and abs(o[2] - value) > max(5, 5 * e_rv)])
    if rv is not None and letter.islower(): stats['replaced'].append(dict(star=name, hip=hip, catalog=rv, rv=round(value, 3), error=round2(e_rv), source=letter, **note, **calculator))
    for s in astro:
        # a parallax more than 3σ and 1 mas from a catalogue's
        if abs(s['plx'] - plx) > max(1, 3 * math.hypot(s['e_plx'], e_plx if a != 'A' else 0)) and a != 'G':
            stats['parallaxChecks'].append(dict(star=name, hip=hip, parallax=plx, catalog='Gaia DR3' if s['epoch'] == 2016 else 'Hipparcos 2007',
                                                catalogParallax=round(s['plx'], 3), error=round(s['e_plx'], 3)))
    return [round2(e_pm), round2(e_plx), round2(e_rv)], a + letter, value


def hds_of(names):
    return [int(h) for h in re.findall(r'HD (\d+)', names)]


# The chart's stars; companions without a velocity take their primary's
# (same parallax, named after it), with 5 km/s for their orbits
for row in chart:
    hip, ra, dec, v, _, _, pmra, pmdec, plx, name, names, _, rv = row[:13]
    err, src, value = annotate(hip, hds_of(names), (ra, dec, pmra, pmdec, v), pmra, pmdec, plx, rv, name or names.split('|')[0], bv=row[4])
    row[12] = value
    row += [None, err, src]
    if rv is None and value is not None: stats['filled'].append(dict(star=name or names.split('|')[0], hip=hip, rv=value, error=err[2], source=src[1]))
for row in chart:
    m = re.match(r'(.+) [B-D]$', row[9])
    if row[12] is None and m:
        primary = next((p for p in chart if p[9] == m.group(1) and p[8] == row[8] and p[12] is not None), None)
        if primary:
            row[12] = primary[12]; row[14][2] = round2(math.hypot(primary[14][2], 5)); row[15] = row[15][0] + 'c'
            stats['filled'].append(dict(star=row[9], hip=row[0], rv=row[12], error=row[14][2], source='c'))
# The named stars of the calculator: by the chart's star at the same place
for row in named:
    name, ra, dec, pmra, pmdec, plx, rv, v = row
    c = chart_row(ra, dec)
    # Barnard's Star had its place of 1991.25 (90″ off): the chart's, of 2000
    back = next((r for r in chart if abs(r[2] - dec) < 0.1 and r[6] == pmra and r[7] == pmdec
                 and separation(r[1] - r[6] * 8.75 / 3.6e6 / math.cos(r[2] * R), r[2] - r[7] * 8.75 / 3.6e6, ra, dec) < 1 / 3600), None)
    if not c and back:
        stats['positionEpoch'] = [e for e in stats['positionEpoch'] if e['star'] != name] + [dict(star=name, was=[ra, dec], now=back[1:3])]
        row[1:3] = back[1:3]; ra, dec = back[1:3]; c = back
    # an unknown parallax: the chart's, else Gaia's if measured to 20%
    g = None if plx or c else gaia_near(ra, dec, pmra, pmdec, v)
    known = c[8] if c and c[8] > 0 else g['plx'] if g and g['plx'] > 5 * g['e_plx'] else 0
    if not plx and known:
        stats['parallaxFilled'] = [e for e in stats['parallaxFilled'] if e['star'] != name] + [dict(star=name, parallax=round(known, 3), source='chart' if c else 'Gaia DR3')]
        row[5] = plx = round(known, 3)
    err, src, value = annotate(c[0] if c else 0, hds_of(c[10]) if c else [], (ra, dec, pmra, pmdec, v), pmra, pmdec, plx, rv, name, calculator=dict(calculator=True), bv=c[4] if c else None)
    if rv is None and value is None and c and c[12] is not None and c[15][1] == 'c':
        value, err[2], src = c[12], c[14][2], src[0] + 'c'
    if rv is None and value is not None: stats['filled'].append(dict(star=name, rv=value, error=err[2], source=src[1], calculator=True))
    row[6] = value
    row += [err, src]
# The barycentres of the modelled binaries: the errors of the primary's
# catalogues, and of its velocity if the system has one
for s in systems:
    b, c = s['barycentre'], s['components'][0]
    chart_c = next((r for r in chart if r[0] and r[0] == c['hip']), None)
    hds = [int(a[3:]) for a in c['aliases'] if a.startswith('HD ')]
    astro, rvs = sources_of(c['hip'], hds, (b['ra'], b['dec'], b['pmra'], b['pmdec'], c['mag']))
    if b['rv'] is None and s['name'] in SB9:
        v, e, note = SB9[s['name']]
        rvs = [(v, e, 's')]
        b['rvSource'] = note
    elif b['rv'] is None and rvs:
        # the primary's own velocity, with its orbital velocity along the
        # line of sight near 2000 (the orbit's sign along it is not known)
        # as the error
        P, e, i, _, w, T, axis = s['orbit']

        def away(jd):
            M, E = 2 * math.pi * ((jd - T) / P % 1), math.pi
            for _ in range(50): E -= (E - e * math.sin(E) - M) / (1 - e * math.cos(E))
            nu = math.atan2(math.sqrt(1 - e * e) * math.sin(E), math.cos(E) - e)
            return axis * (1 - e * math.cos(E)) * math.sin(nu + w) * math.sin(i)
        speed = abs(away(2451545 + 365.25) - away(2451545 - 365.25)) / 2 * b['distance'] * 4.740470 * s['masses'][1] / sum(s['masses'])
        v, err, letter = rvs[0]
        rvs = [(v, math.hypot(err, speed), letter)]
        b['rvSource'] = f'the primary\'s velocity ({letter}), with its orbital velocity in 2000, {speed:.1f} km/s, as error'
    e_pm, e_plx, a = errors(b['pmra'], b['pmdec'], 1000 / b['distance'], b['rv'], astro, True)
    value, e_rv, letter = velocity(b['rv'], rvs, True)
    if b['rv'] is None and value is not None: stats['filled'].append(dict(star=s['name'], rv=round(value, 3), error=round2(e_rv), source=letter, barycentre=True))
    b['rv'] = value
    b['errors'] = [round2(e_pm), round2(e_plx), round2(e_rv)]
    b['sources'] = a + letter

# Write
prefix = re.sub(r'// Appended fields?:.*\n(//  .*\n)*', '', stardata[:stardata.index('export const CHART_STARS')])
prefix = prefix.replace('import {', '// Appended fields: radial velocity (km/s; null unknown), a modelled\n'
                        '//   binary component (null), catalog errors [σ proper motion (mas/yr),\n'
                        '//   σ parallax (mas), σ radial velocity (km/s)] and the sources of the\n'
                        '//   astrometry and of the radial velocity (tools/stellar-uncertainty.py).\nimport {', 1)
(ROOT / 'js/stardata.js').write_text(
    prefix + 'export const CHART_STARS = withBinaryStars([\n' + ',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in chart) + '\n]);\n')
catalog = catalog[:first] + '[\n' + ',\n'.join('  ' + json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in named) + '\n]' + catalog[last:]
note = '// Appended: catalog errors and sources, as in stardata.js.\n'
if note not in catalog: catalog = catalog.replace('\nconst STARS = [', '\n' + note + 'const STARS = [', 1)
(ROOT / 'js/catalog.js').write_text(catalog)
(ROOT / 'js/binarydata.js').write_text(binarydata[:binarydata.index('[')] + json.dumps(systems, ensure_ascii=False, indent=2) + ';\n')

count = lambda rows, k: {letter: sum(1 for r in rows if k(r) == letter) for letter in sorted({k(r) for r in rows})}
stats['astrometry'] = count(chart, lambda r: r[15][0])
stats['radialVelocity'] = count(chart, lambda r: r[15][1])
stats['calculatorRadialVelocity'] = count(named, lambda r: r[9][1])
missing = [dict(star=r[9] or r[10].split('|')[0], hip=r[0]) for r in chart if r[12] is None]
print('chart', len(chart), 'astrometry', stats['astrometry'], 'rv', stats['radialVelocity'])
print('calculator rv', stats['calculatorRadialVelocity'])
print('filled', len(stats['filled']), 'replaced', len(stats['replaced']), 'missing', len(missing), 'parallax checks', len(stats['parallaxChecks']))

# The errors at far dates of stars near and fast, as the calculator has them
script = ("import {STARS} from './js/catalog.js'; import {CHART_STARS} from './js/stardata.js'; import {catalogError} from './js/starmotion.js';"
          "const names=['Barnard\\'s Star','Proxima Centauri','Rigil Kentaurus','61 Cygni A','Arcturus','Sirius','Kapteyn\\'s Star','Groombridge 1830'];"
          "const star=(n)=>{const r=CHART_STARS.find(r=>r[9]===n),s=STARS.find(r=>r[0]===n);"
          "if(s&&!r?.[13])return {pmra:s[3],pmdec:s[4],plx:s[5],rv:s[6],err:s[8],src:s[9]};"
          "return r&&{pmra:r[6],pmdec:r[7],plx:r[8],rv:r[12],err:r[14],src:r[15]};};"
          "console.log(JSON.stringify(names.filter(star).map(n=>({star:n,...star(n),arcsec:Object.fromEntries([-10000,-1000,1000,10000].map(y=>[y,+catalogError(star(n),2451545+y*365.25).toPrecision(3)]))}))))")
examples = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', script], cwd=ROOT))
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
details = dict(
    note='Written by tools/stellar-uncertainty.py: catalog errors of the built-in stars and their radial velocities from independent catalogues.',
    sources={n: sha(SOURCE / n) for n in ['hip2.dat.gz', 'pulkovo.tsv', 'gcrv.tsv', 'gaia-hip.csv', 'gaia-cone.csv', 'sb9-main.tsv', 'sb9-orbits.tsv', 'sb9-alias.tsv', 'xhip.tsv', 'rv-standards.tsv']},
    astrometry=stats['astrometry'], radialVelocity=stats['radialVelocity'], calculatorRadialVelocity=stats['calculatorRadialVelocity'],
    letters=dict(G='Gaia DR3', H='Hipparcos 2007', P='Pulkovo (III/252)', R='GCRV (III/213)', S='SB9 systemic', X='XHIP (V/137D)', C='the primary of the system',
                 A="the catalog's own value, matching none of these: its difference from the best of them is its error",
                 lowerCase='a radial velocity filled or replaced by this tool', dash='unknown (30 km/s assumed for the error)'),
    errorsAtFarDates=examples, filled=stats['filled'], replaced=stats['replaced'], missing=missing, parallaxChecks=stats['parallaxChecks'],
    positionEpoch=stats['positionEpoch'], parallaxFilled=stats['parallaxFilled'])
(ROOT / 'data/stellar-uncertainty.json').write_text(json.dumps(details, ensure_ascii=False, indent=1) + '\n')
motion = json.loads((ROOT / 'data/stellar-motion.json').read_text())
filled_systems = {
    'β CrB systemic RV is unknown; perspective acceleration is omitted.': 'β CrB systemic RV: SB9\'s γ, −18.0 ± 2 km/s (tools/stellar-uncertainty.py).',
    'Its systemic RV is unknown; perspective acceleration is omitted.': 'Its systemic RV is the primary\'s, 29.3 km/s (Pulkovo), ± its orbital velocity (tools/stellar-uncertainty.py).'}
motion['limitations'] = [next((l.replace(a, b) for a, b in filled_systems.items() if a in l), l) for l in motion['limitations']]
motion['catalogUncertainty'] = dict(details='data/stellar-uncertainty.json', radialVelocities=sum(1 for r in chart if r[12] is not None), stars=len(chart),
                                    filled=len(stats['filled']), replaced=len(stats['replaced']), parallaxChecks=len(stats['parallaxChecks']))
for a in ['ESA Hipparcos new reduction (van Leeuwen 2007), I/311: proper-motion and parallax errors, https://vizier.cfa.harvard.edu/ftp/cats/I/311/',
          'Pulkovo compilation of radial velocities (Gontcharov 2006), III/252, https://vizier.cfa.harvard.edu/viz-bin/VizieR?-source=III/252',
          'General Catalogue of mean radial velocities (Barbier-Brossat and Figon 2000), III/213, https://vizier.cfa.harvard.edu/viz-bin/VizieR?-source=III/213',
          'SB9 (Pourbaix et al. 2004), B/sb9: systemic velocities of spectroscopic binaries, https://vizier.cfa.harvard.edu/viz-bin/VizieR?-source=B/sb9',
          'XHIP, the extended Hipparcos compilation (Anderson and Francis 2012), V/137D, https://vizier.cfa.harvard.edu/viz-bin/VizieR?-source=V/137D',
          'ESA Gaia DR3 astrometric and radial-velocity errors, https://gea.esac.esa.int/archive/ and GAVO DC gaia.dr3lite, https://dc.g-vo.org/tap']:
    if a not in motion['attribution']: motion['attribution'].append(a)
(ROOT / 'data/stellar-motion.json').write_text(json.dumps(motion, ensure_ascii=False, indent=2) + '\n')
for e in examples: print(e['star'], e['arcsec'])
