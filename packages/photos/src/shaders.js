// The programs render.js runs on the graphics card, in the order they run:
// DEVELOP (the picture as taken, to its light and color), LAYER (once for
// each layer, over what's under it, with BLUR before it where it blurs), and
// FINISH (glow, vignette and grain, over everything).

export const VERT = `#version 300 es
in vec2 pos;
out vec2 uv;
void main () { uv = pos * 0.5 + 0.5; uv.y = 1.0 - uv.y; gl_Position = vec4(pos, 0.0, 1.0); }`

const HEAD = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
out vec4 color;
float luma (vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`

// Where a point of what's shown comes from in the picture as taken. (The
// same sums as model.js's toSource and warp.js.)
const PLACE = `
uniform vec4 box;          // crop: x, y, w, h (0..1 of the picture)
uniform int turn;          // quarter turns
uniform bool flip;
uniform float straighten;  // radians
uniform vec2 srcSize;      // the picture's size in pixels
uniform vec3 lean;         // leanX, leanY, bow, as warp.js counts them
vec2 place (vec2 p) {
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
  if (lean != vec3(0.0)) {
    vec2 q = s * 2.0 - 1.0;
    q /= 1.0 + lean.x * q.x + lean.y * q.y;
    s = (q * (1.0 + lean.z * (dot(q, q) - 1.0)) + 1.0) * 0.5;
  }
  return s;
}
`

const COLOR = `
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
// Highlights and shadows: lifts or lowers the bright or dark parts. (What's
// nearly black has hardly any color of its own, only noise: that isn't made
// stronger beyond a point, the rest of the light is gray. Black stays black.)
vec3 relit (vec3 c, float highlights, float shadows) {
  float l = luma(c);
  float to = max(0.0, l + shadows * 0.45 * (1.0 - smoothstep(0.0, 0.55, l)) * l / (l + 0.04) + highlights * 0.45 * smoothstep(0.45, 1.0, l));
  c *= min(to / max(l, 0.0001), 2.5);
  return c + max(0.0, to - luma(c));
}
vec3 adjustBasic (vec3 c, float ev, float k, float warm, float sat) {
  vec3 lin = pow(max(c, 0.0), vec3(2.2)) * exp2(ev);
  lin *= vec3(1.0 + 0.26 * warm, 1.0 + 0.02 * warm, 1.0 - 0.3 * warm);
  c = pow(max(lin, 0.0), vec3(1.0 / 2.2));
  c = (c - 0.5) * (1.0 + k * (k > 0.0 ? 0.9 : 0.7)) + 0.5;
  float g = luma(c);
  return mix(vec3(g), c, 1.0 + sat);
}

// How near a color is to another, mostly by its hue and strength (light
// matters less, so a color is still itself in shade): 0 is the same.
vec3 chroma (vec3 c) { float y = luma(c); return vec3((c.b - y) * 0.54, (c.r - y) * 0.64, y * 0.3); }
`

export const DEVELOP = `${HEAD}${PLACE}
uniform sampler2D src;
uniform sampler2D curve;
uniform float exposure, contrast, highlights, shadows, warmth, tint, saturation, vibrance, clarity, sharpen, fade;
uniform float denoise, dehaze, balance;
uniform vec4 key;          // a color to see through, and how much around it (0: none)
uniform vec2 keyEdge;      // how gently, and how much of its reflection goes
uniform sampler2D mixer;   // what's done to each hue
uniform bool mixed;
uniform vec4 tones[4];     // shadows, midtones, highlights, all: color, lightness
uniform sampler3D lut;
uniform float lutAmount, lutSize;
${COLOR}
// The picture's color around a place, smoothed over r of its longer side.
vec3 around (vec2 s, float r) {
  float px = r * max(srcSize.x, srcSize.y);
  float lod = max(0.0, log2(px));
  vec2 o = vec2(px * 0.6) / srcSize;
  return 0.25 * (textureLod(src, s + o, lod).rgb + textureLod(src, s - o, lod).rgb + textureLod(src, s + vec2(o.x, -o.y), lod).rgb + textureLod(src, s + vec2(-o.x, o.y), lod).rgb);
}
// Noise smoothed away, keeping edges: near points count by how alike they are.
vec3 quiet (vec2 s, vec3 c) {
  vec2 px = max(vec2(1.0), srcSize / 2400.0) / srcSize;
  float alike = 0.5 / (0.0006 + denoise * denoise * 0.022);
  vec3 sum = c;
  float all = 1.0;
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
    if (x == 0 && y == 0) continue;
    vec3 n = textureLod(src, s + vec2(x, y) * px, 0.0).rgb;
    vec3 d = n - c;
    float w = exp(-dot(d, d) * alike - float(x * x + y * y) * 0.12);
    sum += n * w;
    all += w;
  }
  return sum / all;
}

void main () {
  vec2 s = place(uv);
  if (s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0) { color = vec4(0.0); return; }
  vec4 from = textureLod(src, s, 0.0);
  vec3 c = from.rgb;
  if (denoise > 0.0) c = quiet(s, c);
  float a = from.a;
  if (key.a > 0.0) {
    a *= smoothstep(key.a * 0.45, key.a * 0.45 + 0.004 + keyEdge.x * 0.25, distance(chroma(c), chroma(key.rgb)));
    // (Its light on what stays: no more of its strongest color than of the others.)
    if (key.g >= key.r && key.g >= key.b) c.g = min(c.g, mix(c.g, max(c.r, c.b), keyEdge.y));
    else if (key.b >= key.r) c.b = min(c.b, mix(c.b, max(c.r, c.g), keyEdge.y));
    else c.r = min(c.r, mix(c.r, max(c.g, c.b), keyEdge.y));
  }
  // Detail: small (sharpen) and broad (clarity), added back stronger.
  if (sharpen != 0.0 || clarity != 0.0) {
    float l = luma(c);
    float more = sharpen * 1.6 * (l - luma(around(s, max(0.0006, 0.9 / max(srcSize.x, srcSize.y))))) + clarity * 0.7 * (l - luma(around(s, 0.018))) * (1.0 - abs(2.0 * l - 1.0) * 0.5);
    c *= max(0.0, l + more) / max(l, 0.004);
  }
  // Haze is a pale veil over everything: how pale is what's darkest near here.
  if (dehaze != 0.0) {
    vec3 near = around(s, 0.03);
    float veil = min(min(near.r, near.g), near.b) * dehaze * (dehaze > 0.0 ? 0.85 : 0.5);
    c = max((c - veil) / max(1.0 - veil, 0.15), 0.0);
  }

  c = adjustBasic(c, exposure, contrast, warmth, 0.0);
  // (Contrast can take the darkest below nothing, which would come back bright.)
  c = max(c, 0.0);
  c.g *= 1.0 - 0.2 * tint;
  c = relit(c, highlights, shadows);
  // The tone curve (a 256-wide lookup).
  c = clamp(c, 0.0, 1.0);
  c = vec3(texture(curve, vec2(c.r, 0.5)).r, texture(curve, vec2(c.g, 0.5)).g, texture(curve, vec2(c.b, 0.5)).b);
  // Saturation everywhere; vibrance mostly where color is weak.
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
  // A color laid into the shadows, the midtones, the highlights and all of it.
  float t = luma(c);
  // (balance: where shadows give way to highlights.)
  float low = 1.0 - smoothstep(0.0, 0.55 + balance * 0.35, t), high = smoothstep(0.45 + balance * 0.35, 1.0, t);
  vec4 add = tones[0] * low + tones[1] * (1.0 - low) * (1.0 - high) + tones[2] * high + tones[3];
  c = clamp(c + add.rgb + add.a, 0.0, 1.0);
  if (lutAmount > 0.0) c = mix(c, texture(lut, (c * (lutSize - 1.0) + 0.5) / lutSize).rgb, lutAmount);
  c = mix(c, c * 0.8 + vec3(0.115, 0.11, 0.115), fade);
  color = vec4(clamp(c, 0.0, 1.0), a);
}`

// kind: 0 a change to what's there, 1 a fill, 2 something drawn (text, a picture).
export const LAYER = `${HEAD}${PLACE}
uniform sampler2D under, blurred, src, mask, content;
uniform int kind, blend;
uniform float opacity;
uniform bool masked, flipped, blurs, reveal;
uniform vec4 like;         // a color, and how much around it (-1: any)
uniform float likeSoft;
uniform vec2 between;      // the brightnesses it shows in
uniform float exposure, contrast, highlights, shadows, warmth, tint, saturation, hue, detail;
uniform vec4 colorA, colorB;
uniform int style;         // a fill's: 0 one color, 1 across, 2 from the middle
uniform vec3 across;       // its direction, and what's shown: wide over high
${COLOR}
vec3 blendOf (vec3 b, vec3 t) {
  if (blend == 1) return b * t;
  if (blend == 2) return 1.0 - (1.0 - b) * (1.0 - t);
  if (blend == 3) return mix(2.0 * b * t, 1.0 - 2.0 * (1.0 - b) * (1.0 - t), step(0.5, b));
  if (blend == 4) return mix(b - (1.0 - 2.0 * t) * b * (1.0 - b), b + (2.0 * t - 1.0) * (mix(((16.0 * b - 12.0) * b + 4.0) * b, sqrt(b), step(0.25, b)) - b), step(0.5, t));
  if (blend == 5) return mix(2.0 * b * t, 1.0 - 2.0 * (1.0 - b) * (1.0 - t), step(0.5, t));
  if (blend == 6) return min(b, t);
  if (blend == 7) return max(b, t);
  if (blend == 8) return b + t;
  if (blend == 9) return abs(b - t);
  if (blend == 10) return clamp(t + luma(b) - luma(t), 0.0, 1.0);
  if (blend == 11) return clamp(b + luma(t) - luma(b), 0.0, 1.0);
  return t;
}

void main () {
  vec2 at = vec2(uv.x, 1.0 - uv.y); // (what's been drawn already is kept the other way up)
  vec4 b = textureLod(under, at, 0.0);
  vec2 s = place(uv);
  float m = opacity;
  if (masked) m *= texture(mask, s).a;
  if (like.a >= 0.0 || between.x > 0.0 || between.y < 1.0) {
    vec3 was = textureLod(src, s, 0.0).rgb;
    if (like.a >= 0.0) m *= 1.0 - smoothstep(like.a * 0.45, like.a * 0.45 + 0.004 + likeSoft * 0.3, distance(chroma(was), chroma(like.rgb)));
    float l = luma(was);
    m *= smoothstep(between.x - 0.08, between.x + 0.02, l + step(between.x, 0.0)) * (1.0 - smoothstep(between.y - 0.02, between.y + 0.08, l - step(1.0, between.y)));
  }
  if (flipped) m = opacity - m;
  if (reveal) { color = vec4(mix(b.rgb, vec3(0.86, 0.16, 0.13), clamp(m, 0.0, 1.0) * 0.6), max(b.a, m * 0.6)); return; }
  if (kind == 3) { color = vec4(b.rgb, b.a * clamp(1.0 - opacity + m, 0.0, 1.0)); return; }
  vec4 t = b;
  if (kind == 1) {
    float k = 0.0;
    vec2 p = (uv - 0.5) * vec2(across.z, 1.0);
    if (style == 1) k = dot(p, across.xy) / (abs(across.x) * across.z + abs(across.y)) + 0.5;
    if (style == 2) k = length(p) / (0.5 * length(vec2(across.z, 1.0)));
    t = mix(colorA, colorB, clamp(k, 0.0, 1.0));
  } else if (kind == 2) {
    t = texture(content, uv);
  } else {
    vec3 c = blurs ? textureLod(blurred, at, 0.0).rgb : b.rgb;
    if (detail != 0.0) {
      float l = luma(c), near = luma(textureLod(under, at, 4.0).rgb);
      c *= max(0.0, l + detail * 0.9 * (l - near)) / max(l, 0.004);
    }
    c = max(adjustBasic(c, exposure, contrast, warmth, saturation), 0.0);
    c.g *= 1.0 - 0.2 * tint;
    c = relit(c, highlights, shadows);
    if (hue != 0.0) { vec3 h = toHsv(clamp(c, 0.0, 1.0)); h.x = fract(h.x + hue + 1.0); c = toRgb(h); }
    t = vec4(clamp(c, 0.0, 1.0), 1.0);
  }
  vec3 c = clamp(blendOf(b.rgb, t.rgb), 0.0, 1.0);
  m = clamp(m, 0.0, 1.0) * t.a;
  // (Text over nothing shows as itself.)
  if (kind == 0) color = vec4(mix(b.rgb, c, m), b.a);
  else { float a = m + b.a * (1.0 - m); color = vec4(a > 0.0 ? mix(b.rgb, mix(t.rgb, c, b.a), m / a) : vec3(0.0), a); }
}`

// how: 0 even (once across, once down), 1 lens, 2 motion, 3 zoom.
export const BLUR = `${HEAD}
uniform sampler2D from;
uniform int how;
uniform vec2 step1;        // one step, or the whole length
uniform float sigma, lod;
void main () {
  vec2 at = vec2(uv.x, 1.0 - uv.y);
  vec4 sum = vec4(0.0);
  float all = 0.0;
  if (how == 0) {
    for (int i = -12; i <= 12; i++) {
      float w = exp(-0.5 * float(i * i) / (sigma * sigma));
      sum += textureLod(from, at + step1 * float(i), lod) * w;
      all += w;
    }
  } else if (how == 1) {
    // (A disc of points, each a golden turn on. Bright ones count for more,
    // which is what makes lights into circles.)
    for (int i = 0; i < 96; i++) {
      float r = sqrt((float(i) + 0.5) / 96.0), a = float(i) * 2.399963;
      vec4 c = textureLod(from, at + vec2(cos(a), sin(a)) * r * step1, lod);
      float w = 1.0 + 10.0 * pow(luma(c.rgb), 6.0);
      sum += c * w;
      all += w;
    }
  } else {
    for (int i = 0; i < 48; i++) {
      float k = float(i) / 47.0;
      vec2 p = how == 2 ? at + step1 * (k - 0.5) : mix(at, vec2(0.5), k * step1.x);
      sum += textureLod(from, p, lod);
      all += 1.0;
    }
  }
  color = sum / all;
}`

export const FINISH = `${HEAD}${PLACE}
uniform sampler2D under, blurred;
uniform float vignette, grain, glow;
float noise (vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }


void main () {
  vec2 at = vec2(uv.x, 1.0 - uv.y);
  vec4 b = textureLod(under, at, 0.0);
  vec3 c = b.rgb;
  if (glow > 0.0) { vec3 g = textureLod(blurred, at, 0.0).rgb; g *= smoothstep(0.35, 0.95, luma(g)); c = 1.0 - (1.0 - c) * (1.0 - g * glow * 0.9); }
  // Vignette: darker (or lighter) toward the corners of what's shown.
  if (vignette != 0.0) c *= 1.0 - vignette * 0.75 * smoothstep(0.25, 0.75, length(uv - 0.5) * 1.15);
  if (grain > 0.0) c += (noise(floor(place(uv) * srcSize / max(srcSize.x, srcSize.y) * 1700.0)) - 0.5) * grain * 0.28 * (1.0 - 0.6 * abs(2.0 * luma(c) - 1.0));
  color = vec4(clamp(c, 0.0, 1.0), b.a);
}`
