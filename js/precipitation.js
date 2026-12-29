// Local precipitation in horizontal world coordinates [east, north, up].
// Amounts are preceding-hour totals, rendered as that hour's mean rates;
// they cannot describe the timing of individual showers within the hour.
const RAD = Math.PI / 180;
const amount = x => Number.isFinite(x) ? Math.max(0, x) : null;
export function precipitationState(forecast) {
  const f = forecast || {}, total = amount(f.precipitation), snow = amount(f.snowfall);
  const snowCode = [71, 73, 75, 77, 85, 86].includes(f.code);
  // Open-Meteo: 7 cm new snow = 10 mm water equivalent. New forecasts
  // provide rain and showers explicitly; older offline forecasts may not.
  const rain = amount(f.rain), showers = amount(f.showers);
  const snowCM = snow ?? (snowCode && total != null ? Math.max(0, total - (rain ?? 0) - (showers ?? 0)) * .7 : 0);
  const rainMM = rain != null && showers != null ? rain + showers : total != null ? Math.max(0, total - snowCM * 10 / 7) : (rain ?? 0) + (showers ?? 0);
  const speed = amount(f.wind), direction = Number.isFinite(f.windDirection) ? f.windDirection * RAD : null;
  const wind = speed != null && direction != null ? [-speed / 3.6 * Math.sin(direction), -speed / 3.6 * Math.cos(direction)] : [0, 0];
  return { rain: rainMM, snow: snowCM, drizzle: [51, 53, 55, 56, 57].includes(f.code), wind,
    gust: direction != null && speed != null ? Math.max(0, (amount(f.gusts) ?? speed) - speed) / 3.6 : 0,
    visibility: Number.isFinite(f.visibility) && f.visibility > 0 ? f.visibility : null,
    active: rainMM > 0 || snowCM > 0 };
}
function random(seed) {
  return () => { let n = seed += 0x6D2B79F5; n = Math.imul(n ^ n >>> 15, n | 1); n ^= n + Math.imul(n ^ n >>> 7, n | 61); return ((n ^ n >>> 14) >>> 0) / 4294967296; };
}
const rand = random(7319);
const particles = Array.from({ length: 2400 }, () => ({ phase: rand(), depth: rand(), fall: .8 + rand() * .4, frequency: .35 + rand(), angle: rand() * Math.PI * 2 }));
const wrap = x => ((x + 25) % 50 + 50) % 50 - 25;
// Smaller drizzle drops need more particles per millimetre of water.
// Fractional counts keep the last particle partially opaque, so no intensity
// buckets or minimum rain amount are introduced even at very small rates.
export function precipitationBudget(rate, snow = false, area = 1, drizzle = false) {
  return (snow ? 1800 : 2400) * (Math.max(0, rate) / (Math.max(0, rate) + (snow ? .8 : drizzle ? .12 : 1.5))) * Math.min(1, area);
}
export function precipitationParticle(index, snow, state, time, ground = 2) {
  const q = particles[index % particles.length], terminal = snow ? 1.1 : state.drizzle ? 1.6 : 5 + 3 * (1 - Math.exp(-state.rain / 4));
  const speed = terminal * q.fall, height = 28, life = height / speed, clock = time + q.phase * life, cycle = Math.floor(clock / life), age = clock - cycle * life;
  const spawn = random((Math.imul(index + 1, 374761393) ^ Math.imul(cycle + 1, 668265263)) >>> 0);
  const windSpeed = Math.hypot(...state.wind), gust = windSpeed > 0 ? Math.min(state.gust, windSpeed) * .15 : 0;
  // Integrate a bounded gust instead of multiplying its current velocity by
  // elapsed time. Each particle has its own turbulence and new spawn per pass.
  const pulse = gust / q.frequency * (Math.sin(age * q.frequency + q.angle) - Math.sin(q.angle));
  const drift = snow ? .35 * (Math.sin(age * q.frequency + q.angle) - Math.sin(q.angle)) : 0;
  const x = wrap(spawn() * 50 - 25 + state.wind[0] * age + (windSpeed ? state.wind[0] / windSpeed * pulse : 0) + drift);
  const y = wrap(spawn() * 50 - 25 + state.wind[1] * age + (windSpeed ? state.wind[1] / windSpeed * pulse : 0));
  return { position: [x, y, height - ground - age * speed], velocity: [state.wind[0], state.wind[1], -speed], size: q.depth, angle: q.angle };
}
export function projectPrecipitation(position, { W, H, radius, rotation: r, gnomonic = false }) {
  const distance = Math.hypot(...position); if (distance < 1) return null;
  const forward = (r[6] * position[0] + r[7] * position[1] + r[8] * position[2]) / distance;
  if (forward < .08) return null;
  const denominator = distance * (gnomonic ? 2 * forward : 1 + forward);
  return { x: W / 2 - radius * (r[0] * position[0] + r[1] * position[1] + r[2] * position[2]) / denominator,
    y: H / 2 - radius * (r[3] * position[0] + r[4] * position[1] + r[5] * position[2]) / denominator, distance };
}
// How rain and snow are drawn. As the eye sees them: faint, and lost in the
// dark. `vivid`, to tell the weather at a glance (Aer): more and larger ones,
// as clear by night as by day, each with a dark side to show before a pale sky,
// and falling past the ground too (`ground`: m from the eye down to their end).
const NATURAL = { more: 1, areaFrom: 0, rain: .35, drizzle: .5, snow: .8, reach: 18, width: .65, fine: .8, shutter: 1, longest: 60, size: 1, edge: 0, ground: 2 };
const VIVID = { more: 2, areaFrom: .5, rain: .75, drizzle: .7, snow: .95, reach: 24, width: 1.2, fine: 1, shutter: 4, longest: 160, size: 1.5, edge: .7, ground: 10 };
// An independent transparent layer: weather never rerenders the terrain or
// physical sky just to move particles. Low density and capped at 30 fps; the
// vivid one at 60, or 30 where drawing it takes long.
const LONG = 5, SHORT = 3;
export function createPrecipitation(canvas, { visible = () => true, vivid = false } = {}) {
  const look = vivid ? VIVID : NATURAL, ctx = canvas.getContext('2d'), motion = matchMedia('(prefers-reduced-motion: reduce)'), abort = new AbortController();
  let settings = null, state = precipitationState(null), raf = 0, time = 0, last = 0, intersecting = true, destroyed = false, frames = 0, lastPaint = -Infinity, cost = 0, slow = !vivid, key = '';
  const running = () => !destroyed && state.active && settings && !settings.paused && !motion.matches && !document.hidden && canvas.isConnected && visible() && intersecting;
  function cancel() { cancelAnimationFrame(raf); raf = 0; last = 0; }
  // `now`: the time of the screen's frame. Frames are taken a little early, so
  // that the pace is a whole number of the screen's, and even.
  function paint(force = false, now = performance.now()) {
    if (!settings || destroyed) return;
    if (!force && now - lastPaint < 1000 / (slow ? 30 : 60) - 4) return; lastPaint = now;
    const start = performance.now();
    const { W, H } = settings, dpr = Math.min(1.5, window.devicePixelRatio || 1), w = Math.max(1, Math.round(W * dpr)), h = Math.max(1, Math.round(H * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    if (!state.active) return;
    for (const snow of [false, true]) {
      const count = look.more * precipitationBudget(snow ? state.snow : state.rain, snow, Math.max(look.areaFrom, W * H / 600000), state.drizzle);
      ctx.fillStyle = '#e6ecf1'; ctx.lineCap = vivid ? 'round' : 'butt';
      for (let i = 0; i < Math.ceil(count); i++) {
        const particle = precipitationParticle(i + (snow ? 600 : 0), snow, state, time, settings.ground ?? look.ground), q = projectPrecipitation(particle.position, settings);
        if (!q || q.x < -20 || q.x > W + 20 || q.y < -20 || q.y > H + 20) continue;
        if (settings.labels?.some(({ box }) => q.x > box[0] - 4 && q.x < box[2] + 4 && q.y > box[1] - 4 && q.y < box[3] + 4)) continue;
        ctx.globalAlpha = Math.min(1, count - i) * (snow ? look.snow : state.drizzle ? look.drizzle : look.rain) * Math.min(1, look.reach / q.distance) * (vivid ? 1 : settings.light ?? 1);
        const alpha = ctx.globalAlpha;
        if (snow) {
          const size = look.size * Math.min(3, Math.max(.45, (10 + 16 * particle.size) / q.distance));
          ctx.beginPath(); ctx.ellipse(q.x, q.y, size, size * (.6 + .3 * particle.size), particle.angle, 0, Math.PI * 2);
          if (look.edge) { ctx.globalAlpha = alpha * look.edge; ctx.strokeStyle = '#24384a'; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = alpha; }
          ctx.fill();
        } else {
          const shutter = look.shutter * (state.drizzle ? .018 : .025);
          const end = projectPrecipitation(particle.position.map((v, k) => v + particle.velocity[k] * shutter), settings);
          if (!end || Math.hypot(end.x - q.x, end.y - q.y) > look.longest) continue;
          const width = state.drizzle ? look.fine : look.width;
          ctx.lineWidth = width;
          if (look.edge) { ctx.globalAlpha = alpha * look.edge; ctx.strokeStyle = '#24384a'; ctx.beginPath(); ctx.moveTo(q.x + width, q.y); ctx.lineTo(end.x + width, end.y); ctx.stroke(); ctx.globalAlpha = alpha; }
          ctx.strokeStyle = '#d7e3ed'; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(end.x, end.y); ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1; canvas.dataset.frames = String(++frames);
    if (vivid) { cost += (performance.now() - start - cost) * .1; slow = cost > (slow ? SHORT : LONG); }
  }
  function schedule() {
    if (!running() || raf) return;
    raf = requestAnimationFrame(now => { raf = 0; if (!running()) { cancel(); return; } time += last ? Math.min(.1, (now - last) / 1000) : 1 / 60; last = now; paint(false, now); schedule(); });
  }
  function resume() { cancel(); if (settings && visible() && !document.hidden) paint(true); schedule(); }
  document.addEventListener('visibilitychange', resume, { signal: abort.signal });
  motion.addEventListener('change', resume, { signal: abort.signal });
  const observer = new IntersectionObserver(entries => { intersecting = entries[0].isIntersecting; if (intersecting) resume(); else cancel(); });
  observer.observe(canvas);
  return {
    update(next) {
      settings = next; state = precipitationState(next?.forecast); canvas.hidden = !state.active;
      canvas.dataset.rain = String(state.rain); canvas.dataset.snow = String(state.snow); canvas.dataset.wind = JSON.stringify(state.wind);
      if (!next || !state.active) { key = ''; cancel(); ctx.clearRect(0, 0, canvas.width, canvas.height); return; }
      const nextKey = JSON.stringify([state, next.W, next.H, next.radius, next.rotation, next.gnomonic, next.light, next.paused]);
      if (nextKey !== key) { key = nextKey; paint(next.paused || motion.matches); }
      if (!running()) cancel(); else schedule();
    },
    destroy() { destroyed = true; cancel(); observer.disconnect(); abort.abort(); ctx.clearRect(0, 0, canvas.width, canvas.height); },
  };
}
