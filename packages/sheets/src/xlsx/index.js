// Excel workbooks in and out of commonSheets: opened (openXlsx), saved back
// into the same file (saveXlsx), and brought up to date when something else
// changed the file (updateFromXlsx).

import JSZip from 'jszip'
import * as Y from 'yjs'
import { addSheet, cellKey, deleteSheet, insertCols, insertRows, sheetList, sheetMap, context, CHARTS, NAMES, SHEETS, TABLES } from '../model.js'
import { toDisplay, toStored } from '../formula.js'
import { RULES } from '../rules.js'
import { clearSheets } from '../convert.js'
import { Book } from './book.js'
import { fillFromBook } from './read.js'
import { saveXlsx } from './save.js'

export { saveXlsx }

// A spreadsheet as a new workbook: its changes from an empty one.
export async function exportXlsx (ydoc) {
  const zip = new JSZip()
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pkg = 'http://schemas.openxmlformats.org/package/2006'
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const put = (path, text) => zip.file(path, text, { createFolders: false })
  put('[Content_Types].xml', `${head}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`)
  put('_rels/.rels', `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  put('xl/workbook.xml', `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="empty" sheetId="1" r:id="rId1"/></sheets></workbook>`)
  put('xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`)
  put('xl/worksheets/sheet1.xml', `${head}<worksheet xmlns="${main}"><sheetData/></worksheet>`)
  put('xl/styles.xml', `${head}<styleSheet xmlns="${main}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`)
  const empty = new Y.Doc()
  addSheet(empty, { name: 'empty', rows: 1, cols: 1 })
  return saveXlsx(await zip.generateAsync({ type: 'nodebuffer' }), empty, ydoc)
}

// Fills a spreadsheet from a workbook. Returns { left }: how many charts,
// pictures and pivot tables are in it but aren't shown.
export async function openXlsx (ydoc, bytes) {
  const book = await Book.open(bytes)
  clearSheets(ydoc)
  return fillFromBook(ydoc, book)
}

// Makes a document that was read from a workbook say what a newer version
// of the workbook says, place by place, changing only what's different (so
// what others are doing meanwhile merges with it).
export async function updateFromXlsx (ydoc, bytes) {
  const fresh = new Y.Doc()
  await openXlsx(fresh, bytes)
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
      for (const name of [RULES, CHARTS, TABLES]) {
        const [x, y] = [fresh.getMap(name), ydoc.getMap(name)]
        for (const [k, v] of [...y]) if (v?.sheet === id && x.get(k)?.sheet !== n.id) y.delete(k)
        for (const [k, v] of x) {
          if (v.sheet !== n.id) continue
          set(y, k, { ...v, sheet: id, range: { rows: line(v.range.rows, n.rows, at.rows), cols: line(v.range.cols, n.cols, at.cols) }, ...(v.at ? { at: { row: rows.get(v.at.row), col: cols.get(v.at.col) } } : {}) })
        }
      }
    }
  }, 'disk')
}
