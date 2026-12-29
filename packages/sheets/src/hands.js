// What people do to a sheet, by hand or through an assistant: the same as
// in model.js, ranges.js and merges.js, unless the cells are locked
// (locks.js). What the app does itself (opening, saving, taking in what
// another program changed) goes there directly.

import { $t } from '@commonplace/words'
import * as m from './model.js'
import * as ranges from './ranges.js'
import * as merges from './merges.js'
import { typeCell as typed } from './typed.js'
import { guard, Locked, locksOn } from './locks.js'

const FAR = 1e9
const cell = (r, c) => ({ r0: r, c0: c, r1: r, c1: c })
const guarded = (fn, where) => (ydoc, sheetId, ...rest) => { for (const rect of [where(...rest)].flat()) guard(ydoc, sheetId, rect); return fn(ydoc, sheetId, ...rest) }

export const setCell = guarded(m.setCell, cell)
export const typeCell = guarded(typed, cell)
export const styleRange = guarded(m.styleRange, (rect) => rect)
export const clearRange = guarded(m.clearRange, (rect) => rect)
export const deleteRows = guarded(m.deleteRows, (at, n = 1) => ({ r0: at, r1: at + n - 1, c0: 0, c1: FAR }))
export const deleteCols = guarded(m.deleteCols, (at, n = 1) => ({ c0: at, c1: at + n - 1, r0: 0, r1: FAR }))
// (Not between locked cells: they'd be moved apart, and the new ones locked.)
const between = (fn, kind) => (ydoc, sheetId, at, n) => {
  const sheet = m.sheetList(ydoc).find((s) => s.id === sheetId)
  const [a, b] = kind === 'rows' ? ['r0', 'r1'] : ['c0', 'c1']
  const lock = sheet && locksOn(ydoc, sheet).find((x) => at > x.at[a] && at <= x.at[b])
  if (lock) throw new Locked(kind === 'rows' ? $t('Rows can’t be added between locked cells. Unlock them first under Data › Locked cells.') : $t('Columns can’t be added between locked cells. Unlock them first under Data › Locked cells.'))
  return fn(ydoc, sheetId, at, n)
}
export const insertRows = between(m.insertRows, 'rows')
export const insertCols = between(m.insertCols, 'cols')
export const sortRange = guarded(m.sortRange, (rect) => rect)
export const fillRange = guarded(ranges.fillRange, (_from, to) => to)
export const pasteCopy = guarded(ranges.pasteCopy, (at, clip, { turned = false } = {}) => { const [h, w] = turned ? [clip.rows[0].length, clip.rows.length] : [clip.rows.length, clip.rows[0].length]; return { r0: at.r0, c0: at.c0, r1: Math.max(at.r1, at.r0 + h - 1), c1: Math.max(at.c1, at.c0 + w - 1) } })
export const removeRepeats = guarded(ranges.removeRepeats, (rect) => rect)
export const replaceCells = guarded(ranges.replaceCells, (cells) => cells.map(([r, c]) => cell(r, c)))
export function splitColumn (ydoc, sheetId, at, separator, how = {}) {
  if (!how.only) { const { cols } = ranges.splitColumn(ydoc, sheetId, at, separator, { only: true }); guard(ydoc, sheetId, { ...at, c1: at.c0 + Math.max(1, cols) - 1 }) }
  return ranges.splitColumn(ydoc, sheetId, at, separator, how)
}
export function mergeCells (ydoc, sheet, rect) { guard(ydoc, sheet.id, rect); return merges.mergeCells(ydoc, sheet, rect) }
export function unmergeCells (ydoc, sheet, rect) { guard(ydoc, sheet.id, rect); return merges.unmergeCells(ydoc, sheet, rect) }
