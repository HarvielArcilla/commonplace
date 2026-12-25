// OpenDocument spreadsheets (.ods, .ots) in and out of commonSheets:
// opened, saved back into the same file, and brought up to date when
// something else changes the file.

import { $t } from '@commonplace/words'
import { orDamaged } from '@commonplace/formats/damaged'
import * as Y from 'yjs'
import { blankOdf } from '@commonplace/formats/odf'
import { addSheet, cellKey, context, sheetMap, setWidth, DEFAULT_WIDTH, NAMES } from '../model.js'
import { toStored } from '../formula.js'
import { storeRange } from '../rules.js'
import { isPicture, MERGES, PICTURES } from '../merges.js'
import { clearSheets } from '../convert.js'
import { bringUpToDate } from '../take-in.js'
import { workable } from '../xlsx/read.js'
import { attr, findAll } from '@commonplace/formats/odf'
import { Ods, MAX_COLS } from './read.js'
import { saveOds } from './save.js'
import { fromOpenFormula, toOpenFormula } from './formulas.js'

const MAX_PICTURES = 40 * 1024 * 1024 // of them all, as text

export { saveOds, fromOpenFormula, toOpenFormula }

// Fills a spreadsheet from a file. Returns { left }: what's in it and not
// shown, in words.
export const openOds = orDamaged(async (ydoc, bytes) => {
  const o = await Ods.open(bytes)
  let pictured = 0
  for (const s of o.sheets) {
    for (const p of s.pictures) {
      const type = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', bmp: 'bmp' }[/\.(\w+)$/.exec(p.href)?.[1]?.toLowerCase()]
      const file = type && o.odf.zip.file(p.href.replace(/^\.\//, ''))
      const src = file && `data:image/${type};base64,${await file.async('base64')}`
      if (src && isPicture(src) && (pictured += src.length) <= MAX_PICTURES) p.src = src; else o.left.add('pictures')
    }
    s.pictures = s.pictures.filter((p) => p.src)
  }
  clearSheets(ydoc)
  ydoc.transact(() => {
    const made = o.sheets.map((s) => {
      let [r1, c1] = [-1, -1]
      for (const x of s.cells) { if (x.r > r1) r1 = x.r; if (x.c > c1) c1 = x.c }
      for (const x of [...s.merges, ...s.pictures.map((p) => ({ r1: p.r, c1: p.c }))]) { r1 = Math.max(r1, Math.min(x.r1, 20000)); c1 = Math.max(c1, Math.min(x.c1, 1000)) }
      return { s, id: addSheet(ydoc, { name: s.name, rows: Math.max(100, r1 + 21), cols: Math.max(26, c1 + 5) }) }
    })
    if (!made.length) addSheet(ydoc, { name: $t('Sheet 1') })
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
      for (const x of s.merges) {
        const range = { ...x, r1: Math.min(x.r1, at.rows.length - 1), c1: Math.min(x.c1, at.cols.length - 1) }
        if (at.rows[x.r0] && at.cols[x.c0] && (range.r1 > x.r0 || range.c1 > x.c0)) ydoc.getMap(MERGES).set(`${id}:${at.rows[x.r0]}:${at.cols[x.c0]}`, { sheet: id, range: storeRange(at, range), created: 0 })
      }
      // (Named for where it is in the file, so saving finds it again: save.js.)
      for (const p of s.pictures) if (at.rows[p.r] && at.cols[p.c]) ydoc.getMap(PICTURES).set(`o${made.findIndex((x) => x.id === id)}r${p.r}c${p.c}n${p.nth}`, { sheet: id, at: { row: at.rows[p.r], col: at.cols[p.c] }, w: p.w, h: p.h, src: p.src, alt: p.alt, created: 0 })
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
