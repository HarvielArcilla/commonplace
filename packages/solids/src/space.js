// Points and directions in space, as [x, y, z], and planes to draw on:
// { o: where its middle is, x, y: which way is right and up, n: out of it }.

export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const less = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const size = (a) => Math.hypot(...a)
export const times = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
export const unit = (a) => { const l = size(a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
export const gap = (a, b) => size(less(a, b))
export const V = (a) => ({ x: a[0], y: a[1], z: a[2] })
export const from = (v) => [v.x, v.y, v.z]

export const PLANES = {
  xy: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] },
  xz: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] },
  yz: { o: [0, 0, 0], x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] }
}
export const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }

// The plane through a point, facing a way. Its middle is where the model's
// own middle falls on it, and up is up, so it doesn't turn or wander when
// the face it's on grows.
export function facing (p, n) {
  n = unit(n)
  const x = Math.abs(n[2]) > 0.999 ? [1, 0, 0] : unit(cross([0, 0, 1], n))
  const right = unit(less(x, times(n, dot(x, n))))
  return { o: times(n, dot(p, n)), x: right, y: cross(n, right), n }
}
export const onto = (f, [u, v, w = 0]) => add(add(add(f.o, f.x, u), f.y, v), f.n, w)
export const into = (f, p) => { const d = less(p, f.o); return [dot(d, f.x), dot(d, f.y), dot(d, f.n)] }
// Turned round a line (degrees).
export function turned (v, axis, deg) {
  const [a, k] = [deg * Math.PI / 180, unit(axis)]
  return add(add(times(v, Math.cos(a)), cross(k, v), Math.sin(a)), k, dot(k, v) * (1 - Math.cos(a)))
}
// As rows of three numbers and a shift: what the kernel takes.
export const matrix = (x, y, z, t) => [x[0], y[0], z[0], t[0], x[1], y[1], z[1], t[1], x[2], y[2], z[2], t[2]]
export function turning (axis, through, deg, shift = [0, 0, 0], scale = 1) {
  const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => times(turned(v, axis, deg), scale))
  const back = [0, 1, 2].map((i) => x[i] * through[0] + y[i] * through[1] + z[i] * through[2])
  return matrix(x, y, z, add(less(through, back), shift))
}
// From one plane to another.
export function moving (a, b) {
  const col = (i) => { const v = [a.x[i], a.y[i], a.n[i]]; return add(add(times(b.x, v[0]), b.y, v[1]), b.n, v[2]) }
  const [x, y, z] = [col(0), col(1), col(2)]
  const o = [0, 1, 2].map((i) => x[i] * a.o[0] + y[i] * a.o[1] + z[i] * a.o[2])
  return matrix(x, y, z, less(b.o, o))
}
