// Looking at files the apps here don't edit (viewers.js): tables, databases,
// pictures, models, archives.

import { $t, locale } from '@commonplace/words'
import { dialog, app } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { decodeText, looksLikeText, readSource } from '@commonplace/code'
import { fileKind, safeFileName } from '@commonplace/drive'
import { listArchive, openArchive, readEntry } from '@commonplace/formats/archive'
import { unzipTo, zipIndex } from '@commonplace/formats/unzip'
import { readDxf } from '@commonplace/formats/drawing'
import { orDamaged } from '@commonplace/formats/damaged'
import { readPlaces } from '@commonplace/formats/geo'
import { subtitlesFor, parseSubtitles } from '@commonplace/formats/subtitles'
import { readNotebook } from '@commonplace/notebook/ipynb'
import { importCsv } from '@commonplace/sheets/convert'
import { MOST_ROWS } from '@commonplace/dashboard/rows'
import { MOST, bring } from '../bring.js'
import { checkTaking } from '../file-forms.js'
import { viewerFor, VIEWABLE } from '../file-stream.js'
import { MAX_VIEW_BYTES, viewTables, tableRows, readPicture, readComic, readApplePreview, viewerKind } from '../viewers.js'

export function registerViewing (handle, main) {
  const MAX_SHEET_ROWS = 10000
  const MAX_SHEET_CELLS = 200000
  // Files shown by viewers.js, an upload ({ docId }) or a file here ({ rootId, rel }).
  const ARCHIVE_AS = { tgz: 'tar', tbz2: 'tar', tbz: 'tar', txz: 'tar' }
  // (src.entry: a file inside that archive.)
  const viewSource = async (src) => {
    const s = fileSource(src)
    if (src?.entry == null) return s
    const entry = String(src.entry)
    return { bytes: await readEntry(s.bytes, ARCHIVE_AS[s.ext] || s.ext, entry, MAX_VIEW_BYTES), ext: fileKind(entry).ext }
  }
  const fileSource = (src) => {
    if (src?.docId) {
      const st = main.drive.describe(String(src.docId))?.upload
      if (!st?.ready) throw new Error($t('This file isn’t on this computer yet.'))
      if (st.size > MAX_VIEW_BYTES) throw new Error($t('This file is too large to display here. Open it in another app.'))
      return { bytes: main.drive.uploads.read(String(src.docId), MAX_VIEW_BYTES), ext: fileKind(st.name).ext, name: st.name }
    }
    const { bytes } = main.localFolders.read(String(src?.rootId), String(src?.rel), MAX_VIEW_BYTES)
    return { bytes, ext: fileKind(String(src.rel)).ext, name: path.posix.basename(String(src.rel)) }
  }
  handle('view:tables', async (_e, src) => { const s = await viewSource(src); return viewTables(s.bytes, s.ext) })
  // Rows copied into a spreadsheet to work with.
  const rowsToSheet = (rows, { name, table, folderId = null }) => {
    const csv = rows.map((r) => r.map((v) => (/[",\t\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\n')
    const title = String(name || $t('Data')).replace(/\.[^.]+$/, '')
    return main.drive.create('sheet', table && !/^(Rows|Lines|Array|Value)$/.test(table) ? `${title}, ${table}`.slice(0, 120) : title, { folderId, build: (ydoc) => { importCsv(ydoc, csv, { name: String(table || $t('Rows')).slice(0, 80) }) } })
  }
  const folderFor = (src) => (src?.docId ? main.drive.describe(String(src.docId))?.folderId : null)
  handle('view:tableToSheet', async (_e, src, index, name) => {
    const s = await viewSource(src)
    const { name: table, rows, cut } = await tableRows(s.bytes, s.ext, Number(index) || 0, MAX_SHEET_ROWS, MAX_SHEET_CELLS)
    return { docId: await rowsToSheet(rows, { name, table, folderId: folderFor(src) }), cut }
  })
  // A data file's or database's tables by name, and one of them as rows of
  // words, for a dashboard.
  const isDatabase = (ext) => viewerKind(ext) === 'database'
  const said = (v) => (v == null ? '' : typeof v === 'object' ? (v.big ?? v.long ?? `(${v.bytes} bytes)`) : String(v))
  const inDatabase = async (bytes, fn) => { const { id, tables } = await main.databases.open({ bytes }); try { return await fn(id, tables) } finally { main.databases.close(id) } }
  handle('view:tableNames', async (_e, src) => {
    const s = await viewSource(src)
    return isDatabase(s.ext) ? inDatabase(s.bytes, (_id, tables) => tables.map((t) => t.name)) : (await viewTables(s.bytes, s.ext)).tables.map((t) => t.name)
  })
  handle('view:rows', async (_e, src, index) => {
    const s = await viewSource(src)
    const n = Math.max(0, Number(index) || 0)
    if (!isDatabase(s.ext)) return (await tableRows(s.bytes, s.ext, n, MOST_ROWS, 4e6)).rows
    return inDatabase(s.bytes, async (id, tables) => {
      if (!tables[n]) return null
      const { columns, rows } = await main.databases.ask(id, 'ask', { sql: `SELECT * FROM "${tables[n].name.replace(/"/g, '""')}"`, most: MOST_ROWS, whole: true })
      return [columns, ...rows.map((r) => r.map(said))]
    })
  })
  // Databases (databases.js): on this computer, edited where they are.
  handle('db:open', async (_e, src) => {
    if (src?.docId || src?.entry != null) return main.databases.open({ bytes: (await viewSource(src)).bytes })
    const [rootId, rel] = [String(src?.rootId), String(src?.rel)]
    return main.databases.open({ path: main.localFolders.resolve(rootId, rel).abs, write: !src.look, keep: (bytes) => main.localFolders.keepVersion(rootId, rel, bytes) })
  })
  handle('db:ask', (_e, id, what, args) => main.databases.ask(String(id), String(what), args))
  handle('db:close', (_e, id) => main.databases.close(String(id)))
  handle('db:toSheet', async (_e, id, { table, sql }, name) => {
    const { columns, rows, more } = await main.databases.ask(String(id), 'ask', { sql: sql ? String(sql) : `SELECT * FROM "${String(table).replace(/"/g, '""')}"`, most: MAX_SHEET_ROWS, whole: true })
    const n = Math.min(rows.length, Math.floor(MAX_SHEET_CELLS / columns.length))
    return { docId: await rowsToSheet([columns, ...rows.slice(0, n).map((r) => r.map(said))], { name, table: table ? String(table) : null }), cut: more || n < rows.length ? n : 0 }
  })
  handle('view:picture', async (_e, src) => { const s = await viewSource(src); return readPicture(s.bytes, s.ext) })
  handle('view:notebook', async (_e, src) => readNotebook((await viewSource(src)).bytes))
  handle('view:comic', async (_e, src, page) => readComic((await viewSource(src)).bytes, page))
  handle('view:apple', async (_e, src) => readApplePreview((await viewSource(src)).bytes))
  handle('view:font', async (_e, src) => { const s = await viewSource(src); if (s.bytes.length > 30 * 1024 * 1024) throw new Error($t('This font is too large to display.')); return s.bytes })

  // A 3D model's or RAW photo's bytes, for the window to draw.
  handle('view:bytes', async (_e, src) => (await viewSource(src)).bytes)
  // CAD: a drawing's lines, and the reader for solid models (its own file,
  // which the window runs in a worker).
  handle('view:drawing', async (_e, src) => readDxf(decodeText((await viewSource(src)).bytes)))
  handle('view:cadReader', (_e, how) => fs.readFile(path.join(main.here, '../renderer/dist/cad', how === 'make' ? 'occt/occt-wasm.wasm' : 'occt-import-js.wasm')))
  // What develops RAW photos (raw.js in the window).
  handle('view:rawReader', () => fs.readFile(path.join(main.here, '../renderer/dist/raw/libraw.wasm')))
  // What finds the subject of a photo (subject.js in the window).
  handle('view:subjectReader', async () => {
    const [wasm, model] = await Promise.all(['ort.wasm', 'subject.onnx'].map((name) => fs.readFile(path.join(main.here, '../renderer/dist/subject', name))))
    return { wasm, model }
  })
  // What pdf.js needs for some PDFs (pdf-open.js).
  handle('view:pdfPart', (_e, dir, name) => {
    if (!['cmaps', 'fonts', 'wasm'].includes(dir) || !/^[\w-]+\.(bcmap|pfb|ttf|wasm|js)$/.test(name)) throw new Error($t('This part doesn’t exist.'))
    return fs.readFile(path.join(main.here, 'pdf', dir, name))
  })
  handle('view:map', orDamaged(async (_e, src) => { const s = await viewSource(src); return readPlaces(s.bytes, s.ext) }))
  handle('map:read', orDamaged(async (_e, bytes, name) => readPlaces(Buffer.from(bytes), fileKind(String(name)).ext)))
  // The streets under one (map-tiles.js).
  handle('map:tile', (_e, tile, ask) => main.mapTiles.tile(tile, { ask: ask === true }))
  handle('map:keep', (_e, tiles) => main.mapTiles.keep(Array.isArray(tiles) ? tiles : []))
  // Inside an archive: what's there, one file of it, and a copy of one.
  handle('view:archive', (_e, src) => { const s = fileSource(src); return listArchive(s.bytes, ARCHIVE_AS[s.ext] || s.ext, s.name) })
  // Everything in it, into a new folder beside it in the Drive.
  handle('view:unpack', async (_e, docId) => {
    const { upload, folderId } = main.drive.describe(String(docId)) || {}
    if (!upload?.ready) throw new Error($t('This file isn’t on this computer yet.'))
    checkTaking(main.drive, String(docId))
    const tmp = await fs.mkdtemp(path.join(app.getPath('temp'), 'commonplace-unpack-'))
    try {
      const { ext } = fileKind(upload.name)
      const name = safeFileName(path.basename(upload.name, path.extname(upload.name)).replace(/\.tar$/i, ''))
      const root = path.join(tmp, name)
      await fs.mkdir(root)
      const here = ext === 'zip' ? await main.drive.uploads.saveTo(String(docId), path.join(tmp, 'archive.zip')) : null
      const open = here ? { files: zipIndex(here) } : await openArchive(fileSource({ docId }).bytes, ARCHIVE_AS[ext] || ext, upload.name)
      if (open.files.length > MOST) throw new Error($t('This archive contains more than {MOST} files. Unpack it on this computer, then add the folder under On this computer.', { MOST: MOST.toLocaleString(locale()) }))
      main.drive.uploads.checkSpace(open.files.reduce((n, f) => n + f.size, 0))
      if (here) await unzipTo(here, root, { index: open.files })
      else {
        for (const f of open.files) {
          const at = path.join(root, ...f.path.split('/').map(safeFileName))
          await fs.mkdir(path.dirname(at), { recursive: true })
          await fs.writeFile(at, await open.read(f.path, MAX_VIEW_BYTES))
        }
      }
      return await bring(main.drive, [root], { folderId, progress: (n, of) => main.send('add:progress', n, of) })
    } finally { await fs.rm(tmp, { recursive: true, force: true }) }
  })
  handle('view:entry', async (_e, src) => {
    const name = path.posix.basename(String(src?.entry))
    const { ext, risky } = fileKind(name)
    if (viewerKind(ext) && viewerKind(ext) !== 'archive') return { kind: 'view', view: viewerKind(ext) }
    const { bytes } = await viewSource(src)
    const kind = viewerFor(ext)
    if (kind === 'image' || kind === 'pdf') return { kind, type: VIEWABLE[ext], bytes }
    if (looksLikeText(bytes.subarray(0, 64 * 1024))) return { kind: 'text', text: decodeText(bytes.subarray(0, 2 * 1024 * 1024)), cut: bytes.length > 2 * 1024 * 1024 }
    return { kind: null, risky }
  })
  handle('view:saveEntry', async (_e, src) => {
    const { bytes } = await viewSource(src)
    const { canceled, filePath } = await dialog.showSaveDialog(main.win, { title: $t('Save a copy'), defaultPath: path.join(app.getPath('downloads'), safeFileName(path.posix.basename(String(src.entry)))) })
    if (canceled || !filePath) return null
    await fs.writeFile(filePath, bytes)
    return path.basename(filePath)
  })
  // The subtitles beside a video, by its name.
  handle('view:subtitles', (_e, src) => {
    const read = (name, bytes) => parseSubtitles(decodeText(bytes), fileKind(name).ext)
    const max = 5 * 1024 * 1024
    if (src?.docId) {
      const me = main.drive.describe(String(src.docId))
      if (!me?.upload) return []
      // (Uploaded, or brought in as text to edit in commonCode.)
      const near = new Map()
      for (const f of main.drive.list()) {
        if (f.trashed || (f.folderId || null) !== (me.folderId || null)) continue
        if (f.upload?.ready && f.upload.size <= max) near.set(f.upload.name, () => read(f.upload.name, main.drive.uploads.read(f.docId, max)))
        else if (f.kind === 'code' && main.drive.getDoc(f.docId)) near.set(f.title, () => parseSubtitles(readSource(main.drive.getDoc(f.docId).ydoc), fileKind(f.title).ext))
      }
      return subtitlesFor(me.upload.name, [...near.keys()]).map(({ name, label }) => ({ label, cues: near.get(name)() }))
    }
    const rel = String(src?.rel)
    const dir = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel)
    const near = main.localFolders.list(String(src?.rootId), dir).entries.filter((e) => !e.dir && e.size <= max)
    return subtitlesFor(path.posix.basename(rel), near.map((e) => e.name)).map(({ name, label }) => ({ label, cues: read(name, main.localFolders.read(String(src.rootId), near.find((e) => e.name === name).rel, max).bytes) }))
  })
}
