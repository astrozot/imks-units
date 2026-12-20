"""Heliacal events from the Swiss Ephemeris, for tests/heliacal.mjs.

python tools/heliacal-reference.py ephe-dir
(development dependency: pyswisseph; ephe-dir holds sefstars.txt, from the
Swiss Ephemeris sources, for the stars; the planets use its built-in Moshier
ephemeris, valid from -3000 to 3000).

swe_heliacal_ut implements Schaefer's model of the limits of vision with the
parameters js/heliacal.js follows; the positions, the search and the
magnitudes differ (Saturn's rings, some stars), so the fixture keeps the
magnitudes it used. For stars and planets seen from Memphis, Babylon and
Rome: the first
event of each kind after 1 January (UT Julian days), without moonlight
(as js/heliacal.js by default), with its default conditions (36 years, Snellen ratio 1, 40% humidity, ISA pressure and
temperature).
"""
import json
import pathlib
import sys

import swisseph as swe

root = pathlib.Path(__file__).resolve().parents[1]
swe.set_ephe_path(sys.argv[1])
FLAG = swe.FLG_MOSEPH | swe.HELFLAG_HIGH_PRECISION | swe.HELFLAG_VISLIM_NOMOON
KINDS = {'rising': swe.HELIACAL_RISING, 'setting': swe.HELIACAL_SETTING,
         'evening first': swe.EVENING_FIRST, 'morning last': swe.MORNING_LAST}
PLACES = {'Memphis': (29.85, 31.25, 50), 'Babylon': (32.54, 44.42, 35), 'Rome': (41.9, 12.5, 20)}
PLANETS = {'mercury': swe.MERCURY, 'venus': swe.VENUS, 'mars': swe.MARS, 'jupiter': swe.JUPITER, 'saturn': swe.SATURN}
CASES = (
    [('Sirius', 'Memphis', y, k) for y in (-2500, -1300, 139, 2027) for k in ('rising', 'setting')]
    + [(s, 'Babylon', y, k) for s in ('Aldebaran', 'Spica', 'Arcturus', 'Regulus', 'Antares', 'Procyon', 'Alcyone')
       for y in (-600, -300) for k in ('rising', 'setting')]
    + [('Canopus', 'Memphis', -1300, 'rising'), ('Vega', 'Rome', 2027, 'rising'), ('Aldebaran', 'Rome', 2027, 'rising')]
    + [(p, 'Babylon', -568, k) for p in PLANETS for k in KINDS]
    + [(p, 'Rome', 2027, k) for p in PLANETS for k in KINDS]
)

rows = []
for name, where, year, kind in CASES:
    lat, lon, h = PLACES[where]
    start = swe.julday(year, 1, 1, 0, swe.GREG_CAL)
    try:
        r = swe.heliacal_ut(start, (lon, lat, h), (1013.25, 15, 40, 0), (36, 1, 1, 1, 0, 0),
                            name.capitalize() if name in PLANETS else name, KINDS[kind], FLAG)
    except swe.Error as e:
        print(name, where, year, kind, 'none:', e)
        continue
    # its magnitude then, as the Swiss Ephemeris has it
    mag = swe.pheno_ut(r[0], PLANETS[name], swe.FLG_MOSEPH)[4] if name in PLANETS else swe.fixstar_mag(name)[0]
    rows.append([name, where, lat, lon, h, kind, start, round(r[0], 5), round(mag, 3)])
    print(name, where, year, kind, swe.revjul(r[0], swe.GREG_CAL)[:3])
out = dict(source='Swiss Ephemeris %s swe_heliacal_ut (Moshier), by tools/heliacal-reference.py' % swe.version,
           columns='[object, place, latitude, longitude, height (m), kind, start (UT Julian day), event (UT Julian day), magnitude]',
           rows=rows)
(root / 'tests/fixtures/heliacal-swisseph.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')
print(len(rows), 'events written')
