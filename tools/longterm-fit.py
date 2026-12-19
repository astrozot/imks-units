"""Fit js/longterm.js, the Sun, Moon and planets from -13000 to 17000, to DE441.

python tools/longterm-fit.py samples.npz grid.npz vsop87-dir [out.js]
(development dependencies: numpy, pyerfa; about 3 minutes on 8 cores).

samples.npz and grid.npz come from tools/de441-samples.py (random epochs and a
regular grid of 2^20 epochs); vsop87-dir holds VSOP87B.mer ... VSOP87B.nep
(ftp.imcce.fr/pub/ephem/planets/vsop87/), whose frequencies seed the planets.
The Moon's term list starts from the Meeus terms (below) and the Delaunay
terms of js/moonseries.js, and its planetary frequencies come from the latter.

Every series is a sum, over u = T / 150 (T in Julian centuries of TDB from
J2000) of Chebyshev polynomials, of a secular part and of terms
A(u) cos(phase) + B(u) sin(phase), A and B again Chebyshev series, so that the
amplitudes and phases of the terms follow DE441 over the 30,000 years.

Planets: heliocentric longitude, latitude (rad) and distance (au) in the
fixed VSOP87 ecliptic and equinox of J2000 (the frame of js/astro.js), of the
Earth's centre and of the system barycentres from Mars on. The longitude adds
the series to the VSOP87 mean longitude a + n tau (tau = T / 10). The phases
are f tau, the frequencies f (rad per millennium) found by frequency analysis
of the residuals on the grid, seeded by the largest terms of VSOP87B.

Moon: geocentric longitude, latitude (rad) and distance (km) in the plane of
the mean ecliptic of date of Vondrak et al. (2011) (ERFA ltpecl), turned from
the J2000 ecliptic about their common node, longitudes from the J2000 equinox.
The longitude adds the series to the mean longitude L of Meeus (Chapront's
ELP-2000/82 arguments) less the IAU 2006 general precession; the phases are
integer combinations of Meeus's D, M, M', F, or fixed frequencies (rad per
day) for the planetary terms.

Coefficients are written as integers: 1e-10 rad, 1e-10 au, 1e-4 km.
"""
import os
os.environ.setdefault('OMP_NUM_THREADS', '2')
os.environ.setdefault('VECLIB_MAXIMUM_THREADS', '2')
import itertools
import json
import pathlib
import re
import sys
from multiprocessing import Pool

import erfa
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[1]
AS = np.pi / 180 / 3600
SPAN = 150
ERAS = [(-13000, -6000), (-6000, -2000), (-2000, 1000), (1000, 3000), (3000, 6000), (6000, 10000), (10000, 17001)]
cheb = np.polynomial.chebyshev.chebvander

# VSOP87 J2000 ecliptic -> GCRS, as js/astro.js
toFK5 = np.array([[1, 0.000000440360, -0.000000190919], [-0.000000479966, 0.917482137087, -0.397776982902], [0, 0.397776982902, 0.917482137087]])
_x, _y, _z = -19.9e-3 * AS, -9.1e-3 * AS, 22.9e-3 * AS
VSOP_GCRS = np.array([[1, _z, -_y], [-_z, 1, _x], [_y, -_x, 1]]) @ toFK5
GCRS_VSOP = np.linalg.inv(VSOP_GCRS)
AU = 149597870.7
# VSOP87 mean longitudes (rad, rad per millennium)
MEAN = dict(mercury=(4.40260884240, 26087.9031415742), venus=(3.17614669689, 10213.2855462110), earth=(1.75347045953, 6283.0758499914),
            mars=(6.20347611291, 3340.6124266998), jupiter=(0.59954649739, 529.6909650946), saturn=(0.87401675650, 213.2990954380),
            uranus=(5.48129387159, 74.7815985673), neptune=(5.31188628676, 38.1330356378))
FILES = dict(mercury='mer', venus='ven', earth='ear', mars='mar', jupiter='jup', saturn='sat', uranus='ura', neptune='nep')
RADIUS = dict(mercury=.39, venus=.72, earth=1, mars=1.52, jupiter=5.2, saturn=9.55, uranus=19.2, neptune=30.1)
# periods above which a planet's terms get the full modulation (rad per millennium)
SLOW = dict(uranus=15, neptune=15)
EPS = 0.1 * AS  # pruning: the largest dropped tail of a term


def wrap(a):
    return (a + np.pi) % (2 * np.pi) - np.pi


def normal_solve(blocks, y, ridge=1e-14):
    """least squares from (design, rows) blocks, by the normal equations"""
    ATA = ATb = None
    for A, rows in blocks:
        if ATA is None:
            ATA = np.zeros((A.shape[1], A.shape[1])); ATb = np.zeros((A.shape[1],) + y.shape[1:])
        ATA += A.T @ A; ATb += A.T @ y[rows]
    P = ATA.shape[0]
    return np.linalg.solve(ATA + ridge * np.trace(ATA) / P * np.eye(P), ATb)


def chunks(rows, size=4000):
    return np.array_split(rows, max(1, rows.size // size))


def trim_terms(sec, blocks, terms, eps):
    """shorten each Chebyshev series while its dropped tail (sum of |coefficients|) stays below eps"""
    out = []
    for (key, J), (a, b) in zip(terms, blocks):
        tail = np.cumsum((np.abs(a) + np.abs(b))[::-1])[::-1]
        keep = next((k for k in range(J + 1) if tail[k] < eps), J + 1)
        if keep:
            out.append((key, keep - 1))
    J0 = -1
    if sec.size:
        tail = np.cumsum(np.abs(sec)[::-1])[::-1]
        J0 = max(0, next((k for k in range(sec.size) if tail[k] < eps), sec.size) - 1)
    return out, J0


def split(coef, terms, J0):
    """secular block, then (cos, sin) blocks per term"""
    i = J0 + 1; out = []
    for key, J in terms:
        out.append((coef[i:i + J + 1], coef[i + J + 1:i + 2 * J + 2])); i += 2 * J + 2
    return coef[:J0 + 1], out


# ---------------------------------------------------------------- planets
class PlanetData:
    def __init__(self, file, planet):
        d = np.load(file)
        self.T = d['T']; self.tau = self.T / 10; self.u = self.T / SPAN; self.yrs = 2000 + self.T * 100
        p = d[planet] @ GCRS_VSOP.T / AU
        L = np.arctan2(p[:, 1], p[:, 0]); self.R = np.linalg.norm(p, axis=1); B = np.arcsin(p[:, 2] / self.R)
        a, n = MEAN[planet]
        self.y = np.stack([wrap(L - a - n * self.tau), B, self.R], 1)


def planet_design(s, rows, terms, J0):
    cols = [cheb(s.u[rows], J0)] if J0 >= 0 else []
    for f, J in terms:
        V = cheb(s.u[rows], J); a = f * s.tau[rows]
        cols += [V * np.cos(a)[:, None], V * np.sin(a)[:, None]]
    return np.hstack(cols)


def planet_candidates(vsop, planet):
    rank = {}
    var = k = 0
    for line in open(os.path.join(vsop, 'VSOP87B.' + FILES[planet])):
        if 'VSOP87' in line:
            var = int(line.split('VARIABLE')[1].split()[0]) - 1; k = int(line.split('*T**')[1].split()[0]); continue
        A, C = float(line.split()[-3]), float(line.split()[-1])
        if C:
            key = round(C, 3)
            rank[key] = rank.get(key, 0) + abs(A) * max(1, 15 ** k) / (RADIUS[planet] if var == 2 else 1)
    return rank


def fit_planet(job):
    planet, samples, grid, vsop = job
    r = PlanetData(samples, planet); g = PlanetData(grid, planet)
    rows = np.sort(np.random.default_rng(1).choice(r.T.size, 80000, replace=False))
    slow = SLOW.get(planet, 50)
    degree = lambda f, a: 24 if f < slow else int(np.clip(round(4 + 3 * np.log10(max(a, 1e-3))), 2, 24))
    w = np.array([1, 1, 1 / r.R.mean()])  # distance weighted as an angle
    rank = planet_candidates(vsop, planet)
    terms = [(f, degree(f, rank[f] / AS)) for f in sorted(rank, key=lambda f: -rank[f])[:30]]
    J0 = 24

    def solve(terms):
        return normal_solve(((planet_design(r, c, terms, J0), c) for c in chunks(rows)), r.y * w) / w

    def residual(s, terms, coef):
        out = np.empty_like(s.y)
        for c in chunks(np.arange(s.T.size)):
            out[c] = s.y[c] - planet_design(s, c, terms, J0) @ coef
        out[:, 2] /= s.R
        return out

    for it in range(12):  # frequency analysis: add the largest residual peaks
        coef = solve(terms)
        e = residual(g, terms, coef)
        freqs = 2 * np.pi * np.fft.rfftfreq(g.T.size, g.tau[1] - g.tau[0]); df = freqs[1]
        power = sum(np.abs(np.fft.rfft(e[:, c])) ** 2 for c in range(3))
        power[:3] = 0; power[freqs > 1e5] = 0
        for f, J in terms:
            k = int(round(f / df)); half = int(np.ceil(J / 15 / df)) + 1; power[max(0, k - half): k + half + 1] = 0
        for _ in range(12):
            k = int(np.argmax(power))
            if power[k] == 0: break
            a, b, c = np.log(power[k - 1: k + 2] + 1e-300)
            shift = 0.5 * (a - c) / (a - 2 * b + c) if a - 2 * b + c else 0
            terms.append((freqs[k] + shift * df, degree(freqs[k], np.sqrt(power[k]) * 2 / g.T.size / AS)))
            power[max(0, k - 3): k + 4] = 0
    coef = solve(terms)
    # prune each coordinate separately, refitting twice
    result = []
    for c in range(3):
        scale = 1 if c < 2 else r.R.mean()
        y = r.y[:, c] / scale
        cterms, cJ0, ccoef = terms, J0, coef[:, c] / scale
        for _ in range(2):
            sec, blocks = split(ccoef, cterms, cJ0)
            cterms, cJ0 = trim_terms(sec, blocks, cterms, EPS)
            ccoef = normal_solve(((planet_design(r, ch, cterms, cJ0), ch) for ch in chunks(rows)), y)
        err = np.empty(r.T.size)
        for ch in chunks(np.arange(r.T.size)):
            err[ch] = y[ch] - planet_design(r, ch, cterms, cJ0) @ ccoef
        if c == 2: err = err * scale / r.R
        result.append(dict(terms=cterms, J0=cJ0, coef=ccoef * scale,
                           errors=[float(np.abs(err[(r.yrs >= a) & (r.yrs < b)]).max() / AS) for a, b in ERAS]))
    print(planet, [f'{max(x["errors"]):.2f}"' for x in result], flush=True)
    return planet, result


# ---------------------------------------------------------------- Moon
def meeus_args(T):
    """L (less the general precession), D, M, M', F, radians"""
    L = 218.3164477 + 481267.88123421 * T - 0.0015786 * T**2 + T**3 / 538841 - T**4 / 65194000 - (5028.796195 * T + 1.1054348 * T**2) / 3600
    D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T**2 + T**3 / 545868 - T**4 / 113065000
    M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T**2 + T**3 / 24490000
    Mp = 134.9633964 + 477198.8675055 * T + 0.0087414 * T**2 + T**3 / 69699 - T**4 / 14712000
    F = 93.272095 + 483202.0175233 * T - 0.0036539 * T**2 - T**3 / 3526000 + T**4 / 863310000
    return np.radians(np.stack([L, D, M, Mp, F]))


def to_ecliptic_plane(k, v):
    """rotate vectors v about the node of the pole k on the J2000 ecliptic, taking k to z"""
    s = np.hypot(k[:, 0], k[:, 1]); c = k[:, 2]
    n = np.stack([-k[:, 1], k[:, 0], np.zeros_like(c)], 1) / np.where(s > 0, s, 1)[:, None]
    return v * c[:, None] - np.cross(n, v) * s[:, None] + n * (n * v).sum(1)[:, None] * (1 - c[:, None])


class MoonData:
    def __init__(self, file):
        d = np.load(file)
        self.T = d['T']; self.u = self.T / SPAN; self.yrs = 2000 + self.T * 100
        p = to_ecliptic_plane(erfa.ltpecl(2000 + self.T * 100) @ GCRS_VSOP.T, d['moon'] @ GCRS_VSOP.T)
        r = np.linalg.norm(p, axis=1)
        self.args = meeus_args(self.T)
        self.y = np.stack([wrap(np.arctan2(p[:, 1], p[:, 0]) - self.args[0]), np.arcsin(p[:, 2] / r), r], 1)


def moon_phase(s, rows, key):
    if len(key) == 1:
        return key[0] * s.T[rows] * 36525
    d, m, mp, f = key
    a = s.args[:, rows]
    return d * a[1] + m * a[2] + mp * a[3] + f * a[4]


def moon_design(s, rows, terms, J0):
    cols = [cheb(s.u[rows], J0)] if J0 >= 0 else []
    for key, J in terms:
        V = cheb(s.u[rows], J); x = moon_phase(s, rows, key)
        cols += [V * np.cos(x)[:, None], V * np.sin(x)[:, None]]
    return np.hstack(cols)


# multipliers of D, M, M', F of the Meeus lunar terms (Astronomical Algorithms,
# tables 47.A and 47.B)
MEEUS_LR = [
    (0, 0, 1, 0), (2, 0, -1, 0), (2, 0, 0, 0), (0, 0, 2, 0), (0, 1, 0, 0), (0, 0, 0, 2),
    (2, 0, -2, 0), (2, -1, -1, 0), (2, 0, 1, 0), (2, -1, 0, 0), (0, 1, -1, 0), (1, 0, 0, 0),
    (0, 1, 1, 0), (2, 0, 0, -2), (0, 0, 1, 2), (0, 0, 1, -2), (4, 0, -1, 0), (0, 0, 3, 0),
    (4, 0, -2, 0), (2, 1, -1, 0), (2, 1, 0, 0), (1, 0, -1, 0), (1, 1, 0, 0), (2, -1, 1, 0),
    (2, 0, 2, 0), (4, 0, 0, 0), (2, 0, -3, 0), (0, 1, -2, 0), (2, 0, -1, 2), (2, -1, -2, 0),
    (1, 0, 1, 0), (2, -2, 0, 0), (0, 1, 2, 0), (0, 2, 0, 0), (2, -2, -1, 0), (2, 0, 1, -2),
    (2, 0, 0, 2), (4, -1, -1, 0), (0, 0, 2, 2), (3, 0, -1, 0), (2, 1, 1, 0), (4, -1, -2, 0),
    (0, 2, -1, 0), (2, 2, -1, 0), (2, 1, -2, 0), (2, -1, 0, -2), (4, 0, 1, 0), (0, 0, 4, 0),
    (4, -1, 0, 0), (1, 0, -2, 0),
]
MEEUS_B = [
    (0, 0, 0, 1), (0, 0, 1, 1), (0, 0, 1, -1), (2, 0, 0, -1), (2, 0, -1, 1), (2, 0, -1, -1),
    (2, 0, 0, 1), (0, 0, 2, 1), (2, 0, 1, -1), (0, 0, 2, -1), (2, -1, 0, -1), (2, 0, -2, -1),
    (2, 0, 1, 1), (2, 1, 0, -1), (2, -1, -1, 1), (2, -1, 0, 1), (2, -1, -1, -1), (0, 1, -1, -1),
    (4, 0, -1, -1), (0, 1, 0, 1), (0, 0, 0, 3), (0, 1, -1, 1), (1, 0, 0, 1), (0, 1, 1, 1),
    (0, 1, 1, -1), (0, 1, 0, -1), (1, 0, 0, -1), (0, 0, 3, 1), (4, 0, 0, -1), (4, 0, -1, 1),
]


def js_tables():
    src = (ROOT / 'js/moonseries.js').read_text()
    src = src[src.index('{'):src.rindex('}') + 1]
    src = re.sub(r',(\s*[}\]])', r'\1', re.sub(r'([{,]\s*)([a-z]+):', r'\1"\2":', src))
    series = json.loads(src)
    return MEEUS_LR, MEEUS_B, series


def fit_moon(samples):
    s = MoonData(samples)
    rng = np.random.default_rng(2)
    rows = np.sort(rng.choice(s.T.size, 120000, replace=False)); probe = np.sort(rng.choice(s.T.size, 40000, replace=False))
    every = np.arange(s.T.size)
    LR, B, series = js_tables()

    def delaunay(c, unit):
        d = np.array(series[c]['delaunay']).reshape(-1, 6)
        return [tuple(int(v) for v in row[:4]) for row in d if np.hypot(row[4], row[5]) / unit > 0.1]

    def merged(*lists):
        seen, out = set(), []
        for t in itertools.chain(*lists):
            if t not in seen and any(t): seen.add(t); out.append(t)
        return out
    pool_all = {0: [], 1: []}
    for t in itertools.product(range(-6, 7), range(-3, 4), range(-5, 6), range(-5, 6)):
        if any(t) and next(x for x in t if x) > 0:
            pool_all[t[3] % 2].append(t)
    degree = lambda a, top: int(np.clip(round(3 + 3 * np.log10(max(a, 1e-3))), 1, top))
    result = {}
    for c, (name, start, unit, J0) in enumerate([('lon', merged(LR, delaunay('lon', AS)), AS, 30),
                                                  ('lat', merged(B, delaunay('lat', AS)), AS, -1),
                                                  ('dist', merged(LR, delaunay('dist', 1)), 384400 * AS, 16)]):
        y = s.y[:, c]

        def solve(terms, J0=J0):
            return normal_solve(((moon_design(s, ch, terms, J0), ch) for ch in chunks(rows, 3000)), y)

        def residual(terms, coef, J0=J0):
            out = np.empty(s.T.size)
            for ch in chunks(every, 3000):
                out[ch] = y[ch] - moon_design(s, ch, terms, J0) @ coef
            return out
        # starting amplitudes near the present
        near = np.where(np.abs(s.T) < 10)[0]
        th = np.array([moon_phase(s, near, t) for t in start])
        A = np.hstack([np.cos(th).T, np.sin(th).T, np.ones((near.size, 1))])
        k = np.linalg.lstsq(A, y[near], rcond=None)[0]
        terms = [(t, degree(a, 16)) for t, a in zip(start, np.hypot(k[:len(start)], k[len(start):2 * len(start)]) / unit)]
        # matching pursuit over small combinations of D, M, M', F
        pool = [t for t in pool_all[1 if name == 'lat' else 0] if t not in set(start)]
        thp = np.array([moon_phase(s, probe, t) for t in pool])
        for _ in range(3):
            e = residual(terms, solve(terms))[probe]
            score = 2 * np.hypot(np.cos(thp) @ e, np.sin(thp) @ e) / probe.size / unit
            best = np.argsort(-score)[:30]
            terms += [(pool[i], degree(score[i], 16)) for i in best]
            keep = np.setdiff1d(np.arange(len(pool)), best); pool = [pool[i] for i in keep]; thp = thp[keep]
        # planetary terms at the fixed frequencies of moonseries.js
        f = np.array(series[name]['fixed']).reshape(-1, 3)
        amp = np.hypot(f[:, 1], f[:, 2]) / (AS if name != 'dist' else 384400 * AS)
        terms += [((w,), degree(a, 8)) for w, a in zip(f[:, 0], amp) if a > 0.3]
        coef = solve(terms)
        for _ in range(2):
            sec, blocks = split(coef, terms, J0)
            terms, J0 = trim_terms(sec, blocks, terms, EPS * (unit / AS))
            coef = solve(terms, J0)
        err = residual(terms, coef, J0) / unit
        result[name] = dict(terms=terms, J0=J0, coef=coef, errors=[float(np.abs(err[(s.yrs >= a) & (s.yrs < b)]).max()) for a, b in ERAS])
        print('moon', name, f'{max(result[name]["errors"]):.2f}"', flush=True)
    return result


# ---------------------------------------------------------------- output
def integers(values, scale):
    return ','.join(str(int(round(v * scale))) for v in values)


def series_js(entry, scale, digits):
    """[J0+1, secular..., then per term: key..., n, cos[n]..., sin[n]...]"""
    sec, blocks = split(entry['coef'], entry['terms'], entry['J0'])
    parts = [str(sec.size)] + ([integers(sec, scale)] if sec.size else [])
    for (key, J), (a, b) in zip(entry['terms'], blocks):
        keys = key if isinstance(key, (tuple, list)) else (key,)
        head = ','.join(format(k, f'.{digits}g') if isinstance(k, float) else str(int(k)) for k in keys)
        parts.append(f'{head},{J + 1},{integers(a, scale)},{integers(b, scale)}')
    return '[' + ','.join(parts) + ']'


def write(out, planets, moon):
    def era(errors):
        return ', '.join(f'{a}..{b} {e:.1f}"' for (a, b), e in zip(ERAS, errors)).replace('17001', '17000')
    lines = ['// Long-term ephemeris of the Sun, the Moon and the planets for the years',
             '// −13000 to 17000, fitted to JPL DE441 by tools/longterm-fit.py (from',
             '// tools/de441-samples.py). Do not edit. Largest differences from DE441',
             '// over random epochs, by era (longitude, latitude, distance as an angle):']
    for p, res in planets.items():
        lines.append(f'// {p}: ' + ' / '.join(f'{max(x["errors"]):.1f}"' for x in res))
    lines.append('// moon: ' + ' / '.join(f'{max(moon[c]["errors"]):.1f}"' for c in ('lon', 'lat', 'dist')))
    lines += ['// Each series: the count of secular Chebyshev coefficients and those,',
              '// then for each term its key (a frequency, or the multipliers of D, M,',
              "// M', F), the count n and n cosine and n sine Chebyshev coefficients of",
              '// its amplitude. Chebyshev polynomials of u = T / SPAN, T in Julian',
              '// centuries of TT from J2000. Coefficients are integers: 1e-10 rad,',
              '// 1e-10 au, 1e-4 km.', '',
              f'export const SPAN = {SPAN};', '',
              '// Planets: frequencies in rad per millennium; heliocentric longitude =',
              '// mean longitude a + n tau + series (tau = T / 10), latitude, distance (au),',
              '// in the VSOP87 ecliptic and equinox of J2000.',
              'export const PLANETS = {']
    for p, res in planets.items():
        a, n = MEAN[p]
        lines.append(f'  {p}: {{ mean: [{a}, {n}],')
        for name, entry in zip(('lon', 'lat', 'dist'), res):
            lines.append(f'    {name}: {series_js(entry, 1e10, 13)},')
        lines.append('  },')
    lines += ['};', '',
              '// The Moon: geocentric, in the plane of the mean ecliptic of date',
              '// (Vondrák et al. 2011), turned from the J2000 ecliptic about their node.',
              "// Longitude = Meeus's L less the general precession + series. Lunar terms",
              "// have four integer multipliers of D, M, M', F; planetary terms one",
              '// frequency in rad per day. Distance in km.',
              'export const MOON = {']
    for name, scale in (('lon', 1e10), ('lat', 1e10), ('dist', 1e4)):
        lines.append(f'  {name}: {series_js(moon[name], scale, 15)},')
    lines += ['};', '']
    pathlib.Path(out).write_text('\n'.join(lines))
    report = dict(planets={p: [x['errors'] for x in res] for p, res in planets.items()},
                  moon={c: moon[c]['errors'] for c in ('lon', 'lat', 'dist')}, eras=ERAS)
    print(json.dumps(report))


if __name__ == '__main__':
    samples, grid, vsop = sys.argv[1:4]
    out = sys.argv[4] if len(sys.argv) > 4 else str(ROOT / 'js/longterm.js')
    with Pool(8) as pool:
        moon_job = pool.apply_async(fit_moon, (samples,))
        planets = dict(pool.map(fit_planet, [(p, samples, grid, vsop) for p in MEAN]))
        moon = moon_job.get()
    write(out, planets, moon)
