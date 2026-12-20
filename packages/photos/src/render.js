// Drawing a photo with its edits, on the GPU (WebGL2): one pass that
// crops, turns, flips and straightens, adjusts the light and colour, runs
// the tone curve, and blends up to four brushed layers through their masks.
// Used for what's on screen (a smaller copy of the picture) and for saving
// (the picture at its own size).

import { outputSize, curveTable, MAX_LAYERS } from './model.js'

const VERT = `#version 300 es
in vec2 pos;
out vec2 uv;
void main () { uv = pos * 0.5 + 0.5; uv.y = 1.0 - uv.y; gl_Position = vec4(pos, 0.0, 1.0); }`

const FRAG = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D src;
uniform sampler2D curve;
uniform sampler2D masks[${MAX_LAYERS}];
uniform vec4 box;          // crop: x, y, w, h (0..1 of the picture)
uniform int turn;          // quarter turns
uniform bool flip;
uniform float straighten;  // radians
uniform vec2 srcSize;      // the picture's size in pixels
uniform float exposure, contrast, highlights, shadows, warmth, tint, saturation, vibrance, vignette;
uniform int layerCount;
uniform vec4 layerA[${MAX_LAYERS}]; // exposure, contrast, warmth, saturation

float luma (vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 adjustBasic (vec3 c, float ev, float k, float warm, float sat) {
  vec3 lin = pow(max(c, 0.0), vec3(2.2)) * exp2(ev);
  lin *= vec3(1.0 + 0.14 * warm, 1.0 + 0.02 * warm, 1.0 - 0.16 * warm);
  c = pow(max(lin, 0.0), vec3(1.0 / 2.2));
  c = (c - 0.5) * (1.0 + k * (k > 0.0 ? 0.9 : 0.7)) + 0.5;
  float g = luma(c);
  return mix(vec3(g), c, 1.0 + sat);
}

void main () {
  // Where this pixel comes from in the picture as taken.
  vec2 p = uv;
  if (turn == 1) p = vec2(p.y, 1.0 - p.x);
  else if (turn == 2) p = vec2(1.0 - p.x, 1.0 - p.y);
  else if (turn == 3) p = vec2(1.0 - p.y, p.x);
  if (flip) p.x = 1.0 - p.x;
  vec2 s = box.xy + p * box.zw;
  if (straighten != 0.0) {
    vec2 c = (box.xy + box.zw * 0.5) * srcSize;
    vec2 d = s * srcSize - c;
    float cs = cos(straighten), sn = sin(straighten);
    s = (c + vec2(cs * d.x - sn * d.y, sn * d.x + cs * d.y)) / srcSize;
  }
  if (s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0) { color = vec4(0.0); return; }
  vec3 c = texture(src, s).rgb;

  c = adjustBasic(c, exposure, contrast, warmth, 0.0);
  c.g *= 1.0 - 0.12 * tint;
  // Highlights and shadows: lift or lower the bright or dark parts.
  float L = luma(c);
  float lift = shadows * 0.45 * (1.0 - smoothstep(0.0, 0.55, L)) + highlights * 0.45 * smoothstep(0.45, 1.0, L);
  c *= (L + lift) / max(L, 0.001);
  // The tone curve (a 256-wide lookup).
  c = clamp(c, 0.0, 1.0);
  c = vec3(texture(curve, vec2(c.r, 0.5)).r, texture(curve, vec2(c.g, 0.5)).r, texture(curve, vec2(c.b, 0.5)).r);
  // Saturation everywhere; vibrance mostly where colour is weak.
  float g = luma(c);
  float sat = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
  c = mix(vec3(g), c, 1.0 + saturation + vibrance * (1.0 - sat) * 1.2);
  // Layers, where they're painted.
  for (int i = 0; i < ${MAX_LAYERS}; i++) {
    if (i >= layerCount) break;
    float m = 0.0;
    if (i == 0) m = texture(masks[0], s).a;
    ${Array.from({ length: MAX_LAYERS - 1 }, (_, i) => `else if (i == ${i + 1}) m = texture(masks[${i + 1}], s).a;`).join('\n    ')}
    if (m > 0.0) c = mix(c, adjustBasic(c, layerA[i].x, layerA[i].y, layerA[i].z, layerA[i].w), m);
  }
  // Vignette: darker (or lighter) toward the corners of what's shown.
  vec2 q = uv - 0.5;
  float v = smoothstep(0.25, 0.75, length(q) * 1.15);
  c *= 1.0 - vignette * 0.75 * v;
  color = vec4(clamp(c, 0.0, 1.0), 1.0);
}`

function compile (gl, type, source) {
  const sh = gl.createShader(type)
  gl.shaderSource(sh, source)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader')
  return sh
}

export function createPhotoRenderer (canvas) {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false })
  if (!gl) throw new Error('This computer can’t draw photos with its graphics card.')
  const prog = gl.createProgram()
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT))
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'program')
  gl.useProgram(prog)
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(prog, 'pos')
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const u = (name) => gl.getUniformLocation(prog, name)

  const texture = (unit) => {
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }
  const srcTex = texture(0)
  const curveTex = texture(1)
  const maskTex = Array.from({ length: MAX_LAYERS }, (_, i) => texture(2 + i))
  gl.uniform1i(u('src'), 0)
  gl.uniform1i(u('curve'), 1)
  for (let i = 0; i < MAX_LAYERS; i++) gl.uniform1i(u(`masks[${i}]`), 2 + i)
  const empty = new Uint8Array(4)
  for (let i = 0; i < MAX_LAYERS; i++) { gl.activeTexture(gl.TEXTURE2 + i); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, empty) }
  let size = { width: 1, height: 1 }

  return {
    maxSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    // The picture (an ImageBitmap, image or canvas).
    setImage (image) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, srcTex)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
      size = { width: image.width, height: image.height }
    },
    // The masks of the layers (canvases the size of the picture, or smaller).
    setMasks (canvases) {
      canvases.slice(0, MAX_LAYERS).forEach((c, i) => {
        gl.activeTexture(gl.TEXTURE2 + i)
        gl.bindTexture(gl.TEXTURE_2D, maskTex[i])
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c)
      })
    },
    // Draws with the edits ({ crop, adjust, curve, layers }); `scale` makes
    // the output smaller (for the screen). Returns the size drawn.
    draw ({ crop, adjust, curve, layers }, { scale = 1 } = {}) {
      const out = outputSize(size.width, size.height, crop)
      canvas.width = Math.max(1, Math.round(out.width * scale))
      canvas.height = Math.max(1, Math.round(out.height * scale))
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, curveTex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 1, 0, gl.RED, gl.UNSIGNED_BYTE, curveTable(curve))
      gl.uniform4f(u('box'), crop.box.x, crop.box.y, crop.box.w, crop.box.h)
      gl.uniform1i(u('turn'), crop.rotate / 90)
      gl.uniform1i(u('flip'), crop.flip ? 1 : 0)
      gl.uniform1f(u('straighten'), (crop.straighten * Math.PI) / 180)
      gl.uniform2f(u('srcSize'), size.width, size.height)
      gl.uniform1f(u('exposure'), adjust.exposure)
      for (const k of ['contrast', 'highlights', 'shadows', 'warmth', 'tint', 'saturation', 'vibrance', 'vignette']) gl.uniform1f(u(k), adjust[k] / 100)
      const shown = layers.filter((l) => l.visible)
      gl.uniform1i(u('layerCount'), shown.length)
      const la = new Float32Array(MAX_LAYERS * 4)
      shown.forEach((l, i) => la.set([l.adjust.exposure, l.adjust.contrast / 100, l.adjust.warmth / 100, l.adjust.saturation / 100], i * 4))
      gl.uniform4fv(u('layerA'), la)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      return { width: canvas.width, height: canvas.height }
    },
    destroy () { gl.getExtension('WEBGL_lose_context')?.loseContext() }
  }
}

// A layer's mask, painted from its strokes onto a canvas (w x h, the
// picture's proportions). Soft brushes fade toward their edge.
export function paintMask (canvas, strokes, w, h) {
  canvas.width = w
  canvas.height = h
  const c = canvas.getContext('2d')
  c.clearRect(0, 0, w, h)
  for (const s of strokes) {
    const r = Math.max(1, s.size * w)
    c.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over'
    const pts = s.points
    // Dabs along the stroke, a fraction of the brush apart.
    const step = Math.max(1, r * 0.25)
    const dab = (x, y) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r)
      const hard = Math.max(0, 1 - s.soft)
      g.addColorStop(0, 'rgba(0,0,0,1)')
      g.addColorStop(Math.min(0.99, hard), 'rgba(0,0,0,1)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      c.fillStyle = g
      c.beginPath()
      c.arc(x, y, r, 0, Math.PI * 2)
      c.fill()
    }
    let px = pts[0] * w
    let py = pts[1] * h
    dab(px, py)
    for (let i = 2; i + 1 < pts.length; i += 2) {
      const x = pts[i] * w
      const y = pts[i + 1] * h
      const d = Math.hypot(x - px, y - py)
      for (let t = step; t <= d; t += step) dab(px + ((x - px) * t) / d, py + ((y - py) * t) / d)
      px = x
      py = y
    }
  }
  c.globalCompositeOperation = 'source-over'
  return canvas
}
