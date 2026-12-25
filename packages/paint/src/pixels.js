// Working on pixels: what a fill covers, kept as runs, and healing a spot.
// Plain numbers in and out (data is RGBA, four bytes a pixel), so the same
// everywhere. No DOM code.

// What a fill started at x, y covers: everything joined to it whose color
// is within tol (0..255) of it, and one pixel more, to go under the soft
// edge of a line. { mask, box } or null.
export function flood (data, w, h, x, y, tol = 32) {
  x = Math.floor(x); y = Math.floor(y)
  if (x < 0 || y < 0 || x >= w || y >= h) return null
  const px = new Uint32Array(data.buffer, data.byteOffset, w * h)
  const start = px[y * w + x]
  const [r, g, b, a] = [data[(y * w + x) * 4], data[(y * w + x) * 4 + 1], data[(y * w + x) * 4 + 2], data[(y * w + x) * 4 + 3]]
  const like = (i) => {
    if (px[i] === start) return true
    const j = i * 4
    // (See-through is see-through, whatever color it's said to be.)
    if (a < 8 || data[j + 3] < 8) return Math.abs(data[j + 3] - a) <= tol
    return Math.abs(data[j] - r) <= tol && Math.abs(data[j + 1] - g) <= tol && Math.abs(data[j + 2] - b) <= tol && Math.abs(data[j + 3] - a) <= tol
  }
  const mask = new Uint8Array(w * h)
  const todo = [x, y]
  let [x0, y0, x1, y1] = [x, y, x, y]
  while (todo.length) {
    const cy = todo.pop()
    let cx = todo.pop()
    const row = cy * w
    if (mask[row + cx]) continue
    while (cx > 0 && !mask[row + cx - 1] && like(row + cx - 1)) cx--
    let [up, down] = [false, false]
    const from = cx
    for (; cx < w && !mask[row + cx] && like(row + cx); cx++) {
      mask[row + cx] = 1
      if (cy > 0) { const ok = !mask[row - w + cx] && like(row - w + cx); if (ok && !up) todo.push(cx, cy - 1); up = ok }
      if (cy < h - 1) { const ok = !mask[row + w + cx] && like(row + w + cx); if (ok && !down) todo.push(cx, cy + 1); down = ok }
    }
    x0 = Math.min(x0, from); x1 = Math.max(x1, cx - 1); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy)
  }
  const grown = mask.slice()
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
    if (!mask[j * w + i]) continue
    if (i > 0) grown[j * w + i - 1] = 1
    if (i < w - 1) grown[j * w + i + 1] = 1
    if (j > 0) grown[(j - 1) * w + i] = 1
    if (j < h - 1) grown[(j + 1) * w + i] = 1
  }
  return { mask: grown, box: { x: Math.max(0, x0 - 1), y: Math.max(0, y0 - 1), w: Math.min(w - 1, x1 + 1) - Math.max(0, x0 - 1) + 1, h: Math.min(h - 1, y1 + 1) - Math.max(0, y0 - 1) + 1 } }
}

// A mask as text: its box, then how long each run of out and in is, along
// the rows. Seven bits to a character pair's half, as base64.
export function toRuns (mask, w, box, ox = 0, oy = 0) {
  const bytes = []
  const num = (n) => { while (n > 127) { bytes.push((n & 127) | 128); n >>>= 7 } bytes.push(n) }
  let [now, run] = [0, 0]
  for (let j = box.y; j < box.y + box.h; j++) for (let i = box.x; i < box.x + box.w; i++) {
    const m = mask[j * w + i] ? 1 : 0
    if (m === now) run++; else { num(run); run = 1; now = m }
  }
  num(run)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.slice(i, i + 8192))
  return { x: box.x + ox, y: box.y + oy, w: box.w, h: box.h, runs: btoa(bin) }
}
// Calls span(x, y, length) for each piece of a row that's in.
export function eachRun ({ x, y, w, h, runs }, span) {
  const bin = atob(runs)
  let [at, on, n, shift] = [0, false, 0, 0]
  for (let i = 0; i < bin.length; i++) {
    const c = bin.charCodeAt(i)
    n |= (c & 127) << shift
    if (c & 128) { shift += 7; continue }
    if (on) for (let left = Math.min(n, w * h - at), p = at; left > 0;) { const col = p % w; const k = Math.min(left, w - col); span(x + col, y + Math.floor(p / w), k); p += k; left -= k }
    at += n; on = !on; n = 0; shift = 0
  }
}

// Heals a spot: takes the texture of `from` (as big, and unblemished) and
// gives it the colors around the edge of the spot, blended by mask (0..1).
// spot and from are RGBA, w x h; changes spot.
export function heal (spot, from, mask, w, h) {
  // How much each edge pixel differs, spread smoothly across the inside.
  const diff = new Float32Array(w * h * 3)
  const edge = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) {
    if (mask[i] < 0.02) { edge[i] = 1; for (let c = 0; c < 3; c++) diff[i * 3 + c] = spot[i * 4 + c] - from[i * 4 + c] }
  }
  // (From coarse to fine: each level starts from the one before.)
  for (const step of [16, 8, 4, 2, 1]) {
    for (let pass = 0; pass < (step === 1 ? 12 : 8); pass++) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x
        if (edge[i]) continue
        const [l, r, u, d] = [y * w + Math.max(0, x - step), y * w + Math.min(w - 1, x + step), Math.max(0, y - step) * w + x, Math.min(h - 1, y + step) * w + x]
        for (let c = 0; c < 3; c++) diff[i * 3 + c] = (diff[l * 3 + c] + diff[r * 3 + c] + diff[u * 3 + c] + diff[d * 3 + c]) / 4
      }
    }
  }
  for (let i = 0; i < w * h; i++) {
    const m = mask[i]
    if (m < 0.02) continue
    for (let c = 0; c < 3; c++) spot[i * 4 + c] = Math.max(0, Math.min(255, Math.round(spot[i * 4 + c] * (1 - m) + (from[i * 4 + c] + diff[i * 3 + c]) * m)))
  }
}

// Pushes a picture along where it was brushed, as wet paint goes with a
// finger. pts: [[x, y], ...] and size (across) in its pixels, strength
// 0..1. Where every pixel comes from is worked out first and the picture
// moved once, so a long push doesn't blur it. Gives new RGBA.
const WORK = 4e8 // pixels looked at in one push, at most: a second or two
export function push (data, w, h, pts, size, strength = 1) {
  const r = Math.max(1, size / 2)
  const from = new Float32Array(w * h * 2) // how far away each pixel's from
  const side = Math.ceil(r) * 2 + 1
  const was = new Float32Array(side * side * 2)
  let far = 0
  for (let i = 1; i < pts.length; i++) far += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  const step = Math.max(1, size * 0.08, far * Math.min(side * side, w * h) / WORK)
  let last = pts[0]
  const offAt = (x, y, c) => {
    const [fx, fy] = [Math.max(0, Math.min(w - 1.001, x)), Math.max(0, Math.min(h - 1.001, y))]
    const [ix, iy] = [Math.floor(fx), Math.floor(fy)]
    const [ax, ay, i] = [fx - ix, fy - iy, (iy * w + ix) * 2 + c]
    return (from[i] * (1 - ax) + from[i + 2] * ax) * (1 - ay) + (from[i + w * 2] * (1 - ax) + from[i + w * 2 + 2] * ax) * ay
  }
  if (w < 2 || h < 2) return data.slice()
  for (const to of pts.slice(1)) {
    const long = Math.hypot(to[0] - last[0], to[1] - last[1])
    const n = Math.ceil(long / step)
    for (let k = 1; k <= n; k++) {
      const [cx, cy] = [last[0] + (to[0] - last[0]) * k / n, last[1] + (to[1] - last[1]) * k / n]
      const [dx, dy] = [(to[0] - last[0]) / n * strength, (to[1] - last[1]) / n * strength]
      const [x0, y0, x1, y1] = [Math.max(0, Math.ceil(cx - r)), Math.max(0, Math.ceil(cy - r)), Math.min(w - 1, Math.floor(cx + r)), Math.min(h - 1, Math.floor(cy + r))]
      for (let y = y0, j = 0; y <= y1; y++) for (let x = x0; x <= x1; x++, j += 2) {
        const d = ((x - cx) ** 2 + (y - cy) ** 2) / (r * r)
        const f = d < 1 ? (1 - d) ** 2 : 0
        was[j] = offAt(x - dx * f, y - dy * f, 0) - dx * f
        was[j + 1] = offAt(x - dx * f, y - dy * f, 1) - dy * f
      }
      for (let y = y0, j = 0; y <= y1; y++) for (let x = x0; x <= x1; x++, j += 2) { from[(y * w + x) * 2] = was[j]; from[(y * w + x) * 2 + 1] = was[j + 1] }
    }
    last = to
  }
  const out = new Uint8ClampedArray(data)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x
    if (!from[i * 2] && !from[i * 2 + 1]) continue
    const [fx, fy] = [Math.max(0, Math.min(w - 1.001, x + from[i * 2])), Math.max(0, Math.min(h - 1.001, y + from[i * 2 + 1]))]
    const [ix, iy] = [Math.floor(fx), Math.floor(fy)]
    const [ax, ay] = [fx - ix, fy - iy]
    // (Weighed by how solid each is, so see-through brings no color.)
    let [red, green, blue, solid] = [0, 0, 0, 0]
    for (const [j, k] of [[iy * w + ix, (1 - ax) * (1 - ay)], [iy * w + ix + 1, ax * (1 - ay)], [(iy + 1) * w + ix, (1 - ax) * ay], [(iy + 1) * w + ix + 1, ax * ay]]) {
      const a = data[j * 4 + 3] * k
      red += data[j * 4] * a; green += data[j * 4 + 1] * a; blue += data[j * 4 + 2] * a; solid += a
    }
    out[i * 4] = solid ? red / solid : 0; out[i * 4 + 1] = solid ? green / solid : 0; out[i * 4 + 2] = solid ? blue / solid : 0; out[i * 4 + 3] = solid
  }
  return out
}
