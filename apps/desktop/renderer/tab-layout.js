// Which tabs there are, in what order, and which are on screen. No DOM code.
//
//   { order: [key], left: key, right: key | null, focus: 'left' | 'right',
//     before: [keys, last shown last], ratio: the left one's share,
//     closed: [keys, last closed last] }
//
// The Drive is always there and first, and isn't in `order`.

export const DRIVE = 'drive'
export const start = () => ({ order: [], left: DRIVE, right: null, focus: 'left', before: [], ratio: 0.5, closed: [] })
export const shown = (at) => [at.left, at.right].filter(Boolean)
export const focused = (at) => at[at.focus] || at.left
export const sizeOfSplit = (r) => Math.min(0.8, Math.max(0.2, Number(r) || 0.5))

const other = (side) => (side === 'left' ? 'right' : 'left')
const been = (at, key) => [...at.before.filter((k) => k !== key), key].slice(-50)

// Shows a tab, new or not. how: 'behind' only adds it; 'beside' puts it on
// the other side of what's in front.
export function open (at, key, how = null) {
  let { order } = at
  if (key !== DRIVE && !order.includes(key)) {
    // (Next to the one it was opened from.)
    const i = order.indexOf(focused(at))
    order = i < 0 ? [...order, key] : [...order.slice(0, i + 1), key, ...order.slice(i + 1)]
  }
  if (how === 'behind') return { ...at, order }
  const next = { ...at, order, before: been({ before: been(at, focused(at)) }, key) }
  const there = at.left === key ? 'left' : at.right === key ? 'right' : null
  if (there) return { ...next, focus: there }
  // From the Drive, with something beside it, a file opens over there: the
  // Drive stays to open the next one from.
  const side = (how === 'beside' && key !== focused(at)) || (at.right && focused(at) === DRIVE) ? other(at.focus) : at.focus
  return { ...next, [side]: key, focus: side }
}

export function close (at, key) {
  const order = at.order.filter((k) => k !== key)
  const before = at.before.filter((k) => k !== key)
  const next = { ...at, order, before }
  const side = at.left === key ? 'left' : at.right === key ? 'right' : null
  if (!side) return next
  // One of two: the other has the window to itself.
  if (at.right) return { ...next, left: at[other(side)], right: null, focus: 'left' }
  const back = [...before].reverse().find((k) => k === DRIVE || order.includes(k)) || order[Math.min(at.order.indexOf(key), order.length - 1)] || DRIVE
  return { ...next, left: back, focus: 'left' }
}

// The one that's `by` along from the one in front, round and round.
export function next (at, by) {
  const all = [DRIVE, ...at.order]
  return all[(all.indexOf(focused(at)) + by + all.length) % all.length]
}

export function split (at) {
  const key = focused(at)
  const beside = [...at.before].reverse().find((k) => k !== key && (k === DRIVE || at.order.includes(k))) || (key === DRIVE ? at.order.at(-1) : DRIVE)
  if (!beside) return at
  // (As they are in the strip.)
  const all = [DRIVE, ...at.order]
  return all.indexOf(beside) < all.indexOf(key) ? { ...at, left: beside, right: key, focus: 'right' } : { ...at, left: key, right: beside, focus: 'left' }
}
export const join = (at) => ({ ...at, left: focused(at), right: null, focus: 'left' })

// Dropped on a side of what's shown.
export function put (at, key, side) {
  const stays = at.right ? at[other(side)] : at.left
  // Dropped on its own other side: they change places.
  if (stays === key) return at.right ? { ...at, left: at.right, right: at.left, focus: side } : at
  return { ...at, [side]: key, [other(side)]: stays, focus: side, before: been(at, key) }
}

// before: the tab it goes in front of, or null for the end.
export function move (at, key, before) {
  if (key === DRIVE || key === before || !at.order.includes(key)) return at
  const order = at.order.filter((k) => k !== key)
  order.splice(before ? order.indexOf(before) : order.length, 0, key)
  return { ...at, order }
}

// From last time: only what's still there.
export function from (was, keys) {
  const has = (k) => (k === DRIVE || keys.includes(k) ? k : null)
  const left = has(was.left)
  const right = has(was.right)
  const both = left && right && left !== right
  return { ...start(), order: keys, left: left || right || DRIVE, right: both ? right : null, focus: both && was.focus === 'right' ? 'right' : 'left', ratio: sizeOfSplit(was.ratio) }
}
