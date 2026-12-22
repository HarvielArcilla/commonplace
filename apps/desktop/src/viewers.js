// Showing kinds of file the window can't read by itself, for uploads and
// for files on this computer alike: what's in a SQLite database or a
// Parquet file (as tables), a TIFF or HEIC picture (as a picture the
// window can show), a notebook, a comic's pages, an Apple Pages, Numbers
// or Keynote file's preview, a font. Read-only, always; and each read is
// capped, so a huge file can't take the computer with it.

import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { nativeImage } from 'electron'
import JSZip from 'jszip'
import UTIF from 'utif'
import { rawPreview, orientationOf } from '@commonplace/formats/raw'

const require = createRequire(import.meta.url)
export const MAX_VIEW_BYTES = 200 * 1024 * 1024
const MAX_ROWS = 1000 // shown per table
const MAX_SIDE = 2400 // px: pictures are made no bigger than this to show

// The kind of viewer a file needs here, by its extension (or null).
const KINDS = {
  table: 'sqlite sqlite3 db parquet',
  picture: 'tif tiff heic heif cr2 cr3 crw nef nrw arw srf sr2 dng raf rw2 orf pef srw 3fr erf kdc mrw iiq',
  model: 'stl obj ply 3mf glb gltf fbx dae usdz',
  map: 'gpx kml kmz geojson topojson',
  archive: 'zip tar tgz gz',
  notebook: 'ipynb',
  comic: 'cbz',
  apple: 'pages numbers key',
  font: 'ttf otf woff woff2'
}
const KIND_OF = new Map(Object.entries(KINDS).flatMap(([k, list]) => list.split(' ').map((e) => [e, k])))
export const viewerKind = (ext) => KIND_OF.get(String(ext || '').toLowerCase()) || null

// ---- tables ---------------------------------------------------------------------

let sqlJs = null
async function sqlite () {
  if (!sqlJs) sqlJs = await require('sql.js')()
  return sqlJs
}

// { tables: [{ name, columns, rows, total }] }
export async function readTables (bytes, ext) {
  if (ext === 'parquet') {
    const { parquetReadObjects, parquetMetadata } = await import('hyparquet')
    const file = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    const meta = parquetMetadata(file)
    const rows = await parquetReadObjects({ file, rowEnd: MAX_ROWS })
    const columns = rows.length ? Object.keys(rows[0]) : meta.schema.slice(1).map((s) => s.name)
    return { tables: [{ name: 'Rows', columns, rows: rows.map((r) => columns.map((c) => cell(r[c]))), total: Number(meta.num_rows) }] }
  }
  if (!bytes.subarray(0, 16).toString('latin1').startsWith('SQLite format 3')) throw new Error('This isn’t a SQLite database.')
  const SQL = await sqlite()
  const db = new SQL.Database(new Uint8Array(bytes))
  try {
    const names = (db.exec("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name")[0]?.values || []).map((v) => v[0])
    const tables = []
    for (const name of names.slice(0, 50)) {
      const q = `"${String(name).replace(/"/g, '""')}"`
      const total = db.exec(`SELECT COUNT(*) FROM ${q}`)[0]?.values[0][0] ?? 0
      const res = db.exec(`SELECT * FROM ${q} LIMIT ${MAX_ROWS}`)[0]
      const columns = res?.columns || (db.exec(`PRAGMA table_info(${q})`)[0]?.values || []).map((v) => v[1])
      tables.push({ name, columns, rows: (res?.values || []).map((r) => r.map(cell)), total })
    }
    return { tables }
  } finally {
    db.close()
  }
}

// A value, as text to show (bytes and objects say what they are).
function cell (v) {
  if (v == null) return ''
  if (v instanceof Uint8Array) return `(${v.length} bytes)`
  if (typeof v === 'bigint') return v.toString()
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') { try { return JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x)).slice(0, 500) } catch { return String(v) } }
  return String(v).slice(0, 2000)
}

// ---- pictures the window can't show -----------------------------------------------

// A PNG data URL, no bigger than MAX_SIDE, from a TIFF (anywhere) or a
// HEIC (where the system reads them: macOS).
export async function readPicture (bytes, ext) {
  let img
  if (KIND_OF.get(ext) === 'picture' && !/^(tiff?|hei[cf])$/.test(ext)) {
    // Camera RAW: the finished picture the camera put inside.
    const raw = rawPreview(bytes)
    if (!raw) throw new Error('This RAW file has no picture inside to show. Open it in a photo app.')
    // (Which way up: the JPEG may say so itself, which the window follows.)
    const says = raw.jpeg.subarray(0, 65536).indexOf('Exif\0\0', 0, 'latin1')
    const own = says > 0 && orientationOf(raw.jpeg.subarray(says + 6)) > 1
    return { src: `data:image/jpeg;base64,${raw.jpeg.toString('base64')}`, width: raw.width, height: raw.height, turn: own ? 1 : raw.orientation, raw: true }
  }
  if (ext === 'tif' || ext === 'tiff') {
    const ifds = UTIF.decode(bytes)
    const page = ifds.find((i) => i.t256) || ifds[0]
    UTIF.decodeImage(bytes, page)
    const rgba = UTIF.toRGBA8(page)
    // (nativeImage wants BGRA.)
    const bgra = Buffer.from(rgba)
    for (let i = 0; i < bgra.length; i += 4) { const r = bgra[i]; bgra[i] = bgra[i + 2]; bgra[i + 2] = r }
    img = nativeImage.createFromBitmap(bgra, { width: page.width, height: page.height })
  } else {
    // (The system's own reader, from a file: macOS reads HEIC; others may not.)
    const tmp = path.join(os.tmpdir(), `commonplace-${process.pid}-${Date.now()}.${ext}`)
    fs.writeFileSync(tmp, bytes)
    try { img = nativeImage.createFromPath(tmp) } finally { fs.rmSync(tmp, { force: true }) }
    if (img.isEmpty()) throw new Error(process.platform === 'darwin' ? 'This picture couldn’t be read.' : 'HEIC pictures can be shown on a Mac. On this computer, open it in another app.')
  }
  const { width, height } = img.getSize()
  const k = Math.min(1, MAX_SIDE / Math.max(width, height))
  if (k < 1) img = img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'good' })
  return { src: img.toDataURL(), width, height }
}

// ---- notebooks ------------------------------------------------------------------

// A Jupyter notebook's cells and saved outputs (nothing is run).
export function readNotebook (bytes) {
  let nb
  try { nb = JSON.parse(bytes.toString('utf8')) } catch { throw new Error('This notebook couldn’t be read.') }
  const text = (s) => (Array.isArray(s) ? s.join('') : String(s || ''))
  const lang = nb.metadata?.language_info?.name || nb.metadata?.kernelspec?.language || 'python'
  const cells = (nb.cells || []).slice(0, 2000).map((c) => ({
    type: c.cell_type === 'markdown' ? 'markdown' : c.cell_type === 'code' ? 'code' : 'raw',
    source: text(c.source).slice(0, 100000),
    count: c.execution_count ?? null,
    outputs: (c.outputs || []).slice(0, 20).map((o) => {
      const d = o.data || {}
      if (d['image/png']) return { kind: 'image', src: `data:image/png;base64,${text(d['image/png']).replace(/\s/g, '')}` }
      if (d['image/jpeg']) return { kind: 'image', src: `data:image/jpeg;base64,${text(d['image/jpeg']).replace(/\s/g, '')}` }
      if (o.output_type === 'error') return { kind: 'error', text: `${o.ename}: ${o.evalue}` }
      return { kind: 'text', text: text(o.text ?? d['text/plain']).slice(0, 20000) }
    })
  }))
  return { lang, cells }
}

// ---- zips: comics and Apple's files ---------------------------------------------------

const PICTURE = /\.(jpe?g|png|gif|webp|avif|bmp)$/i
const naturally = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp' }
const dataUrl = (name, bytes) => `data:${MIME[name.split('.').pop().toLowerCase()] || 'image/jpeg'};base64,${Buffer.from(bytes).toString('base64')}`

// A comic (.cbz): its pages, in order. page: which one to give.
export async function readComic (bytes, page = null) {
  const zip = await JSZip.loadAsync(bytes)
  const pages = Object.values(zip.files).filter((f) => !f.dir && PICTURE.test(f.name) && !/(^|\/)(__macosx|\.)/i.test(f.name)).map((f) => f.name).sort(naturally)
  if (page == null) return { pages: pages.length }
  const name = pages[Math.max(0, Math.min(pages.length - 1, Number(page) || 0))]
  return name ? { src: dataUrl(name, await zip.file(name).async('uint8array')) } : null
}

// Pages, Numbers and Keynote keep a picture of the file inside; that's
// what can be shown (they can't be read otherwise).
export async function readApplePreview (bytes) {
  let zip
  try { zip = await JSZip.loadAsync(bytes) } catch { return { src: null } }
  const names = Object.keys(zip.files)
  const want = ['preview.jpg', 'QuickLook/Preview.jpg', 'preview-web.jpg', 'QuickLook/Thumbnail.jpg', 'preview-micro.jpg']
  const name = want.find((w) => names.includes(w)) || names.find((n) => /preview.*\.(jpe?g|png)$/i.test(n))
  return { src: name ? dataUrl(name, await zip.file(name).async('uint8array')) : null }
}
