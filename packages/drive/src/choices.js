// Settings that several people may decide, where the newest decision counts
// even if they were made apart. Each person's choice has a place of its own
// in the map, with its time, so none overwrites another:
//
//   "<what>|<userId>" -> { v: the choice (null: taken back), at }
//
// Whoever chooses clears the older ones they know of, and their time is
// always later than those. So two choices for one thing means they were
// made without knowing of each other: the newer counts, on every computer,
// and the older one's maker can be told (outdated).
//
// A time still to come (a clock that's wrong, or set ahead) doesn't win
// over a real one until it has come. The times are each person's word: no
// clock can be proven without a server. Only people trusted to decide can
// write here at all, and nobody's removal depends on it (that's in the
// signed logs).

export const CLOCK_SLACK = 5 * 60e3 // how far ahead a clock may be

const split = (k) => { const i = k.lastIndexOf('|'); return [k.slice(0, i), k.slice(i + 1)] }
const isChoice = (c) => c && typeof c === 'object' && Number.isFinite(c.at) && 'v' in c

// Newest first; those still to come last.
function sorted (choices, soon) {
  return choices.sort((a, b) => (a.at > soon) - (b.at > soon) || b.at - a.at || (a.by < b.by ? 1 : -1))
}

function all (map, now) {
  const byWhat = new Map()
  for (const [k, c] of map) {
    if (!isChoice(c)) continue
    const [what, by] = split(k)
    if (!byWhat.has(what)) byWhat.set(what, [])
    byWhat.get(what).push({ v: c.v, at: c.at, by })
  }
  for (const list of byWhat.values()) sorted(list, now + CLOCK_SLACK)
  return byWhat
}

// What counts now: what -> { v, at, by }, without what's been taken back.
export function choices (map, now = Date.now()) {
  const out = new Map()
  for (const [what, [first]] of all(map, now)) if (first.v !== null) out.set(what, first)
  return out
}

// When what counts changes by itself: the first time still to come.
export function nextAt (map, now = Date.now()) {
  let next = Infinity
  for (const c of map.values()) if (isChoice(c) && c.at > now + CLOCK_SLACK) next = Math.min(next, c.at - CLOCK_SLACK)
  return next
}

export function choose (map, what, v, me, now = Date.now()) {
  const known = [...map].filter(([k, c]) => split(k)[0] === what && isChoice(c))
  const latest = Math.max(0, ...known.map(([, c]) => c.at).filter((at) => at <= now + CLOCK_SLACK))
  for (const [k] of known) if (split(k)[1] !== me) map.delete(k)
  map.set(`${what}|${me}`, { v, at: Math.max(now, latest + 1) })
}

// My choices that a newer one, made without knowing of mine, outdid:
// { what, mine, theirs }.
export function outdated (map, me, now = Date.now()) {
  return [...all(map, now)].flatMap(([what, [first, ...rest]]) => {
    const mine = first.at <= now + CLOCK_SLACK && rest.find((c) => c.by === me && c.at <= now + CLOCK_SLACK)
    return mine ? [{ what, mine, theirs: first }] : []
  })
}

export const forget = (map, what, me) => map.delete(`${what}|${me}`)
