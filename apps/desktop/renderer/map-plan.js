// Which tiles of the street map a file needs (src/map-tiles.js keeps them):
// what's in sight when it opens, and then, closer and closer in, where its
// routes and places are, for as long as it stays a few. No DOM code.

export const DEEPEST = 14
export const MOST = 40
const SIDE = 512 // px across a tile at its own zoom
export const SHOWN_FROM = 6 // further out, the world that comes with the app does (map-world.js)

export const zoomOf = (k) => Math.log2(k / SIDE)
export const levelOf = (k) => Math.min(DEEPEST, Math.max(0, Math.floor(zoomOf(k))))
const cell = (v, z) => Math.max(0, Math.min(2 ** z - 1, Math.floor(v * 2 ** z)))

// view: { x, y, k } and how large it's shown.
export function inSight (view, W, H) {
  const z = levelOf(view.k)
  const [x0, x1, y0, y1] = [view.x - W / 2 / view.k, view.x + W / 2 / view.k, view.y - H / 2 / view.k, view.y + H / 2 / view.k]
  const out = []
  for (let x = cell(x0, z); x <= cell(x1, z); x++) for (let y = cell(y0, z); y <= cell(y1, z); y++) out.push([z, x, y])
  return out
}

// The tiles a line goes through at one zoom (or null past `most`).
function along (lines, z, most) {
  const seen = new Map()
  const add = (x, y) => { const t = [z, cell(x, z), cell(y, z)]; seen.set(t.join('/'), t); return seen.size <= most }
  for (const pts of lines) {
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i]
      const [px, py] = pts[i - 1] || pts[i]
      const n = Math.max(1, Math.min(4096, Math.ceil(Math.max(Math.abs(x - px), Math.abs(y - py)) * 2 ** z * 2)))
      for (let s = 1; s <= n; s++) if (!add(px + (x - px) * s / n, py + (y - py) * s / n)) return null
    }
  }
  return [...seen.values()]
}

// lines: [[[x, y], …], …] in map measure (a place is a line of one point).
export function planFor (lines, view, W, H, most = MOST) {
  if (zoomOf(view.k) < SHOWN_FROM) return []
  const out = inSight(view, W, H).slice(0, most)
  for (let z = levelOf(view.k) + 1; z <= DEEPEST; z++) {
    const more = along(lines, z, most - out.length)
    if (!more) break
    out.push(...more)
  }
  return out
}
