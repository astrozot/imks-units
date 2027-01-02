// The wind in motion: trails that drift with it, on a canvas of their own over the map (the map itself is not redrawn).
// Each is the last LINKS * STEP seconds of a particle's way, thinner and fainter towards its end, faster on screen with more
// wind, whatever the zoom (`pace`). The motion is sampled on a screen grid when the map stops and blended between its
// points, so that the trails bend smoothly around a low. The particles move in steps of STEP, and the pictures slide between
// the steps, so that they are smooth at any rate and the trails as long after a slow picture. They start at full length.
// While the map moves they go on and go with it; when the page is hidden nothing is drawn, and after a while without a
// touch, move or new time they stop too, to spare the battery.
const RAD = Math.PI / 180, CELL = 12, STEP = .05, IDLE_MS = 60e3, LINKS = 26, ROWS = LINKS + 2, WIDTH = 1.3;
// A particle for so many square pixels, and the most of them: with WebGL, and with plain drawing.
const DENSITY = { gl: [120, 17000, 60], plain: [180, 4000, 30] };
// Pixels a second for a wind in km/h: less than in proportion, or a light wind would be dots that hardly move.
export const pace = speed => 4 * speed ** .7;
// The field at a place, bilinear between the grid's places: [east, north]
// km/h, or null outside the grid or next to a place without wind.
export function fieldAt({ shape, u, v }, lon, lat) {
  const x = (lon - shape.west) / shape.dLon, y = (lat - shape.south) / shape.dLat;
  if (!(x >= 0 && y >= 0 && x <= shape.nx - 1 && y <= shape.ny - 1)) return null;
  const i = Math.min(shape.nx - 2, Math.floor(x)), j = Math.min(shape.ny - 2, Math.floor(y)), fx = x - i, fy = y - j;
  const at = (a, di, dj) => a[(j + dj) * shape.nx + i + di];
  const mix = a => (at(a, 0, 0) * (1 - fx) + at(a, 1, 0) * fx) * (1 - fy) + (at(a, 0, 1) * (1 - fx) + at(a, 1, 1) * fx) * fy;
  const e = shape.nx > 1 && shape.ny > 1 ? mix(u) : u[0], n = shape.nx > 1 && shape.ny > 1 ? mix(v) : v[0];
  return Number.isFinite(e) && Number.isFinite(n) ? [e, n] : null;
}
// The flow ([x, y, speed] at each point of a grid) at a place in cells,
// blended between the four points around it; those without wind are left
// out, and where the nearest has none there is none (false). Into `out`.
function flowInto(out, flow, cols, rows, x, y) {
  if (!(x >= 0 && y >= 0 && x <= cols - 1 && y <= rows - 1)) return false;
  if (!Number.isFinite(flow[(Math.round(y) * cols + Math.round(x)) * 3])) return false;
  const c = Math.min(cols - 2, Math.floor(x)), r = Math.min(rows - 2, Math.floor(y)), fx = x - c, fy = y - r;
  let sum = 0, e = 0, n = 0, s = 0;
  for (let q = 0; q < 4; q++) {
    const k = ((r + (q >> 1)) * cols + c + (q & 1)) * 3, w = (q & 1 ? fx : 1 - fx) * (q >> 1 ? fy : 1 - fy);
    if (!w || !Number.isFinite(flow[k])) continue;
    e += flow[k] * w; n += flow[k + 1] * w; s += flow[k + 2] * w; sum += w;
  }
  out[0] = e / sum; out[1] = n / sum; out[2] = s / sum; return true;
}
export const flowAt = (flow, cols, rows, x, y) => { const out = [0, 0, 0]; return flowInto(out, flow, cols, rows, x, y) ? out : null; };
// The trails: the last ROWS places of each particle, a row of all the particles for each step, in a ring (`row(0)`: the newest).
// A place is [x, y, speed, whether it follows from the one before (1) or the particle starts there (0)].
// `velocity(out, x, y)` puts [px/s, px/s, km/h] in `out`, or gives false where there is none.
export function trails(velocity, random = Math.random) {
  const v = [0, 0, 0], m = [0, 0, 0];
  let count = 0, w = 0, h = 0, nodes = new Float32Array(0), left = new Int16Array(0), head = 0;
  const row = k => (head + k) % ROWS, life = () => 20 + random() * 45;
  // One step of a particle, from place `o` of the nodes to place `to`; false if the wind ends.
  function go(o, to, dt = STEP) {
    const x = nodes[o], y = nodes[o + 1], on = velocity(v, x, y);
    if (!on) { nodes[to] = x; nodes[to + 1] = y; nodes[to + 2] = nodes[o + 2]; nodes[to + 3] = 1; return false; }
    // With the wind half way: steps along the first one would spiral out of a vortex.
    const by = velocity(m, x + v[0] * dt / 2, y + v[1] * dt / 2) ? m : v;
    nodes[to] = x + by[0] * dt; nodes[to + 1] = y + by[1] * dt; nodes[to + 2] = v[2]; nodes[to + 3] = 1; return true;
  }
  const at = (k, p) => (row(k) * count + p) * 4;
  // A particle with its whole trail behind it, found going back against the wind, at a random moment of its life.
  function grown(p, x, y) {
    let o = at(0, p), on = true; nodes[o] = x; nodes[o + 1] = y; nodes[o + 2] = 0;
    for (let k = 1; k < ROWS; k++) { const to = at(k, p); on &&= go(o, to, -STEP); if (!on) nodes.copyWithin(to, o, o + 3); nodes[o + 3] = +on; if (on && k === 1) nodes[o + 2] = nodes[to + 2]; o = to; }
    nodes[o + 3] = 0; left[p] = nodes[at(0, p) + 3] ? random() * 65 : -random() * ROWS;
  }
  return {
    row, get count() { return count; }, get nodes() { return nodes; },
    step() {
      head = (head + ROWS - 1) % ROWS;
      for (let p = 0; p < count; p++) {
        const to = at(0, p), o = at(1, p);
        if (left[p] > 0) { left[p]--; if (!go(o, to)) left[p] = 0; continue; }
        // It ends where it is, and its trail runs out before it starts again elsewhere.
        if (--left[p] >= -ROWS) { nodes[to] = nodes[o]; nodes[to + 1] = nodes[o + 1]; nodes[to + 2] = nodes[o + 2]; nodes[to + 3] = 1; continue; }
        nodes[to] = random() * w; nodes[to + 1] = random() * h; nodes[to + 2] = 0; nodes[to + 3] = 0; left[p] = life();
      }
    },
    // `total` particles on a screen of another size or after the map has moved by `matrix` (as CSS's): those still on it stay, as
    // far as they are not too many for their part of it, and the others start again, grown, mostly where there are none.
    fit(total, width, height, [a, b, c, d, e, f] = [1, 0, 0, 1, 0, 0]) {
      const old = nodes, n = count, W = w, H = h, det = a * d - b * c, was = head;
      // Whether a place now was on the screen before.
      const known = (x, y) => { const X = (d * (x - e) - c * (y - f)) / det, Y = (a * (y - f) - b * (x - e)) / det; return X >= 0 && Y >= 0 && X <= W && Y <= H; };
      let part = 0; if (n) for (let q = 0; q < 400; q++) part += known((q % 20 + .5) / 20 * width, (Math.floor(q / 20) + .5) / 20 * height) / 400;
      const inside = []; for (let p = 0; p < n; p++) { const o = (was * n + p) * 4, x = a * old[o] + c * old[o + 1] + e, y = b * old[o] + d * old[o + 1] + f; if (x >= 0 && y >= 0 && x <= width && y <= height) inside.push(p); }
      const keep = Math.min(1, part * total / (inside.length || 1)), lefts = left;
      count = total; w = width; h = height; nodes = new Float32Array(total * ROWS * 4); left = new Int16Array(total);
      let p = 0;
      for (const q of inside) {
        if (p === total) break; if (random() > keep) continue;
        for (let r = 0; r < ROWS; r++) { const o = (r * n + q) * 4, to = (r * count + p) * 4, x = old[o], y = old[o + 1]; nodes[to] = a * x + c * y + e; nodes[to + 1] = b * x + d * y + f; nodes[to + 2] = old[o + 2]; nodes[to + 3] = old[o + 3]; }
        left[p++] = lefts[q];
      }
      const fresh = (1 - part) * total / (total - p || 1);
      for (; p < total; p++) { let x, y, tries = 0; const out = n && random() < fresh; do { x = random() * w; y = random() * h; } while (out && known(x, y) && ++tries < 50); grown(p, x, y); }
    },
  };
}
// A link of the trails, `part` of a step after the last: between places `a` and `b`, older, and `b` and `c`.
const VERTEX = `#version 300 es
layout(location=0) in vec4 a; layout(location=1) in vec4 b; layout(location=2) in vec4 c;
uniform vec2 size; uniform float width; uniform float part; uniform float link; uniform vec4 inks[8]; uniform float from[8];
out vec4 ink; out float side; out float wide;
void main() {
  float end = float(gl_VertexID >> 1), at = (link + end) / ${LINKS}.; side = float(gl_VertexID & 1) * 2. - 1.;
  vec2 head = mix(b.xy, a.xy, part), tail = b.w < .5 ? b.xy : mix(c.xy, b.xy, part), along = tail - head; float l = length(along);
  if (a.w < .5 || l < .001 || l > 200.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float fade = max(0., 1. - at); wide = width * (.45 + .55 * fade) * .5;
  vec2 p = mix(head, tail, end) + vec2(-along.y, along.x) / l * side * (wide + .6);
  gl_Position = vec4(p / size * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  vec4 tint = inks[0]; for (int i = 1; i < 8; i++) if (a.z >= from[i]) tint = inks[i];
  ink = vec4(tint.rgb, tint.a * pow(fade, 1.2));
}`;
const FRAGMENT = `#version 300 es
precision mediump float; in vec4 ink; in float side; in float wide; out vec4 color;
void main() { float a = ink.a * clamp(wide + .6 - abs(side) * (wide + .6) + .1, 0., 1.); color = vec4(ink.rgb * a, a); }`;
const rgba = text => { const n = /^#/.test(text) ? [1, 3, 5].map(i => parseInt(text.slice(i, i + 2), 16)) : text.match(/[\d.]+/g).map(Number); return [n[0] / 255, n[1] / 255, n[2] / 255, n[3] ?? .9]; };
// Whether WebGL draws with the processor itself, as where there is no graphics processor.
let slow = null;
const emulated = () => slow ??= (() => { const gl = document.createElement('canvas').getContext('webgl2'), name = gl && gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER); gl?.getExtension('WEBGL_lose_context')?.loseContext(); return !gl || /swiftshader|llvmpipe|software|basic render/i.test(name); })();
// Draws trails with WebGL, or null without it or where it would be slower than plain drawing (no graphics processor).
function painter(canvas) {
  const gl = emulated() ? null : canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'low-power' }); if (!gl) return null;
  let program, buffer, at, size = 0;
  function make() {
    program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(program, s); }
    gl.linkProgram(program); if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program));
    at = Object.fromEntries(['size', 'width', 'part', 'link', 'inks', 'from'].map(n => [n, gl.getUniformLocation(program, n)])); buffer = gl.createBuffer(); size = 0;
  }
  make(); canvas.addEventListener('webglcontextlost', e => e.preventDefault()); canvas.addEventListener('webglcontextrestored', make);
  return { density: DENSITY.gl, clear() { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); },
    // `steps`: how many since the last picture; only their places go to the graphics processor, or all of them (Infinity).
    draw(all, steps, { w, h, classes, part }) {
      if (gl.isContextLost()) return;
      const { nodes, count } = all, bytes = count * 16;
      gl.viewport(0, 0, canvas.width, canvas.height); this.clear(); gl.useProgram(program); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      // Of one colour, trails over each other are no darker than the darkest: a strong wind would be all black.
      gl.blendEquation(classes.length > 1 ? gl.FUNC_ADD : gl.MAX);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (size !== nodes.byteLength || steps >= ROWS) { gl.bufferData(gl.ARRAY_BUFFER, nodes, gl.DYNAMIC_DRAW); size = nodes.byteLength; }
      else for (let k = 0; k < steps; k++) gl.bufferSubData(gl.ARRAY_BUFFER, all.row(k) * bytes, nodes, all.row(k) * count * 4, count * 4);
      const inks = new Float32Array(32), from = new Float32Array(8).fill(1e9); classes.slice(0, 8).forEach(([v, c], i) => { from[i] = v; inks.set(rgba(c), 4 * i); });
      gl.uniform2f(at.size, w, h); gl.uniform1f(at.width, WIDTH); gl.uniform1f(at.part, part); gl.uniform4fv(at.inks, inks); gl.uniform1fv(at.from, from);
      for (const k of [0, 1, 2]) { gl.enableVertexAttribArray(k); gl.vertexAttribDivisor(k, 1); }
      for (let link = LINKS - 1; link >= 0; link--) {
        for (const k of [0, 1, 2]) gl.vertexAttribPointer(k, 4, gl.FLOAT, false, 16, all.row(link + k) * bytes);
        gl.uniform1f(at.link, link); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      }
    } };
}
// The same with plain drawing, in a few steps of fading.
function plainPainter(canvas) {
  const ctx = canvas.getContext('2d'), STEPS = 4, each = Math.ceil(LINKS / STEPS);
  return { density: DENSITY.plain, clear() { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); },
    draw(all, steps, { w, classes, part }) {
      const { nodes, count } = all, place = (k, p) => (all.row(k) * count + p) * 4;
      this.clear(); ctx.scale(canvas.width / w, canvas.width / w); ctx.lineCap = 'round'; ctx.lineWidth = WIDTH;
      for (let c = 0; c < classes.length; c++) for (let s = 0; s < STEPS; s++) {
        ctx.beginPath();
        for (let p = 0; p < count; p++) {
          const first = place(s * each, p), speed = nodes[first + 2]; if (speed < classes[c][0] && c || speed >= (classes[c + 1]?.[0] ?? Infinity)) continue;
          // From each place towards the newer one, as far as the trail goes.
          for (let k = s * each, drawn = false; k <= Math.min(LINKS, (s + 1) * each); k++) { const a = place(k, p), b = place(k + 1, p); if (!nodes[a + 3]) { if (drawn) ctx.lineTo(nodes[a], nodes[a + 1]); break; } const x = nodes[b] + (nodes[a] - nodes[b]) * part, y = nodes[b + 1] + (nodes[a + 1] - nodes[b + 1]) * part; if (drawn) ctx.lineTo(x, y); else ctx.moveTo(x, y); drawn = true; }
        }
        ctx.strokeStyle = classes[c][1]; ctx.globalAlpha = 1 - s / STEPS; ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } };
}
// `classes`: the colours, [from this speed (km/h), colour]; `color()`: one for all instead; `onState('running' | 'idle')`.
export function windFlow(map, { classes, onState = () => {}, color: ink = null, idle = IDLE_MS } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'wind-particles'; canvas.setAttribute('aria-hidden', 'true'); canvas.style.transformOrigin = '0 0'; canvas.hidden = true;
  map.getCanvas().after(canvas);
  let paint = null, field = null, flow = null, cols = 0, rows = 0, all = null, running = false, wanted = false, frame = 0, last = 0, part = 0, steps = Infinity, touched = 0, w = 0, h = 0, corners = null;
  const velocity = (out, x, y) => flowInto(out, flow, cols, rows, x / CELL, y / CELL);
  // Screen velocity (px/s) of each cell of a coarse grid, from the field, and the trails where the map now is.
  function sample() {
    const way = all && moved(), box = map.getCanvas(), ratio = Math.min(2, devicePixelRatio || 1), resized = w !== box.clientWidth || h !== box.clientHeight; w = box.clientWidth; h = box.clientHeight;
    if (resized || canvas.width !== Math.round(w * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; }
    canvas.style.transform = ''; cols = Math.ceil(w / CELL) + 1; rows = Math.ceil(h / CELL) + 1;
    // Where three points of the screen are, to follow the map: in the lower half, as a tilted one has a horizon.
    corners = [[0, h], [w, h], [0, h / 2]].map(([x, y]) => ({ x, y, at: map.unproject([x, y]) }));
    flow = new Float32Array(cols * rows * 3).fill(NaN);
    if (!field) return;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = c * CELL, y = r * CELL, ll = map.unproject([x, y]), wind = ll && (fieldAt(field, ll.lng, ll.lat) ?? fieldAt(field, ll.lng + 360, ll.lat) ?? fieldAt(field, ll.lng - 360, ll.lat));
      if (!wind) continue;
      const speed = Math.hypot(wind[0], wind[1]);
      if (speed < .5) { flow.set([0, 0, speed], (r * cols + c) * 3); continue; }
      // The wind's direction on screen: a short step along it, projected.
      const k = 1e-3 / speed, p = map.project([ll.lng + wind[0] * k / Math.cos(ll.lat * RAD), ll.lat + wind[1] * k]);
      const dx = p.x - x, dy = p.y - y, d = (Math.hypot(dx, dy) || 1) / pace(speed);
      flow.set([dx / d, dy / d, speed], (r * cols + c) * 3);
    }
    // A new hour or a better field keeps the trails.
    paint ||= painter(canvas) ?? plainPainter(canvas);
    const [area, most] = paint.density, count = Math.round(Math.min(most, Math.max(400, w * h / area))), fresh = !all;
    if (fresh) all = trails(velocity);
    if (resized || all.count !== count || way?.some((v, i) => Math.abs(v - [1, 0, 0, 1, 0, 0][i]) > (i > 3 ? .1 : 1e-4))) { all.fit(count, w, h, way ?? undefined); steps = Infinity; }
    if (fresh) canvas.animate?.([{ opacity: 0 }, { opacity: 1 }], 400);
  }
  // How the map has moved since: screen then → screen now, as a CSS matrix.
  function moved() {
    if (!corners) return null;
    const [p, q, r] = corners.map(c => map.project(c.at)), { x, y } = corners[0], a = (q.x - p.x) / w, b = (q.y - p.y) / w, c = (p.x - r.x) / (h / 2), d = (p.y - r.y) / (h / 2), m = [a, b, c, d, p.x - a * x - c * y, p.y - b * x - d * y];
    return m.every(Number.isFinite) ? m : null;
  }
  function draw(now) {
    if (!running) return;
    frame = requestAnimationFrame(draw);
    if (now - last < 1000 / paint.density[2] - 4) return;
    part += Math.min(.05, (now - last) / 1000) / STEP; last = now;
    if (now - touched > idle) { stop(); onState('idle'); return; }
    for (; part >= 1; part--) { all.step(); steps++; }
    paint.draw(all, steps, { w, h, part, classes: ink ? [[0, ink()]] : classes }); steps = 0;
  }
  function start() {
    if (running || !wanted || !field || document.hidden) return;
    running = true; canvas.hidden = false; last = performance.now(); touched = last;
    onState('running');
    frame = requestAnimationFrame(draw);
  }
  function stop() { running = false; cancelAnimationFrame(frame); }
  map.on('move', () => { if (!wanted) return; touched = performance.now(); const m = moved(); if (m) canvas.style.transform = `matrix(${m.join()})`; });
  map.on('moveend', () => { if (!wanted) return; sample(); start(); });
  map.on('resize', () => { if (wanted) sample(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });
  map.getCanvasContainer().addEventListener('pointerdown', () => { touched = performance.now(); start(); });
  return {
    // The field to show (null: none), and whether to animate at all.
    set(next, on) {
      field = next; wanted = on && !!next;
      canvas.hidden = !wanted;
      if (!wanted) { stop(); paint?.clear(); all = null; return; }
      sample(); touched = performance.now(); start();
    },
    get running() { return running; },
  };
}
