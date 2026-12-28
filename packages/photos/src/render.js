// Drawing a picture with its edits, on the graphics card (WebGL2): it's
// developed (crop, light, color), each layer goes over it in turn, and glow,
// vignette and grain go over it all. shaders.js has the programs.
//
// Used for what's on screen (a smaller copy of the picture), for each frame
// of a video, and for saving (the picture at its own size). Between steps the
// picture is kept in 16 bits a color, so many layers don't show as bands. A
// picture with no layers and no glow is drawn in one go.

import { $t } from '@commonplace/words'
import { outputSize, curveTables } from './model.js'
import { mixTable, toneTint, lutBytes, TONES } from './grade.js'
import { BLENDS, BLURS, isPartial, changesAnything } from './layers.js'
import { LEAN, BOW } from './warp.js'
import { createMask } from './masks.js'
import { drawContent } from './content.js'
import { VERT, DEVELOP, LAYER, BLUR, FINISH } from './shaders.js'

const MASK_MAX = 1024
const BIG = 24e6 // pixels, over which 8 bits a color have to do (memory)

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

// One program, and set(name, value) for what it's told: a number, a list of
// them, or { int } where it counts.
function program (gl, fragment, units) {
  const compile = (type, source) => {
    const sh = gl.createShader(type)
    gl.shaderSource(sh, source)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader')
    return sh
  }
  const p = gl.createProgram()
  gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT))
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragment))
  gl.bindAttribLocation(p, 0, 'pos')
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'program')
  gl.useProgram(p)
  const at = new Map()
  const place = (name) => { if (!at.has(name)) at.set(name, gl.getUniformLocation(p, name)); return at.get(name) }
  for (const [name, unit] of Object.entries(units)) if (place(name)) gl.uniform1i(place(name), unit)
  return {
    use: () => gl.useProgram(p),
    set (values) {
      for (const [name, x] of Object.entries(values)) {
        const u = place(name)
        if (typeof x === 'number') gl.uniform1f(u, x)
        else if (typeof x === 'boolean') gl.uniform1i(u, x ? 1 : 0)
        else if (Array.isArray(x)) gl[`uniform${x.length}f`](u, ...x)
        else gl.uniform1i(u, x.int)
      }
    },
    tell: (name, list) => gl.uniform4fv(place(name), list)
  }
}

const UNITS = { src: 0, curve: 1, mixer: 2, lut: 3, under: 4, mask: 5, blurred: 6, content: 7, from: 8 }

// face(font, weight): whether that typeface can be written with; if not, a
// promise of when. onReady: called when that, or a picture on a layer, has
// been read, and it should be
// drawn again.
export function createPhotoRenderer (canvas, { onReady = () => {}, face = () => true, maskMax = MASK_MAX } = {}) {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false })
  if (!gl) throw new Error($t('This computer’s graphics hardware can’t render photos.'))
  const deep = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  // (Made when first needed: a clip nobody layered never compiles the rest.)
  const programs = new Map()
  const run = (fragment) => { let p = programs.get(fragment); if (!p) programs.set(fragment, (p = program(gl, fragment, UNITS))); else p.use(); return p }

  const texture = ({ mips = false, repeat = false } = {}) => {
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }
  const show = (name, t, kind = gl.TEXTURE_2D) => { gl.activeTexture(gl.TEXTURE0 + UNITS[name]); gl.bindTexture(kind, t) }
  const fill = (name, t, source) => { show(name, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source) }
  const table = (name, t, bytes) => { show(name, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes) }

  const src = texture({ mips: true })
  const curve = texture()
  const mixer = texture({ repeat: true })
  const lut = gl.createTexture()
  show('lut', lut, gl.TEXTURE_3D)
  for (const k of ['MIN_FILTER', 'MAG_FILTER']) gl.texParameteri(gl.TEXTURE_3D, gl[`TEXTURE_${k}`], gl.LINEAR)
  for (const k of ['S', 'T', 'R']) gl.texParameteri(gl.TEXTURE_3D, gl[`TEXTURE_WRAP_${k}`], gl.CLAMP_TO_EDGE)
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  let lutNow = null
  let size = { width: 1, height: 1 }
  let image = null
  let pictureNow = 0 // (counts up with each picture given)

  // ---- where the steps are drawn to ----

  const spots = new Map() // name -> { t, fb, w, h }: made again when the size changes
  function target (name, w, h) {
    let s = spots.get(name)
    if (!s) { s = { t: texture({ mips: true }), fb: gl.createFramebuffer(), w: 0, h: 0 }; spots.set(name, s) }
    if (s.w !== w || s.h !== h) {
      show('from', s.t)
      const fine = deep && w * h < BIG
      gl.texImage2D(gl.TEXTURE_2D, 0, fine ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, fine ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null)
      // (No smaller copies until something asks for them.)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.t, 0)
      Object.assign(s, { w, h })
    }
    return s
  }
  function draw (to) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fb || null)
    gl.viewport(0, 0, to?.w || canvas.width, to?.h || canvas.height)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  function keepCopy (from, to) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, from.fb)
    show('from', to.t)
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, from.w, from.h)
  }
  function smaller (t) {
    show('from', t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 1000)
    gl.generateMipmap(gl.TEXTURE_2D)
  }

  // Something drawn, blurred: from a smaller copy, since nobody can see the
  // difference and it's many times less work. Returns where it is.
  function blur (from, amount, kind = 'even', turn = 0) {
    const long = Math.max(from.w, from.h)
    const reach = (amount / 100) ** 1.6 * long * (kind === 'even' ? 0.045 : kind === 'lens' ? 0.06 : 0.3)
    const down = Math.max(0, Math.floor(Math.log2(Math.max(1, reach / (kind === 'even' ? 4 : kind === 'lens' ? 9 : 16)))))
    const [w, h] = [Math.max(1, from.w >> down), Math.max(1, from.h >> down)]
    const across = target('across', w, h) // (before `from` is shown: making one takes its place)
    smaller(from.t)
    const p = run(BLUR)
    if (kind === 'even') {
      p.set({ how: { int: 0 }, sigma: Math.max(0.3, reach / 2 ** down), lod: down, step1: [1 / w, 0] })
      draw(across)
      const downward = target('downward', w, h)
      p.set({ lod: 0, step1: [0, 1 / h] })
      show('from', across.t)
      draw(downward)
      return downward
    }
    const a = (turn * Math.PI) / 180
    const lod = Math.max(0, Math.log2(Math.max(1, reach / (kind === 'lens' ? 7 : 40))))
    p.set({ how: { int: BLURS.findIndex(([k]) => k === kind) }, lod, step1: kind === 'lens' ? [reach / from.w, reach / from.h] : kind === 'motion' ? [(Math.cos(a) * reach) / from.w, (-Math.sin(a) * reach) / from.h] : [(amount / 100) * 0.5, 0] })
    draw(across)
    return across
  }

  // ---- what's kept for each layer ----

  const kept = new Map() // layer id -> { mask, maskT, version, canvas, contentT, sig }
  const keep = (id) => { let k = kept.get(id); if (!k) kept.set(id, (k = {})); return k }
  const pictures = new Map() // src -> a decoded picture, or null while it's read
  function pictureOf (address) {
    if (!address) return null
    if (!pictures.has(address)) {
      pictures.set(address, null)
      const img = new Image()
      img.src = address
      img.decode().then(() => { pictures.set(address, img); onReady() }).catch(() => {})
    }
    return pictures.get(address)
  }
  let pixels = null // { w, h, data, of }
  const pixelsAt = (w, h) => {
    if (!image || pixels?.of === image && pixels.w === w && pixels.h === h) return pixels?.data || null
    const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
    c.drawImage(image, 0, 0, w, h)
    pixels = { w, h, of: image, data: c.getImageData(0, 0, w, h).data }
    return pixels.data
  }

  function maskFor (l, live) {
    const k = keep(l.id)
    k.mask ||= createMask()
    const small = Math.min(1, maskMax / Math.max(size.width, size.height))
    const { canvas: painted, version } = k.mask(l, Math.max(1, Math.round(size.width * small)), Math.max(1, Math.round(size.height * small)), { pixelsAt, live, shape: pictureOf(l.shape) })
    if (!k.maskT) k.maskT = texture()
    if (k.version !== version) { fill('mask', k.maskT, painted); k.version = version }
    return k.maskT
  }

  function contentFor (l, edits, w, h) {
    const k = keep(l.id)
    const letters = l.kind === 'text' && l.font ? face(l.font, l.weight) : true
    if (letters !== true) letters.then(onReady)
    const { id, order, name, visible, opacity, blend, strokes, area, shape, ...drawn } = l
    const sig = JSON.stringify([drawn, edits.crop, w, h, size, l.kind === 'picture' && Boolean(pictureOf(l.src)), letters === true])
    if (k.sig !== sig) {
      k.canvas ||= new OffscreenCanvas(1, 1)
      if (k.canvas.width !== w || k.canvas.height !== h) { k.canvas.width = w; k.canvas.height = h }
      drawContent(k.canvas.getContext('2d'), l, edits, w, h, size, pictureOf)
      k.contentT ||= texture()
      fill('content', k.contentT, k.canvas)
      k.sig = sig
    }
    return k.contentT
  }

  function layer (l, edits, from, to, { live, reveal }) {
    const { kind } = l
    const blurs = kind === 'adjust' && l.blur > 0
    const blurred = blurs && blur(from, l.blur, l.blurKind, l.blurTurn)
    if (kind === 'adjust' && l.detail) smaller(from.t)
    const masked = Boolean(l.area || l.shape || l.strokes.length || live)
    const mask = masked && maskFor(l, live)
    const content = (kind === 'text' || kind === 'picture') && contentFor(l, edits, to.w, to.h)
    const p = run(LAYER)
    if (blurred) show('blurred', blurred.t)
    if (mask) show('mask', mask)
    if (content) show('content', content)
    show('under', from.t)
    place(p, edits.crop)
    const a = (l.turn * Math.PI) / 180
    const one = kind === 'fill' ? rgb(l.color) : [0, 0, 0]
    p.set({
      kind: { int: { adjust: 0, fill: 1, cut: 3 }[kind] ?? 2 },
      blend: { int: BLENDS.findIndex(([k]) => k === l.blend) },
      opacity: reveal ? 1 : l.opacity / 100,
      reveal,
      masked,
      flipped: l.flipped && (masked || isPartial(l)),
      blurs,
      like: l.like ? [...rgb(l.like), l.likeReach / 100] : [0, 0, 0, -1],
      likeSoft: l.likeSoft / 100,
      between: [l.darkest / 100, l.lightest / 100],
      exposure: l.exposure,
      hue: l.hue / 360,
      ...Object.fromEntries(['contrast', 'highlights', 'shadows', 'warmth', 'tint', 'saturation', 'detail'].map((k) => [k, l[k] / 100])),
      colorA: [...one, 1],
      colorB: [...(l.color2 ? rgb(l.color2) : one), 1],
      style: { int: l.style === 'round' ? 2 : 1 },
      across: [Math.cos(a), Math.sin(a), to.w / to.h]
    })
    draw(to)
  }

  let before = [] // each step's, last time
  let held = [] // those of the picture put by
  function sigOf (l, painting, reveal) {
    const { strokes, src: address, shape, ...rest } = l
    const live = painting?.layer === l.id ? painting.points.length : 0
    return JSON.stringify([rest, strokes.length, strokes.at(-1)?.points.length, shape.length, shape.slice(-40), Boolean(pictureOf(shape)), address.length, Boolean(l.kind === 'picture' && pictureOf(address)), live, reveal === l.id])
  }

  function place (p, crop) {
    p.set({
      box: [crop.box.x, crop.box.y, crop.box.w, crop.box.h],
      turn: { int: crop.rotate / 90 },
      flip: crop.flip,
      straighten: (crop.straighten * Math.PI) / 180,
      srcSize: [size.width, size.height],
      lean: [(crop.leanX / 100) * LEAN * 0.5, (crop.leanY / 100) * LEAN * 0.5, (crop.bow / 100) * BOW]
    })
  }

  function develop ({ crop, adjust, curves, grade, effects }, to) {
    const p = run(DEVELOP)
    table('curve', curve, curveTables(curves))
    const mix = mixTable(grade)
    table('mixer', mixer, mix)
    p.tell('tones[0]', new Float32Array(TONES.flatMap(([t]) => toneTint(grade, t))))
    if (grade.lut && grade.lut.data !== lutNow) {
      lutNow = grade.lut.data
      show('lut', lut, gl.TEXTURE_3D)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB, grade.lut.size, grade.lut.size, grade.lut.size, 0, gl.RGB, gl.UNSIGNED_BYTE, lutBytes(grade.lut))
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    }
    place(p, crop)
    p.set({
      exposure: adjust.exposure,
      ...Object.fromEntries(['contrast', 'highlights', 'shadows', 'warmth', 'tint', 'saturation', 'vibrance', 'clarity', 'sharpen', 'fade'].map((k) => [k, adjust[k] / 100])),
      denoise: effects.denoise / 100,
      dehaze: effects.dehaze / 100,
      key: effects.keyColor ? [...rgb(effects.keyColor), Math.max(0.01, effects.keyReach / 100)] : [0, 0, 0, 0],
      keyEdge: [effects.keySoft / 100, effects.keySpill / 100],
      balance: grade.balance / 100,
      mixed: mix.some((x, i) => i % 4 < 3 && x !== 128),
      lutAmount: grade.lut ? grade.lutAmount / 100 : 0,
      lutSize: grade.lut?.size || 1
    })
    show('src', src)
    draw(to)
  }

  return {
    canvas,
    maxSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    // The picture (an ImageBitmap, image or canvas).
    // size: its own, for a video, whose element says something else.
    // light: the same picture as red, green, blue and alpha in half floats,
    // which can be brighter than white (develop.js), for a RAW photo.
    setImage (from, { width, height } = from, light = null) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      if (light && deep) { show('src', src); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, light) } else fill('src', src, from)
      gl.generateMipmap(gl.TEXTURE_2D)
      size = { width, height }
      image = from
      pictureNow++
      pixels = null
    },
    // Parts of it filled in again (heal.js), as { x, y, width, height, data }.
    // from: the whole of it with them.
    putParts (parts, from, light) {
      if (!parts.length) return
      show('src', src)
      for (const p of parts) gl.texSubImage2D(gl.TEXTURE_2D, 0, p.x, p.y, p.width, p.height, gl.RGBA, light && deep ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, light && deep ? p.light : new Uint8Array(p.data.buffer))
      gl.generateMipmap(gl.TEXTURE_2D)
      image = from
      pictureNow++
      pixels = null
    },
    // Draws with the edits (readEdits in model.js); scale makes the output
    // smaller (for the screen). painting: a stroke still being painted.
    // reveal: a layer to show the reach of, in red.
    // Returns the size drawn.
    draw (edits, { scale = 1, painting = null, reveal = null } = {}) {
      const out = outputSize(size.width, size.height, edits.crop)
      const [w, h] = [Math.max(1, Math.round(out.width * scale)), Math.max(1, Math.round(out.height * scale))]
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      const { adjust, effects } = edits
      const layers = edits.layers.filter((l) => changesAnything(l) || ((painting?.layer === l.id || reveal === l.id) && l.visible))
      // (A video goes back and forth between clips, so not at once.)
      if (kept.size > 48) for (const id of [...kept.keys()]) if (!edits.layers.some((l) => l.id === id)) { const k = kept.get(id); gl.deleteTexture(k.maskT || null); gl.deleteTexture(k.contentT || null); kept.delete(id) }
      const finishes = Boolean(effects.glow || adjust.vignette || adjust.grain)
      if (!layers.length && !finishes) { develop(edits, null); return { width: w, height: h } }
      // What each step depends on. Changing one layer starts again from the
      // picture as it was under it, which is kept from the time before.
      const { lut: look, ...grading } = edits.grade
      const steps = [JSON.stringify([pictureNow, w, h, edits.crop, adjust, edits.curves, grading, look && [look.name, look.data.length, lutNow === look.data], effects]), ...layers.map((l) => sigOf(l, painting, reveal))]
      const differs = steps.findIndex((x, i) => x !== before[i])
      const start = held.length < steps.length && held.every((x, i) => x === steps[i]) ? held.length : 0
      const turns = [target('one', w, h), target('two', w, h)]
      let from = start && target('held', w, h)
      for (let i = start; i < steps.length; i++) {
        if (i > start && i === differs) { keepCopy(from, target('held', w, h)); held = steps.slice(0, i) }
        const to = !finishes && i === steps.length - 1 ? null : turns[i % 2]
        const l = layers[i - 1]
        if (l) layer(l, edits, from, to || { fb: null, w, h }, { live: painting?.layer === l.id ? painting : null, reveal: reveal === l.id })
        else develop(edits, to)
        from = to
      }
      before = steps
      if (finishes) {
        const lit = effects.glow && blur(from, 30 + effects.glowSize * 0.7)
        const p = run(FINISH)
        if (lit) show('blurred', lit.t)
        show('under', from.t)
        place(p, edits.crop)
        p.set({ vignette: adjust.vignette / 100, grain: adjust.grain / 100, glow: effects.glow / 100 })
        draw(null)
      }
      return { width: w, height: h }
    },
    // Once everything the layers put on it has been read.
    async ready (edits) {
      await Promise.all(edits.layers.flatMap((l) => [l.shape, l.kind === 'picture' && l.src]).filter(Boolean).map(async (address) => {
        if (pictures.get(address)) return
        const img = new Image()
        img.src = address
        await img.decode().then(() => pictures.set(address, img), () => {})
      }))
      await Promise.all(edits.layers.filter((l) => l.kind === 'text').map((l) => face(l.font, l.weight)))
    },
    destroy () { gl.getExtension('WEBGL_lose_context')?.loseContext() }
  }
}
