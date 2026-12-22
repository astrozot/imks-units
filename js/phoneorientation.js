// Shared phone attitude estimator. Sensor callbacks never draw. Angles in
// degrees, timestamps in performance.now() milliseconds; quaternions [x,y,z,w].
const R = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const norm = (q) => { const n = Math.hypot(...q); return q.map((v) => v / n); };
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const wrap = (a) => ((a + 540) % 360 + 360) % 360 - 180;
export const multiply = (a, b) => [
  a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],
  a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
  a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],
  a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2],
];
const inverse = (q) => [-q[0],-q[1],-q[2],q[3]];
const axis = (i, degrees) => { const q = [0,0,0,Math.cos(degrees*R/2)]; q[i] = Math.sin(degrees*R/2); return q; };
export const attitude = (alpha, beta, gamma) => multiply(multiply(axis(2, alpha), axis(0, beta)), axis(1, gamma));
export const rotate = (q, v) => multiply(multiply(q, [...v, 0]), [-q[0],-q[1],-q[2],q[3]]).slice(0,3);
export const distance = (a, b) => 2 * Math.acos(clamp(Math.abs(dot(a,b)), 0, 1)) / R;
const interpolate = (a, b, k) => {
  const d = dot(a,b), sign = d < 0 ? -1 : 1, angle = Math.acos(clamp(Math.abs(d),0,1));
  if (angle < 1e-5) return norm(a.map((v,i) => v + k*(sign*b[i]-v)));
  const x = Math.sin((1-k)*angle)/Math.sin(angle), y = sign*Math.sin(k*angle)/Math.sin(angle);
  return a.map((v,i) => x*v+y*b[i]);
};
const bearing = (v) => Math.atan2(v[0],v[1])/R;
// Camera projection uses negative screen x, positive screen up and the back
// of the phone. Rotating the screen does not rotate the sensor's axes.
export function camera(q, screenAngle = 0) {
  const s = multiply(q, axis(2, -screenAngle));
  return [...rotate(s,[-1,0,0]), ...rotate(s,[0,1,0]), ...rotate(s,[0,0,-1])];
}

// A camera stores world-to-camera rows. Convert its transpose to a unit
// quaternion so a drag can calibrate all three axes without losing roll.
function cameraAttitude(m) {
  const a = [m[0],m[3],m[6],m[1],m[4],m[7],m[2],m[5],m[8]], t = a[0]+a[4]+a[8];
  if (t > 0) { const s = Math.sqrt(t+1)*2; return [(a[7]-a[5])/s,(a[2]-a[6])/s,(a[3]-a[1])/s,s/4]; }
  const i = a[0] > a[4] && a[0] > a[8] ? 0 : a[4] > a[8] ? 1 : 2, j = (i+1)%3, k = (i+2)%3;
  const s = Math.sqrt(1+a[i*3+i]-a[j*3+j]-a[k*3+k])*2, q = [0,0,0,0];
  q[i]=s/4; q[j]=(a[j*3+i]+a[i*3+j])/s; q[k]=(a[k*3+i]+a[i*3+k])/s; q[3]=(a[k*3+j]-a[j*3+k])/s;
  return norm(q);
}

// The user's last heading correction (degrees added to the compass's
// bearings), kept between sessions: a phone's compass error is mostly its
// own and the place's. Forgotten after a week.
const HEADING_STORE = 'imks-phone-heading-v1', HEADING_DAYS = 7;
function loadHeading() {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(HEADING_STORE));
    return saved && Number.isFinite(saved.offset) && Date.now() - saved.at < HEADING_DAYS * 864e5 ? saved.offset : null;
  } catch { return null; }
}
function saveHeading(offset) {
  try { globalThis.localStorage?.setItem(HEADING_STORE, JSON.stringify({ offset, at: Date.now() })); } catch { /* private mode */ }
}

export class PhoneOrientation {
  // remember: keep the user's heading correction between sessions.
  constructor({ remember = false } = {}) {
    this.raw = this.filtered = null;
    this.last = this.relativeAt = this.motionAt = -Infinity;
    this.correction = [0,0,0,1];
    this.yaw = 0; this.anchored = false; this.aligned = false;
    // Magnetic declination (degrees east) at the place: compasses give
    // magnetic north, views true north.
    this.declination = 0;
    // The last compass reading and what was made of it (diagnostics).
    this.compass = null;
    this.keep = remember; this.remembered = false;
    const offset = remember ? loadHeading() : null;
    if (offset !== null) { this.correction = axis(2,-offset); this.remembered = true; }
    this.quality = 'Waiting for orientation'; this.source = null;
    this.intervals = []; this.drawTimes = [];
    this.gyro = null; this.absolute = null;
    // The last second of filtered attitudes, so that a view can be drawn as
    // the phone was when a (delayed) camera frame was taken.
    // A lens calibration keeps more (holdHistory).
    this.history = []; this.historyMs = 1000; this.holds = 0;
  }
  holdHistory() {
    this.holds++; this.historyMs = 60000;
    let held = true;
    return () => { if (held && --this.holds === 0) this.historyMs = 1000; held = false; };
  }
  setDeclination(degrees) { if (Number.isFinite(degrees)) this.declination = degrees; }
  // The compass's heading names the direction of the phone's top when it
  // lies flat and of its back (the camera) when it is upright: the bearing
  // of the more horizontal of the two, in the attitude's own frame.
  static facing(q) {
    const top = rotate(q,[0,1,0]), back = rotate(q,[0,0,-1]), ht = Math.hypot(top[0],top[1]), hb = Math.hypot(back[0],back[1]);
    return hb >= ht ? { axis: 'back', bearing: bearing(back) } : { axis: 'top', bearing: bearing(top) };
  }
  // Follow the compass's north: at once when there is none yet; later only
  // from fresh readings (`fresh`: the phone has not turned since the heading
  // last changed; Safari's heading lags behind turns and repeats while
  // unchanged)
  // that stayed within 2° for half a second while the phone was not
  // turning, at most `speed` degrees a second, and not across a jump of
  // `limit` degrees or more.
  steer(yaw, now, dt, { limit = 60, speed = 2, fresh = true } = {}) {
    if (!this.anchored) { this.yaw = yaw; this.anchored = true; this.northCandidate = { yaw, since: now }; return; }
    if (!fresh) return;
    if (!this.northCandidate || Math.abs(wrap(yaw-this.northCandidate.yaw)) > 2) { this.northCandidate = { yaw, since: now }; return; }
    const turning = now-this.motionAt < 250 && this.gyro > 5;
    if (now-this.northCandidate.since < 500 || turning) return;
    const error = wrap(yaw-this.yaw);
    if (Math.abs(error) > 1 && Math.abs(error) < limit) this.yaw += clamp(error,-speed*dt,speed*dt);
  }
  motion(ev, now) {
    const r = ev.rotationRate;
    if (r && [r.alpha,r.beta,r.gamma].every(Number.isFinite)) {
      this.gyro = Math.hypot(r.alpha,r.beta,r.gamma); this.motionAt = now;
    }
  }
  update(ev, now, absoluteEvent = false) {
    if (![ev.alpha,ev.beta,ev.gamma].every(Number.isFinite)) return false;
    const q = attitude(ev.alpha,ev.beta,ev.gamma);
    const ios = Number.isFinite(ev.webkitCompassHeading);
    const absolute = !ios && (absoluteEvent || ev.absolute === true);
    if (absolute) {
      if (absoluteEvent) this.absoluteEventAt = now;
      else if (now - (this.absoluteEventAt ?? -Infinity) < 250) return false;
      this.absolute = { q, time: now };
      // A fresh relative stream supplies movement without magnetic jumps.
      if (now - this.relativeAt < 300) return false;
    } else this.relativeAt = now;
    const dt = clamp((now-this.last)/1000, .001, .1);
    const gap = now-this.last > 300;
    if (!gap && now > this.last) {
      this.intervals.push(now-this.last); if (this.intervals.length > 120) this.intervals.shift();
    }
    // Do not mix reference frames when a preferred stream becomes available.
    const source = ios ? 'relative-compass' : absolute ? 'absolute' : 'relative';
    const changed = this.source && this.source !== source;
    if (changed && this.raw) {
      const old = rotate(multiply(axis(2,this.yaw),this.raw),[0,0,-1]);
      const next = rotate(q,[0,0,-1]);
      if (Math.hypot(old[0],old[1]) > .1 && Math.hypot(next[0],next[1]) > .1) this.yaw = wrap(bearing(next)-bearing(old));
    }
    if (ios) {
      const good = ev.webkitCompassHeading >= 0 && Number.isFinite(ev.webkitCompassAccuracy) && ev.webkitCompassAccuracy >= 0 && ev.webkitCompassAccuracy <= 20;
      // Safari combines a relative attitude (alpha from an arbitrary start)
      // with a separate CLHeading reading (magnetic), without exposing the
      // heading's timestamp. North is the offset between the two, along
      // the direction the heading names; steer() follows it only from
      // steady readings, so a stale heading does not cancel real motion.
      const facing = PhoneOrientation.facing(q), yaw = wrap(facing.bearing-ev.webkitCompassHeading);
      // Where the phone pointed (its own bearing) when the heading last
      // changed: once it has turned more than 1° from there, the heading is
      // stale until it changes again.
      if (ev.webkitCompassHeading !== this.lastHeading) { this.lastHeading = ev.webkitCompassHeading; this.headingBearing = facing.bearing; }
      const fresh = Math.abs(wrap(facing.bearing-this.headingBearing)) < 1;
      this.compass = { heading: ev.webkitCompassHeading, accuracy: ev.webkitCompassAccuracy, alpha: ev.alpha, beta: ev.beta, gamma: ev.gamma, axis: facing.axis, candidate: yaw, yaw: this.yaw, good };
      if (good && !this.aligned) this.steer(yaw, now, dt, { fresh });
      this.quality = this.aligned ? 'Aligned with the sky' : this.anchored ? (good ? `Compass north${this.remembered ? ', with your last correction' : ''} · align with an object for accuracy` : 'Compass unreliable · keeping the heading') : 'Compass unavailable or unreliable · align with an object';
    } else if (!absolute && this.absolute && now-this.absolute.time < 100 && !this.aligned) {
      const a = rotate(this.absolute.q,[0,0,-1]), b = rotate(q,[0,0,-1]);
      if (Math.hypot(a[0],a[1]) > .1 && Math.hypot(b[0],b[1]) > .1) {
        const yaw = wrap(bearing(b)-bearing(a));
        if (!this.northCandidate || Math.abs(wrap(yaw-this.northCandidate.yaw)) > 2) this.northCandidate = { yaw, since: now };
        else if (now-this.northCandidate.since > 500) {
          const error = wrap(yaw-this.yaw);
          // Establish north only from sustained consistent observations. Later
          // corrections have a dead band and a 0.3 degree/s speed limit; manual
          // alignment always wins. Reject large inconsistent magnetic jumps.
          if (!this.anchored) { this.yaw = yaw; this.anchored = true; }
          else if (Math.abs(error) > 1 && Math.abs(error) < 10) this.yaw += clamp(error,-.3*dt,.3*dt);
        }
      }
    }
    if (!ios) this.quality = this.aligned ? 'Aligned with the sky' : absolute || this.anchored ? 'Magnetic north · align with an object for accuracy' : 'Relative directions · align with an object';
    // With only an absolute stream, a large attitude jump contradicted by
    // a fresh quiet gyro is a compass reset, not physical phone movement.
    if (absolute && this.raw && !gap && !changed && now-this.motionAt < 250 &&
        distance(this.raw,q) > Math.max(.5,this.gyro*dt*3+.3)) {
      this.correction = norm(multiply(this.filtered,inverse(multiply(axis(2,this.yaw-this.declination),q))));
      this.raw = q; this.last = now; this.quality = 'Compass disturbed · keeping the heading';
      return true;
    }
    // Compass north is magnetic: turned by the declination to true north.
    const target = multiply(this.correction,multiply(axis(2,this.yaw-this.declination),q));
    const rate = this.raw && !gap && !changed ? distance(this.raw,q)/dt : 0;
    const still = now-this.motionAt < 250 ? this.gyro < .3 : true;
    const error = this.filtered ? distance(this.filtered,target) : 0;
    // Angular hysteresis suppresses stationary noise without a sticky large
    // dead zone. Fast motion uses a 12 ms time constant, quiet motion 80 ms.
    if (!this.filtered || gap || changed) this.filtered = target;
    else if (!(still && error < .12)) {
      const speed = Math.max(now-this.motionAt < 250 ? this.gyro : rate, error/.03);
      const tau = .08 + (.012-.08)*clamp(speed/15,0,1);
      this.filtered = interpolate(this.filtered,target,1-Math.exp(-dt/tau));
    }
    this.raw = q; this.last = now; this.source = source;
    this.filterDegrees = distance(this.filtered,target);
    this.remember(now, changed);
    return true;
  }
  remember(now, restart = false) {
    if (restart) this.history.length = 0;
    const h = this.history;
    if (h.length && now <= h.at(-1).t) h.pop();
    h.push({ t: now, q: this.filtered });
    while (h.length > 2 && now - h[1].t > this.historyMs) h.shift();
  }
  // A correction (alignment, a drag) applies to the remembered attitudes too.
  correct(delta) { for (const e of this.history) e.q = norm(multiply(delta, e.q)); }
  // The attitude at a time (ms): interpolated between sensor events, the
  // oldest/newest one outside them.
  attitudeAt(time) {
    const h = this.history;
    if (!this.filtered || !h.length || time >= h.at(-1).t) return this.filtered;
    if (time <= h[0].t) return h[0].q;
    let i = h.length - 1; while (h[i - 1].t > time) i--;
    const a = h[i - 1], b = h[i];
    return norm(interpolate(a.q, b.q, (time - a.t) / (b.t - a.t)));
  }
  rotation(screenAngle = 0) { return this.filtered && camera(this.filtered,screenAngle); }
  rotationAt(time, screenAngle = 0) { const q = this.attitudeAt(time); return q && camera(q,screenAngle); }
  align(direction) {
    if (!this.filtered) return false;
    const from = rotate(this.filtered,[0,0,-1]);
    // Near zenith/nadir a single object cannot constrain heading.
    if (Math.hypot(from[0],from[1]) < .15 || Math.hypot(direction[0],direction[1]) < .15) return false;
    const correction = wrap(bearing(from)-bearing(direction));
    this.correction = multiply(axis(2,correction),this.correction);
    this.filtered = multiply(axis(2,correction),this.filtered);
    this.correct(axis(2,correction));
    this.aligned = this.anchored = true; this.quality = 'Aligned with the sky';
    this.keepHeading();
    return true;
  }
  // How far the correction turns bearings (degrees east): saved for the
  // next session when remembering.
  headingOffset() { return bearing(rotate(this.correction,[0,1,0])); }
  keepHeading() { if (this.keep) saveHeading(this.headingOffset()); }
  calibrate(from, to) {
    if (!this.filtered) return;
    const delta = multiply(cameraAttitude(to),inverse(cameraAttitude(from)));
    this.correction = norm(multiply(delta,this.correction));
    this.filtered = norm(multiply(delta,this.filtered));
    this.correct(delta);
    this.aligned = this.anchored = true; this.quality = 'Aligned by panning';
    this.keepHeading();
  }
  drawn(ms) { this.drawTimes.push(ms); if (this.drawTimes.length > 120) this.drawTimes.shift(); }
  diagnostics(now) {
    const sorted = [...this.drawTimes].sort((a,b)=>a-b);
    return { source:this.source, quality:this.quality, sampleAgeMs:now-this.last,
      eventHz:this.intervals.length ? 1000*this.intervals.length/this.intervals.reduce((a,b)=>a+b,0) : null,
      filterDegrees:this.filterDegrees, drawP95Ms:sorted.length ? sorted[Math.floor((sorted.length-1)*.95)] : null };
  }
}
