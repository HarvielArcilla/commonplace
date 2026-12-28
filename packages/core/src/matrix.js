// Affine matrices [a, b, c, d, e, f], as canvas and SVG have them:
// x' = a x + c y + e, y' = b x + d y + f. No DOM code.

export const ONE = [1, 0, 0, 1, 0, 0]
// a after b.
export const through = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]
export const put = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
// The way back, or null where there's none.
export function undone (m) {
  const d = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(d) < 1e-12) return null
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]
}
// Moved by (x, y), and k times as large and turned (radians) about (cx, cy).
export function similar ({ x = 0, y = 0, k = 1, turn = 0 }, cx = 0, cy = 0) {
  const [c, s] = [k * Math.cos(turn), k * Math.sin(turn)]
  return [c, s, -s, c, cx + x - c * cx + s * cy, cy + y - s * cx - c * cy]
}
// Takes three points to three others.
export function between ([p, q, r], [P, Q, R]) {
  const from = [q[0] - p[0], q[1] - p[1], r[0] - p[0], r[1] - p[1], p[0], p[1]]
  const to = [Q[0] - P[0], Q[1] - P[1], R[0] - P[0], R[1] - P[1], P[0], P[1]]
  const back = undone(from)
  return back && through(to, back)
}
