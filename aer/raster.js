// Values over a lattice ({ west, south, dLon, dLat, nx, ny }, rows south to north) as colours on a MapLibre map: the values
// themselves go to the graphics processor, which blends them between the places and looks up the colour of each
// pixel, so that the picture is as fine as the screen at any zoom. Nothing where the values are NaN.
import { shades, SHADES } from '../js/omcatalog.js';

const mercator = lat => .5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI), NOTHING = 3e38;
const VERTEX = `#version 300 es
in vec4 place; in vec2 at; out vec2 where; void main() { where = at; gl_Position = place; }`;
// `where`: eastwards in places, and down the quad from 0 to 1.
const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 where; uniform sampler2D values, colors; uniform vec2 size, rows, range; uniform vec3 tall; uniform float logarithmic, opacity; out vec4 color;
void main() {
  float y = (degrees(2. * atan(exp(tall.x + tall.y * where.y)) - 1.5707963267948966) - rows.x) / rows.y;
  vec2 p = vec2(where.x, y); if (p.x < -.5 || p.y < -.5 || p.x > size.x - .5 || p.y > size.y - .5) discard;
  p = clamp(p, vec2(0.), size - 1.); ivec2 i = ivec2(min(floor(p), size - 2.)); vec2 f = p - vec2(i); float sum = 0., all = 0.;
  for (int k = 0; k < 4; k++) { ivec2 o = ivec2(k & 1, k >> 1); float v = texelFetch(values, i + o, 0).r, w = (o.x == 1 ? f.x : 1. - f.x) * (o.y == 1 ? f.y : 1. - f.y); if (v < 1e38) { sum += v * w; all += w; } }
  // At the edge of the sea or of a model half of what is around is enough.
  if (all < .5) discard;
  float v = sum / all; if (logarithmic > .5) { if (v <= 0.) discard; v = log(v); }
  float q = (v - range.x) / (range.y - range.x); if (logarithmic > .5 && q < 0.) discard;
  vec4 c = texture(colors, vec2((clamp(q, 0., 1.) * ${SHADES - 1}. + .5) / ${SHADES}., .5)); color = vec4(c.rgb * c.a, c.a) * opacity;
}`;
// A custom layer: set({ lattice, values, scale }) or set(null), fade(opacity).
export function rasterLayer(id) {
  let map = null, gl = null, program = null, buffer = null, textures = [], at = null, shown = null, fresh = false, opacity = 1, painted = null;
  function upload() {
    const { lattice: { nx, ny }, values, scale } = shown, data = values.some(Number.isNaN) ? values.map(v => Number.isNaN(v) ? NOTHING : v) : values, tint = shades(scale); painted = tint;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const put = (k, ...image) => { gl.bindTexture(gl.TEXTURE_2D, textures[k] ||= gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, ...image); for (const [name, v] of [[gl.TEXTURE_MIN_FILTER, k ? gl.LINEAR : gl.NEAREST], [gl.TEXTURE_MAG_FILTER, k ? gl.LINEAR : gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, v); };
    put(0, gl.R32F, nx, ny, 0, gl.RED, gl.FLOAT, data); put(1, gl.RGBA8, SHADES, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, tint.colors); fresh = false;
  }
  return { id, type: 'custom', renderingMode: '2d',
    onAdd(m, context) {
      map = m; gl = context; program = gl.createProgram(); textures = []; fresh = true;
      for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(program, s); }
      gl.bindAttribLocation(program, 0, 'place'); gl.bindAttribLocation(program, 1, 'at'); gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program));
      at = Object.fromEntries(['values', 'colors', 'size', 'rows', 'range', 'tall', 'logarithmic', 'opacity'].map(n => [n, gl.getUniformLocation(program, n)])); buffer = gl.createBuffer();
    },
    onRemove() { if (gl && !gl.isContextLost()) { gl.deleteProgram(program); gl.deleteBuffer(buffer); for (const t of textures) gl.deleteTexture(t); } textures = []; map = gl = null; },
    render(_, { defaultProjectionData: { mainMatrix: m } }) {
      if (!shown || !opacity) return; if (fresh) { gl.activeTexture(gl.TEXTURE0); upload(); }
      const { west, south, dLon, dLat, nx, ny } = shown.lattice, { low, high, log } = painted, top = Math.min(85.05, south + (ny - .5) * dLat), bottom = Math.max(-85.05, south - .5 * dLat), y0 = mercator(top), y1 = mercator(bottom), x0 = (west - dLon / 2) / 360 + .5, x1 = (west + (nx - .5) * dLon) / 360 + .5;
      // The corners are placed in double precision here; a map of the whole world shows the picture more than once.
      const around = (nx - 1) * dLon >= 359.9, { lng } = map.getCenter(), turns = around ? [-1, 0, 1] : [Math.round((lng - west - nx * dLon / 2) / 360)], corners = [];
      for (const turn of turns) { const edge = around ? .5 / 360 * dLon : 0, quad = [[x0 + edge, y0, edge / dLon * 360 - .5, 0], [x1 - edge, y0, nx - .5 - edge / dLon * 360, 0], [x0 + edge, y1, edge / dLon * 360 - .5, 1], [x1 - edge, y1, nx - .5 - edge / dLon * 360, 1]].map(([x, y, u, v]) => { const X = x + turn + Math.round(around ? lng / 360 : 0); return [m[0] * X + m[4] * y + m[12], m[1] * X + m[5] * y + m[13], m[2] * X + m[6] * y + m[14], m[3] * X + m[7] * y + m[15], u, v]; }); for (const k of [0, 1, 2, 2, 1, 3]) corners.push(...quad[k]); }
      gl.useProgram(program); gl.bindVertexArray?.(null); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STREAM_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16);
      textures.forEach((t, k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t); }); gl.uniform1i(at.values, 0); gl.uniform1i(at.colors, 1);
      const a = Math.PI * (1 - 2 * y0), b = Math.PI * (1 - 2 * y1);
      gl.uniform2f(at.size, nx, ny); gl.uniform2f(at.rows, south, dLat); gl.uniform3f(at.tall, a, b - a, 0); gl.uniform2f(at.range, low, high); gl.uniform1f(at.logarithmic, log ? 1 : 0); gl.uniform1f(at.opacity, opacity);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLES, 0, corners.length / 6);
    },
    set(next) { shown = next; fresh = !!next; map?.triggerRepaint(); },
    fade(value) { opacity = value; map?.triggerRepaint(); },
  };
}
