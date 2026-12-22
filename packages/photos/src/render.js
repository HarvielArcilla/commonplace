// Drawing a photo with its edits, on the GPU (WebGL2): one pass that
// crops, turns, flips and straightens, adjusts the light and color, runs
// the tone curves, grades (grade.js), and blends up to four layers through their
// masks.
// Used for what's on screen (a smaller copy of the picture) and for saving
// (the picture at its own size).

import { outputSize, curveTables, MAX_LAYERS } from './model.js'
import { healed } from './heal.js'
import { mixTable, toneTint, lutBytes, TONES } from './grade.js'

const VERT = `#version 300 es
in vec2 pos;
out vec2 uv;
void main () { uv = pos * 0.5 + 0.5; uv.y = 1.0 - uv.y; gl_Position = vec4(pos, 0.0, 1.0); }`

const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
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
uniform float exposure, contrast, highlights, shadows, warmth, tint, saturation, vibrance, vignette, clarity, sharpen, grain, fade;
uniform sampler2D mixer;     // what's done to each hue
uniform bool mixed;
uniform vec4 tones[3];     // shadows, midtones, highlights: color, lightness
uniform sampler3D lut;
uniform float lutAmount, lutSize;
uniform int layerCount;
uniform vec4 layerA[${MAX_LAYERS}]; // exposure, contrast, warmth, saturation

float luma (vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 toHsv (vec3 c) {
  vec4 p = mix(vec4(c.bg, -1.0, 2.0 / 3.0), vec4(c.gb, 0.0, -1.0 / 3.0), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-6)), d / (q.x + 1e-6), q.x);
}
vec3 toRgb (vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
// The picture's brightness around a place, smoothed over r of its longer side.
float around (vec2 s, float r) {
  float px = r * max(srcSize.x, srcSize.y);
  float lod = max(0.0, log2(px));
  vec2 o = vec2(px * 0.6) / srcSize;
  return 0.25 * (luma(textureLod(src, s + o, lod).rgb) + luma(textureLod(src, s - o, lod).rgb) + luma(textureLod(src, s + vec2(o.x, -o.y), lod).rgb) + luma(textureLod(src, s + vec2(-o.x, o.y), lod).rgb));
}
float noise (vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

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
  vec4 from = textureLod(src, s, 0.0);
  vec3 c = from.rgb;
  // Detail: small (sharpen) and broad (clarity), added back stronger.
  if (sharpen != 0.0 || clarity != 0.0) {
    float l = luma(c);
    float more = sharpen * 1.6 * (l - around(s, max(0.0006, 0.9 / max(srcSize.x, srcSize.y)))) + clarity * 0.7 * (l - around(s, 0.018)) * (1.0 - abs(2.0 * l - 1.0) * 0.5);
    c *= max(0.0, l + more) / max(l, 0.004);
  }

  c = adjustBasic(c, exposure, contrast, warmth, 0.0);
  // (Contrast can take the darkest below nothing, which would come back bright.)
  c = max(c, 0.0);
  c.g *= 1.0 - 0.12 * tint;
  // Highlights and shadows: lift or lower the bright or dark parts.
  float L = luma(c);
  float lift = shadows * 0.45 * (1.0 - smoothstep(0.0, 0.55, L)) + highlights * 0.45 * smoothstep(0.45, 1.0, L);
  c *= (L + lift) / max(L, 0.001);
  // The tone curve (a 256-wide lookup).
  c = clamp(c, 0.0, 1.0);
  c = vec3(texture(curve, vec2(c.r, 0.5)).r, texture(curve, vec2(c.g, 0.5)).g, texture(curve, vec2(c.b, 0.5)).b);
  // Saturation everywhere; vibrance mostly where colour is weak.
  float g = luma(c);
  float sat = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
  c = mix(vec3(g), c, 1.0 + saturation + vibrance * (1.0 - sat) * 1.2 * step(-0.999, saturation));
  c = clamp(c, 0.0, 1.0);
  // Each hue on its own (less where there's hardly any color).
  if (mixed) {
    vec3 h = toHsv(c);
    vec3 d = (texture(mixer, vec2(h.x, 0.5)).rgb * 255.0 - 128.0) / 127.0;
    float some = smoothstep(0.02, 0.2, h.y);
    h.x = fract(h.x + d.x * some / 6.0);
    h.y = clamp(h.y * (1.0 + d.y), 0.0, 1.0);
    h.z = clamp(h.z * (1.0 + d.z * 0.6 * some), 0.0, 1.0);
    c = toRgb(h);
  }
  // A color laid into the shadows, the midtones and the highlights.
  float t = luma(c);
  float low = 1.0 - smoothstep(0.0, 0.55, t), high = smoothstep(0.45, 1.0, t);
  vec4 add = tones[0] * low + tones[1] * (1.0 - low) * (1.0 - high) + tones[2] * high;
  c = clamp(c + add.rgb + add.a, 0.0, 1.0);
  if (lutAmount > 0.0) c = mix(c, texture(lut, (c * (lutSize - 1.0) + 0.5) / lutSize).rgb, lutAmount);
  c = mix(c, c * 0.8 + vec3(0.115, 0.11, 0.115), fade);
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
  if (grain > 0.0) c += (noise(floor(s * srcSize / max(srcSize.x, srcSize.y) * 1700.0)) - 0.5) * grain * 0.28 * (1.0 - 0.6 * abs(2.0 * luma(c) - 1.0));
  color = vec4(clamp(c, 0.0, 1.0), from.a);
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
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  const curveTex = texture(1)
  const maskTex = Array.from({ length: MAX_LAYERS }, (_, i) => texture(2 + i))
  const LUT = 2 + MAX_LAYERS
  const mixTex = texture(LUT + 1)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
  gl.uniform1i(u('mixer'), LUT + 1)
  const lutTex = gl.createTexture()
  gl.activeTexture(gl.TEXTURE0 + LUT)
  gl.bindTexture(gl.TEXTURE_3D, lutTex)
  for (const k of ['MIN_FILTER', 'MAG_FILTER']) gl.texParameteri(gl.TEXTURE_3D, gl[`TEXTURE_${k}`], gl.LINEAR)
  for (const k of ['S', 'T', 'R']) gl.texParameteri(gl.TEXTURE_3D, gl[`TEXTURE_WRAP_${k}`], gl.CLAMP_TO_EDGE)
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  gl.uniform1i(u('lut'), LUT)
  let lutNow = null
  gl.uniform1i(u('src'), 0)
  gl.uniform1i(u('curve'), 1)
  for (let i = 0; i < MAX_LAYERS; i++) gl.uniform1i(u(`masks[${i}]`), 2 + i)
  const empty = new Uint8Array(4)
  for (let i = 0; i < MAX_LAYERS; i++) { gl.activeTexture(gl.TEXTURE2 + i); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, empty) }
  let size = { width: 1, height: 1 }

  return {
    canvas,
    maxSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    // The picture (an ImageBitmap, image or canvas).
    // size: its own, for a video, whose element says something else.
    setImage (image, { width, height } = image) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, srcTex)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
      gl.generateMipmap(gl.TEXTURE_2D)
      size = { width, height }
    },
    // The masks of the layers (canvases the size of the picture, or smaller).
    setMasks (canvases) {
      canvases.slice(0, MAX_LAYERS).forEach((c, i) => {
        gl.activeTexture(gl.TEXTURE2 + i)
        gl.bindTexture(gl.TEXTURE_2D, maskTex[i])
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c)
      })
    },
    // Draws with the edits (readEdits in model.js); `scale` makes
    // the output smaller (for the screen). Returns the size drawn.
    draw ({ crop, adjust, curves, grade, layers }, { scale = 1 } = {}) {
      const out = outputSize(size.width, size.height, crop)
      canvas.width = Math.max(1, Math.round(out.width * scale))
      canvas.height = Math.max(1, Math.round(out.height * scale))
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, curveTex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, curveTables(curves))
      const table = mixTable(grade)
      gl.activeTexture(gl.TEXTURE0 + LUT + 1)
      gl.bindTexture(gl.TEXTURE_2D, mixTex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, table)
      gl.uniform1i(u('mixed'), table.some((x, i) => i % 4 < 3 && x !== 128) ? 1 : 0)
      gl.uniform4fv(u('tones'), new Float32Array(TONES.flatMap(([t]) => toneTint(grade, t))))
      if (grade.lut && grade.lut.data !== lutNow) {
        lutNow = grade.lut.data
        gl.activeTexture(gl.TEXTURE0 + LUT)
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB, grade.lut.size, grade.lut.size, grade.lut.size, 0, gl.RGB, gl.UNSIGNED_BYTE, lutBytes(grade.lut))
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
      }
      gl.uniform1f(u('lutAmount'), grade.lut ? grade.lutAmount / 100 : 0)
      gl.uniform1f(u('lutSize'), grade.lut?.size || 1)
      gl.uniform4f(u('box'), crop.box.x, crop.box.y, crop.box.w, crop.box.h)
      gl.uniform1i(u('turn'), crop.rotate / 90)
      gl.uniform1i(u('flip'), crop.flip ? 1 : 0)
      gl.uniform1f(u('straighten'), (crop.straighten * Math.PI) / 180)
      gl.uniform2f(u('srcSize'), size.width, size.height)
      gl.uniform1f(u('exposure'), adjust.exposure)
      for (const k of ['contrast', 'highlights', 'shadows', 'warmth', 'tint', 'saturation', 'vibrance', 'vignette', 'clarity', 'sharpen', 'grain', 'fade']) gl.uniform1f(u(k), adjust[k] / 100)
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

// The picture with its spots filled in, on a canvas. `done`: how many of
// them the canvas already has (0: it's painted from the picture first).
export function paintSpots (canvas, image, spots, done = 0) {
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!done) {
    canvas.width = image.width
    canvas.height = image.height
    c.drawImage(image, 0, 0)
  }
  const read = (x, y, w, h) => c.getImageData(x, y, w, h).data
  for (const s of spots.slice(done)) {
    const p = healed(read, canvas.width, canvas.height, s)
    if (p) c.putImageData(new ImageData(p.data, p.width, p.height), p.x, p.y)
  }
  return canvas
}

// A layer's mask, its area and then its strokes, onto a canvas (w x h, the
// picture's proportions). Soft brushes fade toward their edge.
export function paintMask (canvas, { area, strokes }, w, h) {
  canvas.width = w
  canvas.height = h
  const c = canvas.getContext('2d')
  c.clearRect(0, 0, w, h)
  if (area) {
    c.save()
    let g
    if (area.kind === 'line') g = c.createLinearGradient(area.x1 * w, area.y1 * h, area.x2 * w, area.y2 * h)
    else {
      c.translate(area.x * w, area.y * h)
      c.scale(area.rx * w, area.ry * h)
      g = c.createRadialGradient(0, 0, Math.min(0.99, 1 - area.soft), 0, 0, 1)
    }
    // (In steps, so it eases in and out: a straight ramp shows its ends.)
    for (let i = 0; i <= 8; i++) {
      const t = i / 8
      const a = 1 - t * t * (3 - 2 * t)
      g.addColorStop(t, `rgba(0,0,0,${area.outside ? 1 - a : a})`)
    }
    c.fillStyle = g
    if (area.kind === 'line') c.fillRect(0, 0, w, h)
    else c.fillRect(-1000, -1000, 2000, 2000)
    c.restore()
  }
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
