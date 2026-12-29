// Locked cells: ones people have agreed not to change, kept among the
// sheet's rules (rules.js) as { kind: 'lock', range, open: [ranges left out
// of it], owners: whether only whoever owns the file may unlock them, by }.
//
// Like a check, a lock can't stop somebody else's computer from writing
// anything: it stops this app from doing it (hands.js), so nothing is
// changed by mistake. Who may change a file at all is up to its sharing.

import { $t } from '@commonplace/words'
import { sheetList } from './model.js'
import { addRule, deleteRule, inRange, resolveRange, rulesFor, storeRange } from './rules.js'
import { overlap } from './merges.js'
import { a1 } from './formula.js'

export { deleteRule as unlock }

// sheet: { id, rows, cols }. [{ id, rule, at, open: [rectangles] }]
export const locksOn = (ydoc, sheet) => rulesFor(ydoc, sheet.id, 'lock').map(({ id, ...rule }) => ({ id, rule, at: resolveRange(sheet, rule.range), open: (Array.isArray(rule.open) ? rule.open : []).map((x) => resolveRange(sheet, x)).filter(Boolean) })).filter((x) => x.at)

// Whether all of a rectangle is within some others.
function covered (rect, list) {
  for (const x of list) {
    if (!overlap(x, rect)) continue
    // What's left of it round that one.
    const rest = [
      rect.r0 < x.r0 && { ...rect, r1: x.r0 - 1 },
      rect.r1 > x.r1 && { ...rect, r0: x.r1 + 1 },
      rect.c0 < x.c0 && { r0: Math.max(rect.r0, x.r0), r1: Math.min(rect.r1, x.r1), c0: rect.c0, c1: x.c0 - 1 },
      rect.c1 > x.c1 && { r0: Math.max(rect.r0, x.r0), r1: Math.min(rect.r1, x.r1), c0: x.c1 + 1, c1: rect.c1 }
    ].filter(Boolean)
    return rest.every((r) => covered(r, list.filter((y) => y !== x)))
  }
  return false
}

// The lock on any of these cells, or null.
export const lockOn = (locks, rect) => locks.find((x) => {
  if (!overlap(x.at, rect)) return false
  const part = { r0: Math.max(rect.r0, x.at.r0), c0: Math.max(rect.c0, x.at.c0), r1: Math.min(rect.r1, x.at.r1), c1: Math.min(rect.c1, x.at.c1) }
  return !covered(part, x.open)
}) || null

export class Locked extends Error { constructor (words) { super(words); this.name = 'Locked' } }

// Throws if any of a rectangle is locked.
export function guard (ydoc, sheetId, rect) {
  const sheet = sheetList(ydoc).find((s) => s.id === sheetId)
  const locks = sheet ? locksOn(ydoc, sheet) : []
  if (!locks.length || !lockOn(locks, rect)) return
  const one = rect.r0 === rect.r1 && rect.c0 === rect.c1
  throw new Locked(one ? $t('{cell} is locked. To change it, unlock it first under Data › Locked cells.', { cell: a1(rect.r0, rect.c0) }) : $t('Some of these cells are locked. To change them, unlock them first under Data › Locked cells.'))
}

// whole: the rest of the sheet, rather than these cells.
export function lockCells (ydoc, sheet, rect, { whole = false, owners = false, by = null } = {}) {
  const all = { r0: 0, c0: 0, r1: sheet.rows.length - 1, c1: sheet.cols.length - 1 }
  return addRule(ydoc, { sheet: sheet.id, kind: 'lock', range: storeRange(sheet, whole ? all : rect), ...(whole && rect ? { open: [storeRange(sheet, rect)] } : {}), ...(owners ? { owners: true } : {}), by })
}
// Leaves some cells out of a lock.
export function openCells (ydoc, sheet, id, rect) {
  const map = ydoc.getMap('sheetRules')
  const rule = map.get(id)
  if (rule?.kind === 'lock') map.set(id, { ...rule, open: [...(rule.open || []), storeRange(sheet, rect)] })
}
export const isLocked = (locks, r, c) => locks.some((x) => inRange(x.at, r, c) && !x.open.some((o) => inRange(o, r, c)))
