# astrometry.net's solution of a photo, for astrometry.mjs: its own star
# detection (SEP, the SExtractor library) on the grey pixels, then the
# astrometry.net solver (the `astrometry` Python package, which bundles it)
# with the 4100 index series (Tycho-2), blind: no position, only a scale
# range. The WCS it fits (TAN-SIP) is evaluated with astropy (wcslib).
#
#   python -I astrometry_net.py <request.json> <answer.json>
#
# request: { gray (raw 8-bit file, width × height, rows from the top),
#   width, height, index (folder of index-41xx.fits), scale [lo, hi]
#   (″/px), stars (how many detections to find), configs [{ stars (how
#   many of them to give the solver), noise (its positional noise, px),
#   sip (order) }]: one solve each, radius (px, for its own score),
#   points [[X, Y]], directions [[ra, dec]] (degrees) }
# answer: { detections [[X, Y]] (brightest first), solutions: [{ config,
#   ok, seconds, header {card: value}, logodds, own { n, rms } (the index
#   stars it found in the field against the nearest detection, within
#   radius), sky [[ra, dec]] at the points, pixels [[X, Y]] of the
#   directions }] }
#
# Pixels are FITS ones, 1 at the first pixel's centre, Y down as stored:
# the detections are given to the solver so (SEP's 0-based centres + 1),
# and its WCS takes them with origin 1.
import json
import pathlib
import sys
import time
import warnings

import numpy as np
import sep
import astrometry
from astropy.io import fits
from astropy.wcs import WCS, FITSFixedWarning

warnings.simplefilter('ignore', FITSFixedWarning)
req = json.load(open(sys.argv[1]))
W, H = req['width'], req['height']
g = np.fromfile(req['gray'], dtype=np.uint8).reshape(H, W)
# The tone curve undone (sRGB ≈ γ 2.2), as for any star finder.
lin = np.ascontiguousarray(1000.0 * (g / 255.0) ** 2.2, dtype=np.float32)
bkg = sep.Background(lin, bw=64, bh=64, fw=3, fh=3)
data = lin - bkg.back()
sep.set_extract_pixstack(2_000_000)
objects = sep.extract(data, 5.0, err=bkg.rms(), minarea=3, deblend_cont=0.005)
# Point sources: not saturated blobs, not long (edges, wires, trails).
keep = (objects['flag'] & 0x04 == 0) & (objects['b'] > 0.4 * objects['a']) & (objects['npix'] < 2000)
objects = objects[keep]
objects = objects[np.argsort(-objects['flux'])][: req.get('stars', 400)]
# Windowed centroids (SExtractor's XWIN, YWIN).
sig = 2.0 / 2.35 * np.maximum(1.0, np.sqrt(objects['a'] * objects['b']))
x, y, _ = sep.winpos(data, objects['x'], objects['y'], sig)
stars = np.column_stack([x + 1.0, y + 1.0])
pts = np.array(req['points'], dtype=float).reshape(-1, 2)
dirs = np.array(req['directions'], dtype=float).reshape(-1, 2)

index = sorted(pathlib.Path(req['index']).glob('index-41*.fits'))
answer = {'detections': stars.tolist(), 'solutions': []}
with astrometry.Solver(index) as solver:
    for config in req['configs']:
        t0 = time.time()
        solution = solver.solve(
            stars=stars[: config['stars']].tolist(),
            size_hint=astrometry.SizeHint(*req['scale']),
            position_hint=None,
            solution_parameters=astrometry.SolutionParameters(sip_order=config['sip'], positional_noise_pixels=config['noise'], logodds_callback=lambda l: astrometry.Action.STOP if l and max(l) > 100 else astrometry.Action.CONTINUE),
        )
        out = {'config': config, 'ok': solution.has_match(), 'seconds': time.time() - t0}
        if solution.has_match():
            m = solution.best_match()
            w = WCS(fits.Header(fits.Card(k, v[0], v[1]) for k, v in m.wcs_fields.items()))
            px = w.all_world2pix(np.array([[s.ra_deg, s.dec_deg] for s in m.stars]), 1, quiet=True)
            d = np.hypot(px[:, None, 0] - stars[None, :, 0], px[:, None, 1] - stars[None, :, 1]).min(axis=1)
            near = d < req['radius']
            out.update({
                'header': {k: v[0] for k, v in m.wcs_fields.items()},
                'logodds': m.logodds,
                'own': {'n': int(near.sum()), 'rms': float(np.sqrt((d[near] ** 2).mean())) if near.any() else None},
                'sky': w.all_pix2world(pts, 1).tolist() if len(pts) else [],
                'pixels': w.all_world2pix(dirs, 1, tolerance=1e-6, maxiter=100, quiet=True).tolist() if len(dirs) else [],
            })
        answer['solutions'].append(out)
json.dump(answer, open(sys.argv[2], 'w'))
