// Where a dashboard's tiles go, on a grid of twelve columns. Each keeps where
// it was put ({ x, y, w, h }); where it's shown is worked out from all of
// them, so they never overlap, whatever two people do at once, and there are
// no gaps above one (proofs/Tiles.lean). No DOM code.

export const COLUMNS = 12
export const MOST_TALL = 40

const whole = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n)) || 0))
export function fitted ({ x, y, w, h }) {
  const wide = whole(w || 4, 1, COLUMNS)
  return { x: whole(x, 0, COLUMNS - wide), y: whole(y, 0, 1e6), w: wide, h: whole(h || 4, 1, MOST_TALL) }
}

// Drops each onto those above it, from the top down: { places: Map(id ->
// { x, y, w, h }), tall }. first: the one being moved, which goes before
// others put at the same height.
export function settle (tiles, first = null) {
  const order = tiles.map((t) => ({ id: t.id, ...fitted(t) })).sort((a, b) => a.y - b.y || (b.id === first) - (a.id === first) || a.x - b.x || (a.id < b.id ? -1 : 1))
  const filled = new Array(COLUMNS).fill(0) // how far down each column is taken
  const places = new Map()
  for (const { id, x, w, h } of order) {
    const y = Math.max(...filled.slice(x, x + w))
    filled.fill(y + h, x, x + w)
    places.set(id, { x, y, w, h })
  }
  return { places, tall: Math.max(0, ...filled) }
}

// All of them in one column, for a narrow window: in the order they're read.
export function stacked (tiles) {
  const { places } = settle(tiles)
  let y = 0
  const out = new Map()
  for (const [id, p] of [...places].sort(([, a], [, b]) => a.y - b.y || a.x - b.x)) { out.set(id, { x: 0, y, w: COLUMNS, h: p.h }); y += p.h }
  return { places: out, tall: y }
}

// The first place there's room for one of a size: { x, y }.
export function roomFor (tiles, w, h) {
  const { places, tall } = settle(tiles)
  const all = [...places.values()]
  for (let y = 0; y < tall; y++) {
    for (let x = 0; x + w <= COLUMNS; x++) if (all.every((p) => p.x + p.w <= x || p.x >= x + w || p.y + p.h <= y || p.y >= y + h)) return { x, y }
  }
  return { x: 0, y: tall }
}
