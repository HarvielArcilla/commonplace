// Files made into other formats: Office and OpenDocument, PDF, and a page to
// read anywhere (reading-page.js).

import { $t, locale } from '@commonplace/words'
import { app, BrowserWindow, dialog } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { PDFDocument } from 'pdf-lib'
import { pageLine, pagePlaces, readPage, PAGE_SIZES } from '@commonplace/docs/page'
import { safeFileName } from '@commonplace/drive'
import { exportCsv } from '@commonplace/sheets/convert'
import { MAX_PPTX_BYTES } from '@commonplace/slides/pptx'
import { tableCsv } from '@commonplace/tables/csv'
import { FORMS, checkTaking, zipFiles } from '../file-forms.js'
import { tablesOf } from '../table-words.js'
import { exportCsv as tasksCsv, exportMarkdown as tasksMarkdown, exportTimes } from '@commonplace/tasks/convert'
import { booklet, forShop, sideBySide } from '../pdf-print.js'
import { plainText, readingPage, picturePages, sheetTables } from '../reading-page.js'

// A header or footer for Chromium's PDF printer, which fills in the page numbers.
function pdfPageLine (text, title, margins, where) {
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  const said = pagePlaces(text)
  const part = (t) => pageLine(t).map((p) => typeof p === 'string' ? esc(p) : p.field === 'page' ? '<span class="pageNumber"></span>' : p.field === 'pages' ? '<span class="totalPages"></span>' : esc(p.field === 'title' ? title : new Date().toLocaleDateString(locale()))).join('')
  return `<div style="width:100%;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:12px;padding:0 ${margins.right}in 0 ${margins.left}in;margin-${where}:${Math.max(0, margins[where] / 2 - 0.24)}in;font-size:9px;color:#8a8f9b;font-family:Georgia,serif"><span>${part(said.left)}</span><span>${part(said.center)}</span><span style="text-align:right">${part(said.right)}</span></div>`
}

// What a page to read a file on holds (reading-page.js): { title, by, html,
// wide }. payload: what the window drew of it (renderer/reading-view.js).
export function pageContents (drive, docId, payload) {
  const file = drive.describe(docId)
  if (!file) throw new Error($t('This file is no longer in your Drive.'))
  const { pages, tables, text } = payload || {}
  const html = pages ? picturePages(pages) : tables ? sheetTables(tables) : text ? plainText(text) : payload?.html
  return { title: file.title || $t('Untitled'), by: drive.me().name, html: html || '', wide: Boolean(pages || tables) }
}

export function registerExporting (handle, main) {
  // An uploaded file as a file to work on together (the upload stays).
  handle('files:convert', async (_e, docId) => {
    const st = main.drive.describe(docId)?.upload
    if (!st?.ready) throw new Error($t('This file isn’t on this computer yet.'))
    if (st.size > MAX_PPTX_BYTES) throw new Error($t('This file is over 200 MB, which is too large to edit here.'))
    const res = await main.importBytes(main.drive.uploads.read(docId, MAX_PPTX_BYTES), st.name, main.drive.describe(docId).folderId, { asked: true })
    if (!res) throw new Error($t('This type of file can’t be edited here.'))
    return res
  })
  handle('file:export', async (_e, docId, format, payload) => {
    const file = main.drive.describe(docId)
    const doc = main.drive.getDoc(docId)
    if (!file || !doc) throw new Error($t('This file is no longer in your Drive.'))
    checkTaking(main.drive, docId)
    if (format === 'md' && file.kind !== 'project') return main.saveAs(file.title, 'md', String(payload.markdown || ''), $t('Markdown'))
    if (FORMS[format]) return main.saveAs(file.title, format, await FORMS[format].make(doc.ydoc, file, payload || {}), FORMS[format].label)
    if (format === 'csv' && file.kind === 'form') return main.saveAs(`${file.title} answers`, 'csv', '\uFEFF' + main.forms.csv(docId), 'CSV')
    if (format === 'csv' && file.kind === 'project') return main.saveAs(file.title, 'csv', '\uFEFF' + tasksCsv(main.drive.workOf(docId), payload.names || {}), 'CSV')
    if (format === 'timesheet' && file.kind === 'project') return main.saveAs($t('{title} timesheet', { title: file.title }), 'csv', '\uFEFF' + exportTimes(main.drive.workOf(docId), payload.names || {}), 'CSV')
    if (format === 'md' && file.kind === 'project') return main.saveAs(file.title, 'md', tasksMarkdown(main.drive.workOf(docId), file.title, payload.names || {}), $t('Markdown'))
    if (format === 'csv' && file.kind === 'table') return main.saveAs(file.title, 'csv', '\uFEFF' + tableCsv(doc.ydoc, payload.tableId, payload.view, tablesOf(main.drive, docId) || undefined), 'CSV')
    if (format === 'csv') return main.saveAs(file.title, 'csv', '\uFEFF' + exportCsv(doc.ydoc, payload.sheetId), 'CSV')
    if (format === 'raw') {
      const name = String(payload.name || file.title || 'untitled.txt')
      const dot = name.lastIndexOf('.')
      return main.saveAs(dot > 0 ? name.slice(0, dot) : name, dot > 0 ? name.slice(dot + 1) : 'txt', String(payload.text ?? ''), $t('File'))
    }
    if (format === 'svg') return main.saveAs(file.title, 'svg', String(payload.svg || ''), $t('SVG image'))
    if (file.kind === 'music') {
      const [ext, label] = { wav: ['wav', $t('Audio (.wav)')], m4a: ['m4a', $t('Audio (.m4a)')], ogg: ['ogg', $t('Audio (.ogg)')], stems: ['zip', $t('Zip of audio files')], mid: ['mid', $t('MIDI file')], dawproject: ['dawproject', 'DAWproject'] }[format]
      return main.saveAs(file.title, ext, Buffer.from(payload.bytes), label)
    }
    if (file.kind === 'solid' && payload.bytes) return main.saveAs(file.title, format, Buffer.from(payload.bytes), { step: $t('STEP model'), '3mf': $t('3D print'), stl: $t('Mesh (STL)'), obj: $t('Mesh (OBJ)'), dxf: $t('AutoCAD drawing'), png: $t('PNG image') }[format])
    if ((file.kind === 'design' || payload.ext) && payload.bytes && file.kind !== 'music') return main.saveAs(file.title, ['mp4', 'webm', 'gif'].includes(payload.ext) ? payload.ext : 'mp4', Buffer.from(payload.bytes), payload.ext === 'gif' ? 'GIF' : $t('Video'))
    if (file.kind === 'paint') return main.saveAs(file.title, format, Buffer.from(payload.bytes), { jpg: $t('JPEG image'), psd: $t('Photoshop file') }[format] || $t('PNG image'))
    if (format === 'png') return main.saveAs(file.title, 'png', Buffer.from(String(payload.png || ''), 'base64'), $t('PNG image'))
    if (format === 'pdf') return main.saveAs((file.kind === 'table' && String(payload.name || '').slice(0, 120)) || file.title, 'pdf', await pdfOf(doc, file, payload), 'PDF')
    throw new Error($t('Can’t export as {format}.', { format }))
  })

  // Several files, in their folders, as one .zip. list: [{ docId, dir }].
  handle('files:zip', async (_e, list, name) => {
    if (!Array.isArray(list) || !list.length) throw new Error($t('Select at least one file.'))
    const { canceled, filePath } = await dialog.showSaveDialog(main.win, {
      defaultPath: path.join(app.getPath('downloads'), safeFileName(`${name || $t('Files')}.zip`)),
      filters: [{ name: $t('Zip archive'), extensions: ['zip'] }]
    })
    if (canceled || !filePath) return null
    const files = list.slice(0, 20000).map((f) => ({ docId: String(f.docId), dir: (f.dir || []).slice(0, 50).map(String) }))
    return { name: path.basename(filePath), ...await zipFiles(main.drive, files, filePath, { progress: (n, of) => main.send('zip:progress', n, of) }) }
  })

  // Prints a page the window laid out (renderer/printable.js), from a hidden
  // window that runs nothing.
  async function printPage (html, options) {
    if (typeof html !== 'string' || !html) throw new Error($t('There’s nothing to print.'))
    const dir = await fs.mkdtemp(path.join(app.getPath('temp'), 'commonplace-print-'))
    const page = new BrowserWindow({ show: false, width: 1180, height: 820, webPreferences: { sandbox: true, javascript: false } })
    try {
      const at = path.join(dir, 'page.html')
      await fs.writeFile(at, html.replace('<head>', `<head><base href="${pathToFileURL(path.join(main.here, '..', 'renderer')).href}/">`))
      await page.loadFile(at)
      return await page.webContents.printToPDF(options)
    } finally {
      page.destroy()
      await fs.rm(dir, { recursive: true, force: true })
    }
  }

  // A file as a PDF. (Documents and slides come laid out by the window.)
  async function pdfOf (doc, file, payload) {
    if (file.kind === 'design') return designPdf(payload)
    // (A drawing: the size of its paper.)
    if (file.kind === 'solid') return printPage(`<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="styles.css"><style>html,body{margin:0;background:#fff}svg{display:block}</style></head><body>${payload.svg}</body></html>`, { pageSize: { width: Math.min(60, payload.width / 25.4), height: Math.min(60, payload.height / 25.4) }, margins: { top: 0, right: 0, bottom: 0, left: 0 }, printBackground: true })
    // (Or a presentation kept as a file, which only the window knows is one.)
    if (file.kind === 'slides' || payload.kind === 'slides') return printPage(payload.page, { pageSize: { width: 13.333, height: 7.5 }, margins: { top: 0, right: 0, bottom: 0, left: 0 }, printBackground: true })
    // (A dashboard: one page, the size it is.)
    if (file.kind === 'dashboard') return printPage(payload.page, { pageSize: { width: Math.min(100, payload.width / 96), height: Math.min(180, payload.height / 96) }, margins: { top: 0, right: 0, bottom: 0, left: 0 }, printBackground: true })
    // (Records, each on the paper its layout says: sizes in mm.)
    if (file.kind === 'table' || file.kind === 'sheet') { const m = payload.margin / 25.4; return printPage(payload.page, { pageSize: { width: payload.w / 25.4, height: payload.h / 25.4 }, margins: { top: m, right: m, bottom: m, left: m }, printBackground: true }) }
    const setup = readPage(doc.ydoc)
    const print = ({ header, footer }) => printPage(payload.page, {
      pageSize: PAGE_SIZES[setup.size].pdf,
      landscape: setup.orientation === 'landscape',
      margins: setup.margins,
      printBackground: true,
      displayHeaderFooter: Boolean(header || footer),
      headerTemplate: pdfPageLine(header, file.title, setup.margins, 'top'),
      footerTemplate: pdfPageLine(footer, file.title, setup.margins, 'bottom')
    })
    if (!setup.first) return print(setup)
    // (The printer has one header for every page: printed twice, and the
    // first page taken from the one that has its own.)
    const [all, one] = [await PDFDocument.load(await print(setup)), await PDFDocument.load(await print(setup.first))]
    const [first] = await all.copyPages(one, [0])
    all.removePage(0)
    all.insertPage(0, first)
    return Buffer.from(await all.save())
  }

  handle('page:pdf', async (_e, docId, payload) => pdfOf(main.drive.getDoc(docId), main.drive.describe(docId), payload || {}))
  // A web page to read the file anywhere (reading-page.js).
  handle('page:save', async (_e, docId, payload, password) => {
    const page = pageContents(main.drive, docId, payload)
    if (!page.html) throw new Error($t('This file contains nothing to read yet.'))
    return main.saveAs(page.title, 'html', readingPage(page, { password: String(password || '') }), $t('Web page'))
  })

  // A design's frames as a PDF, a page each at the frame's size, printed as
  // vector in one go; a publication's then made ready for where it's going.
  async function designPdf ({ frames, faces = '', print = null }) {
    if (!Array.isArray(frames) || !frames.length) throw new Error($t('There’s no frame to export.'))
    const list = frames.slice(0, 1000).map((f) => ({ svg: String(f.svg || ''), w: Math.max(1, Number(f.w) || 1), h: Math.max(1, Number(f.h) || 1) }))
    const sizes = [...new Set(list.map((f) => `${f.w}x${f.h}`))]
    const named = (f) => `s${sizes.indexOf(`${f.w}x${f.h}`)}`
    const css = sizes.map((x, i) => { const [w, h] = x.split('x'); return `@page s${i}{size:${w}px ${h}px;margin:0}` }).join('')
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>${faces}${css}html,body{margin:0}section{break-after:page;overflow:hidden;line-height:0}section:last-child{break-after:auto}svg{display:block}</style></head><body>${list.map((f) => `<section style="page:${named(f)};width:${f.w}px;height:${f.h}px">${f.svg}</section>`).join('')}</body></html>`
    const pdf = await printPage(html, { pageSize: { width: list[0].w / 96, height: list[0].h / 96 }, margins: { top: 0, right: 0, bottom: 0, left: 0 }, printBackground: true, preferCSSPageSize: true })
    if (!print) return pdf
    if (print.shop) return forShop(pdf, { bleed: (Number(print.bleed) || 0) * 0.75, marks: print.marks, black: print.black })
    if (print.fold) return booklet(pdf)
    return print.spreads ? sideBySide(pdf) : pdf
  }
}
