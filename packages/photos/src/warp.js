// Leaning a picture and bowing its lines: where a place in the finished
// picture is in the one that was taken, and back. render.js has the same sums
// for the graphics card. No DOM code.
//
// leanY leans the top away or toward you (a building that narrows upward),
// leanX a side; bow takes out a wide lens's bulge, or puts one in. All are
// about the picture's middle, so cropping doesn't change them.

export const LEAN = 0.6 // what 100 is, of the picture
export const BOW = 0.35

export const warps = (c) => Boolean(c.leanX || c.leanY || c.bow)

export function warped (crop, [x, y]) {
  if (!warps(crop)) return [x, y]
  let u = x * 2 - 1
  let v = y * 2 - 1
  const w = 1 + (crop.leanX / 100) * LEAN * 0.5 * u + (crop.leanY / 100) * LEAN * 0.5 * v
  u /= w
  v /= w
  const k = 1 + (crop.bow / 100) * BOW * (u * u + v * v - 1)
  return [(u * k + 1) / 2, (v * k + 1) / 2]
}

// (No neat way back through the bow, so it's closed in on.)
export function unwarped (crop, [x, y]) {
  if (!warps(crop)) return [x, y]
  let [u, v] = [x, y]
  for (let i = 0; i < 24; i++) {
    const [a, b] = warped(crop, [u, v])
    const [dx, dy] = [x - a, y - b]
    u += dx
    v += dy
    if (Math.abs(dx) + Math.abs(dy) < 1e-7) break
  }
  return [u, v]
}
