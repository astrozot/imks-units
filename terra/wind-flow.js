// The wind in motion: trails that drift with it, on a canvas of their own over the map (the map itself is not redrawn).
// Each is the last second of a particle's way, thinner and fainter towards its end, and its speed on screen grows with the wind's
// (PX_PER_KMH, whatever the zoom). The motion is sampled on a screen grid when the map stops and blended between its
// points, so that the trails bend smoothly around a low. While the map moves they go on and go with it; when the page is
// hidden nothing is drawn, and after a while without a touch, move or new time they stop too, to spare the battery.
const RAD = Math.PI / 180, PX_PER_KMH = 1.1, CELL = 12, FPS = 30, IDLE_MS = 60e3, LINKS = 26, NODES = LINKS + 1, WIDTH = 1.4, AREA = 180;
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
// out, and where the nearest has none there is none (null).
export function flowAt(flow, cols, rows, x, y) {
  if (!(x >= 0 && y >= 0 && x <= cols - 1 && y <= rows - 1)) return null;
  if (!Number.isFinite(flow[(Math.round(y) * cols + Math.round(x)) * 3])) return null;
  const c = Math.min(cols - 2, Math.floor(x)), r = Math.min(rows - 2, Math.floor(y)), fx = x - c, fy = y - r, out = [0, 0, 0];
  let sum = 0;
  for (let q = 0; q < 4; q++) {
    const k = ((r + (q >> 1)) * cols + c + (q & 1)) * 3, w = (q & 1 ? fx : 1 - fx) * (q >> 1 ? fy : 1 - fy);
    if (!w || !Number.isFinite(flow[k])) continue;
    out[0] += flow[k] * w; out[1] += flow[k + 1] * w; out[2] += flow[k + 2] * w; sum += w;
  }
  return [out[0] / sum, out[1] / sum, out[2] / sum];
}
// The trails: for each particle its last NODES places, newest first, each [x, y, speed, there (0 or 1)] in pixels.
export function trails(count) {
  const nodes = new Float32Array(count * NODES * 4), age = new Uint16Array(count), life = new Uint16Array(count);
  const spawn = (p, w, h) => { const o = p * NODES * 4; nodes.fill(0, o, o + NODES * 4); nodes[o] = Math.random() * w; nodes[o + 1] = Math.random() * h; age[p] = 0; life[p] = 50 + Math.random() * 90; };
  return { count, nodes,
    scatter(w, h) { for (let p = 0; p < count; p++) { spawn(p, w, h); age[p] = Math.random() * life[p]; } },
    // `velocity(x, y)`: [px/s, px/s, speed] or null; `dt`: s.
    step(velocity, dt, w, h) {
      nodes.copyWithin(4, 0, nodes.length - 4);
      for (let p = 0; p < count; p++) {
        const o = p * NODES * 4, x = nodes[o + 4], y = nodes[o + 5], alive = age[p]++ < life[p], at = alive ? velocity(x, y) : null;
        if (!at) {
          // It ends where it is and its trail runs out before it starts again elsewhere.
          nodes[o] = x; nodes[o + 1] = y; nodes[o + 2] = nodes[o + 6]; nodes[o + 3] = 0;
          if (!nodes[o + NODES * 4 - 1]) spawn(p, w, h);
          if (alive && age[p] < life[p]) age[p] = life[p];
          continue;
        }
        // With the wind half way: steps along the first one would spiral out of a vortex.
        const mid = velocity(x + at[0] * dt / 2, y + at[1] * dt / 2) ?? at;
        nodes[o] = x + mid[0] * dt; nodes[o + 1] = y + mid[1] * dt; nodes[o + 2] = at[2]; nodes[o + 3] = 1;
      }
    },
    // The same places after the map has moved.
    move([a, b, c, d, e, f]) { for (let k = 0; k < nodes.length; k += 4) { const x = nodes[k], y = nodes[k + 1]; nodes[k] = a * x + c * y + e; nodes[k + 1] = b * x + d * y + f; } },
  };
}
const VERTEX = `#version 300 es
layout(location=0) in vec4 head; layout(location=1) in vec4 tail;
uniform vec2 size; uniform float width; uniform vec4 inks[8]; uniform float from[8];
out vec4 ink; out float side; out float wide;
void main() {
  float k = float(gl_InstanceID % ${NODES}), end = float(gl_VertexID >> 1), at = (k + end) / ${LINKS}.; side = float(gl_VertexID & 1) * 2. - 1.;
  vec2 along = tail.xy - head.xy; float l = length(along);
  if (head.w * tail.w < .5 || k > ${LINKS - 1}.5 || l < .001 || l > 200.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float fade = max(0., 1. - at); wide = width * (.45 + .55 * fade) * .5;
  vec2 p = mix(head.xy, tail.xy, end) + vec2(-along.y, along.x) / l * side * (wide + .6);
  gl_Position = vec4(p / size * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
  vec4 c = inks[0]; for (int i = 1; i < 8; i++) if (head.z >= from[i]) c = inks[i];
  ink = vec4(c.rgb, c.a * pow(fade, 1.2));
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
  let program, buffer, at;
  function make() {
    program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(program, s); }
    gl.linkProgram(program); if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program));
    at = Object.fromEntries(['size', 'width', 'inks', 'from'].map(n => [n, gl.getUniformLocation(program, n)])); buffer = gl.createBuffer();
  }
  make(); canvas.addEventListener('webglcontextlost', e => e.preventDefault()); canvas.addEventListener('webglcontextrestored', make);
  return { clear() { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); },
    draw({ nodes, count }, { w, h, classes }) {
      if (gl.isContextLost()) return;
      gl.viewport(0, 0, canvas.width, canvas.height); this.clear(); gl.useProgram(program); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, nodes, gl.STREAM_DRAW);
      for (const k of [0, 1]) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 4, gl.FLOAT, false, 16, 16 * k); gl.vertexAttribDivisor(k, 1); }
      const inks = new Float32Array(32), from = new Float32Array(8).fill(1e9); classes.slice(0, 8).forEach(([v, c], i) => { from[i] = v; inks.set(rgba(c), 4 * i); });
      gl.uniform2f(at.size, w, h); gl.uniform1f(at.width, WIDTH); gl.uniform4fv(at.inks, inks); gl.uniform1fv(at.from, from);
      // The last node has none after it.
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count * NODES - 1);
    } };
}
// The same with plain drawing, in a few steps of fading.
function plainPainter(canvas) {
  const ctx = canvas.getContext('2d'), STEPS = 4, each = Math.ceil(LINKS / STEPS);
  return { clear() { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); },
    draw({ nodes, count }, { w, classes }) {
      this.clear(); ctx.scale(canvas.width / w, canvas.width / w); ctx.lineCap = 'round'; ctx.lineWidth = WIDTH;
      for (let c = 0; c < classes.length; c++) for (let s = 0; s < STEPS; s++) {
        ctx.beginPath();
        for (let p = 0; p < count; p++) { const o = (p * NODES + s * each) * 4, speed = nodes[o + 2]; if (!nodes[o + 3] || speed < classes[c][0] && c || speed >= (classes[c + 1]?.[0] ?? Infinity)) continue; ctx.moveTo(nodes[o], nodes[o + 1]); for (let k = 1; k <= each && s * each + k < NODES && nodes[o + 4 * k + 3]; k++) ctx.lineTo(nodes[o + 4 * k], nodes[o + 4 * k + 1]); }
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
  let paint = null, field = null, flow = null, cols = 0, rows = 0, all = null, running = false, wanted = false, frame = 0, last = 0, touched = 0, w = 0, h = 0, corners = null;
  // Screen velocity (px/s) of each cell of a coarse grid, from the field.
  function sample() {
    const box = map.getCanvas(), ratio = Math.min(2, devicePixelRatio || 1), resized = w !== box.clientWidth || h !== box.clientHeight; w = box.clientWidth; h = box.clientHeight;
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
      const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy) || 1;
      flow.set([dx / d * speed * PX_PER_KMH, dy / d * speed * PX_PER_KMH, speed], (r * cols + c) * 3);
    }
    // New particles only for a new size: a new hour keeps the trails.
    const count = Math.round(Math.min(5000, Math.max(400, w * h / AREA)));
    if (!all || resized || all.count !== count) { all = trails(count); all.scatter(w, h); }
  }
  // How the map has moved since: screen then → screen now, as a CSS matrix.
  function moved() {
    if (!corners) return null;
    const [p, q, r] = corners.map(c => map.project(c.at)), { x, y } = corners[0], a = (q.x - p.x) / w, b = (q.y - p.y) / w, c = (p.x - r.x) / (h / 2), d = (p.y - r.y) / (h / 2), m = [a, b, c, d, p.x - a * x - c * y, p.y - b * x - d * y];
    return m.every(Number.isFinite) ? m : null;
  }
  const velocity = (x, y) => flowAt(flow, cols, rows, x / CELL, y / CELL);
  function draw(now) {
    if (!running) return;
    frame = requestAnimationFrame(draw);
    if (now - last < 1000 / FPS - 2) return;
    const dt = Math.min(.06, (now - last) / 1000); last = now;
    if (now - touched > idle) { stop(); onState('idle'); return; }
    all.step(velocity, dt, w, h); paint.draw(all, { w, h, classes: ink ? [[0, ink()]] : classes });
  }
  function start() {
    if (running || !wanted || !field || document.hidden) return;
    paint ||= painter(canvas) ?? plainPainter(canvas);
    running = true; canvas.hidden = false; last = performance.now(); touched = last;
    onState('running');
    frame = requestAnimationFrame(draw);
  }
  function stop() { running = false; cancelAnimationFrame(frame); }
  map.on('move', () => { if (!wanted) return; touched = performance.now(); const m = moved(); if (m) canvas.style.transform = `matrix(${m.join()})`; });
  map.on('moveend', () => { if (!wanted) return; const m = moved(); if (m) all.move(m); sample(); start(); });
  map.on('resize', () => { if (wanted) sample(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });
  map.getCanvasContainer().addEventListener('pointerdown', () => { touched = performance.now(); start(); });
  return {
    // The field to show (null: none), and whether to animate at all.
    set(next, on) {
      field = next; wanted = on && !!next;
      canvas.hidden = !wanted;
      if (!wanted) { stop(); paint?.clear(); all = null; return; }
      const m = corners && all && moved(); if (m && canvas.style.transform) all.move(m);
      sample(); touched = performance.now(); start();
    },
    get running() { return running; },
  };
}
