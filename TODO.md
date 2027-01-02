# To do

## Planned

- Aer and Terra: test whether the terrain temperature correction still helps 7 or more days ahead (now whole for 4 days, fading over the 5th). First check which models the forecast archive has for day 7; spread the downloads to spare the Open-Meteo quota.
- Coelum: weekly and monthly almanac (the daily one is done).

## Small

- Perhaps remove `l` and `b` from the galactic grid
- Cross-check the radial velocities with SIMBAD (down on 23 December 2026); 121 stars still differ from XHIP by over 10 km/s. See [ACCURACY.md](ACCURACY.md#future-work-and-priorities).
- Monthly: refresh the IERS snapshot (last done on 23 December 2026) with `node tools/refresh-iers.mjs --write`, and `--static` and a deployment for the hosted copy.

## Waiting

- Terra: have the rock and geology texts checked by a geologist.
- Aer: optional MeteoHub login for Italian station data older than about 8–10 days; needs an account to test with.
- Aqua: harbour basins and marinas are shown as "depth unknown" (EMODnet's ~115 m grid cannot resolve them). Revisit if real basin depths become available: OSM dredged-area depths, port authority surveys, or open national data (e.g. SHOM HOMONIM in France; nothing open found for Italy in Dec 2026).
- Low priority, deferred: historical constellation artwork. Keep it out of the app for now; see [Hevelius findings and restart notes](work/hevelius-artwork.md).

## Longer term

- Coelum: event lists corrected for the terrain; more precise orbits of the planetary moons. See [ACCURACY.md](ACCURACY.md#future-work-and-priorities).
- Further checks of the local landscape; compare with PeakFinder.
