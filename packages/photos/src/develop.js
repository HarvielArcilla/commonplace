// Developing a RAW photo: from the light a camera measured to a picture as
// it's seen. The camera's own finished picture (kept in the file) says how
// bright each tone should come out, so a photo opens looking as it did on
// the camera, with more behind it: light brighter than white is kept, and
// comes back when highlights or exposure are turned down.

const STEPS = 48
const DARK = 0.004 // (the darkest and brightest of a picture say little)
const LIGHT = 0.99
const WHITE = 0.965 // where the camera's own picture stops telling tones apart
const GAMMA = 1 / 2.2

// How many of each brightness there are. linear: 16-bit red, green, blue.
export function lightIn (linear, step = 1) {
  const out = new Uint32Array(65536)
  for (let i = 0; i + 2 < linear.length; i += 3 * step) out[(linear[i] * 0.2126 + linear[i + 1] * 0.7152 + linear[i + 2] * 0.0722) | 0]++
  return out
}
// seen: 8-bit red, green, blue and alpha.
export function tonesIn (seen) {
  const out = new Uint32Array(256)
  for (let i = 0; i + 3 < seen.length; i += 4) out[(seen[i] * 0.2126 + seen[i + 1] * 0.7152 + seen[i + 2] * 0.0722) | 0]++
  return out
}

// How far colors are from gray, on the whole: of the camera's picture, and
// of what was measured once it has its tones.
const spread = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b)
export function colorIn (seen) {
  let sum = 0
  for (let i = 0; i + 3 < seen.length; i += 4) sum += spread(seen[i], seen[i + 1], seen[i + 2])
  return sum / 255 / (seen.length / 4)
}
export function colorOf (linear, table, step = 1) {
  let sum = 0
  let n = 0
  for (let i = 0; i + 2 < linear.length; i += 3 * step, n++) sum += spread(Math.min(1, table[linear[i]]), Math.min(1, table[linear[i + 1]]), Math.min(1, table[linear[i + 2]]))
  return sum / n
}
// How much of its color to keep, so it's as strong as the camera made it.
export const colorToKeep = (camera, measured) => (measured > 0.004 && camera > 0 ? Math.min(1.25, Math.max(0.5, camera / measured)) : 1)

function quantiles (counts, at) {
  const all = counts.reduce((n, x) => n + x, 0)
  const out = []
  let sum = 0
  let i = 0
  for (const q of at) {
    while (i < counts.length - 1 && sum + counts[i] < q * all) sum += counts[i++]
    out.push(i + (counts[i] ? Math.min(1, Math.max(0, (q * all - sum) / counts[i])) : 0))
  }
  return out
}

// What each measured value (0 to 65535) comes out as: 0 to 1, and past 1
// for what's brighter than white. tones: tonesIn() the camera's picture, or
// null when there's none to go by.
export function toneTable (light, tones) {
  const at = Array.from({ length: STEPS }, (_, i) => DARK + ((LIGHT - DARK) * i) / (STEPS - 1))
  const from = quantiles(light, at)
  let spots = [] // [measured, seen]
  if (tones) {
    const to = quantiles(tones, at).map((x) => x / 255)
    for (let i = 0; i < STEPS; i++) {
      const near = [to[i - 1] ?? to[i], to[i], to[i + 1] ?? to[i]]
      const y = (near[0] + 2 * near[1] + near[2]) / 4
      const last = spots.at(-1)
      if (y > WHITE) break
      if (from[i] >= 1 && y > 0.002 && (!last || (from[i] > last[0] * 1.02 && y >= last[1]))) spots.push([from[i], y])
    }
  }
  // (Nothing to go by: its brighter parts nearly white, and film's gentle S.)
  if (spots.length < 6) { const top = Math.max(256, from.at(-1)); spots = Array.from({ length: 24 }, (_, i) => { const y = 0.02 + (0.9 * i) / 23; return [top * (y / 0.92) ** 2.2 * (1 - 0.25 * Math.sin(Math.PI * (1 - y))), y] }) }
  const out = new Float32Array(65536)
  const [[x0, y0], [x1, y1]] = [spots[0], spots.at(-1)]
  let k = 0
  for (let x = 0; x < 65536; x++) {
    if (x <= x0) out[x] = y0 * (x / x0) ** GAMMA
    else if (x >= x1) out[x] = y1 * (x / x1) ** GAMMA
    else {
      while (x > spots[k + 1][0]) k++
      const [[a, ya], [b, yb]] = [spots[k], spots[k + 1]]
      out[x] = ya + (yb - ya) * (Math.log(x / a) / Math.log(b / a))
    }
  }
  return out
}
