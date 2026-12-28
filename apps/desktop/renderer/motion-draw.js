// A frame of a design that moves, drawn onto a canvas at any moment: for
// saving it as a video or a GIF, and for showing it in commonVideo. Each
// thing that moves is made into a picture once, as large as it ever gets,
// and only put somewhere else as time goes by; what stands still between two
// of them is one picture. Lines being drawn, words being written and colors
// on their way are made again as they change.

import { $t } from '@commonplace/words'
import { blendOf, drawnBox, piecesSvg } from '@commonplace/design/render'
import { CONTAINERS, FACE, childrenOf, facesIn, paintOrder } from '@commonplace/design/model'
import { LOOKS, lastsOf, movingAt, reachOf, stirring, widest } from '@commonplace/design/motion'
import { stackOf } from '@commonplace/type'
import { carried, facesReady } from './typefaces.js'

const MOST = 4096 // pixels across one picture
const KEPT = 40 // pictures of one thing as it changes
const SMEARS = 12 // pictures in one that's smeared
const SHUTTER = 1000 / 60 // ms

export function measureWith () {
  const g = document.createElement('canvas').getContext('2d')
  return (text, size, font, weight) => { g.font = `${weight || ''} ${size}px ${stackOf(font || FACE)}`; return g.measureText(text).width }
}

async function picture (svg) {
  const img = new Image()
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try { img.src = url; await img.decode(); return await createImageBitmap(img) } finally { URL.revokeObjectURL(url) }
}

// shapes: as they're drawn standing still (readyShapes); motion: readMotion.
// scale: pixels to a canvas unit; clear: without the frame's own color.
export async function movingFrame ({ shapes, motion, frame, scale = 1, clear = false }) {
  const f = shapes.find((s) => s.id === frame)
  if (!f) throw new Error($t('That frame no longer exists.'))
  const inside = childrenOf(shapes, f.id)
  // (And what's in the components that have copies on it, and in theirs.)
  const drawn = new Set([f, ...inside])
  for (const s of drawn) if (s.type === 'instance') for (const c of childrenOf(shapes, s.ref)) drawn.add(c)
  const names = facesIn([...drawn])
  await facesReady(names, ['', 'italic ', '600 ', '700 '])
  const css = await carried(names)
  const measure = measureWith()
  const mine = new Set(inside.map((s) => s.id))
  const on = [...(clear ? [] : [f]), ...paintOrder(shapes).filter((s) => mine.has(s.id) && !s.mask && !s.mattes)]
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const stirs = stirring(shapes, motion)
  // How much larger than in the design it ever gets, with what it's in or
  // follows.
  const largest = (s, seen = new Set()) => {
    if (!s || seen.has(s.id)) return 1
    seen.add(s.id)
    const m = motion.get(s.id)
    const most = (w) => Math.max(1, ...(m?.[w] || []).map((x) => Math.abs(x.value)))
    return Math.min(8, most('scale') * Math.max(most('wide'), most('tall')) * Math.max(largest(byId.get(s.parent), seen), largest(byId.get(s.follows), seen)))
  }
  const layerOf = (s) => {
    const moves = motion.get(s.id)
    const plays = stirs.plays(s)
    const boxOf = (x) => drawnBox(widest(x, motion.get(x.id)), measure)
    const changes = plays || Object.keys(moves || {}).some((w) => w in LOOKS || ['draw', 'from', 'words', 'letters'].includes(w))
    return { id: s.id, shape: s, blend: blendOf(s), box: plays ? reachOf(s, shapes, motion, boxOf) : boxOf(s), changes, k: largest(s), made: new Map() }
  }
  const layers = []
  for (const s of on) {
    if (!stirs(s.id)) { const last = layers.at(-1); if (last?.still) last.shapes.push(s); else layers.push({ still: true, shapes: [s] }); continue }
    const l = layerOf(s)
    // Seen through another: that one's a picture of its own, and for one
    // that goes by how light it is, its lightness as how much it shows.
    const by = s.matte && s.matte !== s.id && byId.get(s.matte)
    if (by) l.through = { how: s.matteHow || 'shape', parts: [by, ...(CONTAINERS.has(by.type) ? childrenOf(shapes, by.id) : [])].map((x) => layerOf(x)) }
    layers.push(l)
  }
  const every = layers.flatMap((l) => [l, ...(l.through?.parts.map((p) => Object.assign(p, { light: ['light', 'dark'].includes(l.through.how) })) || [])])
  const all = { x: f.x, y: f.y, w: f.w, h: f.h }
  const make = (list, box, k, light = false) => {
    const fits = Math.min(k, MOST / Math.max(box.w, box.h))
    return picture(piecesSvg(shapes, list, box, { measure, css, light, width: Math.max(1, Math.ceil(box.w * fits)), height: Math.max(1, Math.ceil(box.h * fits)) }))
  }
  const bare = (s) => ({ ...s, moved: null, matte: null, mattes: false })
  for (const l of every) l.image = l.still ? await make(l.shapes, all, scale) : l.changes ? null : await make([bare(l.shape)], l.box, scale * l.k, l.light)

  // How a thing that changes looks now, when that's been drawn already.
  function now (l, s) {
    const key = s.look || ''
    let m = l.made.get(key)
    if (!m) {
      m = { image: null, coming: make([bare(s)], l.box, scale * l.k, l.light) }
      m.coming = m.coming.then((image) => { if (l.gone) image.close(); else { m.image = image; l.last = m } })
      l.made.set(key, m)
      if (l.made.size > KEPT) { const [old, x] = l.made.entries().next().value; if (x.image && x !== l.last) { x.image.close(); l.made.delete(old) } }
    }
    return m
  }
  const [width, height] = [Math.max(2, Math.round(f.w * scale)), Math.max(2, Math.round(f.h * scale))]
  // Paper to put one thing together on before it goes on the rest.
  const papers = []
  const paper = (n) => {
    papers[n] ||= new OffscreenCanvas(width, height).getContext('2d')
    const g = papers[n]
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalCompositeOperation = 'source-over'
    g.globalAlpha = 1
    g.clearRect(0, 0, width, height)
    return g
  }
  function put (ctx, shown, images) {
    const one = (g, l, base) => {
      const s = shown.get(l.id)
      const image = l.changes ? images.get(l) : l.image
      if (!image || s.moved?.show <= 0) return
      g.setTransform(base)
      g.scale(scale, scale)
      g.translate(-f.x, -f.y)
      if (s.moved) { g.transform(...s.moved.m); g.globalAlpha = Math.min(1, s.moved.show) }
      g.drawImage(image, l.box.x, l.box.y, l.box.w, l.box.h)
      g.globalAlpha = 1
    }
    ctx.save()
    const base = ctx.getTransform()
    const flat = new DOMMatrix()
    ctx.beginPath()
    ctx.roundRect(0, 0, f.w * scale, f.h * scale, (f.radius || 0) * scale)
    ctx.clip()
    for (const l of layers) {
      ctx.setTransform(base)
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = l.blend || 'source-over'
      if (l.still) { ctx.drawImage(l.image, 0, 0, f.w * scale, f.h * scale); continue }
      if (!l.through) { one(ctx, l, base); continue }
      const [g, by] = [paper(0), paper(1)]
      one(g, l, flat)
      for (const p of l.through.parts) one(by, p, flat)
      g.setTransform(flat)
      g.globalCompositeOperation = ['outside', 'dark'].includes(l.through.how) ? 'destination-out' : 'destination-in'
      g.drawImage(by.canvas, 0, 0)
      ctx.drawImage(g.canvas, 0, 0)
    }
    ctx.restore()
  }
  const at = (t) => new Map(movingAt(shapes, motion, f.id, t).map((s) => [s.id, s]))
  const changing = (shown) => every.filter((l) => l.changes).map((l) => [l, now(l, shown.get(l.id))])
  return {
    width,
    height,
    lasts: lastsOf(f),
    // Exactly as it is at t (milliseconds), when everything for it is made.
    // With smear, as film has it: all of the way it goes while the shutter's
    // open, half the time from one picture to the next.
    async draw (ctx, t) {
      const shown = at(t)
      const list = changing(shown)
      await Promise.all(list.map(([, m]) => m.coming))
      const images = new Map(list.map(([l, m]) => [l, m.image]))
      if (!f.smear) { put(ctx, shown, images); return }
      const sum = paper(2)
      for (let i = 0; i < SMEARS; i++) {
        // (Each in turn over the ones before, so that all count the same.)
        const g = paper(3)
        put(g, at(Math.max(0, t + ((i + 0.5) / SMEARS - 0.5) * SHUTTER)), images)
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.globalCompositeOperation = 'source-over'
        blendIn(sum, g.canvas, 1 / (i + 1))
      }
      ctx.drawImage(sum.canvas, 0, 0, f.w * scale, f.h * scale)
    },
    // At once, with the nearest there is. Says whether it was all there.
    drawNow (ctx, t, ready = () => {}) {
      const shown = at(t)
      const list = changing(shown)
      const missing = list.filter(([, m]) => !m.image)
      if (missing.length) Promise.all(missing.map(([, m]) => m.coming)).then(ready, () => {})
      put(ctx, shown, new Map(list.map(([l, m]) => [l, m.image || l.last?.image || null])))
      return !missing.length
    },
    close () { for (const l of every) { l.gone = true; l.image?.close(); for (const m of l.made?.values() || []) m.image?.close() } }
  }
}

// sum becomes (1 - part) of itself and part of image, see-through and all:
// what's there is faded, and the new added to it.
function blendIn (sum, image, part) {
  sum.globalCompositeOperation = 'destination-in'
  sum.fillStyle = `rgba(0,0,0,${1 - part})`
  sum.fillRect(0, 0, sum.canvas.width, sum.canvas.height)
  sum.globalCompositeOperation = 'lighter'
  sum.globalAlpha = part
  sum.drawImage(image, 0, 0)
  sum.globalAlpha = 1
}
