// Excel workbooks in and out of commonSheets: opened (openXlsx), saved back
// into the same file (saveXlsx), and brought up to date when something else
// changed the file (updateFromXlsx).

import { orDamaged } from '@commonplace/formats/damaged'
import JSZip from 'jszip'
import * as Y from 'yjs'
import { addSheet } from '../model.js'
import { bringUpToDate } from '../take-in.js'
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
export const openXlsx = orDamaged(async (ydoc, bytes) => {
  const book = await Book.open(bytes)
  clearSheets(ydoc)
  return fillFromBook(ydoc, book)
})

export const updateFromXlsx = (ydoc, bytes) => bringUpToDate(ydoc, (fresh) => openXlsx(fresh, bytes))
