// A spreadsheet whose file was changed by something else.

import * as Y from 'yjs'
import { addSheet, cellKey, deleteSheet, insertCols, insertRows, sheetList, sheetMap, context, CHARTS, NAMES, SHEETS, TABLES } from './model.js'
import { toDisplay, toStored } from './formula.js'
import { RULES, storeRange } from './rules.js'
import { MERGES, PICTURES, mergesOn } from './merges.js'

// open(fresh) fills an empty document from the newer version.
//
// Makes a document that was read from a workbook say what a newer version
// of the workbook says, place by place, changing only what's different (so
// what others are doing meanwhile merges with it).
export async function bringUpToDate (ydoc, open) {
  const fresh = new Y.Doc()
  await open(fresh)
  const news = sheetList(fresh)
  ydoc.transact(() => {
    for (const s of sheetList(ydoc)) if (!news.some((n) => n.name === s.name) && sheetList(ydoc).length > 1) deleteSheet(ydoc, s.id)
    const to = new Map() // sheet there -> sheet here
    news.forEach((n, i) => {
      const have = sheetList(ydoc).find((s) => s.name === n.name)
      const id = have?.id || addSheet(ydoc, { name: n.name, rows: n.rows.length, cols: n.cols.length, at: i })
      const cur = sheetList(ydoc).find((s) => s.id === id)
      if (cur.rows.length < n.rows.length) insertRows(ydoc, id, cur.rows.length, n.rows.length - cur.rows.length)
      if (cur.cols.length < n.cols.length) insertCols(ydoc, id, cur.cols.length, n.cols.length - cur.cols.length)
      to.set(n.id, id)
    })
    const order = ydoc.getArray(SHEETS)
    const want = news.map((n) => to.get(n.id))
    if (order.toArray().join() !== want.join()) { order.delete(0, order.length); order.push(want) }
    const there = context(fresh, null)
    const here = context(ydoc, null)
    const set = (map, key, v) => { if (JSON.stringify(map.get(key)) !== JSON.stringify(v)) { if (v === undefined) map.delete(key); else map.set(key, v) } }
    const names = ydoc.getMap(NAMES)
    const said = (v, ctx, id) => toDisplay(v, { ...ctx, sheetId: id })
    for (const k of new Set([...names.keys(), ...fresh.getMap(NAMES).keys()])) { const v = fresh.getMap(NAMES).get(k); set(names, k, v && toStored(said(v, there, news[0].id), { ...here, sheetId: want[0] })) }
    const line = (ends, a, b) => ends && ends.map((x) => b[a.indexOf(x)])
    for (const n of news) {
      const id = to.get(n.id)
      const at = here.sheets.find((s) => s.id === id)
      const a = sheetMap(fresh, n.id)
      const b = sheetMap(ydoc, id)
      const rows = new Map(n.rows.map((x, i) => [x, at.rows[i]]))
      const cols = new Map(n.cols.map((x, i) => [x, at.cols[i]]))
      const seen = new Set()
      for (const [key, cell] of a.get('cells')) {
        const [r, c] = key.split(':')
        const k = cellKey(rows.get(r), cols.get(c))
        seen.add(k)
        const old = b.get('cells').get(k)
        const v = said(cell.v, there, n.id)
        const next = { ...cell, v: old && said(old.v, here, id) === v ? old.v : toStored(v, { ...here, sheetId: id }) }
        set(b.get('cells'), k, next)
      }
      for (const k of [...b.get('cells').keys()]) if (!seen.has(k)) b.get('cells').delete(k)
      n.cols.forEach((c, i) => set(b.get('widths'), at.cols[i], a.get('widths').get(c)))
      set(b, 'freeze', a.get('freeze'))
      const hidden = a.get('hidden')
      set(b, 'hidden', hidden && Object.fromEntries(Object.entries(hidden).map(([k, v]) => [rows.get(k), v])))
      const merges = ydoc.getMap(MERGES)
      const want = new Map(mergesOn(fresh, n).map((m) => [`${id}:${at.rows[m.r0]}:${at.cols[m.c0]}`, storeRange(at, m)]))
      for (const [k, m] of [...merges]) if (m?.sheet === id && !want.has(k)) merges.delete(k)
      for (const [k, range] of want) if (JSON.stringify(merges.get(k)?.range) !== JSON.stringify(range)) merges.set(k, { sheet: id, range, created: 0 })
      for (const name of [RULES, CHARTS, TABLES, PICTURES]) {
        const [x, y] = [fresh.getMap(name), ydoc.getMap(name)]
        for (const [k, v] of [...y]) if (v?.sheet === id && x.get(k)?.sheet !== n.id) y.delete(k)
        for (const [k, v] of x) {
          if (v.sheet !== n.id) continue
          set(y, k, { ...v, sheet: id, ...(v.range ? { range: { rows: line(v.range.rows, n.rows, at.rows), cols: line(v.range.cols, n.cols, at.cols) } } : {}), ...(v.at ? { at: { row: rows.get(v.at.row), col: cols.get(v.at.col) } } : {}) })
        }
      }
    }
  }, 'disk')
}
