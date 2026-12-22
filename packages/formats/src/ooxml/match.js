// Setting a document as it was beside what it is now.

import { diffArrays } from 'diff'

// Which of `was` each of `now` is: the same Yjs item (its id), or else the
// same words (as when a deletion is undone). -1 is new.
export function matchUp (now, was, keyOf) {
  const at = new Map(was.map((u, i) => [u.id, i]))
  const taken = new Set()
  const match = now.map((u) => { const i = at.get(u.id); if (i === undefined || taken.has(i)) return -1; taken.add(i); return i })
  const same = new Map()
  was.forEach((u, i) => { if (!taken.has(i)) { const k = keyOf(u); same.set(k, [...(same.get(k) || []), i]) } })
  now.forEach((u, n) => { if (match[n] < 0) { const i = same.get(keyOf(u))?.shift(); if (i !== undefined) { match[n] = i; taken.add(i) } } })
  return { match, taken }
}

// The longest run of numbers that only go up: what stays where it is.
export function rising (list) {
  const ends = []
  const prev = []
  list.forEach((v, i) => {
    if (v < 0) return
    let lo = 0
    let hi = ends.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[ends[mid]] < v) lo = mid + 1; else hi = mid }
    prev[i] = lo ? ends[lo - 1] : -1
    ends[lo] = i
  })
  const out = new Set()
  for (let i = ends.at(-1) ?? -1; i >= 0; i = prev[i]) out.add(i)
  return out
}

// For each of b, which of a it is (-1: new).
export function align (a, b) {
  const out = new Array(b.length).fill(-1)
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) out[s] = s++
  let e = 0
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) { e++; out[b.length - e] = a.length - e }
  if (a.length - s - e > 0 && b.length - s - e > 0) {
    let i = s
    let j = s
    const parts = diffArrays(a.slice(s, a.length - e), b.slice(s, b.length - e), { maxEditLength: 3000 }) || []
    for (const p of parts) {
      if (p.removed) i += p.count
      else if (p.added) j += p.count
      else for (let k = 0; k < p.count; k++) out[j++] = i++
    }
  }
  return out
}
