// Cells merged into one, and pictures placed on a sheet.
//
//   ydoc.getMap('sheetMerges')    '<sheet>:<row>:<col>' (its top-left cell)
//       -> { sheet, range, created }: range as in rules.js, by its ends, so
//       a row put in the middle of one is in it
//   ydoc.getMap('sheetPictures')  id -> { sheet, at: { row, col }, w, h,
//       src (a data URL), alt, created }
//
// What's in a merged cell is what its top-left cell holds. Two people can
// merge cells that overlap at once; the one made first counts.

import { cleanFrom } from '@commonplace/core/embed'
import { newId } from '@commonplace/core/ids'
import { resolveRange, stamp, storeRange } from './rules.js'

export const MERGES = 'sheetMerges'
export const PICTURES = 'sheetPictures'

export const overlap = (a, b) => a.r0 <= b.r1 && b.r0 <= a.r1 && a.c0 <= b.c1 && b.c0 <= a.c1

const everyMerge = (ydoc, sheet) => [...ydoc.getMap(MERGES)].filter(([, m]) => m?.sheet === sheet.id)
  .map(([id, m]) => ({ id, created: m.created || 0, at: m.range?.rows && m.range?.cols ? resolveRange(sheet, m.range) : null }))
  .filter((m) => m.at && (m.at.r1 > m.at.r0 || m.at.c1 > m.at.c0))
  .sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1))

// The merged cells on a sheet ({ id, rows, cols }): [{ id, r0, c0, r1, c1 }].
export function mergesOn (ydoc, sheet) {
  const all = everyMerge(ydoc, sheet)
  // (By the rows they start in, so a sheet with thousands isn't compared
  // one with every other.)
  const kept = []
  const rows = new Map()
  for (const { id, at } of all) {
    let clash = false
    const buckets = []
    for (let b = at.r0 >> 6; b <= at.r1 >> 6 && !clash; b++) { const list = rows.get(b) || []; clash = list.some((x) => overlap(x, at)); buckets.push(b) }
    if (clash) continue
    const m = { id, ...at }
    kept.push(m)
    for (const b of buckets) rows.set(b, [...(rows.get(b) || []), m])
  }
  return kept
}

// A rectangle grown to take in whole any merged cell it touches.
export function grown (rect, merges) {
  let out = rect
  for (let again = true; again;) {
    again = false
    for (const m of merges) {
      if (!overlap(out, m) || (m.r0 >= out.r0 && m.r1 <= out.r1 && m.c0 >= out.c0 && m.c1 <= out.c1)) continue
      out = { r0: Math.min(out.r0, m.r0), c0: Math.min(out.c0, m.c0), r1: Math.max(out.r1, m.r1), c1: Math.max(out.c1, m.c1) }
      again = true
    }
  }
  return out
}

// (Only where it is: what's in the other cells is for whoever asks to say.)
export function mergeCells (ydoc, sheet, rect) {
  const at = grown(rect, mergesOn(ydoc, sheet))
  const map = ydoc.getMap(MERGES)
  ydoc.transact(() => {
    unmergeCells(ydoc, sheet, at)
    if (at.r1 > at.r0 || at.c1 > at.c0) map.set(`${sheet.id}:${sheet.rows[at.r0]}:${sheet.cols[at.c0]}`, { sheet: sheet.id, range: storeRange(sheet, at), created: stamp() })
  })
  return at
}
export function unmergeCells (ydoc, sheet, rect) {
  const gone = mergesOn(ydoc, sheet).filter((m) => overlap(m, rect))
  // (With any under them that another's was made before.)
  ydoc.transact(() => { for (const m of everyMerge(ydoc, sheet)) if ([rect, ...gone].some((x) => overlap(m.at, x))) ydoc.getMap(MERGES).delete(m.id) })
  return gone.length
}

// Rows or columns are about to go: a merged cell that ends in one ends in
// what's left of it. kind: 'rows' | 'cols'; from, n: which.
export function shrinkMerges (ydoc, sheet, kind, from, n) {
  const map = ydoc.getMap(MERGES)
  const [a, b] = kind === 'rows' ? ['r0', 'r1'] : ['c0', 'c1']
  const last = from + n - 1
  for (const m of mergesOn(ydoc, sheet)) {
    if (m[b] < from || m[a] > last || (m[a] < from && m[b] > last)) continue
    const created = map.get(m.id).created
    const to = { ...m, [a]: m[a] >= from ? last + 1 : m[a], [b]: m[b] <= last ? from - 1 : m[b] }
    map.delete(m.id)
    if (to[a] <= to[b] && (to.r1 > to.r0 || to.c1 > to.c0)) map.set(`${sheet.id}:${sheet.rows[to.r0]}:${sheet.cols[to.c0]}`, { sheet: sheet.id, range: storeRange(sheet, to), created })
  }
}

// ---- pictures ------------------------------------------------------------------------

export const MAX_PICTURE = 6 * 1024 * 1024 // as text, in the file
const size = (n, least, most) => Math.max(least, Math.min(most, Math.round(Number(n)) || least))

export function addPicture (ydoc, sheet, { r, c, w, h, src, alt = '', from = null }) {
  if (!isPicture(src)) return null
  const id = newId()
  ydoc.getMap(PICTURES).set(id, { sheet: sheet.id, at: { row: sheet.rows[Math.min(r, sheet.rows.length - 1)], col: sheet.cols[Math.min(c, sheet.cols.length - 1)] }, w: size(w, 8, 4000), h: size(h, 8, 4000), src, alt: String(alt).slice(0, 500), created: stamp(), ...(from ? { from } : {}) })
  return id
}
export function updatePicture (ydoc, id, patch) {
  const cur = ydoc.getMap(PICTURES).get(id)
  if (cur) ydoc.getMap(PICTURES).set(id, { ...cur, ...patch, w: size(patch.w ?? cur.w, 8, 4000), h: size(patch.h ?? cur.h, 8, 4000) })
}
export const deletePicture = (ydoc, id) => ydoc.getMap(PICTURES).delete(id)
// Those from another file say so (core/embed.js).
export const allPictures = (ydoc) => [...ydoc.getMap(PICTURES)].filter(([, p]) => isPicture(p?.src)).map(([id, p]) => ({ id, from: cleanFrom(p.from) }))
export const isPicture = (src) => typeof src === 'string' && src.length <= MAX_PICTURE && /^data:image\/(png|jpeg|gif|webp|bmp);base64,[A-Za-z0-9+/=]+$/.test(src)
export const picturesOn = (ydoc, sheetId) => [...ydoc.getMap(PICTURES)].filter(([, p]) => p?.sheet === sheetId && isPicture(p.src)).map(([id, p]) => ({ ...p, id })).sort((a, b) => (a.created || 0) - (b.created || 0))
