// Records whose fields merge one by one, in a single shared map:
//
//   '<id>.<field>': value
//
// Each field stands alone, so two people changing different things about one
// record never collide, and the last change to the same thing wins. A record
// needs no making first: it's there once a field is. (A Y.Map for each
// record would merge the same way, but someone changing a record while
// another takes it out would bring back half of one unseen. Here what's left
// is told apart by the field every whole record has: see `whole`.)
// docs/CRDTS.md says which files keep what this way.

export const newId = () => Math.random().toString(36).slice(2, 10)

// All of them: Map(id -> { field: value }). whole: the field a record isn't
// one without.
export function gather (map, whole = null) {
  const out = new Map()
  for (const [key, value] of map.entries()) {
    const dot = key.indexOf('.')
    if (dot < 1) continue
    const id = key.slice(0, dot)
    let record = out.get(id)
    if (!record) out.set(id, (record = {}))
    record[key.slice(dot + 1)] = value
  }
  if (whole) for (const [id, r] of out) if (r[whole] == null) out.delete(id)
  return out
}

// Writes what's different. (undefined or null: not there any more.)
export function put (map, id, fields) {
  for (const [k, value] of Object.entries(fields)) {
    const key = `${id}.${k}`
    if (value == null) { if (map.has(key)) map.delete(key) } else if (map.get(key) !== value) map.set(key, value)
  }
}

export function drop (map, id) {
  for (const key of [...map.keys()]) if (key.startsWith(`${id}.`)) map.delete(key)
}

// Records in order, by a number each has (`order`). Two people putting
// something in the same place get the same order on both computers.
export const inOrder = (records) => records.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))

// A number between two others, or null when there's no room left between
// them (after some fifty moves into one gap): then number them all again.
export function between (a, b) {
  const [lo, hi] = [a ?? (b ?? 0) - 2, b ?? (a ?? 0) + 2]
  const mid = (lo + hi) / 2
  return mid > lo && mid < hi ? mid : null
}

// Moves a record to just before another (null: to the end), writing one
// number where it can. records: in order, [{ id, order }].
export function reorder (map, records, id, before = null) {
  const rest = records.filter((r) => r.id !== id)
  const found = before == null ? -1 : rest.findIndex((r) => r.id === before)
  const i = found < 0 ? rest.length : found
  const at = between(rest[i - 1]?.order, rest[i]?.order)
  if (at != null) { put(map, id, { order: at }); return }
  rest.splice(i, 0, { id })
  rest.forEach((r, n) => put(map, r.id, { order: n }))
}
