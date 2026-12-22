// Which cell of a file is which in the open notebook. A file may give its
// cells no names, so they're told apart by what they say and where they
// are: a cell that something else rewrote stays the same cell.

import { diffArrays } from 'diff'
import { takeRecords } from '@commonplace/core/records'
import { CELLS, allCells, cellsMap } from './model.js'

const newId = () => Math.random().toString(36).slice(2, 10)

// next: the file's cells in order, [{ id?, type, text, ...fields }].
export function takeCells (ydoc, next) {
  const was = allCells(ydoc)
  const ids = pair(was, next)
  // Those still in the same order keep their places; the rest go between.
  const z = new Map(was.map((c) => [c.id, cellsMap(ydoc).get(c.id).get('z')]))
  const kept = new Set(diffArrays(was.map((c) => c.id), ids).filter((p) => !p.added && !p.removed).flatMap((p) => p.value))
  const places = ids.map((id) => (kept.has(id) ? z.get(id) : null))
  for (let i = 0; i < places.length; i++) {
    if (places[i] !== null) continue
    let j = i
    while (j < places.length && places[j] === null) j++
    const from = i ? places[i - 1] : j < places.length ? places[j] - (j - i) - 1 : 0
    const step = j < places.length ? (places[j] - from) / (j - i + 1) : 1
    for (let k = i; k < j; k++) places[k] = from + step * (k - i + 1)
  }
  takeRecords(ydoc.getMap(CELLS), new Map(next.map(({ id, ...fields }, i) => [ids[i], { ...fields, z: places[i] }])), { texts: ['text'] })
}

function pair (was, next) {
  const out = next.map(() => null)
  const free = new Map(was.map((c) => [c.id, c]))
  const use = (i, id) => { out[i] = id; free.delete(id) }
  next.forEach((c, i) => { if (c.id && free.has(c.id)) use(i, c.id) })
  // By what they say.
  const key = (c) => `${c.type}\n${c.text}`
  let [a, b] = [0, 0]
  for (const p of diffArrays(was.map(key), next.map(key))) {
    const n = p.value.length
    if (!p.added && !p.removed) for (let k = 0; k < n; k++) if (out[b + k] === null && free.has(was[a + k].id)) use(b + k, was[a + k].id)
    if (!p.added) a += n
    if (!p.removed) b += n
  }
  // Between those, in order: rewritten where they are.
  const at = new Map(was.map((c, i) => [c.id, i]))
  let from = 0
  next.forEach((c, i) => {
    if (out[i] !== null) { from = Math.max(from, (at.get(out[i]) ?? -1) + 1); return }
    const until = at.get(out.slice(i).find((id) => at.has(id))) ?? was.length
    for (let k = from; k < until; k++) if (free.has(was[k].id) && was[k].type === c.type) { use(i, was[k].id); from = k + 1; return }
  })
  const taken = new Set([...was.map((c) => c.id), ...out.filter(Boolean)])
  return out.map((id, i) => {
    if (id) return id
    const own = next[i].id && !taken.has(next[i].id) ? next[i].id : newId()
    taken.add(own)
    return own
  })
}
