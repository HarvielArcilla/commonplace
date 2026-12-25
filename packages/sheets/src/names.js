// A workbook's own names for places: =SUM(Costs) in place of =SUM(B2:B40).
// Kept as NAME -> a formula, as stored, so a name follows its cells.

import { $t } from '@commonplace/words'
import { a1, parseA1, quoteSheet, toDisplay, toStored } from './formula.js'
import { context, NAMES, sheetList } from './model.js'

const whole = (sheet, { r0, c0, r1, c1 }) => {
  const at = (r, c) => a1(r, c).replace(/([A-Z]+)(\d+)/, '$$$1$$$2')
  return `=${quoteSheet(sheet.name)}!${at(r0, c0)}${r0 === r1 && c0 === c1 ? '' : `:${at(r1, c1)}`}`
}

// [{ name, says, sheetId, r0, c0, r1, c1 }]: says is what it stands for; the
// rest only if that's a place.
export function namesOf (ydoc) {
  const ctx = context(ydoc, sheetList(ydoc)[0]?.id)
  return [...ydoc.getMap(NAMES)].filter(([, v]) => typeof v === 'string').map(([name, v]) => {
    const says = toDisplay(v, ctx).slice(1)
    const m = /^(?:('(?:[^']|'')+'|[^!']+)!)?(\$?[A-Z]+\$?\d+)(?::(?:[^!:]+!)?(\$?[A-Z]+\$?\d+))?$/.exec(says)
    const sheet = m && (m[1] ? ctx.sheets.find((s) => quoteSheet(s.name) === m[1] || s.name === m[1]) : ctx.sheets[0])
    if (!sheet) return { name, says }
    const [p, q] = [parseA1(m[2]), parseA1(m[3] || m[2])]
    return { name, says, sheetId: sheet.id, r0: Math.min(p.r, q.r), c0: Math.min(p.c, q.c), r1: Math.max(p.r, q.r), c1: Math.max(p.c, q.c) }
  }).sort((a, b) => a.name.localeCompare(b.name))
}

// Why something can't be a name, or null.
export function problemWith (name) {
  const n = String(name).trim()
  if (!/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(n) || n.length > 100) return $t('A name starts with a letter and contains only letters, numbers, periods and underscores.')
  if (parseA1(n) || /^R\d*C\d*$/i.test(n) || /^(TRUE|FALSE)$/i.test(n)) return $t('{name} already refers to a cell or a value. Choose another name.', { name: n })
  return null
}

export function setName (ydoc, name, sheetId, rect) {
  const ctx = context(ydoc, sheetId)
  const sheet = ctx.sheets.find((s) => s.id === sheetId)
  if (!sheet || problemWith(name)) return false
  ydoc.getMap(NAMES).set(name.trim().toUpperCase(), toStored(whole(sheet, rect), ctx))
  return true
}

export const deleteName = (ydoc, name) => ydoc.getMap(NAMES).delete(name)

// What changed since a file was read, other than by its cells moving:
// { set: [[name, formula]], gone: [name] }.
export function namesChanged (base, now) {
  const [a, b] = [base.getMap(NAMES), now.getMap(NAMES)]
  const ctx = context(now, sheetList(now)[0]?.id)
  return { set: [...b].filter(([name, v]) => a.get(name) !== v).map(([name, v]) => [name, toDisplay(v, ctx).slice(1)]), gone: [...a.keys()].filter((name) => !b.has(name)) }
}
