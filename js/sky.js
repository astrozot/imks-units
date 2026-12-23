// The Sun, the Moon, the planets and the stars in the interpreter: sun(t,
// place), sunrise(t, place), altaz("Mars", t, place), altaz("Vega", t,
// place)…, where the place is (latitude, longitude), (latitude, longitude,
// height), a name ("Milan"), or the location of the settings
// (env.location). The astronomy is in astro.js, the names in lookup.js.

import { MIN_SKY_YEAR, MAX_SKY_YEAR, limitTime } from './coelumtime.js';
import { Q, UnitError, dimEq } from "./units.js";
import { UNum, ufuncs, atan2 } from "./unum.js";
import { isDate, dateQ, yearArg } from "./dates.js";
import { findObject, findPlace } from "./lookup.js";
import { catalogError } from "./starmotion.js";
import { OCC_MAG, lunarOccultationsNow } from "./occultations.js";
import { heliacalEvent, HELIACAL_KINDS } from "./heliacal.js";
import { alignmentSearch } from "./alignment.js";
import { horizonEvent, horizonDeclination, declinationEvent, lunarStandstill, standstillAzimuths, refraction, unrefract } from "./archaeo.js";
import { conjunction, opposition, occultation, occultationTrack, orbitDrift, orbitLimits, orbitRange, orbitYears, satellitePasses, horizontal, equatorial, topocentric, apparentEcliptic, apparentFrame, centuries, aspect, magnitude, diameter, transit, moons, moonsInRange, moonSpan, planetDisk, moonEvents, planetOf, lunarEclipse, lunarDiagram, solarEclipse, solarLocal, eclipseTrack, riseSet, nextPhase, moonPhase, siderealTime, season, deltaTError } from "./astro.js";

const RAD = Math.PI / 180;
// the functions that take a place, (latitude, longitude): their lists
// are not taken elementwise
const SKY_FNS = ["coelum", "place", "passes", "sunday", "sun", "moon", "sunrise", "sunset", "noon", "moonrise", "moonset", "lst", "altaz", "radec", "dist", "diam", "rising", "setting", "transit", "solareclipse", "lunareclipse", "conjunction", "opposition", "occultation", "occultations", "riseaz", "setaz", "horizondec", "decaz", "standstill", "heliacal", "alignment"];
// the coordinate functions, whose points are lists (lon, lat)
const COORD_FNS = ["horizondec", "eq2hor", "hor2eq", "eq2ecl", "ecl2eq", "eq2gal", "gal2eq", "precess", "sep", "pa"];
// the functions whose first argument is the name of a body (a star or
// another object too, for most)
const BODY_FNS = ["passes", "altaz", "radec", "ecl", "dist", "mag", "illum", "elong", "diam", "rising", "setting", "riseaz", "setaz", "heliacal", "transit", "moons", "moonpos", "moonevents", "conjunction", "opposition", "occultation"];
const BODIES = ["sun", "moon", "mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune"];
// the planets with moons in moons.js
const MOON_PLANETS = ["mars", "jupiter", "saturn", "uranus", "neptune"];

// Errors of the apparent geocentric positions (arcseconds), from the
// comparison with JPL Horizons over 1600 to 2400 and with DE441 over
// −13000 to 17000 (the series of longterm.js; the Moon 2″ near the ends of
// moonseries.js, about 12″ outside), and of the distances (relative)
const POS_ERR = { sun: 0.5, moon: 1.5, mercury: 1, venus: 1.5, mars: 1.5, jupiter: 1, saturn: 1, uranus: 1.5, neptune: 1 };
const DIST_ERR = { moon: 1e-5 };
// Errors of the magnitudes: of the formulas against observations, and for
// Mars its seasons and the face it shows (not modeled)
const MAG_ERR = { sun: 0.01, moon: 0.1, mercury: 0.05, venus: 0.02, mars: 0.15, jupiter: 0.02, saturn: 0.03, uranus: 0.03, neptune: 0.02 };

// The error of UT (s): UT1 − UTC, up to 0.9 s, and the uncertainty of ΔT
// (astro.js). The Earth turns 15″ in a second, and the Moon moves 0.55″
// (the planets less than 0.04″).
const utError = (t) => Math.hypot(0.9, deltaTError(1970 + t / 31557600));
// Stars and other objects: their catalog positions, to about 0.2″, and the
// reduction to the date, 0.2″; the built-in stars, instead of the 0.2″,
// the errors of their catalog carried to the date (starmotion.js,
// catalogError: their proper motions, parallaxes and radial velocities;
// 10,000 years from J2000, 1.2″ for half of them, 14″ for nine in ten,
// up to 0.8° for Kruger 60, a double). Minor planets and comets on a fixed orbit:
// its drift from the epoch of its elements (astro.js, orbitDrift: 5″ +
// 200″ (years)² at 1 au, 2000″ a year beyond ten years), as a distance,
// seen from the Earth; near the Earth (within 0.05 au) also its pull, not
// in the orbit, over the months of the approach, about 10 GM/v² (Apophis
// in April 2029). Beyond orbitLimits, an error (orbitHeld).
// Satellites, seen at a distance dist (km): 1 km at the epoch of their
// elements, and 2 km a day and 0.3 km a day² from it
const SAT_KM = (days) => 1 + 2 * days + 0.3 * days * days;
const AU_KM = 149597870.7;
const isoDate = (jd) => new Date((jd - 2440587.5) * 86400000).toISOString().slice(0, 10);
function orbitHeld(body, t) {
  if (orbitRange(body, t) === 2) throw new UnitError(`${body.name}: its elements (${orbitYears(body)}) hold from ${orbitLimits(body).map(isoDate).join(" to ")}; choose a date within that interval`);
}
function orbitError(body, t) {
  orbitHeld(body, t);
  const v = (x) => {
    const e = equatorial(body, x), a = e.ra * RAD, d = e.dec * RAD;
    return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)].map((c) => c * e.dist);
  };
  const d = equatorial(body, t).dist;
  let km = orbitDrift(body, t);
  if (d < 0.05 * AU_KM) {
    const a = v(t - 1800), b = v(t + 1800), speed = Math.hypot(...a.map((x, k) => x - b[k])) / 3600;
    km = Math.hypot(km, 10 * 398600.4 / (speed * speed));
  }
  return km / d / RAD * 3600;
}
function posError(body, t, dist) {
  let e = POS_ERR[body];
  if (body === "moon") {
    const T = Math.abs(centuries(t));
    e = T > 4 ? 12 : T > 3 ? 2 : e;
  }
  if (typeof body === "object") {
    if (body.sgp4) return Math.min(SAT_KM(Math.abs(t - body.epoch) / 86400) / dist / RAD, 180);
    e = body.orbits ? orbitError(body, t) : body.err ? Math.hypot(0.2, catalogError(body, t / 86400 + 2440587.5)) : 0.3;
  }
  return Math.min(Math.hypot(e, (body === "moon" ? 0.55 : 0.04) * utError(t)) / 3600, 180);
}
// in horizontal coordinates, also the error of the Earth's rotation (UT)
const skyError = (body, t, dist) => Math.min(Math.hypot(posError(body, t, dist), 15 * utError(t) / 3600), 180);
// in right ascension and declination seen from a place, the rotation only
// moves the place (by R cos φ times its error), seen at the distance dist
// (km): 0.2″ for the Moon, nothing for the planets; so does the error of
// the place itself (place.err: here, from the GPS), and in altitude and
// azimuth it also tilts the horizon (tilt)
function placeShift(place, dist, tilt = false) {
  const [sl, so, sh] = place.err || [0, 0, 0];
  const km = Math.hypot(sl * RAD * 6378.137, so * RAD * 6378.137 * Math.cos(place[0] * RAD), sh / 1000);
  return Math.hypot(km / dist / RAD, tilt ? Math.hypot(sl, so * Math.cos(place[0] * RAD)) : 0);
}
const placeError = (body, t, place, dist) => Math.min(Math.hypot(posError(body, t, dist),
  6378.137 * Math.cos(place[0] * RAD) * (15 * utError(t) / 3600 * RAD) / dist / RAD, placeShift(place, dist)), 180);

// what a moon is doing
const doing = (o) => ["transit", "occulted", "eclipsed", "shadow"].filter((k) => o[k]);

// The moons of a planet at the time t for drawing (skyview.js), kept with
// the history: in planet radii, the planet's radius in arcseconds, and t;
// Mercury and Venus alone
function skyView(planet, t, m = null, place = null) {
  m ||= MOON_PLANETS.includes(planet) ? moons(planet,t,place) : planetDisk(planet,t,place);
  const r5 = (x) => Math.round(x * 1e5) / 1e5;
  return {
    planet, t, radius: r5(m.radius * 3600), pole: m.pole.map(r5), sun: m.sun.map(r5), sunAngle: m.sunAngle,
    moons: m.moons.map((o) => ({ name: o.name, x: r5(o.view.x), y: r5(o.view.y), z: r5(o.view.z), r: r5(o.view.r), shadow: o.view.shadow && Object.fromEntries(Object.entries(o.view.shadow).map(([k, v]) => [k, r5(v)])), doing: doing(o) })),
    ...(m.facing && { facing: Object.fromEntries(Object.entries(m.facing).map(([k, v]) => [k, Math.round(v * 100) / 100])) }),
  };
}

// ---------------------------------------------------------------------
// Coordinates, with errors: angles are UNum in radians

const { sin, cos, tan, asin } = ufuncs;
const num = (x) => UNum.of(x);
const TAU = 2 * Math.PI;
// an angle in [0, 2π)
const wrap = (x) => (x.n < 0 ? x.add(num(TAU)) : x.n >= TAU ? x.sub(num(TAU)) : x);

// From (longitude, latitude) to (longitude, latitude) in a frame turned by
// ε about the x axis (ε > 0: from equatorial to ecliptic). The same
// formulas, with the latitude of the place, go from (hour angle,
// declination) to (azimuth, altitude) and back, the azimuth from the north
function turn([lon, lat], eps) {
  const lat1 = asin(sin(lat).mul(cos(eps)).sub(cos(lat).mul(sin(eps)).mul(sin(lon))));
  const lon1 = atan2(sin(lon).mul(cos(eps)).add(tan(lat).mul(sin(eps))), cos(lon));
  return [wrap(lon1), lat1];
}
function horizon([h, dec], lat) {
  const alt = asin(sin(lat).mul(sin(dec)).add(cos(lat).mul(cos(dec)).mul(cos(h))));
  const az = atan2(cos(dec).mul(sin(h)).neg(), sin(dec).mul(cos(lat)).sub(cos(dec).mul(sin(lat)).mul(cos(h))));
  return [wrap(az), alt];
}

// From J2000 to galactic (IAU 1958 system, ICRS: the Hipparcos matrix)
const GAL = [
  [-0.0548755604162154, -0.8734370902348850, -0.4838350155487132],
  [0.4941094278755837, -0.4448296299600112, 0.7469822444972189],
  [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669],
];
function rotate([lon, lat], M) {
  const v = [cos(lat).mul(cos(lon)), cos(lat).mul(sin(lon)), sin(lat)];
  const [x, y, z] = M.map((r) => r.reduce((s, m, i) => s.add(v[i].scale(m)), num(0)));
  return [wrap(atan2(y, x)), asin(z)];
}

// Precession of mean places (IAU 1976, Meeus 21.2) between epochs in
// Julian centuries from J2000
function precess([ra, dec], T, t1) {
  const t = t1 - T, as = Math.PI / 180 / 3600;
  const zeta = ((2306.2181 + 1.39656 * T - 0.000139 * T * T) * t + (0.30188 - 0.000344 * T) * t * t + 0.017998 * t ** 3) * as;
  const z = ((2306.2181 + 1.39656 * T - 0.000139 * T * T) * t + (1.09468 + 0.000066 * T) * t * t + 0.018203 * t ** 3) * as;
  const th = ((2004.3109 - 0.8533 * T - 0.000217 * T * T) * t - (0.42665 + 0.000217 * T) * t * t - 0.041833 * t ** 3) * as;
  const a = ra.add(num(zeta));
  const A = cos(dec).mul(sin(a));
  const B = cos(dec).mul(cos(a)).scale(Math.cos(th)).sub(sin(dec).scale(Math.sin(th)));
  const C = cos(dec).mul(cos(a)).scale(Math.sin(th)).add(sin(dec).scale(Math.cos(th)));
  return [wrap(atan2(A, B).add(num(z))), asin(C)];
}

// Angular distance (Vincenty, good at every angle) and position angle of
// the second point from the first, from the north through the east
function separation([a1, d1], [a2, d2]) {
  const da = a2.sub(a1);
  const x = sin(d1).mul(sin(d2)).add(cos(d1).mul(cos(d2)).mul(cos(da)));
  const p = cos(d2).mul(sin(da)), q = cos(d1).mul(sin(d2)).sub(sin(d1).mul(cos(d2)).mul(cos(da)));
  return atan2(ufuncs.sqrt(p.mul(p).add(q.mul(q))), x);
}
const positionAngle = ([a1, d1], [a2, d2]) => {
  const da = a2.sub(a1);
  return wrap(atan2(sin(da), cos(d1).mul(tan(d2)).sub(sin(d1).mul(cos(da)))));
};

function skyBuiltins(env, b) {
  // pre: the arguments before the date, in the examples of the messages
  const ORDINAL = ["first", "second", "third", "fourth"];
  const when = (name, t, pre = "") => {
    if (!isDate(env, t)) throw new UnitError(`${name}: the ${ORDINAL[pre.split(",").length - 1]} argument is a date, as in ${name}(${pre}today)`);
    const x = t.relative().x.n;
    if (!(Math.abs(x) <= 8.64e12)) throw new UnitError(`${name}: the date is out of range`);
    return x;
  };
  // [latitude, longitude (degrees), height (m)]: the height is 0 if not
  // given
  const where = (name, p, pre = "") => {
    if (p === undefined) {
      if (env.location) return env.location;
      throw new UnitError(`${name}: give the place, as in ${name}(${pre}today, (45.46, 9.19)[deg]) or ${name}(${pre}today, "Milan"), or set a location in Settings`);
    }
    if (typeof p === "string") {
      const c = findPlace(env, p.trim());
      return [c.lat, c.lon, c.h];
    }
    // the errors of a place given with them (here, from the GPS):
    // place.err, [latitude, longitude (degrees), height (m)]
    const std = (q) => q.x.std || 0;
    const usage = `${name}: the place is (latitude, longitude), (latitude, longitude, height) or a name, as "Milan"`;
    if (!Array.isArray(p) || p.length < 2 || p.length > 3 || !p.every((q) => q instanceof Q)) throw new UnitError(usage);
    const [lat, lon] = [p[0], p[1]].map((q) => env.checkPure(q, name).n / RAD);
    if (!(Math.abs(lat) <= 90)) throw new UnitError(usage);
    const err = [std(p[0]) / RAD, std(p[1]) / RAD, 0];
    const out = p.length === 2 ? [lat, lon, 0] : null;
    if (!out && !dimEq(p[2].d, env.unitValue("m").d)) throw new UnitError(`${name}: the height is a length, as in (45.46[deg], 9.19[deg], 120[m])`);
    const place = out || [lat, lon, p[2].x.n];
    if (!out) err[2] = std(p[2]);
    if (err.some((e) => e > 0)) place.err = err;
    return place;
  };
  const deg = (x, err) => env.convert(new Q(UNum.uncertain(x * RAD, err * RAD)), ["deg"]);
  const days = (x) => env.convert(env.mul(new Q(x), env.unitValue("day")), ["day"]);

  // A small numeric table accompanies a reproducible, offline sky drawing.
  // Store only the instant/place, never thousands of chart stars in history.
  b.coelum = (t, p) => {
    const u = when("coelum", t), place = where("coelum", p);
    if (!Number.isFinite(u) || limitTime(u) !== u) throw new UnitError(`coelum: choose a UTC date between years ${MIN_SKY_YEAR} and ${MAX_SKY_YEAR}`);
    const positions = BODIES.map((body) => horizontal(body, u, place));
    const values = BODIES.map((body) => altaz(body, u, place));
    const v = [values.map((p) => p[0]), values.map((p) => p[1])];
    v.rows = BODIES.map((body, i) => Name(body) + (positions[i].alt < 0 ? " (below horizon)" : ""));
    v.heads = ["altitude", "azimuth"];
    v.coelum = { t: u, place: [...place], label: typeof p === "string" ? p : `${place[0].toFixed(3)}°, ${place[1].toFixed(3)}°` };
    return v;
  };

  // a body: "sun"… "neptune", or a star, another object, a minor planet, a
  // comet or a satellite (lookup.js), of the kinds allowed ("star", "orbit"
  // for minor planets and comets, "satellite"); for the functions of the
  // solar system only, its bodies
  const KINDS_OF = { star: "stars", orbit: "minor planets and comets", satellite: "satellites" };
  const kindOf = (body) => (body.sgp4 ? "satellite" : body.orbits ? "orbit" : "star");
  const bodyOf = (name, x, kinds = ["star", "orbit", "satellite"], nth = "first", example = '"Mars", now') => {
    const body = typeof x === "string" ? x.trim().toLowerCase() : "";
    if (BODIES.includes(body)) return body;
    if (!body) throw new UnitError(`${name}: the ${nth} argument is a body, "Sun", "Moon", "Mercury"… "Neptune"${kinds.length ? ', or a star, a minor planet, a comet or a satellite by name, as "Vega", "Ceres"' : ""}, as in ${name}(${example})`);
    if (!kinds.length) throw new UnitError(`${name}: the bodies are "Sun", "Moon", "Mercury"… "Neptune"`);
    const o = findObject(env, x.trim());
    if (!kinds.includes(kindOf(o))) throw new UnitError(`${name}: not for ${KINDS_OF[kindOf(o)]} (${o.name})`);
    return o;
  };
  // a satellite whose elements no longer hold (decayed, or long before or
  // after their epoch)
  const held = (body, x) => {
    if (Number.isNaN(x)) throw new UnitError(`${body.name}: its elements of ${new Date(body.epoch * 1000).toISOString().slice(0, 10)} do not hold at this date`);
  };
  const pre = '"Mars", ';
  const altaz = (body, x, p) => {
    const h = horizontal(body, x, p);
    if (body.sgp4) held(body, h.alt);
    const err = Math.min(Math.hypot(skyError(body, x, h.dist), placeShift(p, h.dist, true)), 180);
    return [deg(h.alt, err), deg(h.az, err)];
  };
  // apparent places, geocentric, or seen from a place: the place is
  // optional, the location of the settings is not used
  const seen = (name, body, t, p) => (p === undefined ? equatorial(body, t) : topocentric(body, t, where(name, p, pre)));
  b.altaz = (x, t, p) => {
    const body = bodyOf("altaz", x);
    return altaz(body, when("altaz", t, pre), where("altaz", p, pre));
  };
  // in degrees, both: radec(…).1 @ hms gives the right ascension in hours
  // radec("Vega") alone: the catalog position (ICRS, epoch J2000)
  b.radec = (x, t, p) => {
    const body = bodyOf("radec", x);
    if (t === undefined && typeof body === "object" && kindOf(body) === "star") return [deg(body.ra, 0.2 / 3600), deg(body.dec, 0.2 / 3600)];
    const u = when("radec", t, pre);
    const e = seen("radec", body, u, p);
    if (body.sgp4) held(body, e.dist);
    const err = p === undefined ? posError(body, u, e.dist) : placeError(body, u, where("radec", p, pre), e.dist);
    return [deg(e.ra, Math.min(err / Math.cos(e.dec * RAD), 180)), deg(e.dec, err)];
  };
  b.ecl = (x, t) => {
    const body = bodyOf("ecl", x, ["star", "orbit"]), u = when("ecl", t, pre);
    const e = apparentEcliptic(body, u), err = posError(body, u);
    return [deg(e.lon, Math.min(err / Math.cos(e.lat * RAD), 180)), deg(e.lat, err)];
  };
  // of a star, from its parallax (in parsecs; the parallax to its catalog's
  // error, else to 0.5 mas); of a satellite in km
  b.dist = (x, t, p) => {
    const body = bodyOf("dist", x);
    if (typeof body === "object" && kindOf(body) === "star") {
      if (!(body.plx > 0)) throw new UnitError(`dist: no parallax known for ${body.name}`);
      return env.convert(env.mul(new Q(UNum.uncertain(1000 / body.plx, 1000 / body.plx * (body.err?.[1] || 0.5) / body.plx)), env.unitValue("pc")), ["pc"]);
    }
    const u = when("dist", t, pre);
    const d = seen("dist", body, u, p).dist;
    if (body.sgp4) {
      held(body, d);
      return env.convert(env.mul(new Q(UNum.uncertain(d, SAT_KM(Math.abs(u - body.epoch) / 86400))), env.unitValue("km")), ["km"]);
    }
    // minor planets and comets: their position error along the line of sight
    const rel = body.orbits ? posError(body, u) * RAD : DIST_ERR[body] ?? 1e-5;
    const q = env.mul(new Q(UNum.uncertain(d, d * rel)), env.unitValue("km"));
    return env.convert(q, [body === "moon" ? "km" : "au"]);
  };

  // of a star, its catalog V magnitude (no date needed); minor planets
  // from H and G (to 0.1 or so), comets from their total magnitude (often
  // off by a magnitude or more)
  b.mag = (x, t) => {
    const body = bodyOf("mag", x, ["star", "orbit"]);
    if (body.orbits) {
      const u = when("mag", t, pre);
      orbitHeld(body, u);
      return new Q(UNum.uncertain(magnitude(body, u), body.M1 !== undefined ? 1 : 0.1));
    }
    if (typeof body === "object") {
      if (typeof body.mag !== "number") throw new UnitError(`mag: no magnitude known for ${body.name}`);
      return new Q(UNum.uncertain(body.mag, 0.01));
    }
    return new Q(UNum.uncertain(magnitude(body, when("mag", t, pre)), MAG_ERR[body]));
  };
  // the illuminated fraction of the disk and the phase angle (Sun–body–Earth)
  b.illum = (x, t) => {
    const body = bodyOf("illum", x, ["orbit"]), u = when("illum", t, pre);
    if (body.orbits) orbitHeld(body, u);
    const i = aspect(body, u).phase;
    const err = body === "moon" ? 0.003 : 0.001;
    return [new Q(UNum.uncertain((1 + Math.cos(i * RAD)) / 2, Math.sin(i * RAD) / 2 * err * RAD)), deg(i, err)];
  };
  // the angle from the Sun, positive to the east (an evening object)
  b.elong = (x, t) => {
    const body = bodyOf("elong", x, ["star", "orbit"]), u = when("elong", t, pre);
    return deg(aspect(body, u).elong, posError(body, u));
  };
  b.diam = (x, t, p) => {
    const body = bodyOf("diam", x, []), u = when("diam", t, pre);
    const d = diameter(body, u, p === undefined ? undefined : where("diam", p, pre));
    return env.convert(new Q(UNum.uncertain(d * RAD, d * RAD * 2e-4)), [body === "sun" || body === "moon" ? "arcmin" : "arcsec"]);
  };
  const Name = (body) => (typeof body === "object" ? body.name : body[0].toUpperCase() + body.slice(1));
  // rising and setting: refraction near the horizon varies by about 0.15°
  // (satellites, minor planets and comets: also their position error over
  // their speed)
  // The horizon argument: the true altitude of the center (an angle), or
  // "sea" (the sea's edge, below the place's height), or a length (a level
  // plain that far below the eye); left out, a level horizon
  const riseOrSet = (name, body, t, p, h0, rising) => {
    if (body.sgp4) held(body, horizontal(body, t, p).alt);
    let e;
    if (typeof h0 === "string") {
      if (h0.trim().toLowerCase() !== "sea") throw new UnitError(`${name}: the horizon is an altitude, "sea" or a height below the eye, as in ${name}(${name === "rising" || name === "setting" ? "\"Sirius\", " : ""}t, place, "sea")`);
      e = riseSet(body, t, p, rising, null, { horizon: "sea" });
    } else if (h0 instanceof Q && dimEq(h0.d, env.unitValue("m").d)) {
      if (!(h0.x.n >= 0)) throw new UnitError(`${name}: the plain below the eye is at a height of 0 or more below it, as in 500[m]`);
      e = riseSet(body, t, p, rising, null, { horizon: { below: h0.x.n } });
    } else e = riseSet(body, t, p, rising, h0 === undefined ? null : env.checkPure(h0, name).n / RAD);
    if (!e) throw new UnitError(`${name}: ${body === "sun" || body === "moon" ? "the " : ""}${Name(body)} does not ${rising ? "rise" : "set"} here within two days`);
    const err = body.sgp4 || body.orbits ? Math.hypot(0.15, posError(body, e.t, horizontal(body, e.t, p).dist)) : 0.15;
    return dateQ(env, UNum.uncertain(e.t, Math.min(err / e.rate, 3600)));
  };
  for (const [name, rising] of [["rising", true], ["setting", false]]) {
    b[name] = (x, t, p, h0) => riseOrSet(name, bodyOf(name, x), when(name, t, pre), where(name, p, pre), h0, rising);
  }
  // on the meridian, to a few seconds (minor planets and comets: also
  // their error in right ascension, 240 s a degree)
  b.transit = (x, t, p) => {
    const body = bodyOf("transit", x, ["star", "orbit"]);
    const e = transit(body, when("transit", t, pre), where("transit", p, pre)[1]);
    if (e === null) throw new UnitError(`transit: no transit of ${Name(body)} within two days`);
    return dateQ(env, UNum.uncertain(e, body.orbits ? Math.min(Math.hypot(2, 240 * posError(body, e) / Math.cos(equatorial(body, e).dec * RAD)), 43200) : 2));
  };

  // The passes of a satellite over a place, for a day or the days given
  // (up to 10): a table of its risings, highest points and settings, with
  // the directions (and the altitude at the highest), and whether it can be
  // seen (sunlit, in a dark sky)
  const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const compass = (az) => COMPASS[Math.round(az / 22.5) % 16];
  b.passes = (x, t, p, n) => {
    const body = bodyOf("passes", x, ["satellite"]), u = when("passes", t, '"ISS", '), place = where("passes", p, '"ISS", ');
    const days = n === undefined ? 1 : env.checkPure(n, "passes").n;
    if (!(days > 0 && days <= 10)) throw new UnitError("passes: up to 10 days, as in passes(\"ISS\", today, place, 3)");
    held(body, horizontal(body, u, place).alt);
    const list = satellitePasses(body, u, place, days);
    if (!list.length) throw new UnitError(`passes: ${body.name} does not pass over here within ${days === 1 ? "a day" : `${days} days`}`);
    // rising and setting: the refraction and the position error over the
    // speed; the highest point, flat, to a few seconds
    const time = (e) => at(e.t, e.rate ? Math.min(Math.hypot(0.15, posError(body, e.t, horizontal(body, e.t, place).dist)) / e.rate, 3600) : 5);
    const rows = list.flatMap((q, k) => {
      const pre = list.length > 1 ? `${k + 1}. ` : "";
      return [[`${pre}rises ${compass(q.rise.az)}`, time(q.rise)],
        [`${pre}highest ${Math.round(q.max.alt)}° ${compass(q.max.az)}${q.visible ? " (visible)" : ""}`, time(q.max)],
        [`${pre}sets ${compass(q.set.az)}`, time(q.set)]];
    });
    return named(body.name, rows);
  };

  // the moons of a planet, as a table of their offsets from it, to the
  // east and to the north; for the app, their names, what they are doing
  // and the planet (sky), to label the rows and draw them
  b.moons = (x, t) => {
    const body = bodyOf("moons", x, []);
    if (!MOON_PLANETS.includes(body)) throw new UnitError("moons: the planets with moons are Mars, Jupiter, Saturn, Uranus and Neptune");
    const u = when("moons", t, pre), m = moons(body, u);
    if (m.outOfRange) throw new UnitError(`moons: the positions of ${Name(body)}'s moons cover ${moonSpan(body).join("–")}; choose a date within that interval`);
    const sec = (d, e) => env.convert(new Q(UNum.uncertain(d * RAD, e * RAD)), ["arcsec"]);
    const v = [m.moons.map((o) => sec(o.east, o.err)), m.moons.map((o) => sec(o.north, o.err))];
    v.heads = ["east", "north"];
    v.rows = m.moons.map((o) => o.name + doing(o).map((k) => ` (${k === "shadow" ? "shadow on " + Name(body) : k})`).join(""));
    v.sky = skyView(body, u, m);
    return v;
  };

  // a moon by name: "Io", "titan"…
  const moonOf = (name, x) => {
    const m = typeof x === "string" ? x.trim().toLowerCase() : "";
    const moon = m && m[0].toUpperCase() + m.slice(1);
    if (!m || !planetOf(moon)) throw new UnitError(`${name}: the first argument is a moon of Mars, Jupiter, Saturn, Uranus or Neptune, as in ${name}("Io", now)`);
    return moon;
  };
  // a moon's offsets from its planet, to the east and to the north
  b.moonpos = (x, t) => {
    const moon = moonOf("moonpos", x), u = when("moonpos", t, '"Io", ');
    const o = moons(planetOf(moon), u).moons.find((m) => m.name === moon);
    if (!o) throw new UnitError(`moonpos: the positions of ${Name(planetOf(moon))}'s moons cover ${moonSpan(planetOf(moon)).join("–")}; choose a date within that interval`);
    return [o.east, o.north].map((d) => env.convert(new Q(UNum.uncertain(d * RAD, o.err * RAD)), ["arcsec"]));
  };
  // The next events of a moon from t on, one of each kind (within 30
  // days): a table of their beginnings and ends; with a kind ("eclipse", "occultation", "transit",
  // "shadow"), the beginning and the end of the next one. Times of the
  // finite moon's first/last contacts (including penumbra for shadows and
  // eclipses), with position errors divided by the normal contact speed.
  const KINDS = { transit: "transit", shadow: "shadow", eclipse: "eclipsed", eclipsed: "eclipsed", occultation: "occulted", occulted: "occulted" };
  const KIND_TEXT = { transit: "transit", shadow: "shadow", eclipsed: "eclipse", occulted: "occultation" };
  b.moonevents = (x, t, kind) => {
    const moon = moonOf("moonevents", x), u = when("moonevents", t, '"Io", ');
    if (!moonsInRange(planetOf(moon), u)) throw new UnitError(`moonevents: predictions for ${Name(planetOf(moon))}'s moons cover ${moonSpan(planetOf(moon)).join("–")}; choose a date within that interval`);
    const want = kind === undefined ? null : KINDS[typeof kind === "string" ? kind.trim().toLowerCase() : ""];
    if (kind !== undefined && !want) throw new UnitError('moonevents: the kinds are "eclipse", "occultation", "transit" and "shadow"');
    // the next of each kind
    const events = moonEvents(moon, u).filter((e, i, all) => (!want || e[0] === want) && all.findIndex((f) => f[0] === e[0]) === i);
    const date = (event, index) => dateQ(env, UNum.uncertain(event[index], Math.hypot(2, utError(event[index]), event.errors[index === 1 ? "begin" : "end"])));
    if (want) {
      if (!events.length) throw new UnitError(`moonevents: no ${kind} of ${moon} within 30 days`);
      return [date(events[0], 1), date(events[0], 2)];
    }
    if (!events.length) throw new UnitError(`moonevents: no events of ${moon} within 30 days`);
    const text = (k) => (k === "shadow" ? `shadow on ${Name(planetOf(moon))}` : KIND_TEXT[k]);
    const v = [events.flatMap((e) => [date(e, 1), date(e, 2)])];
    v.heads = [moon];
    v.rows = events.flatMap((e) => [`${text(e[0])} begins`, `${text(e[0])} ends`]);
    return v;
  };

  // a table of dates and numbers with named rows, under a head
  const named = (head, rows) => {
    const v = [rows.map((r) => r[1])];
    v.heads = [head];
    v.rows = rows.map((r) => r[0]);
    return v;
  };
  const at = (x, s) => dateQ(env, UNum.uncertain(x, s));
  // The next lunar eclipse after t: its contacts (the umbral ones to half a
  // minute, as the edge of the shadow is soft) and magnitudes
  // rising and setting of a body between a and b: rows [label, time, error]
  const horizonRows = (body, a, b, place) => [true, false].map((rising) => {
    const e = riseSet(body, a - 1, place, rising);
    return e && e.t <= b ? [`${body === "sun" ? "Sun" : "Moon"} ${rising ? "rises" : "sets"}`, e.t, Math.min(0.15 / e.rate, 3600)] : null;
  }).filter(Boolean);
  // rows [label, time, error] in time order, as dates
  const timed = (rows) => rows.sort((a, b) => a[1] - b[1]).map(([l, x, s]) => [l, at(x, s)]);
  // The next lunar eclipse after t: its contacts (the umbral ones to half a
  // minute, as the edge of the shadow is soft) and magnitudes; with a
  // place, the next one seen from there (the Moon up during some of it),
  // with the contacts under the horizon marked, the rising or setting of
  // the Moon during it and its altitude at the maximum
  b.lunareclipse = (t, p) => {
    let u = when("lunareclipse", t);
    const place = p === undefined ? null : where("lunareclipse", p);
    for (let n = 0; n < 40; n++) {
      const e = lunarEclipse(u);
      if (!e) break;
      const contacts = [["penumbral begins", e.P1, 60], ["partial begins", e.U1, 30], ["total begins", e.U2, 30], ["maximum", e.max, 10],
        ["total ends", e.U3, 30], ["partial ends", e.U4, 30], ["penumbral ends", e.P4, 60]].filter((r) => r[1] !== null);
      const mags = [["umbral magnitude", new Q(UNum.uncertain(e.umbral, 0.003))], ["penumbral magnitude", new Q(UNum.uncertain(e.penumbral, 0.003))]];
      // the drawing (app.js), kept with the history
      const draw = (v) => { v.lunar = lunarDiagram(e, place); return v; };
      if (!place) return draw(named(`${e.kind} lunar eclipse`, [...timed(contacts), ...mags]));
      // the Moon up: its center above −0.8° (refraction and its radius)
      const alt = (x) => horizontal("moon", x, place).alt, up = (x) => alt(x) > -0.8;
      const moon = horizonRows("moon", e.P1, e.P4, place);
      if (contacts.some((r) => up(r[1])) || moon.length) {
        const rows = contacts.map(([l, x, s]) => [l + (up(x) ? "" : " (Moon down)"), x, s]);
        return draw(named(`${e.kind} lunar eclipse`, [...timed([...rows, ...moon]), ...mags, ["Moon's altitude", deg(alt(e.max), 0.01)]]));
      }
      u = e.max + 86400;
    }
    throw new UnitError(`lunareclipse: none ${place ? "seen here " : ""}in the next 20 years`);
  };
  // The next solar eclipse after t: its greatest phase on the Earth, gamma
  // and magnitude; with a place, the next one seen from there (the Sun up
  // during some of it): its contacts, maximum, magnitude, the part of the
  // Sun covered and the Sun's altitude
  b.solareclipse = (t, p) => {
    let u = when("solareclipse", t);
    if (p === undefined) {
      const e = solarEclipse(u);
      if (!e) throw new UnitError("solareclipse: none found");
      const v = named(`${e.kind} solar eclipse`, [["greatest eclipse", at(e.max, 10)], ["gamma", new Q(UNum.uncertain(e.gamma, 0.0005))],
        ["magnitude", new Q(UNum.uncertain(e.magnitude, 0.0005))]]);
      // the map (eclipsemap.js), kept with the history
      v.eclipse = eclipseTrack(e.max);
      return v;
    }
    const place = where("solareclipse", p);
    for (let n = 0; n < 40; n++) {
      const e = solarEclipse(u);
      if (!e) break;
      const l = solarLocal(e.max, place);
      const up = (a) => a !== null && a > -0.833;
      if (l && (up(l.altC1) || up(l.altMax) || up(l.altC4))) {
        const low = (a) => (a !== null && a < -0.833 ? " (Sun down)" : "");
        const events = [["begins" + low(l.altC1), l.C1, 5], ["maximum" + low(l.altMax), l.max, 5], ["ends" + low(l.altC4), l.C4, 5],
          ...horizonRows("sun", l.C1, l.C4, place)];
        if (l.C2 !== null) events.push([`${l.kind} begins`, l.C2, 5], [`${l.kind} ends`, l.C3, 5]);
        const rows = [...timed(events), ["magnitude", new Q(UNum.uncertain(l.magnitude, 0.001))],
          ["Sun covered", new Q(UNum.uncertain(l.obscuration, 0.001))], ["Sun's altitude", deg(l.altMax, 0.01)]];
        const v = named(`${l.kind} solar eclipse${e.kind !== l.kind ? ` (${e.kind})` : ""}`, rows);
        v.eclipse = { ...eclipseTrack(e.max), place };
        return v;
      }
      u = e.max + 86400;
    }
    throw new UnitError("solareclipse: none seen here in the next 20 years");
  };

  // Two explicit bodies; omit the place for a geocentric calculation.
  const PAIR = '"Venus", "Jupiter", ';
  for (const [name, solve] of [["conjunction", conjunction], ["opposition", opposition]]) {
    b[name] = (x, y, t, p) => {
      const a = bodyOf(name, x, ["star", "orbit"], "first", `${PAIR}today`);
      const c = bodyOf(name, y, ["star", "orbit"], "second", `${PAIR}today`);
      if (Name(a) === Name(c)) throw new UnitError(`${name}: two different bodies, as in ${name}(${PAIR}today)`);
      if (typeof a === "object" && typeof c === "object" && !a.orbits && !c.orbits) throw new UnitError(`${name}: one of the bodies must be in the solar system`);
      const u = when(name, t, PAIR), place = p === undefined ? null : where(name, p, PAIR);
      const e = solve(a, c, u, place);
      const seenAt = (body, x) => (place ? topocentric(body, x, place) : equatorial(body, x));
      if (!e) throw new UnitError(`${name}: none of ${Name(a)} and ${Name(c)} in the next 200 years`);
      // Position errors projected into ecliptic longitude over its rate
      const err = (x) => {
        const pa = seenAt(a, x), pc = seenAt(c, x);
        return Math.hypot(place ? placeError(a, x, place, pa.dist) : posError(a, x, pa.dist), place ? placeError(c, x, place, pc.dist) : posError(c, x, pc.dist));
      };
      // a minute for the closest approach: the separation is flat there
      const rows = [[name, at(e.t, Math.min(err(e.t) / Math.min(Math.abs(Math.cos(e.lat * RAD)), Math.abs(Math.cos(e.lat2 * RAD))) / e.rate, 86400))], ["separation", deg(e.sep, err(e.t))],
        [name === "opposition" ? "greatest separation at" : "closest approach", at(e.closest, 60)], [name === "opposition" ? "greatest separation" : "least separation", deg(e.least, err(e.closest))]];
      if (a !== "sun" && c !== "sun") {
        const s = typeof a === "object" && !a.orbits ? c : a;
        rows.push(["elongation", deg(aspect(s, e.t).elong, posError(s, e.t))]);
      }
      if (place) rows.push([`${Name(a)}'s altitude`, deg(horizontal(a, e.closest, place).alt, 0.01)]);
      return named(`${Name(a)} and ${Name(c)}`, rows);
    };
  }

  // Explicit foreground first, followed by the body it covers.
  const FRONTS = ["moon", "mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune"];
  b.occultation = (x, y, t, p) => {
    const pre = '\"Moon\", \"Regulus\", ';
    const front = bodyOf("occultation", x, [], "first", `${pre}today`);
    const target = bodyOf("occultation", y, ["star", "orbit"], "second", `${pre}today`);
    if (!FRONTS.includes(front)) throw new UnitError('occultation: the first body is the Moon or a planet, Mercury… Neptune, as in occultation("Moon", "Regulus", today)');
    if (target === front) throw new UnitError('occultation: two different bodies, as in occultation("Moon", "Regulus", today)');
    if (target === "sun") throw new UnitError("occultation: the Sun covered by the Moon is a solar eclipse, solareclipse(t, place)");
    if (target === "moon") throw new UnitError("occultation: the Moon is the nearest body; specify it first");
    const u = when("occultation", t, pre), place = p === undefined ? null : where("occultation", p, pre);
    const years = front === "moon" ? 20 : 100;
    const up = (x) => horizontal(target, x, place).alt > -0.5;
    for (let v = u; ;) {
      const e = occultation(target, front, v, place, years - (v - u) / 31557600);
      if (!e) break;
      if (!place) {
        const value = named(`${Name(target)} occulted by ${front === "moon" ? "the Moon" : Name(front)}`, [["greatest occultation", at(e.max, 10)]]);
        value.eclipse = { ...occultationTrack(target, front, e.max), occ: { target, front, names: [y.trim(), Name(front)], covers: e.covers } };
        return value;
      }
      const visible = [e.C1, e.max, e.C4].some(up);
      if (visible) {
        const limb = front === "moon" ? 1.5 / 3600 : 0;
        const err = (x) => Math.hypot(placeError(target, x, place, topocentric(target, x, place).dist), placeError(front, x, place, topocentric(front, x, place).dist), limb);
        const time = (x, rate) => at(x, Math.min(err(x) / rate, 3600));
        const FN = Name(front), TN = Name(target);
        const side = (lit) => (front === "moon" ? ` (${lit ? "bright" : "dark"} limb)` : "");
        const down = (x) => (up(x) ? "" : ` (${TN} down)`);
        // a star, a point, goes in and out; a disk touches, then is wholly
        // covered (or wholly in front of the other) and comes out; Saturn's
        // globe and rings each touch and are covered, the rings first.
        // Where the limb is dark or lit: at the first and the last contacts
        const star = !e.r, globe = e.R1 !== null ? "globe " : "";
        const rows = star
          ? [["disappears", e.C1, e.rates.C1], ["reappears", e.C4, e.rates.C4]]
          : [[globe + "first contact", e.C1, e.rates.C1], [globe + "last contact", e.C4, e.rates.C4],
            [globe + (e.covers ? "disappears" : "second contact"), e.C2, e.rates.C2], [globe + (e.covers ? "reappears" : "third contact"), e.C3, e.rates.C3],
            ["rings first contact", e.R1, e.rates.R1], ["rings disappear", e.R2, e.rates.R2], ["rings reappear", e.R3, e.rates.R3], ["rings last contact", e.R4, e.rates.R4]];
        if (!star && e.C2 === null) rows.push(["maximum", e.max, null]);
        const times = rows.filter((r) => r[1] !== null).sort((a, b) => a[1] - b[1])
          .map(([l, x, r], i, all) => [l + (i === 0 ? side(e.litIn) : i === all.length - 1 ? side(e.litOut) : "") + down(x), r ? time(x, r) : at(x, 10)]);
        const sky = [["position angle in", deg(e.paIn, 0.1)], ["position angle out", deg(e.paOut, 0.1)],
          [`${TN}'s altitude`, deg(horizontal(target, e.max, place).alt, 0.01)], ["Sun's altitude", deg(horizontal("sun", e.max, place).alt, 0.01)]];
        if (front === "moon") sky.push(["Moon lit", new Q(UNum.uncertain(moonPhase(e.max).fraction, 0.001))]);
        const v = named(`${TN} occulted by ${front === "moon" ? "the Moon" : FN}`, [...times, ...sky]);
        // the map of where it is seen (eclipsemap.js), kept with the
        // history; with the bodies, for the places tapped on it
        v.eclipse = { ...occultationTrack(target, front, e.max), place, occ: { target, front, names: [y.trim(), FN], covers: e.covers } };
        return v;
      }
      v = e.max + 3600;
    }
    throw new UnitError(`occultation: none of ${Name(target)} by ${front === "moon" ? "the Moon" : Name(front)} ${place ? "seen here " : ""}in the next ${years} years`);
  };

  // The occultations by the Moon of the planets and of the stars to
  // magnitude OCC_MAG (occultations.js) in the days from t (30, up to 90):
  // anywhere on the Earth, the greatest of each; from a place, those seen
  // there, when the body disappears (or reappears, if only that is seen),
  // and on which limb. occultation() gives the whole of one.
  b.occultations = (t, p, n) => {
    const u = when("occultations", t), place = p === undefined ? null : where("occultations", p);
    const days = n === undefined ? 30 : env.checkPure(n, "occultations").n;
    if (!(days > 0 && days <= 90)) throw new UnitError("occultations: up to 90 days, as in occultations(today, here, 60)");
    const list = lunarOccultationsNow(u, days, place);
    if (!list.length) throw new UnitError(`occultations: none ${place ? "seen here " : ""}within ${days} days`);
    const limb = (lit) => (lit ? "bright" : "dark");
    const rows = list.map((x, k) => {
      const pre = list.length > 1 ? `${k + 1}. ` : "";
      if (!x.e) return [`${pre}${x.name}`, at(x.t, 10)];
      return x.in.seen ? [`${pre}${x.name} disappears (${limb(x.e.litIn)} limb)`, at(x.e.first, 5)] : [`${pre}${x.name} reappears (${limb(x.e.litOut)} limb)`, at(x.e.last, 5)];
    });
    return named(`Occultations by the Moon (to magnitude ${OCC_MAG})`, rows);
  };

  // a place by name, as (latitude, longitude, height)
  b.place = (x) => {
    if (typeof x !== "string") throw new UnitError('place: the argument is a name, as place("Milan")');
    const [lat, lon, h] = where("place", x);
    return [deg(lat, 0), deg(lon, 0), env.convert(env.mul(new Q(h), env.unitValue("m")), ["m"])];
  };

  for (const body of ["sun", "moon"]) {
    b[body] = (t, p) => altaz(body, when(body, t), where(body, p));
    for (const rising of [true, false]) {
      const name = body + (rising ? "rise" : "set");
      b[name] = (t, p, h0) => riseOrSet(name, body, when(name, t), where(name, p), h0, rising);
    }
  }
  // a point (longitude, latitude) of the sky, in radians; a time as the
  // longitude is a right ascension in hours
  const point = (name, p) => {
    if (!Array.isArray(p) || p.length !== 2 || !p.every((q) => q instanceof Q)) throw new UnitError(`${name}: a point is (longitude, latitude), as (ra, dec)`);
    const ra = dimEq(p[0].d, env.unitValue("s").d) && !isDate(env, p[0]) ? p[0].relative().x.scale(Math.PI / 43200) : env.checkPure(p[0], name);
    return [ra, env.checkPure(p[1], name)];
  };
  const angle = (x) => env.convert(new Q(x), ["deg"]);
  // the local sidereal time (radians), with the error of UT
  const lstAt = (t, lon) => UNum.uncertain(siderealTime(t, lon) * RAD, 15 * utError(t) / 3600 * RAD);
  // the obliquity: true, of the date t, or mean of J2000
  const obliquity = (name, t) => {
    if (t === undefined) return num(23.4392911 * RAD);
    const f = apparentFrame(centuries(when(name, t, "(ra, dec), ")));
    return num(f.eps + f.deps);
  };
  // an epoch, a date or a year (Julian), in centuries from J2000
  const epoch = (name, x) => {
    if (isDate(env, x)) return (x.relative().x.n / 86400 + 2440587.5 - 2451545) / 36525;
    if (x instanceof Q && x.pure) return (x.x.n - 2000) / 100;
    throw new UnitError(`${name}: the epochs are dates or years, as in ${name}((ra, dec), 2000, today)`);
  };
  b.eq2hor = (p, t, pl) => {
    const [ra, dec] = point("eq2hor", p), u = when("eq2hor", t, "(ra, dec), "), [lat, lon] = where("eq2hor", pl, "(ra, dec), ");
    const [az, alt] = horizon([lstAt(u, lon).sub(ra), dec], num(lat * RAD));
    return [angle(alt), angle(az)];
  };
  b.hor2eq = (p, t, pl) => {
    const [alt, az] = point("hor2eq", p), u = when("hor2eq", t, "(alt, az), "), [lat, lon] = where("hor2eq", pl, "(alt, az), ");
    const [h, dec] = horizon([az, alt], num(lat * RAD));
    return [angle(wrap(lstAt(u, lon).sub(h))), angle(dec)];
  };
  b.eq2ecl = (p, t) => turn(point("eq2ecl", p), obliquity("eq2ecl", t)).map(angle);
  b.ecl2eq = (p, t) => {
    const [ra, dec] = turn(point("ecl2eq", p), obliquity("ecl2eq", t).neg());
    return [angle(ra), angle(dec)];
  };
  b.eq2gal = (p) => rotate(point("eq2gal", p), GAL).map(angle);
  b.gal2eq = (p) => {
    const [ra, dec] = rotate(point("gal2eq", p), GAL[0].map((_, i) => GAL.map((r) => r[i])));
    return [angle(ra), angle(dec)];
  };
  b.precess = (p, from, to) => {
    if (to === undefined) throw new UnitError("precess: precess((ra, dec), from, to), the epochs dates or years, as in precess((ra, dec), 2000, today)");
    const [ra, dec] = precess(point("precess", p), epoch("precess", from), epoch("precess", to));
    return [angle(ra), angle(dec)];
  };
  b.sep = (p1, p2) => angle(separation(point("sep", p1), point("sep", p2)));
  b.pa = (p1, p2) => angle(positionAngle(point("pa", p1), point("pa", p2)));
  // atmospheric refraction at a true altitude (Sæmundsson), at a pressure
  // and temperature (101 kPa and 10 °C if left out): the apparent altitude
  // is alt + refract(alt)
  b.refract = (h, P, T) => {
    const usage = "refract: refract(alt), or refract(alt, pressure, temperature)";
    let k = 1;
    try {
      if (P !== undefined) k *= env.checkPure(env.div(P, env.mul(new Q(101), env.unitValue("kPa"))), "refract").n;
      if (T !== undefined) k *= 283.15 / env.checkPure(env.div(T, env.unitValue("K")), "refract").n;
    } catch { throw new UnitError(usage); }
    if (!(k > 0)) throw new UnitError(usage);
    // in arcminutes, the altitude in degrees (not below −1.9°)
    const f = (x) => {
      const d = Math.max(x / RAD, -1.9);
      return 1.02 / Math.tan((d + 10.3 / (d + 5.11)) * RAD) / 60 * RAD * k;
    };
    return angle(env.checkPure(h, "refract").map(f, (x) => (f(x + 1e-6) - f(x - 1e-6)) / 2e-6));
  };

  // the dip of a sea horizon seen from a height h, with the terrestrial
  // refraction (k = 0.13): 1.76′ √(h/m)
  b.dip = (h) => {
    if (!(h instanceof Q) || !dimEq(h.d, env.unitValue("m").d) || !(h.x.n >= 0)) throw new UnitError("dip: the argument is a height, as in dip(100[m])");
    const f = (x) => 1.76 / 60 * RAD * Math.sqrt(Math.max(x, 0));
    return env.convert(new Q(h.x.map(f, (x) => (x > 0 ? f(x) / (2 * x) : 0))), ["arcmin"]);
  };

  // Archaeoastronomy (archaeo.js). Horizons are apparent altitudes, as
  // surveyed (0 by default, a level horizon); the refraction near the
  // horizon varies by about 0.15° with the weather, which moves a rising
  // along the body's path, and by about a quarter of itself in general.
  const horizonArg = (name, h0) => (h0 === undefined ? 0 : env.checkPure(h0, name).n / RAD);
  const sideways = (dAz) => ((dAz + 540) % 360) - 180;
  // The azimuth where a body rises or sets next, its upper limb for the
  // Sun and the Moon
  const riseOrSetAz = (name, body, t, p, h0, rising) => {
    const e = horizonEvent(body, t, p, rising, { horizon: horizonArg(name, h0) });
    if (!e) throw new UnitError(`${name}: ${body === "sun" || body === "moon" ? "the " : ""}${Name(body)} does not ${rising ? "rise" : "set"} here within two days`);
    // the azimuth's change per degree of altitude along the path; the
    // body's own position (not the Earth's rotation, which moves the time)
    const a = horizontal(body, e.t - 60, p), c = horizontal(body, e.t + 60, p);
    const slope = sideways(c.az - a.az) / (c.alt - a.alt);
    return deg(e.az, Math.min(Math.hypot(0.15 * slope, posError(body, e.t, a.dist)), 180));
  };
  for (const [name, rising] of [["riseaz", true], ["setaz", false]]) {
    b[name] = (x, t, p, h0) => riseOrSetAz(name, bodyOf(name, x, ["star", "orbit"]), when(name, t, pre), where(name, p, pre), h0, rising);
  }
  // "Moon": its mean horizontal parallax (degrees)
  const parallaxOf = (name, x) => {
    if (x === undefined) return 0;
    if (typeof x === "string" && x.trim().toLowerCase() === "moon") return 0.951;
    throw new UnitError(`${name}: the last argument, if any, is "Moon", for its parallax`);
  };
  // The declination a point of the horizon (alt, az) marks, the refraction
  // taken off; with "Moon", the Moon's geocentric declination when its
  // center is there
  b.horizondec = (q, pl, x) => {
    const [alt, az] = point("horizondec", q), place = where("horizondec", pl, "(alt, az), "), parallax = parallaxOf("horizondec", x);
    const height = place[2] || 0, lat = place[0];
    const f = (al, a, la) => horizonDeclination(a, al, la, { height, parallax });
    const A = alt.n / RAD, Z = az.n / RAD, d = f(A, Z, lat), h = 1e-4;
    const dA = (f(A + h, Z, lat) - f(A - h, Z, lat)) / (2 * h), dZ = (f(A, Z + h, lat) - f(A, Z - h, lat)) / (2 * h), dL = (f(A, Z, lat + h) - f(A, Z, lat - h)) / (2 * h);
    const err = Math.hypot(dA * alt.std / RAD, dZ * az.std / RAD, dL * (place.err?.[0] || 0), dA * 0.25 * refraction(unrefract(A, height), height));
    return deg(d, err);
  };
  // Where a declination rises and sets over a horizon: (rising azimuth,
  // setting azimuth) of a point (with "Moon", of the Moon's center, with
  // its parallax)
  b.decaz = (dec, pl, h0, x) => {
    const usage = "decaz: decaz(declination, place[, horizon[, \"Moon\"]]), as in decaz(28.7 deg, \"Stonehenge\")";
    if (!(dec instanceof Q)) throw new UnitError(usage);
    const D = env.checkPure(dec, "decaz"), place = where("decaz", pl, "28.7 deg, "), horizon = horizonArg("decaz", h0);
    const options = (dh = 0) => ({ horizon: horizon + dh, parallax: parallaxOf("decaz", x), height: place[2] || 0 });
    return [true, false].map((rising) => {
      const at = (d, dh = 0) => declinationEvent(d / RAD, place[0], rising, options(dh));
      const e = at(D.n);
      if (!e) throw new UnitError(`decaz: a declination of ${(D.n / RAD).toFixed(2)}° does not ${rising ? "rise" : "set"} there; it stays ${D.n / RAD * place[0] > 0 ? "above" : "below"} the horizon`);
      const h = 1e-6, step = (a, b) => (a && b ? sideways(b.az - a.az) : 0);
      const dD = step(at(D.n - h), at(D.n + h)) / (2 * h), dH = step(at(D.n, -0.01), at(D.n, 0.01)) / 0.02;
      return deg(e.az, Math.min(Math.hypot(dD * D.std, dH * 0.15), 180));
    });
  };
  // The next heliacal event of a star or a planet after t, from a place:
  // its rising (first seen in the morning twilight, the default), its
  // setting (last seen in the evening), or for Mercury and Venus also
  // "evening first" and "morning last" (heliacal.js: Schaefer's model of
  // vision). A table of that twilight: when it is first and last seen,
  // the Sun's altitude when it is best seen, and where it is first seen.
  // The times have the error of UT; the day itself depends on the
  // clarity of the air, by a few days.
  b.heliacal = (x, t, p, kind) => {
    const body = bodyOf("heliacal", x, ["star"]), u = when("heliacal", t, '"Sirius", '), place = where("heliacal", p, '"Sirius", ');
    const k = kind === undefined ? "rising" : typeof kind === "string" ? kind.trim().toLowerCase() : "";
    if (!HELIACAL_KINDS[k]) throw new UnitError(`heliacal: the kinds are ${Object.keys(HELIACAL_KINDS).map((x) => `"${x}"`).join(", ")}`);
    let e;
    try { e = heliacalEvent(body, u, place, k); } catch (error) { throw new UnitError(error.message); }
    if (!e) throw new UnitError(`heliacal: no ${HELIACAL_KINDS[k].text} of ${Name(body)} here within ${body === "venus" || body === "mars" ? "two years" : "a year"} (it may never be lost in the Sun's glare here, or never seen)`);
    const err = (x) => Math.max(utError(x), 60);
    const appears = HELIACAL_KINDS[k].appears;
    return named(`${Name(body)}: ${HELIACAL_KINDS[k].text}`, [[appears ? "first seen" : "seen from", at(e.t, err(e.t))], [appears ? "seen until" : "last seen", at(e.end, err(e.end))],
      ["Sun's altitude, best seen", deg(e.sun, 0.5)], ["altitude, first seen", deg(e.alt, 0.1)], ["azimuth, first seen", deg(e.az, 0.1)]]);
  };
  // What a direction pointed to: alignment(azimuth, place[, horizon[,
  // from[, to[, "geometric"]]]]) (alignment.js), the years -3000 to 2000 by
  // default; the stars where first seen rising or last seen setting, or
  // with "geometric" where they cross the horizon. The
  // azimuth's and the horizon's uncertainties (0.1° if exact) set the
  // window, two sigmas, and the Sun's and the Moon's discs widen it. A
  // table: the direction's declination, then the Sun, the Moon and the
  // stars to magnitude 2 that rose or set there, with the years (from, to,
  // the best) and the body's declination in the best year.
  b.alignment = (a, pl, h0, y0, y1, how) => {
    const usage = 'alignment: alignment(azimuth, place[, horizon[, from year[, to year[, "geometric"]]]]), as in alignment(49.9 deg, "Stonehenge", 0.6 deg)';
    if (how !== undefined && !(typeof how === "string" && ["geometric", "seen"].includes(how.trim().toLowerCase()))) throw new UnitError('alignment: the last argument, if any, is "geometric" (the stars where they cross the horizon) or "seen" (where first or last seen, the default)');
    if (!(a instanceof Q)) throw new UnitError(usage);
    const A = env.checkPure(a, "alignment"), place = where("alignment", pl, "49.9 deg, ");
    const H = h0 === undefined ? { n: 0, std: 0 } : env.checkPure(h0, "alignment");
    const from = y0 === undefined ? -3000 : yearArg(env, "alignment", y0, usage.slice(11)), to = y1 === undefined ? Math.max(2000, from) : yearArg(env, "alignment", y1, usage.slice(11));
    if (!(from <= to) || from < MIN_SKY_YEAR || to > MAX_SKY_YEAR) throw new UnitError(`alignment: the years are from ${String(MIN_SKY_YEAR).replace("-", "−")} to ${MAX_SKY_YEAR}, the first not after the second`);
    if (!(Math.abs(H.n / RAD) < 30)) throw new UnitError("alignment: the horizon is an altitude, within 30° of level");
    const r = alignmentSearch(A.n / RAD, H.n / RAD, place, { from, to, sigmaAz: A.std / RAD || 0.1, sigmaAlt: H.std / RAD || 0.1, seen: how === undefined || how.trim().toLowerCase() === "seen" });
    const year = (y) => new Q(y);
    const rows = [[`direction (${r.rising ? "rising" : "setting"})`, year(from), year(to), year(Math.round((from + to) / 2)), deg(r.dec, r.sigma)]];
    for (const m of r.matches) rows.push([m.what, year(m.from), year(m.to), year(Math.round(m.best)), deg(m.decl, 0)]);
    if (!r.matches.length) rows.push(["nothing within the window", year(from), year(to), year(Math.round((from + to) / 2)), deg(r.dec, r.sigma)]);
    const v = [0, 1, 2, 3].map((j) => rows.map((x) => x[j + 1]));
    v.heads = ["from", "to", "best", "declination"];
    v.rows = rows.map((x) => x[0]);
    return v;
  };
  // The next lunar standstill after t: the mean node at the equinox (major)
  // or at 180° (minor), and the Moon's extreme declinations, north and
  // south, with their times; with a place, also the azimuths where those
  // declinations rise and set there (the Moon's center), over a horizon
  b.standstill = (t, pl, h0) => {
    const u = when("standstill", t), s = lunarStandstill(u);
    if (!s) throw new UnitError("standstill: standstills are computed for years −13000 to 16999");
    // the extremes: the Moon's position (not the Earth's rotation, which
    // moves only the time), and in time where the declination, flat there,
    // moves by as much (1.5° a day²), and the error of UT
    const err = (e) => { const T = Math.abs(centuries(e.t)); return (T > 4 ? 12 : T > 3 ? 2 : POS_ERR.moon) / 3600; };
    const time = (e) => at(e.t, Math.min(Math.hypot(Math.sqrt(2 * err(e) / 1.5) * 86400, utError(e.t)), 86400));
    const rows = [[`${s.kind === "major" ? "Major" : "Minor"} standstill (the Moon's node at ${s.kind === "major" ? "0" : "180"}°)`, at(s.t, Math.max(utError(s.t), 30))],
      ["Moon farthest north", time(s.north)], ["declination north", deg(s.north.dec, err(s.north))],
      ["Moon farthest south", time(s.south)], ["declination south", deg(s.south.dec, err(s.south))]];
    if (pl !== undefined) {
      const place = where("standstill", pl), az = standstillAzimuths(s, place, { horizon: horizonArg("standstill", h0) });
      for (const [side, label] of [["north", "farthest north"], ["south", "farthest south"]]) {
        for (const [key, verb] of [["rise", "rises"], ["set", "sets"]]) {
          const e = az[side][key];
          if (e) rows.push([`${verb} ${label} (azimuth)`, deg(e.az, 0.15)]);
        }
      }
    }
    return named(`${s.kind === "major" ? "Major" : "Minor"} lunar standstill`, rows);
  };

  // The day of the Sun at a place, from t: civil dawn, sunrise, noon,
  // sunset, civil dusk and the length of the day, as a table (a row by
  // name: sunday(today)."sunset"); the events that do not happen (polar
  // day or night) are left out
  b.sunday = (t, p) => {
    const u = when("sunday", t), place = where("sunday", p);
    const event = (rising, h0) => {
      const e = riseSet("sun", u, place, rising, h0);
      return e && e.t - u < 86400 + 3600 ? [e.t, Math.min(0.15 / e.rate, 3600)] : null;
    };
    const rise = event(true), set = event(false);
    const rows = [["civil dawn", event(true, -6)], ["sunrise", rise], ["noon", [transit("sun", u, place[1]), 2]], ["sunset", set], ["civil dusk", event(false, -6)]]
      .filter((r) => r[1] && r[1][0] !== null).sort((a, b) => a[1][0] - b[1][0]).map(([l, [x, e]]) => [l, at(x, e)]);
    if (rise && set && set[0] > rise[0]) rows.push(["day length", env.convert(env.mul(new Q(UNum.uncertain(set[0] - rise[0], Math.hypot(rise[1], set[1]))), env.unitValue("s")), ["hms"])]);
    return named("Sun", rows);
  };
  // the next new moon, first quarter, full moon and last quarter after t,
  // in time order (moonphases(today)."full moon")
  b.moonphases = (t) => {
    const u = when("moonphases", t);
    const rows = [["new moon", 0], ["first quarter", 90], ["full moon", 180], ["last quarter", 270]].map(([l, k]) => [l, nextPhase(u, k)])
      .sort((a, b) => a[1] - b[1]).map(([l, x]) => [l, at(x, 60)]);
    return named("Moon phases", rows);
  };
  // The error of an equinox or solstice (s): about 15 s from the Sun's
  // position within 4000 years of 2000, up to 7 minutes beyond, where the
  // nutation (17″ in longitude) is extrapolated; and the uncertainty of ΔT
  const seasonError = (year) => Math.hypot(Math.abs(year - 2000) <= 4000 ? 20 : 420, deltaTError(year));
  const seasonRange = (name) => `${name}: the years from ${String(MIN_SKY_YEAR).replace("-", "−")} to ${MAX_SKY_YEAR}`;
  // the equinoxes and solstices of a year (seasons(2027)."June solstice")
  b.seasons = (y) => {
    const year = yearArg(env, "seasons", y);
    const rows = ["March equinox", "June solstice", "September equinox", "December solstice"].map((l, k) => {
      const t = season(year, k);
      if (t === null) throw new UnitError(seasonRange("seasons"));
      return [l, at(t, seasonError(year))];
    });
    return named(String(year), rows);
  };

  // solar noon: the Sun on the meridian, to a few seconds
  b.noon = (t, p) => dateQ(env, UNum.uncertain(transit("sun", when("noon", t), where("noon", p)[1]), 2));
  // the phases agree with precise ephemerides to about a minute
  for (const [name, target] of [["newmoon", 0], ["firstquarter", 90], ["fullmoon", 180], ["lastquarter", 270]]) {
    b[name] = (t) => dateQ(env, UNum.uncertain(nextPhase(when(name, t), target), 60));
  }
  // equinoxes and solstices of a year, (March, September) and (June,
  // December)
  for (const [name, ks] of [["equinox", [0, 2]], ["solstice", [1, 3]]]) {
    b[name] = (y) => {
      const year = yearArg(env, name, y);
      return ks.map((k) => {
        const t = season(year, k);
        if (t === null) throw new UnitError(seasonRange(name));
        return dateQ(env, UNum.uncertain(t, seasonError(year)));
      });
    };
  }
  b.phase = (t) => {
    const m = moonPhase(when("phase", t));
    return [new Q(UNum.uncertain(m.fraction, 0.001)), days(UNum.uncertain(m.age, 60 / 86400))];
  };
  // lst(t), lst(t, longitude) or lst(t, place)
  b.lst = (t, p) => {
    const lon = p instanceof Q ? env.checkPure(p, "lst").n / RAD : where("lst", p)[1];
    const s = siderealTime(when("lst", t), lon) / 15 * 3600;
    return env.convert(env.mul(new Q(s), env.unitValue("s")), ["hms"]);
  };
  // for the Hebrew calendar, whose days begin at sunset: whether the time
  // t is after the sunset of the day beginning at start
  env.afterSunset = (t, start) => {
    if (!env.location) return false;
    const e = riseSet("sun", start, env.location, false);
    return Boolean(e && e.t - start < 86400 + 3600 && t >= e.t);
  };
}

export { SKY_FNS, BODY_FNS, COORD_FNS, skyBuiltins, skyView };
