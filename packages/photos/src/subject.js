// What a photo is of: the sums on both sides of the network that finds it
// (U²-Net, small; it runs in a thread of the window, subject-worker.js).
// It looks at a picture 320 pixels square and says for each how likely it
// is to be the subject. That's too rough for an edge, so the edge is found
// again in the picture itself. No DOM code.

export const LOOKS_AT = 320
export const FINE = 1024 // the longer side of the mask that's made

const [MEAN, SPREAD] = [[0.485, 0.456, 0.406], [0.229, 0.224, 0.225]]
// The picture's bytes (LOOKS_AT square, RGBA) as the network wants them.
export function toInput (bytes) {
  const n = LOOKS_AT * LOOKS_AT
  let most = 1
  for (let i = 0; i < bytes.length; i++) if (i % 4 < 3 && bytes[i] > most) most = bytes[i]
  const out = new Float32Array(n * 3)
  for (let c = 0; c < 3; c++) for (let i = 0; i < n; i++) out[c * n + i] = (bytes[i * 4 + c] / most - MEAN[c]) / SPREAD[c]
  return out
}

// How much of it is subject, 0..1; and whether anything stands out at all.
export const found = (rough) => { let [sure, sum] = [0, 0]; for (const x of rough) { if (x > sure) sure = x; sum += x } return sure > 0.5 && sum / rough.length > 0.001 }

// The mean of what's within r of each, in time that doesn't depend on r.
function around (a, w, h, r, out = new Float32Array(a.length)) {
  const rows = new Float32Array(a.length)
  for (let y = 0; y < h; y++) {
    let [sum, n] = [0, 0]
    const o = y * w
    for (let x = 0; x < Math.min(r, w); x++) { sum += a[o + x]; n++ }
    for (let x = 0; x < w; x++) {
      if (x + r < w) { sum += a[o + x + r]; n++ }
      if (x - r - 1 >= 0) { sum -= a[o + x - r - 1]; n-- }
      rows[o + x] = sum / n
    }
  }
  const sums = new Float64Array(w)
  let n = 0
  for (let y = 0; y < Math.min(r, h); y++) { for (let x = 0; x < w; x++) sums[x] += rows[y * w + x]; n++ }
  for (let y = 0; y < h; y++) {
    if (y + r < h) { const o = (y + r) * w; for (let x = 0; x < w; x++) sums[x] += rows[o + x]; n++ }
    if (y - r - 1 >= 0) { const o = (y - r - 1) * w; for (let x = 0; x < w; x++) sums[x] -= rows[o + x]; n-- }
    const o = y * w
    for (let x = 0; x < w; x++) out[o + x] = sums[x] / n
  }
  return out
}

// The rough mask, its edges put where the picture's are (a guided filter,
// He et al., going by all three colors). bytes: the picture, w by h, RGBA.
// Returns how much of each pixel is subject, 0..255.
export function refine (rough, bytes, w, h) {
  const n = w * h
  const p = enlarge(rough, w, h)
  const r = Math.max(2, Math.round(Math.max(w, h) / 90))
  const EPS = 2e-4
  const I = [0, 1, 2].map((c) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = bytes[i * 4 + c] / 255; return a })
  const mean = (a) => around(a, w, h, r)
  const times = (a, b) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return o }
  const mp = mean(p)
  const mI = I.map(mean)
  const mIp = I.map((a) => mean(times(a, p)))
  const V = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].map(([a, b]) => mean(times(I[a], I[b])))
  const A = [0, 1, 2].map(() => new Float32Array(n))
  const B = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const [r1, g1, b1] = [mI[0][i], mI[1][i], mI[2][i]]
    const [rr, rg, rb, gg, gb, bb] = [V[0][i] - r1 * r1 + EPS, V[1][i] - r1 * g1, V[2][i] - r1 * b1, V[3][i] - g1 * g1 + EPS, V[4][i] - g1 * b1, V[5][i] - b1 * b1 + EPS]
    const [cr, cg, cb] = [mIp[0][i] - r1 * mp[i], mIp[1][i] - g1 * mp[i], mIp[2][i] - b1 * mp[i]]
    const [x, y, z] = [gg * bb - gb * gb, gb * rb - rg * bb, rg * gb - gg * rb]
    const d = 1 / (rr * x + rg * y + rb * z)
    const a0 = (x * cr + y * cg + z * cb) * d
    const a1 = (y * cr + (rr * bb - rb * rb) * cg + (rb * rg - rr * gb) * cb) * d
    const a2 = (z * cr + (rb * rg - rr * gb) * cg + (rr * gg - rg * rg) * cb) * d
    A[0][i] = a0; A[1][i] = a1; A[2][i] = a2
    B[i] = mp[i] - a0 * r1 - a1 * g1 - a2 * b1
  }
  const [a0, a1, a2, b] = [...A.map(mean), mean(B)]
  const out = new Uint8ClampedArray(n)
  for (let i = 0; i < n; i++) {
    const x = Math.max(0, Math.min(1, (a0[i] * I[0][i] + a1[i] * I[1][i] + a2[i] * I[2][i] + b[i] - 0.12) / 0.76))
    out[i] = 255 * x * x * (3 - 2 * x)
  }
  return out
}

// A LOOKS_AT square, as large as the picture.
function enlarge (a, w, h) {
  const S = LOOKS_AT
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const v = Math.max(0, Math.min(S - 1, ((y + 0.5) * S) / h - 0.5))
    const y0 = Math.min(S - 2, v | 0)
    for (let x = 0; x < w; x++) {
      const u = Math.max(0, Math.min(S - 1, ((x + 0.5) * S) / w - 0.5))
      const x0 = Math.min(S - 2, u | 0)
      const o = y0 * S + x0
      const [fx, fy] = [u - x0, v - y0]
      out[y * w + x] = (a[o] * (1 - fx) + a[o + 1] * fx) * (1 - fy) + (a[o + S] * (1 - fx) + a[o + S + 1] * fx) * fy
    }
  }
  return out
}
