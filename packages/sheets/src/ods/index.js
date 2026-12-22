// OpenDocument spreadsheets (.ods, .ots) in and out of commonSheets:
// opened, saved back into the same file, and brought up to date when
// something else changes the file.

import { orDamaged } from '@commonplace/formats/damaged'
import * as Y from 'yjs'
import { blankOdf } from '@commonplace/formats/odf'
import { addSheet, cellKey, context, sheetMap, setWidth, DEFAULT_WIDTH, NAMES } from '../model.js'
import { toStored } from '../formula.js'
import { clearSheets } from '../convert.js'
import { bringUpToDate } from '../take-in.js'
import { workable } from '../xlsx/read.js'
import { attr, findAll } from '@commonplace/formats/odf'
import { Ods, MAX_COLS } from './read.js'
import { saveOds } from './save.js'
import { fromOpenFormula, toOpenFormula } from './formulas.js'

export { saveOds, fromOpenFormula, toOpenFormula }

// Fills a spreadsheet from a file. Returns { left }: what's in it and not
// shown, in words.
export const openOds = orDamaged(async (ydoc, bytes) => {
  const o = await Ods.open(bytes)
  clearSheets(ydoc)
  ydoc.transact(() => {
    const made = o.sheets.map((s) => {
      let [r1, c1] = [-1, -1]
      for (const x of s.cells) { if (x.r > r1) r1 = x.r; if (x.c > c1) c1 = x.c }
      return { s, id: addSheet(ydoc, { name: s.name, rows: Math.max(100, r1 + 21), cols: Math.max(26, c1 + 5) }) }
    })
    if (!made.length) addSheet(ydoc, { name: 'Sheet 1' })
    const ctx = context(ydoc, null)
    for (const n of findAll(o.book, 'table:named-expression').concat(findAll(o.book, 'table:named-range'))) {
      const name = (attr(n, 'table:name') || '').toUpperCase()
      const said = attr(n, 'table:expression') || (attr(n, 'table:cell-range-address') && `[${attr(n, 'table:cell-range-address').replace(/:(?=\$?(?:'[^']*'|[^.]*)\.)/, ':')}]`)
      if (!name || !said || ydoc.getMap(NAMES).has(name)) continue
      const inside = made.find((m) => { for (let u = n.up; u; u = u.up) if (u === m.s.node) return true; return false }) || made[0]
      ydoc.getMap(NAMES).set(name, toStored(fromOpenFormula(said), { ...ctx, sheetId: inside?.id }))
    }
    const lasts = []
    for (const { s, id } of made) {
      const m = sheetMap(ydoc, id)
      const at = ctx.sheets.find((x) => x.id === id)
      const here = { ...ctx, sheetId: id }
      const cells = m.get('cells')
      for (const x of s.cells) {
        const v = toStored(x.input, here)
        const key = cellKey(at.rows[x.r], at.cols[x.c])
        cells.set(key, x.style ? { v, s: x.style } : { v })
        if (x.last !== undefined) lasts.push([cells, key, x.last])
      }
      for (const col of s.cols) {
        const px = o.widthOf(col)
        if (px) for (let c = col.at; c < Math.min(at.cols.length, MAX_COLS, col.at + col.count); c++) if (Math.abs(px - DEFAULT_WIDTH) >= 1) setWidth(ydoc, id, c, Math.max(32, Math.min(800, Math.round(px))))
      }
      const hidden = s.hidden.filter(([r]) => r < at.rows.length)
      if (hidden.length) m.set('hidden', Object.fromEntries(hidden.map(([r, k]) => [at.rows[r], k])))
    }
    // What can't be worked out here keeps the answer the file came with.
    for (const [cells, key, last] of lasts) { const cur = cells.get(key); if (cur && !workable(cur.v, ydoc)) cells.set(key, { ...cur, last }) }
  })
  return { left: [...o.left] }
})

export const updateFromOds = (ydoc, bytes) => bringUpToDate(ydoc, (fresh) => openOds(fresh, bytes))

// A spreadsheet as a new file: its changes from an empty one.
export async function exportOds (ydoc, { title = '' } = {}) {
  const bytes = await blankOdf('ods', { title, content: '<office:automatic-styles></office:automatic-styles><office:body><office:spreadsheet><table:table table:name="empty"><table:table-column/><table:table-row><table:table-cell/></table:table-row></table:table></office:spreadsheet></office:body>' })
  const base = new Y.Doc()
  await openOds(base, bytes)
  return saveOds(bytes, base, ydoc)
}
