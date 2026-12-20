"""Long-term frames for the reference tools (development dependency: pyerfa).

Far from J2000 the app uses the long-term precession of Vondrák, Capitaine
and Wallace (2011) with IAU 2000A nutation, and the CIO locator integrated
along that pole. These helpers compute them independently of the app.
"""
import erfa
import numpy as np


def long_term_npb(tt, nutation=None):
    """Long-term bias-precession with IAU 2000A nutation (GCRS to true of
    date), or with the nutation angles (dpsi, deps; radians) given."""
    epoch = 2000 + (tt - 2451545) / 365.25
    pole, ecliptic = erfa.ltpequ(epoch), erfa.ltpecl(epoch)
    dpsi, deps = erfa.nut06a(tt, 0.0) if nutation is None else nutation
    return erfa.numat(np.arccos(np.sum(pole * ecliptic, axis=-1)), dpsi, deps) @ erfa.ltpb(epoch)


def long_term_s(tt, step=0.5, chunk=200000):
    """The CIO locator integrated along the long-term CIP from J2000 to tt."""
    s = erfa.s06(2451545.0, 0.0, *erfa.bpn2xy(erfa.pnm06a(2451545.0, 0.0)))
    n = int(round(abs(tt - 2451545) / step))
    h = (tt - 2451545) / n
    previous = None
    for start in range(0, n + 1, chunk):
        jd = 2451545 + h * np.arange(start, min(n, start + chunk) + 1)
        m = long_term_npb(jd)
        x, y, z = m[:, 2, 0], m[:, 2, 1], m[:, 2, 2]
        if previous is not None:
            x, y, z = (np.concatenate(([p], q)) for p, q in zip(previous, (x, y, z)))
        mid = lambda a: (a[1:] + a[:-1]) / 2
        s -= np.sum((mid(x) * np.diff(y) - mid(y) * np.diff(x)) / (1 + mid(z)))
        previous = (x[-1], y[-1], z[-1])
        if jd[-1] == jd[0] or start + chunk >= n:
            break
    return s
