"""The barycentres and masses of the binaries in js/binarydata.js, from the
catalogue rows and papers in data/binary-barycentre-sources.json.

python tools/binary_barycentres.py           rewrites js/binarydata.js
python tools/binary_barycentres.py --check   says whether it is up to date

Methods: published (a paper's own barycentre); gaiaPair (both stars in Gaia
DR3, weighted by mass); hipparcosPrimary (the primary in Hipparcos, freed of
its motion about the barycentre with the USNO orbit); centreAndSecondary
(Sirius: the centre of mass in Hipparcos, and that from Sirius B in Gaia, 25
years later); tychoPair (both in Tycho-2, whose long baseline gives the
motion). ρ Ophiuchi and the other reviewed pairs have their own sources.
"""
import json
import math
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from binary_expansion import R, centre_from_primary, relative_vector

ROOT = pathlib.Path(__file__).resolve().parents[1]
julian = lambda year: 2451545 + (year - 2000) * 365.25


def velocity(orbit, jd):
    """B from A: mas/yr toward east and north."""
    a, b = relative_vector(orbit, jd - 36.525), relative_vector(orbit, jd + 36.525)
    return [(b[k] - a[k]) / .2 * 1000 for k in (1, 0)]


def between(a, b, f):
    """The direction a share f of the way from a to b."""
    unit = lambda s: [math.cos(s['dec'] * R) * math.cos(s['ra'] * R), math.cos(s['dec'] * R) * math.sin(s['ra'] * R), math.sin(s['dec'] * R)]
    v = [(1 - f) * x + f * y for x, y in zip(unit(a), unit(b))]
    return math.atan2(v[1], v[0]) / R % 360, math.atan2(v[2], math.hypot(v[0], v[1])) / R


def masses_of(cfg, orbit, magnitudes, parallax):
    total = (orbit[6] / parallax * 1000) ** 3 / (orbit[0] / 365.25) ** 2
    if 'massFraction' in cfg:
        return [round(total * (1 - cfg['massFraction']), 3), round(total * cfg['massFraction'], 3)]
    if cfg['masses'] == 'luminosity':
        return [round(10 ** (-.1 * (m + 5 * math.log10(parallax / 100) - 4.74)), 2) for m in magnitudes]
    return cfg['masses']


def parallax_of(cfg):
    if cfg['method'] == 'published': return cfg['published']['parallax'], cfg['published']['errors'][1]
    if 'systemic' in cfg: return cfg['systemic']['parallax'], cfg['systemic']['errors'][1]
    if 'parallax' in cfg: return cfg['parallax'], cfg['parallaxError']
    if 'gaia' in cfg:
        # A solution disturbed by the orbit or the neighbour counts less.
        w = [1 / (s['parallax_error'] * max(1, s['ruwe'])) ** 2 for s in cfg['gaia']]
        mean = sum(a * s['parallax'] for a, s in zip(w, cfg['gaia'])) / sum(w)
        return mean, max(sum(w) ** -.5, abs(cfg['gaia'][0]['parallax'] - cfg['gaia'][1]['parallax']) / 2)
    return cfg['hipparcos']['parallax'], cfg['hipparcos']['parallax_error']


def barycentre(cfg, orbit, magnitudes):
    """→ barycentre, masses"""
    parallax, e_parallax = parallax_of(cfg)
    masses = masses_of(cfg, orbit, magnitudes, parallax)
    f = masses[1] / sum(masses)
    letters = {'published': 'A', 'gaiaPair': 'G', 'hipparcosPrimary': 'H', 'centreAndSecondary': 'H', 'tychoPair': 'A'}[cfg['method']]
    if cfg['method'] == 'published':
        p = cfg['published']
        b = dict(epoch=p['epoch'], ra=p['ra'], dec=p['dec'], pmra=p['pmra'], pmdec=p['pmdec']); e_pm, _, e_rv = p['errors']; rv = p['rv']
    else:
        rv, e_rv = cfg['rv'], cfg['rvError']
    if cfg['method'] == 'gaiaPair':
        a, c = cfg['gaia']
        ra, dec = between(a, c, f)
        b = dict(epoch=julian(2016), ra=ra, dec=dec, pmra=(1 - f) * a['pmra'] + f * c['pmra'], pmdec=(1 - f) * a['pmdec'] + f * c['pmdec'])
        # What the difference from the orbit's relative motion would do.
        v = velocity(orbit, b['epoch'])
        e_pm = math.hypot(c['pmra'] - a['pmra'] - v[0], c['pmdec'] - a['pmdec'] - v[1]) / 2
    elif cfg['method'] == 'hipparcosPrimary':
        h = cfg['hipparcos']; jd = julian(1991.25)
        assert h['astroRef'] == 'A', 'the catalogue gives the primary'
        ra, dec = centre_from_primary(h['ra'], h['dec'], orbit, masses, jd)
        if 'systemic' in cfg:
            s = cfg['systemic']; pm = [s['pmra'], s['pmdec']]; e_pm = s['errors'][0]
        else:
            # The primary's motion is known from a paper's masses to some
            # percent of the orbital velocity.
            v = velocity(orbit, jd); pm = [h['pmra'] + f * v[0], h['pmdec'] + f * v[1]]
            e_pm = math.hypot(h['pmra_error'], h['pmdec_error'], .05 * math.hypot(*v))
        b = dict(epoch=jd, ra=ra, dec=dec, pmra=pm[0], pmdec=pm[1])
    elif cfg['method'] == 'centreAndSecondary':
        h, (g,) = cfg['hipparcos'], cfg['gaia']; jd, years = julian(2016), 24.75
        assert h['astroRef'] == '+', 'the catalogue gives the centre of mass'
        # From B instead of A: the other way round, with the masses swapped.
        ra, dec = centre_from_primary(g['ra'], g['dec'], orbit[:4] + [orbit[4] + math.pi] + orbit[5:], masses[::-1], jd)
        # The proper motion that leads from one to the other, in 2016.
        v = [(ra - h['ra']) * 3.6e6 / years * math.cos((dec + h['dec']) / 2 * R), (dec - h['dec']) * 3.6e6 / years]
        b = dict(epoch=jd, ra=ra, dec=dec, pmra=v[0], pmdec=v[1]); e_pm = 3
    elif cfg['method'] == 'tychoPair':
        t = cfg['tycho2']; ra, dec = between(*t['components'], f)
        b = dict(epoch=julian(t['epoch']), ra=ra, dec=dec, pmra=t['pmra'], pmdec=t['pmdec']); e_pm = t['pmError']
    digits = lambda v, n: round(v, n)
    b = dict(distance=1000 / parallax, epoch=b['epoch'], ra=digits(b['ra'], 11), dec=digits(b['dec'], 11), rv=rv, pmra=digits(b['pmra'], 3), pmdec=digits(b['pmdec'], 3),
             errors=[digits(e_pm, 2), digits(e_parallax, 3), e_rv], sources=letters + 'A')
    if 'rvSource' in cfg: b['rvSource'] = cfg['rvSource']
    return b, masses


def apply(systems):
    sources = json.loads((ROOT / 'data/binary-barycentre-sources.json').read_text())['systems']
    for s in systems:
        cfg = sources.get(s['name'])
        if not cfg: continue
        s['barycentre'], s['masses'] = barycentre(cfg, s['orbit'], [c['mag'] for c in s['components']])
        s['massRatioNote'] = cfg['massSource']
        s['sources'] = ['https://crf.usno.navy.mil/data_products/WDS/orb6/orb6orbits.txt', 'data/binary-barycentre-sources.json', *cfg.get('sources', [])]
    return systems


if __name__ == '__main__':
    path = ROOT / 'js/binarydata.js'; raw = path.read_text(); start = raw.index('[\n')
    made = raw[:start] + json.dumps(apply(json.loads(raw[start:raw.rindex(']') + 1])), ensure_ascii=False, indent=2) + ';\n'
    if '--check' in sys.argv: sys.exit(None if made == raw else 'js/binarydata.js is not what the sources give')
    path.write_text(made)
