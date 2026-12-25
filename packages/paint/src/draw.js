// Drawing a painting's marks onto canvases, for the window. Each layer has
// a canvas of its own, brought up to date by drawing only what's new; when
// something earlier went (an undo), it goes back to the last canvas kept
// from before that and draws on from there.

import { middle, readLayers, readPage, unpackPoints } from './model.js'
import { lettersIn, stackOf } from '@commonplace/type'
import { eachRun, heal, push } from './pixels.js'

const KEEP_EVERY = 25
export const fontOf = (m) => `${m.bold ? '700 ' : ''}${m.size}px ${stackOf(lettersIn(m.font || 'sans'))}`
export const LINE = 1.25 // of a text's size

const make = (w, h) => new OffscreenCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)))
const spare = {}
// A canvas to work on for a moment, empty.
function sheet (name, w, h) {
  const c = spare[name] && spare[name].width >= w && spare[name].height >= h ? spare[name] : (spare[name] = make(w, h))
  const g = c.getContext('2d', { willReadFrequently: name === 'read' })
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.globalAlpha = 1
  g.globalCompositeOperation = 'source-over'
  g.filter = 'none'
  g.clearRect(0, 0, c.width, c.height)
  return g
}

export function outline (g, area) {
  g.beginPath()
  for (let i = 0; i + 1 < area.length; i += 2) g.lineTo(area[i], area[i + 1])
  g.closePath()
}
export function boxOf (area, room = 0) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 1 < area.length; i += 2) { x0 = Math.min(x0, area[i]); x1 = Math.max(x1, area[i]); y0 = Math.min(y0, area[i + 1]); y1 = Math.max(y1, area[i + 1]) }
  return { x: Math.floor(x0 - room), y: Math.floor(y0 - room), w: Math.ceil(x1 - x0 + 2 * room) + 1, h: Math.ceil(y1 - y0 + 2 * room) + 1 }
}

// How wide a brush is where it's pressed this hard.
const width = (brush, size, press) => Math.max(0.6, size * (brush === 'brush' ? 0.25 + 1.5 * press * (1 - 0.25 * press) : brush === 'pencil' ? 0.8 + 0.4 * press : 1))

// Points along a stroke, close enough together to look like a line. (Not
// more than that many: one that crosses the page thousands of times is
// drawn with wider gaps.)
const DABS = 300000
function along (pts, size, gap, each) {
  let far = 0
  for (let i = 1; i < pts.length; i++) far += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  const step = Math.max(0.5, size * gap, far / DABS)
  const [first] = pts
  each(first[0], first[1], first[2])
  let left = 0
  for (let i = 1; i < pts.length; i++) {
    // (Curved through the middles of what was drawn, so corners are round.)
    const [a, b, c] = [pts[Math.max(0, i - 2)], pts[i - 1], pts[i]]
    const from = i > 1 ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] : b
    const to = i < pts.length - 1 ? [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2] : c
    const long = Math.hypot(b[0] - from[0], b[1] - from[1]) + Math.hypot(to[0] - b[0], to[1] - b[1])
    if (long + left < step) { left += long; if (i < pts.length - 1) continue }
    const n = Math.max(1, Math.ceil(long / step))
    for (let k = 1; k <= n; k++) {
      const t = k / n
      const at = (j) => (1 - t) * (1 - t) * from[j] + 2 * (1 - t) * t * b[j] + t * t * to[j]
      each(at(0), at(1), at(2))
    }
    left = 0
  }
}

function strokeInk (g, m, pts) {
  g.fillStyle = g.strokeStyle = m.brush === 'eraser' ? '#000' : m.color
  if (m.brush === 'air') {
    const r = m.size
    const [cr, cg, cb] = rgbOf(m.color)
    const dab = g.createRadialGradient(0, 0, 0, 0, 0, r)
    for (let i = 0; i <= 8; i++) dab.addColorStop(i / 8, `rgba(${cr},${cg},${cb},${0.16 * (0.5 + 0.5 * Math.cos(Math.PI * i / 8)) ** 1.5})`)
    g.fillStyle = dab
    const base = g.getTransform()
    along(pts, m.size, 0.12, (x, y, p) => { g.setTransform(base); g.translate(x, y); g.globalAlpha = 0.3 + p; g.fillRect(-r, -r, 2 * r, 2 * r) })
    g.setTransform(base)
    g.globalAlpha = 1
    return
  }
  if (m.brush === 'marker') {
    g.lineWidth = m.size
    g.lineCap = 'square'
    g.lineJoin = 'round'
    g.beginPath()
    g.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2)
    const last = pts.at(-1)
    g.lineTo(last[0] + (pts.length < 2 ? 0.01 : 0), last[1])
    g.stroke()
    return
  }
  g.beginPath()
  along(pts, m.size, 0.08, (x, y, p) => { const r = width(m.brush, m.size, p) / 2; g.moveTo(x + r, y); g.arc(x, y, r, 0, Math.PI * 2) })
  g.fill()
  if (m.brush === 'pencil' && m.size > 1.5) {
    // Graphite catches on paper: a grain, the same wherever it's drawn.
    g.globalCompositeOperation = 'destination-out'
    g.fillStyle = grain(g)
    g.fill()
    g.globalCompositeOperation = 'source-over'
  }
}

let grainPattern = null
function grain (g) {
  if (!grainPattern) {
    const c = make(128, 128)
    const k = c.getContext('2d')
    const d = k.createImageData(128, 128)
    let s = 1
    for (let i = 0; i < 128 * 128; i++) { s = (s * 48271) % 2147483647; d.data[i * 4 + 3] = (s % 1000) / 1000 > 0.55 ? 150 * ((s >> 10) % 100) / 100 : 0 }
    k.putImageData(d, 0, 0)
    grainPattern = c
  }
  return g.createPattern(grainPattern, 'repeat')
}

export const rgbOf = (hex) => { const n = parseInt(String(hex).slice(1), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255] }

function shapeInk (g, m) {
  const { x0, y0, x1, y1 } = m
  g.fillStyle = g.strokeStyle = m.color
  g.lineWidth = m.size
  g.lineJoin = m.shape === 'rect' ? 'miter' : 'round'
  g.lineCap = 'round'
  g.beginPath()
  if (m.shape === 'rect') g.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0))
  else if (m.shape === 'ellipse') g.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2)
  else {
    g.moveTo(x0, y0)
    g.lineTo(x1, y1)
    if (m.shape === 'arrow') {
      const a = Math.atan2(y1 - y0, x1 - x0)
      const r = Math.max(10, m.size * 3.5)
      for (const by of [-0.5, 0.5]) { g.moveTo(x1, y1); g.lineTo(x1 - r * Math.cos(a + by), y1 - r * Math.sin(a + by)) }
    }
  }
  if (m.filled && (m.shape === 'rect' || m.shape === 'ellipse')) g.fill(); else g.stroke()
}

// The ways a mirrored mark is drawn: as it is, and across each axis.
function mirrored (g, mirror, fn) {
  fn()
  if (!mirror) return
  const { x, y } = mirror
  for (const [mx, my] of [[x != null, false], [false, y != null], [x != null && y != null, true]]) {
    if (!mx && !my) continue
    if (my && !mx && y == null) continue
    if (mx && my && (x == null || y == null)) continue
    g.save()
    g.translate(mx ? 2 * x : 0, my ? 2 * y : 0)
    g.scale(mx ? -1 : 1, my ? -1 : 1)
    fn()
    g.restore()
  }
}

// One mark onto a layer's canvas (g, whose origin is the painting's).
// images: src -> a picture that's ready. at: where the canvas starts.
export function drawMark (g, m, { images, at }) {
  g.save()
  if (m.clip) { outline(g, m.clip); g.clip() }
  g.globalAlpha = m.alpha ?? 1
  if (m.t === 'stroke') {
    const pts = unpackPoints(m.points)
    if (pts.length) {
      // Drawn whole first, then laid down once, so it doesn't darken where
      // it crosses itself.
      const reach = boxOf(pts.flatMap(([x, y]) => [x, y]), m.size * 1.2 + 2)
      const b = m.mirror ? { x: at.x, y: at.y, w: at.w, h: at.h } : within(reach, at)
      if (b) {
        const s = sheet('ink', b.w, b.h)
        s.save()
        s.translate(-b.x, -b.y)
        mirrored(s, m.mirror, () => strokeInk(s, m, pts))
        s.restore()
        g.globalCompositeOperation = m.brush === 'eraser' ? 'destination-out' : m.brush === 'marker' ? 'multiply' : 'source-over'
        g.drawImage(s.canvas, 0, 0, b.w, b.h, b.x, b.y, b.w, b.h)
      }
    }
  } else if (m.t === 'fill') {
    g.fillStyle = m.color
    eachRun(m, (x, y, n) => g.fillRect(x, y, n, 1))
  } else if (m.t === 'shape') mirrored(g, m.mirror, () => shapeInk(g, m))
  else if (m.t === 'text') {
    g.font = fontOf(m)
    g.fillStyle = m.color
    g.textBaseline = 'alphabetic'
    String(m.text).split('\n').forEach((line, i) => g.fillText(line, m.x, m.y + m.size * (0.98 + i * LINE)))
  } else if (m.t === 'image') {
    const img = images.get(m.src)
    if (img) { g.imageSmoothingQuality = 'high'; g.drawImage(img, m.x, m.y, m.w, m.h) }
  } else if (m.t === 'clear') { g.globalCompositeOperation = 'destination-out'; outline(g, m.area); g.fill() } else if (m.t === 'move') {
    const b = within(boxOf(m.area, 1), at)
    if (b) {
      const s = sheet('ink', b.w, b.h)
      s.save()
      s.translate(-b.x, -b.y)
      outline(s, m.area)
      s.clip()
      s.drawImage(g.canvas, at.x, at.y)
      s.restore()
      if (!m.copy) { g.globalCompositeOperation = 'destination-out'; outline(g, m.area); g.fill(); g.globalCompositeOperation = 'source-over' }
      const [cx, cy] = middle(m.area)
      g.imageSmoothingQuality = 'high'
      g.translate(cx + m.dx, cy + m.dy)
      if (m.turn) g.rotate(m.turn * Math.PI / 180)
      if (m.grow > 0) g.scale(m.grow, m.grow)
      g.drawImage(s.canvas, 0, 0, b.w, b.h, b.x - cx, b.y - cy, b.w, b.h)
    }
  } else if (m.t === 'retouch') retouch(g, m, at)
  g.restore()
}

function within (b, at) {
  const [x, y] = [Math.max(b.x, at.x), Math.max(b.y, at.y)]
  const [w, h] = [Math.min(b.x + b.w, at.x + at.w) - x, Math.min(b.y + b.h, at.y + at.h) - y]
  return w > 0 && h > 0 ? { x, y, w, h } : null
}

// Copying from elsewhere on the layer (stamp), healing, softening, or
// pushing it along, where it was brushed.
function retouch (g, m, at) {
  const pts = unpackPoints(m.points)
  const b = pts.length && within(boxOf(pts.flatMap(([x, y]) => [x, y]), m.size), at)
  if (!b) return
  if (m.how === 'push') {
    const data = g.getImageData(b.x - at.x, b.y - at.y, b.w, b.h)
    data.data.set(push(data.data, b.w, b.h, pts.map(([x, y]) => [x - b.x, y - b.y]), m.size, m.strength ?? 0.8))
    // (Through a sheet of its own, so it stays inside a piece picked up.)
    const s = sheet('read', b.w, b.h)
    s.putImageData(data, 0, 0)
    g.globalCompositeOperation = 'copy'
    g.beginPath()
    g.rect(b.x, b.y, b.w, b.h)
    g.clip()
    g.drawImage(s.canvas, 0, 0, b.w, b.h, b.x, b.y, b.w, b.h)
    return
  }
  // Where: a soft brush, all at once.
  const where = sheet('ink', b.w, b.h)
  where.save()
  where.translate(-b.x, -b.y)
  where.filter = `blur(${Math.max(0.5, m.size * 0.09)}px)`
  where.lineWidth = m.size * 0.8
  where.lineCap = where.lineJoin = 'round'
  where.beginPath()
  where.moveTo(pts[0][0], pts[0][1])
  for (const [x, y] of pts.slice(1)) where.lineTo(x, y)
  where.lineTo(pts.at(-1)[0] + 0.01, pts.at(-1)[1])
  where.stroke()
  where.restore()
  const s = sheet('read', b.w, b.h)
  if (m.how === 'heal') {
    const spot = g.getImageData(b.x - at.x, b.y - at.y, b.w, b.h)
    s.drawImage(g.canvas, at.x - b.x + m.dx, at.y - b.y + m.dy)
    const from = s.getImageData(0, 0, b.w, b.h).data
    const alpha = where.getImageData(0, 0, b.w, b.h).data
    const mask = new Float32Array(b.w * b.h)
    // (Past the edge of the picture there's nothing to take.)
    for (let i = 0; i < mask.length; i++) mask[i] = from[i * 4 + 3] ? alpha[i * 4 + 3] / 255 : 0
    heal(spot.data, from, mask, b.w, b.h)
    s.putImageData(spot, 0, 0)
  } else if (m.how === 'blur') {
    s.filter = `blur(${Math.max(1, m.size * 0.07 * (m.strength ?? 0.5) * 2)}px)`
    s.drawImage(g.canvas, at.x - b.x, at.y - b.y)
    s.filter = 'none'
  } else s.drawImage(g.canvas, at.x - b.x + m.dx, at.y - b.y + m.dy)
  if (m.how !== 'heal') { s.globalCompositeOperation = 'destination-in'; s.drawImage(where.canvas, 0, 0) }
  g.drawImage(s.canvas, 0, 0, b.w, b.h, b.x, b.y, b.w, b.h)
}

// ---- a whole painting ------------------------------------------------------------------

export class Painting {
  // load(src): a promise of a picture; face(font, weight): whether a typeface
  // is ready, or a promise of when; changed(): something is ready to be seen.
  constructor (ydoc, { load, face = () => true, changed = () => {} }) {
    Object.assign(this, { ydoc, load, face, changed, faces: new Map(), images: new Map(), layers: new Map(), page: null })
  }

  // Brings every layer up to date.
  update () {
    const page = readPage(this.ydoc)
    if (!this.page || ['x', 'y', 'w', 'h'].some((k) => this.page[k] !== page[k])) this.layers.clear()
    this.page = page
    this.list = readLayers(this.ydoc)
    for (const id of [...this.layers.keys()]) if (!this.list.some((l) => l.id === id)) this.layers.delete(id)
    for (const l of this.list) this._bring(l)
  }

  _bring (l) {
    let c = this.layers.get(l.id)
    if (!c) { this.layers.set(l.id, c = { g: make(this.page.w, this.page.h).getContext('2d'), marks: [], kept: [] }); c.g.translate(-this.page.x, -this.page.y) }
    let same = 0
    while (same < c.marks.length && c.marks[same] === l.marks[same]) same++
    if (same < c.marks.length) {
      while (c.kept.length && c.kept.at(-1).n > same) c.kept.pop()
      const from = c.kept.at(-1)
      c.g.save()
      c.g.setTransform(1, 0, 0, 1, 0, 0)
      c.g.clearRect(0, 0, this.page.w, this.page.h)
      if (from) c.g.drawImage(from.canvas, 0, 0)
      c.g.restore()
      c.marks.length = from?.n || 0
    }
    const most = this.page.w * this.page.h > 12e6 ? 1 : 3
    for (let i = c.marks.length; i < l.marks.length; i++) {
      const m = l.marks[i]
      if (m?.t === 'image') this._picture(m.src)
      if (m?.t === 'text') this._letters(m)
      if (i && i % KEEP_EVERY === 0) {
        const canvas = make(this.page.w, this.page.h)
        canvas.getContext('2d').drawImage(c.g.canvas, 0, 0)
        c.kept.push({ n: i, canvas })
        if (c.kept.length > most) c.kept.shift()
      }
      try { drawMark(c.g, m, { images: this.images, at: this.page }) } catch (err) { console.warn('a mark that can’t be drawn', err) }
      c.marks.push(m)
    }
  }

  // A picture that isn't here yet: once it is, what it's on is drawn again.
  _picture (src) {
    if (this.images.has(src)) return
    this.images.set(src, null)
    this.load(src).then((img) => {
      this.images.set(src, img)
      for (const [id, c] of this.layers) if (c.marks.some((m) => m?.src === src)) this.layers.delete(id)
      this.changed()
    }).catch(() => {})
  }

  // The same for a typeface.
  _letters (m) {
    const [font, weight] = [lettersIn(m.font || 'sans'), m.bold ? 700 : 400]
    const key = `${font} ${weight}`
    if (this.faces.has(key)) return
    const ready = this.face(font, weight)
    this.faces.set(key, ready === true)
    if (ready === true) return
    ready.then(() => {
      this.faces.set(key, true)
      for (const [id, c] of this.layers) if (c.marks.some((x) => x?.t === 'text')) this.layers.delete(id)
      this.changed()
    })
  }

  get waiting () { return [...this.images.values()].some((x) => x === null) || [...this.faces.values()].includes(false) }
  canvasOf (id) { return this.layers.get(id)?.g.canvas || null }

  // All of it, onto a canvas (its own size). extra(g, id): something more
  // on one layer, a stroke being made.
  compose (g, { paper = true, extra = null, extraOn = null } = {}) {
    g.save()
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.clearRect(0, 0, this.page.w, this.page.h)
    if (paper && this.page.paper) { g.fillStyle = this.page.paper; g.fillRect(0, 0, this.page.w, this.page.h) }
    for (const l of this.list) {
      if (!l.visible) continue
      const c = this.layers.get(l.id)
      if (!c) continue
      let from = c.g.canvas
      if (extra && extraOn === l.id) {
        this.trial ||= make(1, 1)
        if (this.trial.width !== this.page.w || this.trial.height !== this.page.h) { this.trial.width = this.page.w; this.trial.height = this.page.h }
        const t = this.trial.getContext('2d')
        t.setTransform(1, 0, 0, 1, 0, 0)
        t.clearRect(0, 0, this.page.w, this.page.h)
        t.drawImage(from, 0, 0)
        t.translate(-this.page.x, -this.page.y)
        drawMark(t, extra, { images: this.images, at: this.page })
        from = this.trial
      }
      g.globalAlpha = l.opacity
      g.globalCompositeOperation = l.blend === 'normal' ? 'source-over' : l.blend
      g.drawImage(from, 0, 0)
    }
    g.restore()
  }
}
