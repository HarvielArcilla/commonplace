// Files that are a list of things with ids (events, contacts, a drawing's
// shapes) kept as a Y.Map of Y.Maps: made to say what a newer version of a
// file says, changing only what's different, and compared with what they
// were, to save only that.

import * as Y from 'yjs'
import { diffChars } from 'diff'

const plain = (v) => (v instanceof Y.Text ? v.toString() : v)
const same = (a, b) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

// next: Map(id -> fields). texts: which fields are Y.Text.
export function takeRecords (map, next, { texts = [] } = {}) {
  for (const id of [...map.keys()]) if (!next.has(id)) map.delete(id)
  for (const [id, fields] of next) {
    let r = map.get(id)
    if (!r) map.set(id, r = new Y.Map())
    for (const k of [...r.keys()]) if (!(k in fields)) r.delete(k)
    for (const [k, v] of Object.entries(fields)) {
      if (!texts.includes(k)) { if (!r.has(k) || !same(plain(r.get(k)), v)) r.set(k, v); continue }
      const text = r.get(k)
      if (!(text instanceof Y.Text)) { r.set(k, new Y.Text(v || '')); continue }
      let at = 0
      for (const p of diffChars(text.toString(), v || '')) {
        if (p.added) { text.insert(at, p.value); at += p.value.length } else if (p.removed) text.delete(at, p.value.length)
        else at += p.value.length
      }
    }
  }
}

// { gone: [id], fresh: [{ id, now }], changed: [{ id, was, now, fields }] }:
// fields are the names of those that differ.
export function changedRecords (was, now) {
  const read = (r) => Object.fromEntries([...r.entries()].map(([k, v]) => [k, plain(v)]))
  const out = { gone: [...was.keys()].filter((id) => !now.has(id)), fresh: [], changed: [] }
  for (const [id, r] of now.entries()) {
    const b = was.get(id)
    if (!b) { out.fresh.push({ id, now: read(r) }); continue }
    const [x, y] = [read(b), read(r)]
    const fields = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => !same(x[k], y[k]))
    if (fields.length) out.changed.push({ id, was: x, now: y, fields })
  }
  return out
}
