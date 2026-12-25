// Which tabs there are, in what order, and which are on screen. No DOM code.
//
//   { order: [key], left: key, right: key | null, focus: 'left' | 'right',
//     over: [keys that are the right side's], before: [keys, last shown last],
//     ratio: the left one's share, closed: [keys, last closed last] }
//
// The Drive is always there and first, and isn't in `order`. With two side by
// side each side has tabs of its own, and a tab shows on the side it's on.

export const DRIVE = 'drive'
export const start = () => ({ order: [], left: DRIVE, right: null, focus: 'left', over: [], before: [], ratio: 0.5, closed: [] })
export const shown = (at) => [at.left, at.right].filter(Boolean)
export const focused = (at) => at[at.focus] || at.left
export const sizeOfSplit = (r) => Math.min(0.8, Math.max(0.2, Number(r) || 0.5))
export const sideOf = (at, key) => (at.right && at.over.includes(key) ? 'right' : 'left')
// The tabs along a side, in order.
export const along = (at, side) => [DRIVE, ...at.order].filter((k) => sideOf(at, k) === side)

const other = (side) => (side === 'left' ? 'right' : 'left')
const been = (at, key) => [...at.before.filter((k) => k !== key), key].slice(-50)
const onSide = (at, key, side) => (side === 'right' ? [...at.over.filter((k) => k !== key), key] : at.over.filter((k) => k !== key))

// Shows a tab, new or not. how: 'behind' only adds it; 'beside' puts it on
// the other side of what's in front.
export function open (at, key, how = null) {
  const isNew = key !== DRIVE && !at.order.includes(key)
  if (!isNew && how === 'beside' && key !== focused(at)) return put(at, key, at.right ? other(at.focus) : 'right')
  // From the Drive, with something beside it, a file opens over there: the
  // Drive stays to open the next one from.
  const side = !isNew ? sideOf(at, key) : how === 'beside' ? other(at.focus) : at.right && focused(at) === DRIVE ? other(at.focus) : at.focus
  let { order, over } = at
  if (isNew) {
    // (Next to the one it was opened from.)
    const i = order.indexOf(focused(at))
    order = i < 0 ? [...order, key] : [...order.slice(0, i + 1), key, ...order.slice(i + 1)]
    over = onSide(at, key, side)
  }
  if (how === 'behind') return { ...at, order, over }
  return { ...at, order, over, [side]: key, focus: side, before: been({ before: been(at, focused(at)) }, key) }
}

// What a side shows once `key` is off it: its own tab seen last, or the one
// that was next to it. Null when it has none left.
function instead (at, key, side) {
  const all = along(at, side)
  const rest = all.filter((k) => k !== key)
  return [...at.before].reverse().find((k) => rest.includes(k)) || rest[Math.min(all.indexOf(key), rest.length - 1)] || null
}
// A side with nothing on it goes, and the other has the window to itself.
function settled (at) {
  if (at.left && at.right) return at
  return { ...at, left: at.left || at.right || DRIVE, right: null, over: [], focus: 'left' }
}

export function close (at, key) {
  const side = at.left === key ? 'left' : at.right === key ? 'right' : null
  const next = { ...at, order: at.order.filter((k) => k !== key), over: at.over.filter((k) => k !== key), before: at.before.filter((k) => k !== key) }
  return side ? settled({ ...next, [side]: instead(at, key, side) }) : next
}

// The one that's `by` along from the one in front, round and round.
export function next (at, by) {
  const all = [...along(at, 'left'), ...(at.right ? along(at, 'right') : [])]
  return all[(all.indexOf(focused(at)) + by + all.length) % all.length]
}

// Two side by side: what's in front, and what was before it on its left.
export function split (at) {
  const key = focused(at)
  if (key !== DRIVE) return put(at, key, 'right')
  const beside = [...at.before].reverse().find((k) => at.order.includes(k)) || at.order.at(-1)
  return beside ? { ...put(at, beside, 'right'), focus: 'left' } : at
}
export const join = (at) => ({ ...at, left: focused(at), right: null, over: [], focus: 'left' })

// Onto a side: dropped there, or moved from its menu.
export function put (at, key, side) {
  const next = { ...at, focus: side, before: been(at, key) }
  if (!at.right) {
    // (Put on the left, what was there goes to the right.)
    const stays = at.left === key ? instead(at, key, 'left') : at.left
    if (!stays) return at
    return side === 'right' ? { ...next, over: [key], left: stays, right: key } : { ...next, over: [stays], left: key, right: stays }
  }
  const from = sideOf(at, key)
  if (from === side) return { ...next, [side]: key }
  return settled({ ...next, over: onSide(at, key, side), [side]: key, [from]: at[from] === key ? instead(at, key, from) : at[from] })
}

// before: the tab it goes in front of, or null for the end; side: the side
// whose row it's dropped in.
export function move (at, key, before, side = sideOf(at, key)) {
  if (key === before) return at
  const here = at.right && sideOf(at, key) !== side ? put(at, key, side) : at
  if (key === DRIVE || !at.order.includes(key)) return here
  const order = here.order.filter((k) => k !== key)
  order.splice(before && before !== DRIVE ? order.indexOf(before) : before === DRIVE ? 0 : order.length, 0, key)
  return { ...here, order }
}

// From last time: only what's still there.
export function from (was, keys) {
  const has = (k) => (k === DRIVE || keys.includes(k) ? k : null)
  const [left, right] = [has(was.left), has(was.right)]
  const both = left && right && left !== right
  const at = { ...start(), order: keys, left: left || right || DRIVE, ratio: sizeOfSplit(was.ratio) }
  if (!both) return at
  const over = [...(Array.isArray(was.over) ? was.over.filter(has) : []), right].filter((k, i, all) => k !== left && all.indexOf(k) === i)
  return { ...at, right, over, focus: was.focus === 'right' ? 'right' : 'left' }
}
