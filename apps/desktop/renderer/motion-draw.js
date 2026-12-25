// A frame of a design that moves, drawn onto a canvas at any moment: for
// saving it as a video or a GIF, and for showing it in commonVideo. Each
// thing that moves is made into a picture once, as large as it ever gets,
// and only put somewhere else as time goes by; what stands still between two
// of them is one picture. Lines being drawn, words being written and colors
// on their way are made again as they change.

import { $t } from '@commonplace/words'
import { blendOf, drawnBox, piecesSvg } from '@commonplace/design/render'
import { FACE, childrenOf, facesIn, paintOrder } from '@commonplace/design/model'
import { lastsOf, movingAt } from '@commonplace/design/motion'
import { stackOf } from '@commonplace/type'
import { carried, facesReady } from './typefaces.js'

const MOST = 4096 // pixels across one picture
const KEPT = 40 // pictures of one thing as it changes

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
  const names = facesIn([f, ...childrenOf(shapes, f.id)])
  await facesReady(names, ['', 'italic ', '600 ', '700 '])
  const css = await carried(names)
  const measure = measureWith()
  const mine = new Set(childrenOf(shapes, f.id).map((s) => s.id))
  const on = [...(clear ? [] : [f]), ...paintOrder(shapes).filter((s) => mine.has(s.id) && !s.mask)]
  // What moves: itself, or something it's in does.
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const moves = (s) => { for (let p = s, n = 0; p && p.id !== f.id && n < 40; p = byId.get(p.parent), n++) if (motion.has(p.id)) return true; return false }
  const largest = (s) => { let k = 1; for (let p = s, n = 0; p && p.id !== f.id && n < 40; p = byId.get(p.parent), n++) k *= Math.max(1, ...(motion.get(p.id)?.scale || []).map((x) => x.value)); return k }
  const layers = []
  for (const s of on) {
    if (!moves(s)) { const last = layers.at(-1); if (last?.still) last.shapes.push(s); else layers.push({ still: true, shapes: [s] }); continue }
    const own = motion.get(s.id) || {}
    layers.push({ id: s.id, shape: s, blend: blendOf(s), box: drawnBox(s, measure), changes: Boolean(own.draw || (own.words && s.text) || own.color), k: largest(s), made: new Map() })
  }
  const all = { x: f.x, y: f.y, w: f.w, h: f.h }
  const make = (list, box, k) => {
    const fits = Math.min(k, MOST / Math.max(box.w, box.h))
    return picture(piecesSvg(shapes, list, box, { measure, css, width: Math.max(1, Math.ceil(box.w * fits)), height: Math.max(1, Math.ceil(box.h * fits)) }))
  }
  for (const l of layers) l.image = l.still ? await make(l.shapes, all, scale) : l.changes ? null : await make([l.shape], l.box, scale * l.k)

  // How a thing that changes looks now, when that's been drawn already.
  const lookOf = (s) => `${Number.isFinite(s.drawn) ? s.drawn.toFixed(3) : ''}|${s.written ?? ''}|${s.color ?? ''}`
  function now (l, s) {
    const key = lookOf(s)
    let m = l.made.get(key)
    if (!m) {
      m = { image: null, coming: make([{ ...s, moved: null }], l.box, scale * l.k) }
      m.coming = m.coming.then((image) => { if (l.gone) image.close(); else { m.image = image; l.last = m } })
      l.made.set(key, m)
      if (l.made.size > KEPT) { const [old, x] = l.made.entries().next().value; if (x.image && x !== l.last) { x.image.close(); l.made.delete(old) } }
    }
    return m
  }
  function put (ctx, t, images) {
    const shown = new Map(movingAt(shapes, motion, f.id, t).map((s) => [s.id, s]))
    ctx.save()
    const base = ctx.getTransform()
    ctx.beginPath()
    ctx.roundRect(0, 0, f.w * scale, f.h * scale, (f.radius || 0) * scale)
    ctx.clip()
    for (const l of layers) {
      ctx.setTransform(base)
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      if (l.still) { ctx.drawImage(l.image, 0, 0, f.w * scale, f.h * scale); continue }
      const s = shown.get(l.id)
      const image = l.changes ? images.get(l) : l.image
      if (!image || s.moved?.show <= 0) continue
      ctx.scale(scale, scale)
      ctx.translate(-f.x, -f.y)
      if (s.moved) { ctx.transform(...s.moved.m); ctx.globalAlpha = Math.min(1, s.moved.show) }
      if (l.blend) ctx.globalCompositeOperation = l.blend
      ctx.drawImage(image, l.box.x, l.box.y, l.box.w, l.box.h)
    }
    ctx.restore()
  }
  const changing = (t) => { const at = new Map(movingAt(shapes, motion, f.id, t).map((s) => [s.id, s])); return layers.filter((l) => l.changes).map((l) => [l, now(l, at.get(l.id))]) }
  return {
    width: Math.max(2, Math.round(f.w * scale)),
    height: Math.max(2, Math.round(f.h * scale)),
    lasts: lastsOf(f),
    // Exactly as it is at t (milliseconds), when everything for it is made.
    async draw (ctx, t) {
      const list = changing(t)
      await Promise.all(list.map(([, m]) => m.coming))
      put(ctx, t, new Map(list.map(([l, m]) => [l, m.image])))
    },
    // At once, with the nearest there is. Says whether it was all there.
    drawNow (ctx, t, ready = () => {}) {
      const list = changing(t)
      const missing = list.filter(([, m]) => !m.image)
      if (missing.length) Promise.all(missing.map(([, m]) => m.coming)).then(ready, () => {})
      put(ctx, t, new Map(list.map(([l, m]) => [l, m.image || l.last?.image || null])))
      return !missing.length
    },
    close () { for (const l of layers) { l.gone = true; l.image?.close(); for (const m of l.made?.values() || []) m.image?.close() } }
  }
}
