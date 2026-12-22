// A spreadsheet as it was beside what it is now: what moved, and which
// cells say, look like or work out to something else. Saving into a file
// (xlsx/save.js, ods/save.js) starts from this.

import { sheetList, sheetMap, context, evaluatorFor } from './model.js'

export const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
export const sorted = (o) => (o ? Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))) : null)

// nameOf(sheet, all): the sheet's name as the file will have it.
//   moves    sheet name (lower case) -> { name (null: gone), row, col:
//            old index -> new, -1 if it's gone; undefined if none moved }
//   changes  sheet id -> Map(row -> Map(col -> { cell, was, content, style,
//            value })): value is a formula's new answer
export function whatChanged (base, now, nameOf) {
  const was = sheetList(base)
  const is = sheetList(now)
  const wasBy = new Map(was.map((s) => [s.id, s]))
  const isBy = new Map(is.map((s) => [s.id, s]))
  const moves = new Map()
  let moved = false
  for (const s of was) {
    const to = isBy.get(s.id)
    if (!to) { moves.set(s.name.toLowerCase(), { name: null }); moved = true; continue }
    // (The very last row or column a sheet can have stays the last.)
    const line = (a, b, end) => {
      if (a.length === b.length && a.every((id, i) => id === b[i])) return undefined
      const at = new Map(b.map((id, i) => [id, i]))
      return (i) => (i < a.length ? at.get(a[i]) ?? -1 : i >= end ? i : i + b.length - a.length)
    }
    const m = { name: nameOf(to, is), row: line(s.rows, to.rows, 1048575), col: line(s.cols, to.cols, 16383) }
    if (m.row || m.col || m.name !== s.name) moved = true
    moves.set(s.name.toLowerCase(), m)
  }

  const evWas = evaluatorFor(base)
  const evNow = evaluatorFor(now)
  const ctx = context(now, null)
  const changes = new Map() // sheet id -> Map(row -> Map(col -> { cell, content, style, value }))
  for (const s of is) {
    const map = new Map()
    changes.set(s.id, map)
    const old = wasBy.get(s.id)
    const cells = sheetMap(now, s.id).get('cells')
    const before = old ? sheetMap(base, s.id).get('cells') : new Map()
    const rowAt = new Map(s.rows.map((id, i) => [id, i]))
    const colAt = new Map(s.cols.map((id, i) => [id, i]))
    const oldRow = new Map((old?.rows || []).map((id, i) => [id, i]))
    const oldCol = new Map((old?.cols || []).map((id, i) => [id, i]))
    const note = (key, change) => {
      const [row, col] = key.split(':')
      const r = rowAt.get(row)
      const c = colAt.get(col)
      if (r === undefined || c === undefined) return
      if (!map.has(r)) map.set(r, new Map())
      map.get(r).set(c, change)
    }
    for (const [key, cell] of cells) {
      const b = before.get(key)
      const content = (b?.v ?? '') !== (cell.v ?? '')
      const style = !same(sorted(b?.s), sorted(cell.s))
      if (content || style) { note(key, { cell, was: b, content, style }); continue }
      // The same formula, with a new answer.
      if (String(cell.v).startsWith('=') && old) {
        const [row, col] = key.split(':')
        const x = evWas(s.id, oldRow.get(row), oldCol.get(col))
        const y = evNow(s.id, rowAt.get(row), colAt.get(col))
        if (!same(x?.code ?? x, y?.code ?? y) && !evNow.borrowed(s.id, rowAt.get(row), colAt.get(col))) note(key, { cell, was: b, value: true })
      }
    }
    for (const [key, b] of before) if (!cells.has(key)) note(key, { cell: null, was: b, content: true, style: Boolean(b.s) })
  }
  // (Nothing but answers that change by themselves, like RAND's: nothing.)
  if (!moved && is.length === was.length && ![...changes.values()].some((m) => [...m.values()].some((r) => [...r.values()].some((x) => !x.value)))) for (const m of changes.values()) m.clear()
  return { was, is, wasBy, isBy, moves, moved, changes, ctx, evNow }
}
