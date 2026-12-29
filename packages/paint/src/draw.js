// Drawing a painting's marks onto canvases, for the window (a stroke is
// ink.js). Each layer has a canvas of its own, brought up to date by drawing
// only what's new; when something earlier went (an undo), it goes back to
// the last canvas kept from before that and draws on from there.

import { middle, readLayers, readPage, unpackPoints } from './model.js'
import { lettersIn, stackOf } from '@commonplace/type'
import { eachRun, heal, push } from './pixels.js'
import { readBrush } from './brushes.js'
import { layDown, make, reachOf, takeGrain, waysOf } from './ink.js'

const KEEP_EVERY = 25
export const fontOf = (m) => `${m.bold ? '700 ' : ''}${m.size}px ${stackOf(lettersIn(m.font || 'sans'))}`
export const LINE = 1.25 // of a text's size

const spare = {}
// A canvas to work on for a moment, empty.
export function sheet (name, w, h) {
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

// A stroke, laid down whole on a sheet, then once on the canvas, so it
// doesn't darken where it crosses itself. live: what's been laid down of it
// so far, when it's still being made ({} to start with).
function stroke (g, m, b, at, live) {
  const box = live || m.mirror ? { x: at.x, y: at.y, w: at.w, h: at.h } : within(boxOf(unpackPoints(m.points).flatMap(([x, y]) => [x, y]), reachOf(b, m.size)), at)
  if (!box) return
  const put = (ink, more) => {
    ink.save()
    ink.translate(-box.x, -box.y)
    more(ink)
    ink.restore()
  }
  if (live && !live.g) { live.g = make(box.w, box.h).getContext('2d'); live.state = {} }
  if (live) put(live.g, (ink) => layDown(ink, m, b, waysOf(m.mirror), live.state, false))
  let from = live?.g.canvas
  if (!live || (b.grain !== 'none' && b.depth)) {
    const s = sheet('ink', box.w, box.h)
    if (live) s.drawImage(from, 0, 0)
    put(s, (ink) => { if (!live) layDown(ink, m, b, waysOf(m.mirror)); takeGrain(ink, b, box) })
    from = s.canvas
  }
  g.globalCompositeOperation = m.erase ? 'destination-out' : m.within ? 'source-atop' : b.lay === 'multiply' ? 'multiply' : 'source-over'
  g.drawImage(from, 0, 0, box.w, box.h, box.x, box.y, box.w, box.h)
}

// One mark onto a layer's canvas (g, whose origin is the painting's).
// images: src -> a picture that's ready. at: where the canvas starts.
// brush: a stroke's brush. live: see stroke.
export function drawMark (g, m, { images, at, brush = null, live = null }) {
  g.save()
  if (m.clip) { outline(g, m.clip); g.clip() }
  g.globalAlpha = m.alpha ?? 1
  if (m.within) g.globalCompositeOperation = 'source-atop'
  if (m.t === 'stroke') {
    if (m.points?.length) stroke(g, m, brush, at, live)
  } else if (m.t === 'fill') {
    g.fillStyle = m.color
    eachRun(m, (x, y, n) => g.fillRect(x, y, n, 1))
  } else if (m.t === 'shape') for (const way of waysOf(m.mirror)) { g.save(); g.transform(...way); shapeInk(g, m); g.restore() }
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

const hides = (id) => `${id} mask`

export class Painting {
  // load(src): a promise of a picture; face(font, weight): whether a typeface
  // is ready, or a promise of when; changed(): something is ready to be seen.
  constructor (ydoc, { load, face = () => true, changed = () => {} }) {
    Object.assign(this, { ydoc, load, face, changed, faces: new Map(), images: new Map(), layers: new Map(), brushes: new Map(), page: null })
  }

  // Brings every layer up to date. upTo(id, where): how many of a layer's
  // marks to draw, for one that shows how it was made.
  update (upTo = null) {
    const page = readPage(this.ydoc)
    if (!this.page || ['x', 'y', 'w', 'h'].some((k) => this.page[k] !== page[k])) this.layers.clear()
    this.page = page
    this.list = readLayers(this.ydoc)
    const some = (l, where) => (upTo ? l[where].slice(0, upTo(l.id, where)) : l[where])
    const now = new Set(this.list.flatMap((l) => [l.id, ...(l.masked ? [hides(l.id)] : [])]))
    for (const key of [...this.layers.keys()]) if (!now.has(key)) this.layers.delete(key)
    for (const l of this.list) {
      this._bring(l.id, some(l, 'marks'))
      if (l.masked) this._bring(hides(l.id), some(l, 'mask'))
    }
  }

  _brush (m) {
    if (!this.brushes.has(m.brush)) this.brushes.set(m.brush, readBrush(this.ydoc, m.brush))
    return this.brushes.get(m.brush)
  }

  _how (m) { return { images: this.images, at: this.page, brush: m.t === 'stroke' ? m.own || this._brush(m) : null } }

  _bring (key, marks) {
    let c = this.layers.get(key)
    if (!c) { this.layers.set(key, c = { g: make(this.page.w, this.page.h).getContext('2d'), marks: [], kept: [] }); c.g.translate(-this.page.x, -this.page.y) }
    let same = 0
    while (same < c.marks.length && c.marks[same] === marks[same]) same++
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
    for (let i = c.marks.length; i < marks.length; i++) {
      const m = marks[i]
      if (m?.t === 'image') this._picture(m.src)
      if (m?.t === 'text') this._letters(m)
      if (i && i % KEEP_EVERY === 0) {
        const canvas = make(this.page.w, this.page.h)
        canvas.getContext('2d').drawImage(c.g.canvas, 0, 0)
        c.kept.push({ n: i, canvas })
        if (c.kept.length > most) c.kept.shift()
      }
      try { drawMark(c.g, m, this._how(m)) } catch (err) { console.warn('a mark that can’t be drawn', err) }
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
  canvasOf (id, where = 'marks') { return this.layers.get(where === 'mask' ? hides(id) : id)?.g.canvas || null }

  // A canvas of a layer with a mark that's still being made on it.
  _trying (from, extra, live) {
    const t = sheet('trial', this.page.w, this.page.h)
    t.drawImage(from, 0, 0)
    t.translate(-this.page.x, -this.page.y)
    drawMark(t, extra, { ...this._how(extra), live })
    return t.canvas
  }

  // A layer as it's seen: without what its mask hides, and only where the
  // one it's clipped to is. base: a canvas, or null.
  _seen (l, name, base, { extra, extraOn, extraIn = 'marks', live }) {
    const trying = extra && extraOn === l.id
    let from = this.canvasOf(l.id)
    if (trying && extraIn === 'marks') from = this._trying(from, extra, live)
    if (!l.masked && !base) return from
    const s = sheet(name, this.page.w, this.page.h)
    s.drawImage(from, 0, 0)
    if (l.masked) {
      s.globalCompositeOperation = 'destination-out'
      const mask = this.canvasOf(l.id, 'mask')
      s.drawImage(trying && extraIn === 'mask' ? this._trying(mask, extra, live) : mask, 0, 0)
    }
    if (base) { s.globalCompositeOperation = 'destination-in'; s.drawImage(base, 0, 0) }
    return s.canvas
  }

  // All of it, onto a canvas (its own size). extra: a mark still being made,
  // on layer extraOn (extraIn: 'marks' or its 'mask'), with what's been laid
  // down of it so far in live. only: the ids of the layers to show, or a
  // Map of them with how strongly.
  compose (g, { paper = true, only = null, ...trial } = {}) {
    g.save()
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.clearRect(0, 0, this.page.w, this.page.h)
    if (paper && this.page.paper) { g.fillStyle = this.page.paper; g.fillRect(0, 0, this.page.w, this.page.h) }
    let under = null // the last layer that isn't clipped to another
    this.list.forEach((l, i) => {
      const how = only ? (only.get ? only.get(l.id) || 0 : Number(only.has(l.id))) : 1
      const clipped = l.clips && under
      if (!this.layers.has(l.id) || !l.visible || !how) { if (!clipped) under = { gone: true }; return }
      if (clipped && under.gone) return
      const from = this._seen(l, clipped ? 'over' : 'base', clipped ? under.canvas : null, trial)
      if (!clipped) {
        under = { opacity: l.opacity }
        // (Kept for the ones clipped to it: the canvas it's on is used again.)
        if (this.list[i + 1]?.clips) { const s = sheet('under', this.page.w, this.page.h); s.drawImage(from, 0, 0); under.canvas = s.canvas }
      }
      g.globalAlpha = l.opacity * how * (clipped ? under.opacity : 1)
      g.globalCompositeOperation = l.blend === 'normal' ? 'source-over' : l.blend
      g.drawImage(from, 0, 0)
    })
    g.restore()
  }
}
