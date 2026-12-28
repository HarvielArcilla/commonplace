// Where a layer shows, painted onto a canvas: its area and shape, then its
// strokes and loops. Repainted only for what's new: adding to a mask of a hundred strokes
// costs one stroke.

const DABS = 0.25 // of the brush, between one dab and the next

function paintArea (c, area, w, h) {
  c.save()
  let g
  if (area.kind === 'line') g = c.createLinearGradient(area.x1 * w, area.y1 * h, area.x2 * w, area.y2 * h)
  else {
    c.translate(area.x * w, area.y * h)
    c.scale(area.rx * w, area.ry * h)
    g = c.createRadialGradient(0, 0, Math.min(0.99, 1 - area.soft), 0, 0, 1)
  }
  // (In steps, so it eases in and out: a straight ramp shows its ends.)
  for (let i = 0; i <= 8; i++) { const t = i / 8; g.addColorStop(t, `rgba(0,0,0,${1 - t * t * (3 - 2 * t)})`) }
  c.fillStyle = g
  if (area.kind === 'line') c.fillRect(0, 0, w, h)
  else c.fillRect(-1000, -1000, 2000, 2000)
  c.restore()
}

// Dabs along the points, from the i-th on: a stroke still being painted goes
// on where it was.
function dabs (c, s, w, h, i = 0) {
  const r = Math.max(1, s.size * w)
  // One dab, drawn once and stamped (a gradient made for each is most of the cost).
  const d = Math.ceil(r) * 2 + 2
  const stamp = new OffscreenCanvas(d, d)
  const sc = stamp.getContext('2d')
  const g = sc.createRadialGradient(d / 2, d / 2, 0, d / 2, d / 2, r)
  g.addColorStop(0, '#000')
  g.addColorStop(Math.min(0.99, Math.max(0, 1 - s.soft)), '#000')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  sc.fillStyle = g
  sc.fillRect(0, 0, d, d)
  const p = s.points
  const dab = (x, y) => c.drawImage(stamp, x - d / 2, y - d / 2)
  const step = Math.max(1, r * DABS)
  let k = Math.max(0, i - 2)
  let [px, py] = [p[k] * w, p[k + 1] * h]
  if (!i) dab(px, py)
  for (k += 2; k + 1 < p.length; k += 2) {
    const [x, y] = [p[k] * w, p[k + 1] * h]
    const far = Math.hypot(x - px, y - py)
    for (let t = step; t <= far; t += step) dab(px + ((x - px) * t) / far, py + ((y - py) * t) / far)
    if (far) dab(x, y)
    px = x
    py = y
  }
}

function loop (c, s, w, h) {
  c.beginPath()
  for (let i = 0; i + 1 < s.points.length; i += 2) c.lineTo(s.points[i] * w, s.points[i + 1] * h)
  c.closePath()
  const feather = s.soft * s.size * w
  if (feather > 0.5) c.filter = `blur(${feather.toFixed(1)}px)`
  c.fillStyle = '#000'
  c.fill()
  c.filter = 'none'
}

// Takes out of a stroke what isn't near the color it kept to.
function keepTo (canvas, [r, g, b], pixels) {
  const { width: w, height: h } = canvas
  const c = canvas.getContext('2d', { willReadFrequently: true })
  const d = c.getImageData(0, 0, w, h)
  for (let i = 0; i < d.data.length; i += 4) {
    if (!d.data[i + 3]) continue
    const far = Math.hypot(pixels[i] - r, pixels[i + 1] - g, pixels[i + 2] - b)
    d.data[i + 3] *= far < 34 ? 1 : far > 74 ? 0 : (74 - far) / 40
  }
  c.putImageData(d, 0, 0)
}

function paintStroke (c, s, w, h, pixelsAt) {
  c.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over'
  const pixels = s.keep && pixelsAt?.(w, h)
  if (pixels) {
    const own = new OffscreenCanvas(w, h)
    const oc = own.getContext('2d', { willReadFrequently: true })
    s.lasso ? loop(oc, s, w, h) : dabs(oc, s, w, h)
    keepTo(own, s.keep, pixels)
    c.drawImage(own, 0, 0)
  } else s.lasso ? loop(c, s, w, h) : dabs(c, s, w, h)
  c.globalCompositeOperation = 'source-over'
}

// A layer's mask, w by h, the picture's proportions. pixelsAt(w, h): the
// picture's own, at that size, for strokes that keep to a color. live: one
// being painted now, its points still growing. shape: the layer's own,
// decoded (null: none, or not yet). mask():
// { canvas, version }, version changing when what's on it has.
export function createMask () {
  const canvas = new OffscreenCanvas(1, 1)
  const c = canvas.getContext('2d')
  let done = null // { area, shape, strokes: how each was, w, h }
  let version = 0
  return function mask ({ area, strokes }, w, h, { pixelsAt = null, live = null, shape = null } = {}) {
    const at = JSON.stringify(area)
    const same = done && (!done.live || done.live === live) && done.w === w && done.h === h && done.area === at && done.shape === shape && done.strokes.length <= strokes.length && done.strokes.every((s, i) => s === strokes[i])
    if (same && done.strokes.length === strokes.length && (!live || done.upTo === live.points.length)) return { canvas, version }
    if (!same) {
      canvas.width = w
      canvas.height = h
      done = { w, h, area: at, shape, strokes: [], live: null, upTo: 0 }
      // (Painted only to take away from all of it: all of it, first.)
      if (area) paintArea(c, area, w, h)
      if (shape) c.drawImage(shape, 0, 0, w, h)
      if (!area && !shape && strokes[0]?.erase) c.fillRect(0, 0, w, h)
    }
    for (const s of strokes.slice(done.strokes.length)) paintStroke(c, s, w, h, pixelsAt)
    done.strokes = strokes.slice()
    if (live) {
      c.globalCompositeOperation = live.erase ? 'destination-out' : 'source-over'
      dabs(c, live, w, h, done.live ? done.upTo : 0)
      c.globalCompositeOperation = 'source-over'
      done.live = live
      done.upTo = live.points.length
    }
    version++
    return { canvas, version }
  }
}
