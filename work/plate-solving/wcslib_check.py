# astropy (wcslib) and PyAVM on the WCS Coelum saves, for wcslib.mjs.
#
#   python -I wcslib_check.py <folder> <count>
#
# For each case k < count, <folder>/c<k>.json { header (FITS cards, as
# js/avm.js fitsHeader writes them), jpeg (a JPEG with the AVM packet),
# pixels [[X, Y]] (FITS, 1 at the first pixel's centre), directions
# [[ra, dec]] } → <folder>/c<k>-astropy.json with, for the header and for
# PyAVM's WCS from the JPEG (its full FITS header, and its basic Spatial
# fields): sky [[ra, dec]] at the pixels and pixels [[X, Y]] of the
# directions. The header's pixels come both from astropy's inversion of
# SIP's A, B (all_world2pix) and from its AP, BP (sip_foc2pix).
import json
import sys
import warnings

import numpy as np
from astropy.io import fits
from astropy.wcs import WCS
from pyavm import AVM

folder, count = sys.argv[1], int(sys.argv[2])
for k in range(count):
    c = json.load(open(f'{folder}/c{k}.json'))
    pix = np.array(c['pixels'], dtype=float)
    dirs = np.array(c['directions'], dtype=float)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        header = fits.Header.fromstring(c['header'])
        for card in header.cards:
            card.verify('exception')
        w = WCS(header)
    ok = not caught and (w.sip is not None) == ('-SIP' in header['CTYPE1'])

    def both(w):
        return {
            'sky': w.all_pix2world(pix, 1).tolist(),
            'pixels': w.all_world2pix(dirs, 1, tolerance=1e-9, maxiter=200, quiet=True).tolist(),
        }

    out = {'header': both(w), 'header_ok': bool(ok), 'warnings': [str(x.message) for x in caught]}
    if w.sip is not None and w.sip.ap is not None:
        # (astropy's sip_foc2pix takes the focal plane from CRPIX)
        out['header']['pixelsAP'] = w.sip_foc2pix(w.wcs_world2pix(dirs, 1) - w.wcs.crpix, 1).tolist()
    avm = AVM.from_image(c['jpeg'])
    out['quality'] = avm.Spatial.Quality
    with warnings.catch_warnings():
        warnings.simplefilter('ignore')
        out['avmFull'] = both(avm.to_wcs(use_full_header=True))
        out['avmBasic'] = both(avm.to_wcs(use_full_header=False))
    json.dump(out, open(f'{folder}/c{k}-astropy.json', 'w'))
