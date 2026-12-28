// Taking spots out of a photo: a circle is filled from another place in the
// picture. What's copied is only the texture there; its light and color are
// bent to meet the edge of the circle all the way round (the difference at
// the edge, spread smoothly over the inside by Poisson's formula for a
// disc). `exact` copies the place as it is. No DOM code.
//
// read(x, y, w, h) gives that part of the picture, as RGBA bytes.

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }

// A part of the picture, read once: at(x, y, channel), kept to its edges.
function part (read, x0, y0, x1, y1, width, height) {
  const x = clamp(Math.floor(x0), 0, width - 1)
  const y = clamp(Math.floor(y0), 0, height - 1)
  const w = clamp(Math.ceil(x1), x + 1, width) - x
  const h = clamp(Math.ceil(y1), y + 1, height) - y
  const data = read(x, y, w, h)
  const at = (px, py, c) => data[(clamp(Math.round(py) - y, 0, h - 1) * w + clamp(Math.round(px) - x, 0, w - 1)) * 4 + c]
  return { x, y, w, h, data, at }
}

const EDGE = Array.from({ length: 64 }, (_, i) => [Math.cos((i / 64) * 2 * Math.PI), Math.sin((i / 64) * 2 * Math.PI)])

// The circle filled in: { x, y, width, height, data } to put back, or null
// when it's off the picture. spot: { x, y, r (of the width), fx, fy, exact }.
export function healed (read, width, height, spot) {
  const r = Math.max(1.5, spot.r * width)
  const [cx, cy, fx, fy] = [spot.x * width, spot.y * height, spot.fx * width, spot.fy * height]
  if (cx + r < 0 || cy + r < 0 || cx - r > width || cy - r > height) return null
  const to = part(read, cx - r - 2, cy - r - 2, cx + r + 3, cy + r + 3, width, height)
  const from = part(read, fx - r - 2, fy - r - 2, fx + r + 3, fy + r + 3, width, height)
  const near = (p, x, y, c) => (p.at(x, y, c) * 2 + p.at(x - 1, y, c) + p.at(x + 1, y, c) + p.at(x, y - 1, c) + p.at(x, y + 1, c)) / 6
  const off = spot.exact ? null : EDGE.map(([ex, ey]) => [0, 1, 2].map((c) => near(to, cx + ex * r, cy + ey * r, c) - near(from, fx + ex * r, fy + ey * r, c)))
  const out = new Uint8ClampedArray(to.data)
  for (let y = 0; y < to.h; y++) {
    for (let x = 0; x < to.w; x++) {
      const dx = (to.x + x - cx) / r
      const dy = (to.y + y - cy) / r
      const d2 = dx * dx + dy * dy
      if (d2 >= 1) continue
      const add = [0, 0, 0]
      if (off) {
        let sum = 0
        for (let i = 0; i < EDGE.length; i++) {
          const w = 1 / ((dx - EDGE[i][0]) ** 2 + (dy - EDGE[i][1]) ** 2 + 1e-4)
          sum += w
          add[0] += w * off[i][0]; add[1] += w * off[i][1]; add[2] += w * off[i][2]
        }
        for (let c = 0; c < 3; c++) add[c] /= sum
      }
      const a = 1 - smooth(0.82, 1, Math.sqrt(d2))
      const k = (y * to.w + x) * 4
      for (let c = 0; c < 3; c++) out[k + c] = to.data[k + c] * (1 - a) + (from.at(fx + dx * r, fy + dy * r, c) + add[c]) * a
    }
  }
  return { x: to.x, y: to.y, width: to.w, height: to.h, data: out }
}

// A good place to fill a spot from: near it, with the same lines and
// texture around it, and nothing standing out inside. { fx, fy }.
export function placeFor (read, width, height, { x, y, r }) {
  const px = Math.max(1.5, r * width)
  const [cx, cy] = [x * width, y * height]
  const FAR = 6
  const p = part(read, cx - px * (FAR + 1.5), cy - px * (FAR + 1.5), cx + px * (FAR + 1.5), cy + px * (FAR + 1.5), width, height)
  const ring = [1.1, 1.35].flatMap((k) => EDGE.filter((_, i) => i % 2 === 0).map(([a, b]) => [a * k * px, b * k * px]))
  const inside = [0.3, 0.7].flatMap((k) => EDGE.filter((_, i) => i % 4 === 0).map(([a, b]) => [a * k * px, b * k * px]))
  const colors = (qx, qy, points) => points.map(([a, b]) => [0, 1, 2].map((c) => p.at(qx + a, qy + b, c)))
  const mean = (list) => [0, 1, 2].map((c) => list.reduce((n, v) => n + v[c], 0) / list.length)
  const spread = (list, m) => list.reduce((n, v) => n + (v[0] - m[0]) ** 2 + (v[1] - m[1]) ** 2 + (v[2] - m[2]) ** 2, 0) / list.length
  const here = colors(cx, cy, ring)
  let best = null
  for (const far of [2.2, 2.8, 3.6, 4.6, FAR]) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * 2 * Math.PI
      const [qx, qy] = [cx + Math.cos(a) * far * px, cy + Math.sin(a) * far * px]
      if (qx - px < 0 || qy - px < 0 || qx + px > width || qy + px > height) continue
      const there = colors(qx, qy, ring)
      const diff = here.map((v, j) => v.map((n, c) => n - there[j][c]))
      const m = mean(diff)
      const score = spread(diff, m) + 0.15 * (m[0] ** 2 + m[1] ** 2 + m[2] ** 2) + 0.6 * spread(colors(qx, qy, inside), mean(there)) + far * 0.5
      if (!best || score < best.score) best = { score, fx: qx / width, fy: qy / height }
    }
  }
  return best ? { fx: best.fx, fy: best.fy } : { fx: clamp(x + 2.2 * r, 0, 1), fy: y }
}

// The light in a part: the photo's own where nothing was filled in, now or
// by the parts painted before it.
const HALF = typeof Float16Array === 'undefined' ? null : new Uint16Array(new Float16Array(256).map((_, i) => i / 255).buffer)
function lightOf (p, was, light, before, width) {
  const out = new Uint16Array(p.width * p.height * 4)
  for (let y = 0; y < p.height; y++) out.set(light.subarray(((p.y + y) * width + p.x) * 4, ((p.y + y) * width + p.x + p.width) * 4), y * p.width * 4)
  for (const b of before) {
    for (let y = Math.max(p.y, b.y); y < Math.min(p.y + p.height, b.y + b.height); y++) {
      for (let x = Math.max(p.x, b.x); x < Math.min(p.x + p.width, b.x + b.width); x++) {
        const [to, from] = [((y - p.y) * p.width + x - p.x) * 4, ((y - b.y) * b.width + x - b.x) * 4]
        for (let c = 0; c < 4; c++) out[to + c] = b.light[from + c]
      }
    }
  }
  for (let i = 0; i < out.length; i += 4) if (p.data[i] !== was[i] || p.data[i + 1] !== was[i + 1] || p.data[i + 2] !== was[i + 2]) for (let c = 0; c < 3; c++) out[i + c] = HALF[p.data[i + c]]
  return out
}

// The picture with its spots filled in, on a canvas. `done`: how many of
// them the canvas already has (0: it's painted from the picture first).
// light: a RAW photo's own (develop.js): each part painted has it too, the
// same but for what was filled in. before: those
// done already. Returns { canvas, parts, added }.
export function paintSpots (canvas, image, spots, { done = 0, light = null, before = [] } = {}) {
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!done) {
    canvas.width = image.width
    canvas.height = image.height
    c.drawImage(image, 0, 0)
  }
  const read = (x, y, w, h) => c.getImageData(x, y, w, h).data
  const parts = [...before]
  for (const s of spots.slice(done)) {
    const p = healed(read, canvas.width, canvas.height, s)
    if (!p) continue
    if (light) p.light = lightOf(p, read(p.x, p.y, p.width, p.height), light, parts, canvas.width)
    c.putImageData(new ImageData(p.data, p.width, p.height), p.x, p.y)
    parts.push(p)
  }
  return { canvas, parts, added: parts.length - before.length }
}
