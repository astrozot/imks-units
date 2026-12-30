// The maps of paleo-view.js on a globe seen from far away (orthographic): for
// each point of the disc, WebGL finds its latitude and longitude and takes the
// colour there from the flat map, in Mollweide's projection. Two maps at a
// time, to pass from one to the other. null where WebGL does not work.
const VERTEX = 'attribute vec2 at;void main(){gl_Position=vec4(at,0.,1.);}';
// Mollweide's angle a solves 2a + sin 2a = π sin(latitude). With u = π − 2|a|,
// u − sin u = π(1 − |sin latitude|): from the cube root (exact at the poles),
// Newton's steps converge at once everywhere.
const FRAGMENT = `precision highp float;
uniform vec2 middle, size;uniform float radius, blend;uniform vec4 turn;uniform sampler2D before, after;
const float PI = 3.14159265359;
vec4 take(sampler2D map, vec2 uv){vec4 c=texture2D(map,uv);return vec4(c.rgb/max(c.a,.02),1.);}
void main(){
  vec2 p=(gl_FragCoord.xy-middle)/radius;float r=length(p),inside=clamp((1.-r)*radius+.5,0.,1.);
  if(inside<=0.)discard;
  if(r>.9999)p*=.9999/r;
  float z=sqrt(max(0.,1.-dot(p,p))),s=clamp(turn.x*p.y+turn.y*z,-1.,1.);
  float lon=(turn.z+atan(p.x,turn.x*z-turn.y*p.y))/PI;lon-=2.*floor((lon+1.)*.5);
  float c=PI*(1.-abs(s)),u=pow(6.*c+1e-9,1./3.);
  for(int i=0;i<4;i++)u-=(u-sin(u)-c)/max(1.-cos(u),1e-4);
  float high=cos(u*.5),wide=sin(u*.5);
  // (A little inside the edge of the flat map, which is half transparent.)
  vec2 rim=3./size;high=min(high,1.-rim.y);wide=max(0.,min(wide,sqrt(1.-high*high))-rim.x);
  vec2 uv=vec2(.5+.5*lon*wide,s<0.?.5+.5*high:.5-.5*high);
  vec3 color=mix(take(before,uv),take(after,uv),blend).rgb*(.8+.2*sqrt(z));
  gl_FragColor=vec4(color*inside,inside);
}`;
export function createGlobe(onLost = () => {}) {
  const canvas = document.createElement('canvas'); canvas.className = 'world-globe'; canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [kind, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) { const s = gl.createShader(kind); gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(program, s); }
  gl.bindAttribLocation(program, 0, 'at'); gl.linkProgram(program);
  const free = () => gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { free(); return null; }
  gl.useProgram(program); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = Object.fromEntries(['middle', 'size', 'radius', 'blend', 'turn', 'before', 'after'].map(name => [name, gl.getUniformLocation(program, name)]));
  gl.uniform1i(u.before, 0); gl.uniform1i(u.after, 1); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const texture = () => { const map = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, map); for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, key, value); return { map, width: 720, height: 360 }; };
  let before = texture(), after = texture(), closed = false, maps = 0;
  canvas.addEventListener('webglcontextlost', () => { if (!closed) { closed = true; onLost(); } });
  return {
    canvas,
    // `image` becomes the map after; the one shown until now, the map before.
    show(image) {
      if (closed) return;
      [before, after] = [after, before]; gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, after.map);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); after.width = image.naturalWidth || image.width; after.height = image.naturalHeight || image.height; maps++;
    },
    // On a view of `width` × `height`: `radius` and `lat0`, `lon0` in the
    // middle; `blend`: from the map before (0) to the one after (1).
    draw({ width, height, radius, lat0, lon0, blend = 1 }) {
      if (closed || !maps) return;
      const dpr = Math.min(3, devicePixelRatio || 1), w = Math.round(width * dpr), h = Math.round(height * dpr), rad = Math.PI / 180;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, (maps > 1 ? before : after).map); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, after.map);
      gl.uniform2f(u.middle, w / 2, h / 2); gl.uniform2f(u.size, after.width, after.height); gl.uniform1f(u.radius, radius * dpr); gl.uniform1f(u.blend, blend);
      gl.uniform4f(u.turn, Math.cos(lat0 * rad), Math.sin(lat0 * rad), lon0 * rad, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    close() { closed = true; canvas.remove(); free(); },
  };
}
