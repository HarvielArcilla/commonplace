// Page curl: a WebGL page that bends around a moving cylinder, the way a
// sheet of paper does when you lift its corner (as in Apple Books).
//
// The turning page ("leaf") is a mesh in its own coordinates: u runs from
// the hinge (the spine, or the left edge of a single page) to the free edge,
// y from top to bottom. A fold line crosses it; everything on the free side
// of the line wraps around a cylinder of radius r and, past half a turn,
// lies back down on top of the page, upside down. Moving the fold line from
// beyond the free edge to the hinge (and shrinking r to nothing) turns the
// page over completely.
//
// Layers, drawn into one transparent canvas over the book:
//   shadows – cast by the leaf on whatever is under it
//   leaf    – front: the old page; back: paper with the print showing through
// The parts of the old spread that stay put are not drawn here: a plain
// snapshot underneath shows them at full sharpness (turn-anim.js).
//
// In "hole" mode (turning back on a single page) the leaf is the *new* page
// arriving: its flat front is cut out of the canvas so the live page shows,
// and the snapshot underneath is the whole old page.


const VS_BASE = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.999, 1.0); }`

const COMMON = `
precision highp float;
uniform vec2 uRes;        // canvas size in css px
uniform vec2 uOff;        // where the page area sits in the canvas (css px)
uniform vec2 uSize;       // the page area's size (css px)
uniform float uHingeRound; // 1: the hinge side's corners are page corners too
uniform float uHinge;     // hinge x (css px)
uniform float uSide;      // +1: leaf to the right of the hinge, -1: to the left
uniform vec3 uLeaf;       // leaf width, top, height
uniform vec3 uFold;       // fold point x, fold point y, radius (leaf coords)
uniform vec2 uN;          // fold normal (points to the free edge)
uniform vec4 uCap;        // texture region: x, y, w, h (css px)
uniform sampler2D uTex;
uniform sampler2D uBack;  // the page printed on the back of the leaf, if known
uniform float uHasBack;
uniform float uRigid;     // >= 0: rigid flip at this angle (radians); < 0: curl
uniform float uFlipped;   // 0..1: how much of the leaf has come over the top
uniform float uRadius;    // rounded corners at the leaf's free edge (px)

vec2 toLeaf(vec2 px) { return vec2((px.x - uHinge) * uSide, px.y - uLeaf.y); }
vec2 texAt(vec2 px) { return (px - uCap.xy) / uCap.zw; }

// How far a point that the flipped-over part covers lies outside the page:
// q is a point on the flat plane (leaf coords). Returns <0 if covered.
float flippedOutside(vec2 q) {
  float r = uFold.z;
  float dq = dot(q - uFold.xy, uN);
  if (dq > 0.0) return 1e4;
  vec2 v = q + uN * (3.14159265 * r - 2.0 * dq);
  vec2 o = max(vec2(-v.x, -v.y), v - vec2(uLeaf.x, uLeaf.z));
  float out_ = max(o.x, o.y);
  // the page's rounded corners cast rounded shadows
  if (uRadius > 0.0) {
    vec2 c = vec2(uLeaf.x - uRadius, clamp(v.y, uRadius, uLeaf.z - uRadius));
    if (v.x > c.x) out_ = max(out_, length(v - c) - uRadius);
  }
  return out_;
}
`

const FS_BASE = COMMON + `
uniform float uShadow;    // 0..1 strength of cast shadows
uniform float uDpr;
uniform vec2 uStatic;     // hole mode: x range where the old page is drawn here
void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr - uOff;
  vec4 c = vec4(0.0);
  if (px.x >= uStatic.x && px.x < uStatic.y && px.y >= 0.0 && px.y < uSize.y) c = vec4(texture2D(uTex, texAt(px)).rgb, 1.0);
  vec2 l = toLeaf(px);
  float sh = 0.0;
  // (the turned-over part reaches past the spine onto the facing page, so
  // its shadow has to fall there too, not only on the page it left)
  if (uRigid < 0.0 && l.y >= -2.0 && l.y <= uLeaf.z + 2.0) {
    float d = dot(l - uFold.xy, uN);
    float r = uFold.z;
    // ambient occlusion under the lifted part, strongest at the fold
    // and a crisper shadow just under the roll's outer edge, where the
    // lifted paper is closest to the page it's revealing
    if (d > 0.0 && l.x >= -2.0 && l.x <= uLeaf.x) sh = 0.40 * exp(-d / (r * 1.6 + 6.0)) + 0.10 * exp(-max(d - r, 0.0) / 6.0);
    // soft drop shadow around the part lying flipped over
    float o = flippedOutside(l);
    // a tight contact shadow right at its edge plus a softer one around it
    // (it carries on a little under the edge: the edge's own antialiased
    // pixels let some of what's beneath show, and that must be shadow too)
    if (o > -3.0 && o < 90.0) sh = max(sh, (0.10 * exp(-max(o, 0.0) / 8.0) + 0.16 * exp(-max(o, 0.0) / 26.0)) * uFlipped * clamp(r / 20.0 + 0.4, 0.0, 1.0));
  }
  if (uRigid >= 0.0 && l.y >= 0.0 && l.y <= uLeaf.z) {
    float s = sin(uRigid);
    // the lifted page shades the page it uncovers, most near the hinge,
    // and the page it is about to land on
    if (l.x >= 0.0 && l.x <= uLeaf.x) sh = max(sh, 0.30 * s * pow(clamp(1.0 - l.x / (uLeaf.x * 0.8), 0.0, 1.0), 1.5));
    if (l.x < 0.0) sh = max(sh, 0.20 * s * clamp(1.0 + l.x / (uLeaf.x * 0.6), 0.0, 1.0));
  }
  sh *= uShadow;
  gl_FragColor = vec4(c.rgb * (1.0 - sh), c.a + (1.0 - c.a) * sh);
}`

// The vertex shader bends the page; lighting, the highlight along the curl
// and the shadow the flipped part casts on the flat page are worked out per
// pixel from the interpolated normal and position, so they stay smooth
// however coarse the mesh is (per-vertex lighting showed facets and stepped
// shadow edges where the curl is tight).
const VS_LEAF = COMMON + `
attribute vec2 aUV;
uniform float uPersp;
varying vec2 vTex;
varying vec2 vBackTex;    // where this point of the back is on the next page
varying vec2 vP;          // position on the flat leaf (leaf coords)
varying vec3 vN;          // surface normal
varying float vCurl;      // 1 on the curved part
varying float vD;         // distance past the fold line (<= 0: lying flat)
void main() {
  // The mesh reaches a pixel and a half past the free edges so the pixels
  // the edge only partly covers get drawn and faded (edgeDist goes below
  // zero there). Ending exactly on the edge left the outer half of every
  // edge pixel undrawn, a stair-step that showed as dashes against the
  // shadow underneath. The hinge side stays exact.
  vec2 p = vec2(aUV.x * (uLeaf.x + 1.5), aUV.y * (uLeaf.z + 3.0) - 1.5);
  vec2 screen0 = vec2(uHinge + uSide * p.x, uLeaf.y + p.y);
  vTex = texAt(screen0);
  // the back of a leaf, once turned over, lies mirrored across the hinge
  vBackTex = texAt(vec2(uHinge - uSide * p.x, uLeaf.y + p.y));
  vP = p;
  float r = max(uFold.z, 0.01);
  float d = dot(p - uFold.xy, uN);
  vD = d;
  vec2 q = p;
  float z = 0.0;
  vec3 n = vec3(0.0, 0.0, 1.0);
  float curl = 0.0;
  if (uRigid >= 0.0) {
    q = vec2(p.x * cos(uRigid), p.y);
    z = p.x * sin(uRigid);
    n = vec3(-sin(uRigid), 0.0, cos(uRigid));
  } else if (d > 0.0) {
    float circ = 3.14159265 * r;
    vec2 base = p - uN * d;
    if (d < circ) {
      float th = d / r;
      q = base + uN * (r * sin(th));
      z = r * (1.0 - cos(th));
      n = vec3(-uN * sin(th), cos(th));
      curl = 1.0;
    } else {
      q = base - uN * (d - circ);
      z = 2.0 * r;
      n = vec3(0.0, 0.0, -1.0);
    }
  }
  vec2 s = vec2(uHinge + uSide * q.x, uLeaf.y + q.y);
  n.x *= uSide;
  vN = n;
  vCurl = curl;
  vec2 c = uSize * 0.5;
  // Perspective only for the rigid flip: a curl drawn flat stays exactly
  // on the page's own outline (any bulge pushed the roll past the edge).
  vec2 k = uRigid >= 0.0 ? vec2(1.0) : vec2(0.0);
  s = c + (s - c) * (1.0 + z * uPersp * k);
  // the canvas reaches past the page over the desk, so the turning page
  // can too
  s += uOff;
  gl_Position = vec4(s.x / uRes.x * 2.0 - 1.0, 1.0 - s.y / uRes.y * 2.0, -z * 0.0005, 1.0);
}`

const FS_LEAF = `#extension GL_OES_standard_derivatives : enable
` + COMMON + `
uniform vec3 uPaper;
uniform float uBackAlpha;
uniform float uFrontLive;
uniform float uShowThrough;
uniform float uShadow;
uniform vec3 uTint;       // night light / dimming applied to drawn paper
varying vec2 vTex;
varying vec2 vBackTex;
varying vec2 vP;
varying vec3 vN;
varying float vCurl;
varying float vD;
// How much of this pixel the page covers: its outline (free edge, top,
// bottom and the rounded corners, which move with it) is smoothed over one
// screen pixel instead of cut stair-stepped. The hinge side is attached to
// the spine, so it is left alone.
// How far inside the leaf's outline this pixel lies, in screen pixels.
float edgeDist() {
  float d = min(uLeaf.x - vP.x, min(vP.y, uLeaf.z - vP.y));
  if (uRadius > 0.0) {
    vec2 c = vec2(uLeaf.x - uRadius, clamp(vP.y, uRadius, uLeaf.z - uRadius));
    if (vP.x > c.x) d = min(d, uRadius - length(vP - c));
    if (uHingeRound > 0.5) {
      vec2 k = vec2(uRadius, clamp(vP.y, uRadius, uLeaf.z - uRadius));
      if (vP.x < k.x) d = min(d, uRadius - length(vP - k));
    }
  }
#ifdef GL_OES_standard_derivatives
  float px = max(length(fwidth(vP)) * 0.7071, 0.35);
#else
  float px = 1.0;
#endif
  return d / px;
}

vec4 surface() {
  vec3 paper = uPaper * uTint;
  // The surface is worked out exactly for this pixel from how far it lies
  // past the fold (vD is exact: it changes linearly across the page), not
  // blended between mesh points, so light and the front/back switch follow
  // the paper's real curve instead of the mesh.
  float r = max(uFold.z, 0.01);
  float th = 0.0;
  vec3 n = vec3(0.0, 0.0, 1.0);
  if (uRigid >= 0.0) n = normalize(vN);
  else if (vD > 0.0) {
    th = min(vD / r, 3.14159265);
    n = vec3(-uN * sin(th), cos(th));
    n.x *= uSide;
  }
  float face = uRigid >= 0.0 ? n.z : cos(th);
  vec3 nf = face >= 0.0 ? n : -n;
  vec3 L = normalize(vec3(-0.35, -0.45, 1.0));
  // never brighter than paper lying flat
  float diff = clamp(dot(nf, L) / L.z, 0.0, 1.0);
  float shade = mix(0.62, 1.0, smoothstep(0.0, 1.0, diff));
  float spec = 0.0;
  if (uRigid < 0.0 && vD > 0.0 && vD < 3.14159265 * r) {
    float roll = th / 3.14159265; // 0 at the fold, 1 where it lies back down
    // Shading depends only on how far the paper is from lying flat, the
    // same on both faces: where the front of the roll shows beside the
    // part already turned over (near the page's top and bottom edges when
    // a corner is pulled at an angle), the two meet at the same brightness.
    // Lit differently, that meeting line read as a sharp bright streak.
    float lift = min(roll, 1.0 - roll) * 2.0;        // 0 lying flat, 1 at the crest
    float light = mix(1.0, 0.9, 1.0 - abs(cos(th)));
    shade = light * (1.0 - 0.3 * smoothstep(0.0, 1.0, lift));
    // A soft sheen where the paper starts to lift and where it comes back
    // down, swelling and fading smoothly, never at the crest. It waits for
    // the curl to round out.
    float sheen = uShadow * smoothstep(4.0, 30.0, r);
    shade += 0.06 * sheen * exp(-pow((lift - 0.4) / 0.24, 2.0)) * smoothstep(0.0, 0.25, lift);
  }
  float isFlat = (uRigid < 0.0 && vD <= 0.0) ? 1.0 : 0.0;
  // On the roll, take the shadow found where that strip of paper leaves
  // the fold, fading as it rises away from the page.
  bool rolling = uRigid < 0.0 && vD > 0.0;
  float o = flippedOutside(rolling ? vP - uN * (vD + 0.5) : vP);
  float flatShadow = (o > -3.0 && o < 90.0) ? (0.10 * exp(-max(o, 0.0) / 8.0) + 0.16 * exp(-max(o, 0.0) / 26.0)) * uFlipped * uShadow : 0.0;
  if (rolling) flatShadow *= 1.0 - smoothstep(0.0, 0.6, min(th, 3.14159265 - th) / 1.5708);
  if (face >= 0.0) {
    if (uFrontLive > 0.5) {
      // the arriving page lying in place: let the real page show through,
      // darkened by the shadow of the part still lifted over it
      if (isFlat > 0.5) { return vec4(0.0, 0.0, 0.0, flatShadow); }
      if (uRigid >= 0.0) {
        float a = smoothstep(0.0, 0.9, uRigid);
        return vec4(paper * shade * a, a);
      }
      return vec4(paper * shade * (1.0 - flatShadow) + spec, 1.0);
    }
    // The shadow of the turned-over part falls on the flat page and carries
    // on up the front of the roll, so the fold line itself never shows as
    // a step from shadowed to lit.
    vec3 col = texture2D(uTex, vTex).rgb;
    return vec4(col * shade * (1.0 - flatShadow) + spec, 1.0);
  } else {
    if (uHasBack > 0.5) {
      // the real page on the back of this leaf
      vec3 b = texture2D(uBack, vBackTex).rgb;
      return vec4((b * shade + spec) * uBackAlpha, uBackAlpha);
    }
    // unknown back: paper, with the print faintly showing through (mirrored)
    vec3 front = uFrontLive > 0.5 ? paper : texture2D(uTex, vTex).rgb;
    float ink = clamp(length(front - paper) * 1.6, 0.0, 1.0);
    vec3 col = mix(paper, front, ink * uShowThrough);
    return vec4((col * shade + spec) * uBackAlpha, uBackAlpha);
  }
  return vec4(0.0);
}

void main() {
  float e = edgeDist();
  float cover = clamp(e + 0.5, 0.0, 1.0);
  if (cover <= 0.0) discard;
  vec4 c = surface();
  // A fine darker rim along the edges of the part that's lifted off the
  // page, so it reads apart from the page it moves over (paper edges catch
  // a little shadow). It grows in past the fold, so the fold itself and the
  // page lying flat get no line.
  float lifted = uRigid >= 0.0 ? clamp(sin(uRigid) * 6.0, 0.0, 1.0) : smoothstep(0.0, 8.0, vD);
  float rim = 1.0 - smoothstep(0.4, 1.9, e);
  // On a dark page a darker line can't be seen, so the edge catches light instead.
  float k = rim * lifted * uShadow;
  if (dot(uPaper * uTint, vec3(0.3, 0.59, 0.11)) < 0.35) c.rgb += 0.09 * k * c.a;
  else c.rgb *= 1.0 - 0.16 * k;
  gl_FragColor = c * cover;
}`

function compile (gl, type, src) {
  const s = gl.createShader(type)
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
  return s
}

function program (gl, vs, fs) {
  const p = gl.createProgram()
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs))
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs))
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p))
  const u = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name) }
  return { p, u }
}

const hexRgb = (hex) => {
  let h = String(hex || '#ffffff').replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const n = parseInt(h.slice(0, 6), 16) || 0
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

export class Curl {
  // soft: drawing without a GPU — fewer triangles, no multisampling and a
  // capped resolution, so frames keep up.
  constructor (host, { grid, soft = false } = {}) {
    this.host = host
    this.soft = soft
    grid ||= soft ? [96, 60] : [160, 104]
    this.canvas = document.createElement('canvas')
    this.canvas.className = 'curl-canvas'
    this.canvas.hidden = true
    host.append(this.canvas)
    this.grid = grid
    // Shadows are soft, so they are drawn on a small canvas that the
    // compositor stretches over the page: a fraction of the work.
    this.shadowScale = soft ? 0.33 : 0.5
    this.shadowCanvas = document.createElement('canvas')
    this.shadowCanvas.className = 'curl-shadow'
    this.shadowCanvas.hidden = true
    host.append(this.shadowCanvas)
    this.ok = false
    try { this.init(); this.ok = true } catch (e) { console.warn('page curl unavailable:', e.message || e) }
  }

  init () {
    const gl = this.canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: !this.soft, depth: true, preserveDrawingBuffer: false, powerPreference: 'high-performance', desynchronized: false })
    if (!gl) throw new Error('no WebGL')
    this.gl = gl
    this.base = program(gl, VS_BASE, FS_BASE)
    const sg = this.shadowCanvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, depth: false })
    if (!sg) throw new Error('no WebGL')
    this.sg = sg
    this.sbase = program(sg, VS_BASE, FS_BASE)
    this.squad = sg.createBuffer()
    sg.bindBuffer(sg.ARRAY_BUFFER, this.squad)
    sg.bufferData(sg.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), sg.STATIC_DRAW)
    gl.getExtension('OES_standard_derivatives') // smooth page edges, if available
    this.leaf = program(gl, VS_LEAF, FS_LEAF)
    this.quad = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const [nx, ny] = this.grid
    const uv = []
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) uv.push(i / nx, j / ny)
    const idx = []
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i; const b = a + 1; const c = a + nx + 1; const d = c + 1
        // alternate the diagonal that splits each square, so a tilted fold
        // doesn't pick up a sawtooth from them all leaning the same way
        if ((i + j) % 2) idx.push(a, b, d, a, d, c); else idx.push(a, b, c, b, d, c)
      }
    }
    this.mesh = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.mesh)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uv), gl.STATIC_DRAW)
    this.index = gl.createBuffer()
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW)
    this.count = idx.length
    this.backTex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.backTex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    this.tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false })
  }

  // Upload the snapshot (an ImageBitmap, canvas or image). Done ahead of time
  // when possible so a turn starts drawing at once.
  setBack (image) {
    if (!this.ok) return
    this.hasBack = !!image
    if (!image || this.backImage === image) return
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.backTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.activeTexture(gl.TEXTURE0)
    this.backImage = image
  }

  setImage (image) {
    if (!this.ok || !image || this.image === image) return
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    this.image = image
  }

  // opts: { image, W, H, cap:{x,y,w,h}, hinge, side, leaf:{w,top,h},
  //         frontLive, paper, tint, showThrough, persp }
  begin (opts) {
    if (!this.ok) return false
    const dpr = window.devicePixelRatio || 1
    this.o = { showThrough: 0.06, persp: 0.00035, frontLive: false, tint: [1, 1, 1], ...opts }
    // quality (set by turn-anim from measured frame times) trades sharpness
    // of the moving page for frame rate on slower machines
    // without a GPU the curl is drawn a little below full sharpness on
    // high-density screens; it is moving, so this is hard to see
    this.dpr = (this.soft ? Math.min(dpr, 1.5) : Math.min(dpr, 2)) * (this.quality || 1)
    // The canvas covers the area around the page as well (opts.area: its
    // size, and where the page sits in it), so a page lifting past its own
    // edges is drawn over the desk instead of being cut off.
    const A = this.area = opts.area || { W: opts.W, H: opts.H, x: 0, y: 0 }
    const cw = Math.round(A.W * this.dpr); const ch = Math.round(A.H * this.dpr)
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch }
    Object.assign(this.canvas.style, { width: `${A.W}px`, height: `${A.H}px` })
    const sw = Math.max(1, Math.round(A.W * this.shadowScale)); const sh = Math.max(1, Math.round(A.H * this.shadowScale))
    if (this.shadowCanvas.width !== sw || this.shadowCanvas.height !== sh) { this.shadowCanvas.width = sw; this.shadowCanvas.height = sh }
    Object.assign(this.shadowCanvas.style, { width: `${A.W}px`, height: `${A.H}px` })
    this.setImage(opts.image)
    this.setBack(opts.back || null)
    this.paper = hexRgb(opts.paper)
    return true
  }

  show (on = true) { this.canvas.hidden = !on; this.shadowCanvas.hidden = !on }

  // Fold line and radius for a point in the turn.
  params (t, angle) {
    const w = this.o.leaf.w; const h = this.o.leaf.h
    const a = angle * Math.pow(1 - t, 1.3)
    const rMax = Math.max(28, Math.min(w * 0.14, 130))
    const r = Math.max(0.01, rMax * Math.pow(1 - t, 0.85) * Math.min(1, 0.35 + t * 5))
    const p0 = w + Math.abs(Math.tan(a)) * h * 0.5 + 2
    return { a, r, p: p0 * (1 - t) }
  }

  // Where the free edge of the leaf is (leaf coords, along the page's
  // middle row) at a point in the turn: used to keep it under the pointer.
  edgeAt (t, angle) {
    const w = this.o.leaf.w
    const { r, p } = this.params(t, angle)
    const d = w - p
    if (d <= 0) return w
    if (d < Math.PI * r) return p + r * Math.sin(d / r)
    return p - (d - Math.PI * r)
  }

  // The turn position that puts the free edge at leaf coordinate x.
  tForEdge (x, angle) {
    let lo = 0; let hi = 1
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2
      if (this.edgeAt(mid, angle) > x) lo = mid; else hi = mid
    }
    return (lo + hi) / 2
  }

  // t: 0 (flat, not turned) .. 1 (turned over). angle: tilt of the fold line
  // (>0: the bottom corner leads). Returns nothing; draws one frame.
  // ---------- following the pointer ----------
  // A page held at a point G of its free edge and moved to P folds along
  // the line that brings G to P: perpendicular to G−P, set back so that,
  // with the paper wrapped around a cylinder of radius r, G lands on P.
  // The page is attached along the hinge, so P can't go anywhere that
  // would stretch it: no hinge point may end up farther from P than it is
  // from G. Leaf coordinates throughout.
  constrain (G, P) {
    const h = this.o.leaf.h
    let x = P[0]
    // a held page can be lifted a little above or below its own edges,
    // not dragged far off them
    let y = Math.min(h * 1.06, Math.max(-h * 0.06, P[1]))
    for (let k = 0; k < 3; k++) {
      for (const H of [[0, 0], [0, h]]) {
        const max = Math.hypot(G[0] - H[0], G[1] - H[1])
        const dx = x - H[0]; const dy = y - H[1]; const d = Math.hypot(dx, dy)
        if (d > max && d > 0) { x = H[0] + (dx / d) * max; y = H[1] + (dy / d) * max }
      }
    }
    return [x, y]
  }

  foldFor (G, P) {
    const w = this.o.leaf.w
    const dx = G[0] - P[0]; const dy = G[1] - P[1]
    let dist = Math.hypot(dx, dy)
    let N = dist > 0.5 ? [dx / dist, dy / dist] : [1, 0]
    // Paper won't fold at just any angle: past about 30 degrees it would
    // have to tear at the spine. Hold the fold to that, keeping how far the
    // page has been pulled along it.
    const MAX = 0.52
    const a = Math.atan2(N[1], N[0])
    if (Math.abs(a) > MAX) {
      const c = Math.sign(a) * MAX
      const M = [Math.cos(c), Math.sin(c)]
      dist = Math.max(0, dx * M[0] + dy * M[1])
      N = M
    }
    // the curl is tight at both ends of the turn and roundest midway
    const rMax = Math.max(28, Math.min(w * 0.14, 130))
    const r = Math.max(0.01, Math.min(rMax, dist * 0.3, (2 * w - dist) * 0.3))
    const back = (dist + Math.PI * r) / 2
    return { x: G[0] - N[0] * back, y: G[1] - N[1] * back, nx: N[0], ny: N[1], r, q: Math.min(1, dist / (2 * w)) }
  }

  draw (t, angle = 0.3, { backAlpha = 1, shadow = 1, rigid = false, fold = null } = {}) {
    if (!this.ok || !this.o) return
    const gl = this.gl; const o = this.o
    const w = o.leaf.w; const h = o.leaf.h
    const tt = Math.min(1, Math.max(0, t))
    let { a, r, p } = this.params(tt, angle)
    let fy = h * 0.5
    if (rigid) { a = 0; r = 0.01; p = -1e5 }
    let N = [Math.cos(a), Math.sin(a)]
    if (fold && !rigid) { p = fold.x; fy = fold.y; r = fold.r; N = [fold.nx, fold.ny] }
    // Has any of the page come over the top of the curl yet? Until it has,
    // there is nothing lying flipped over to cast a shadow ahead of the fold.
    let dmax = 0
    for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]]) dmax = Math.max(dmax, (cx - p) * N[0] + (cy - fy) * N[1])
    const half = Math.PI * Math.max(r, 0.01) * 0.5
    const flipped = rigid ? 1 : Math.min(1, Math.max(0, (dmax - half) / half))

    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clearDepth(1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)

    const set = (prog, g = gl) => {
      const u = prog.u
      g.useProgram(prog.p)
      g.uniform2f(u.uRes, this.area.W, this.area.H)
      if (u.uOff) g.uniform2f(u.uOff, this.area.x, this.area.y)
      if (u.uSize) g.uniform2f(u.uSize, o.W, o.H)
      if (u.uHingeRound) g.uniform1f(u.uHingeRound, o.hingeRound ? 1 : 0)
      g.uniform1f(u.uHinge, o.hinge)
      g.uniform1f(u.uSide, o.side)
      g.uniform3f(u.uLeaf, w, o.leaf.top, h)
      g.uniform3f(u.uFold, p, fy, r)
      g.uniform2f(u.uN, N[0], N[1])
      if (u.uFlipped) g.uniform1f(u.uFlipped, flipped)
      if (u.uRadius) g.uniform1f(u.uRadius, o.radius || 0)
      g.uniform4f(u.uCap, o.cap.x, o.cap.y, o.cap.w, o.cap.h)
      g.uniform1i(u.uTex, 0)
      if (u.uBack) g.uniform1i(u.uBack, 1)
      if (u.uHasBack) g.uniform1f(u.uHasBack, g === gl && this.hasBack ? 1 : 0)
      if (u.uShadow) g.uniform1f(u.uShadow, shadow)
      g.uniform1f(u.uRigid, rigid ? Math.PI * tt : -1)
      return u
    }
    const fullQuad = (g, prog, buf) => {
      g.bindBuffer(g.ARRAY_BUFFER, buf)
      const aPos = g.getAttribLocation(prog.p, 'aPos')
      g.enableVertexAttribArray(aPos)
      g.vertexAttribPointer(aPos, 2, g.FLOAT, false, 0, 0)
      g.drawArrays(g.TRIANGLE_STRIP, 0, 4)
      g.disableVertexAttribArray(aPos)
    }

    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    let u
    if (o.stillInGL) {
      // hole mode: the old page and the shadows go in this canvas, so the
      // arriving page can cut through them
      u = set(this.base)
      gl.uniform1f(u.uDpr, this.dpr)
      gl.uniform2f(u.uStatic, ...o.stillInGL)
      fullQuad(gl, this.base, this.quad)
    } else {
      const sg = this.sg
      sg.viewport(0, 0, this.shadowCanvas.width, this.shadowCanvas.height)
      sg.clearColor(0, 0, 0, 0)
      sg.clear(sg.COLOR_BUFFER_BIT)
      u = set(this.sbase, sg)
      sg.uniform1f(u.uDpr, this.shadowScale)
      sg.uniform2f(u.uStatic, 0, 0)
      fullQuad(sg, this.sbase, this.squad)
    }

    // leaf: written over the shadows without blending, so its alpha replaces
    // theirs and the live page can show through its back as it lands
    gl.disable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    u = set(this.leaf)
    gl.uniform1f(u.uPersp, rigid ? o.persp * 1.6 : o.persp)
    gl.uniform1f(u.uShadow, shadow)
    gl.uniform3f(u.uPaper, ...this.paper)
    gl.uniform3f(u.uTint, ...o.tint)
    gl.uniform1f(u.uBackAlpha, backAlpha)
    gl.uniform1f(u.uFrontLive, o.frontLive ? 1 : 0)
    gl.uniform1f(u.uShowThrough, o.showThrough)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.backTex)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.mesh)
    const aUV = gl.getAttribLocation(this.leaf.p, 'aUV')
    gl.enableVertexAttribArray(aUV)
    gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index)
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0)
    gl.disableVertexAttribArray(aUV)
  }

  destroy () {
    try { this.gl?.getExtension('WEBGL_lose_context')?.loseContext() } catch { /* gone */ }
    try { this.sg?.getExtension('WEBGL_lose_context')?.loseContext() } catch { /* gone */ }
    this.canvas.remove()
    this.shadowCanvas.remove()
    this.ok = false
  }

  end () {
    this.show(false)
    this.o = null
  }

  clearImage () {
    if (!this.ok) return
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    this.image = null
  }
}
