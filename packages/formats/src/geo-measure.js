// How far, how high and how large things on a map are. Points are
// [lon, lat, height?]. No DOM code.

const RAD = Math.PI / 180
const RADIUS = 6371008.8 // metres

export function metres (a, b) {
  const h = Math.sin((b[1] - a[1]) * RAD / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin((b[0] - a[0]) * RAD / 2) ** 2
  return 2 * RADIUS * Math.asin(Math.min(1, Math.sqrt(h)))
}

export const lengthOf = (points) => points.reduce((sum, p, i) => (i ? sum + metres(points[i - 1], p) : 0), 0)

// Square metres inside an outline, on the globe.
export function areaOf (points) {
  let sum = 0
  points.forEach((p, i) => { const q = points[(i + 1) % points.length]; sum += (q[0] - p[0]) * RAD * (2 + Math.sin(p[1] * RAD) + Math.sin(q[1] * RAD)) })
  return Math.abs(sum) * RADIUS * RADIUS / 2
}

// How far the lines go, and how high: [[metres along, metres up]].
export function measure (lines, time = null) {
  let distance = 0
  let climb = 0
  const profile = []
  for (const l of lines) {
    let low = null
    l.points.forEach((p, i) => {
      if (i) distance += metres(l.points[i - 1], p)
      if (p[2] == null) return
      profile.push([distance, p[2]])
      // (Small wobbles in a watch's height aren't hills: 3 m or more counts.)
      if (low == null || p[2] < low) low = p[2]
      else if (p[2] - low >= 3) { climb += p[2] - low; low = p[2] }
    })
  }
  const step = Math.max(1, Math.ceil(profile.length / 1200))
  return { distance, climb: profile.length ? climb : null, time, profile: profile.filter((_, i) => i % step === 0 || i === profile.length - 1) }
}
