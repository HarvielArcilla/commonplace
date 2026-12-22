// Showing kinds of file the window can't read by itself, for uploads and
// for files on this computer alike: what's in a database or a
// data file such as Parquet, Stata or HDF5 (as tables), a TIFF or HEIC picture (as a picture the
// window can show), a notebook, a comic's pages, an Apple Pages, Numbers
// or Keynote file's preview, a font. Read-only, always; and each read is
// capped, so a huge file can't take the computer with it.

import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { Worker } from 'node:worker_threads'
import { nativeImage } from 'electron'
import JSZip from 'jszip'
import UTIF from 'utif'
import { readPsd, initializeCanvas } from 'ag-psd'
import { DATA_EXTS } from '@commonplace/formats/data'
import { rawPreview, orientationOf } from '@commonplace/formats/raw'

const require = createRequire(import.meta.url)
export const MAX_VIEW_BYTES = 200 * 1024 * 1024
const MAX_SIDE = 2400 // px: pictures are made no bigger than this to show

// The kind of viewer a file needs here, by its extension (or null).
const KINDS = {
  table: ['sqlite sqlite3 db', ...DATA_EXTS].join(' '),
  picture: 'psd psb tif tiff heic heif cr2 cr3 crw nef nrw arw srf sr2 dng raf rw2 orf pef srw 3fr erf kdc mrw iiq',
  model: 'stl obj ply 3mf glb gltf fbx dae usdz step stp iges igs brep',
  drawing: 'dxf',
  map: 'gpx kml kmz geojson topojson',
  archive: 'zip tar tgz gz tbz tbz2 bz2 txz xz',
  notebook: 'ipynb',
  comic: 'cbz',
  apple: 'pages numbers key sketch procreate kra ora',
  font: 'ttf otf woff woff2'
}
const KIND_OF = new Map(Object.entries(KINDS).flatMap(([k, list]) => list.split(' ').map((e) => [e, k])))
export const viewerKind = (ext) => KIND_OF.get(String(ext || '').toLowerCase()) || null

// ---- tables ---------------------------------------------------------------------

// Read in a thread of its own (data-worker.js), with limits: a big file
// doesn't hold up the window, and a damaged one can't hang it.
const TIME_LIMIT = 30000
const MEMORY_LIMIT = 4096 // MB

function readApart (task) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./data-worker.bundle.js', import.meta.url), { workerData: task, resourceLimits: { maxOldGenerationSizeMb: MEMORY_LIMIT } })
    const done = (fn, v) => { clearTimeout(timer); worker.terminate(); fn(v) }
    const timer = setTimeout(() => done(reject, new Error('This file is taking too long to read. It may be damaged, or too big to show here.')), TIME_LIMIT)
    worker.on('message', ({ result, error }) => (error ? done(reject, new Error(error)) : done(resolve, result)))
    worker.on('error', (err) => done(reject, new Error(err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'This file needs more memory to read than there is to spare.' : 'This file couldn’t be read. It may be damaged.')))
    worker.on('exit', () => done(reject, new Error('This file couldn’t be read. It may be damaged.')))
  })
}

export const viewTables = (bytes, ext) => readApart({ bytes, ext })
export const tableRows = (bytes, ext, index, rows, cells) => readApart({ bytes, ext, index, rows, cells })

// ---- pictures the window can't show -----------------------------------------------

// (nativeImage wants BGRA.)
function fromRgba (rgba, width, height) {
  const bgra = Buffer.from(rgba)
  for (let i = 0; i < bgra.length; i += 4) { const r = bgra[i]; bgra[i] = bgra[i + 2]; bgra[i + 2] = r }
  return nativeImage.createFromBitmap(bgra, { width, height })
}

// An iPhone's HEIC, on a computer that can't read them itself (libheif,
// LGPL, kept as a file of its own).
async function readHeic (bytes) {
  const heif = require('libheif-js/libheif-wasm/libheif-bundle.js')()
  let picture
  try { picture = new heif.HeifDecoder().decode(bytes)[0] } catch {}
  if (!picture) throw new Error('This picture couldn’t be read.')
  const [width, height] = [picture.get_width(), picture.get_height()]
  const data = new Uint8ClampedArray(width * height * 4)
  await new Promise((resolve, reject) => picture.display({ data, width, height }, (ok) => (ok ? resolve() : reject(new Error('This picture couldn’t be read.')))))
  picture.free()
  return fromRgba(data, width, height)
}

// (ag-psd asks a browser for somewhere to put pixels; plain memory will do.)
initializeCanvas(() => { throw new Error('No canvas here') }, (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }))

// A PNG data URL, no bigger than MAX_SIDE, from a TIFF (anywhere) or a
// HEIC (where the system reads them: macOS).
export async function readPicture (bytes, ext) {
  let img
  if (KIND_OF.get(ext) === 'picture' && !/^(tiff?|hei[cf]|ps[db])$/.test(ext)) {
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
    img = fromRgba(rgba, page.width, page.height)
  } else if (ext === 'psd' || ext === 'psb') {
    // Photoshop keeps the finished picture beside its layers.
    let psd
    try { psd = readPsd(bytes, { skipLayerImageData: true, useImageData: true, skipThumbnail: true }) } catch { throw new Error('This Photoshop file couldn’t be read. It may be in a color mode that can’t be shown here (RGB and grayscale can).') }
    if (!psd.imageData) throw new Error('This Photoshop file was saved without a finished picture to show. In Photoshop, save it with “Maximize Compatibility” on.')
    img = fromRgba(psd.imageData.data, psd.width, psd.height)
  } else {
    // (The system's own reader, from a file: macOS reads HEIC; others may not.)
    const tmp = path.join(os.tmpdir(), `commonplace-${process.pid}-${Date.now()}.${ext}`)
    fs.writeFileSync(tmp, bytes)
    try { img = nativeImage.createFromPath(tmp) } finally { fs.rmSync(tmp, { force: true }) }
    if (img.isEmpty()) img = await readHeic(bytes)
  }
  const { width, height } = img.getSize()
  const k = Math.min(1, MAX_SIDE / Math.max(width, height))
  if (k < 1) img = img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'good' })
  return { src: img.toDataURL(), width, height }
}

// ---- notebooks ------------------------------------------------------------------

// A Jupyter notebook's cells and saved outputs, sorted into what each is
// (nothing is run). Of the ways an output was saved, the best that can be
// shown is given: a chart to draw, a table, a picture, maths, then text.
const MAX_OUTPUT = 200000 // letters of plain text
const joined = (s) => (Array.isArray(s) ? s.join('') : typeof s === 'string' ? s : s == null ? '' : JSON.stringify(s))

export function readNotebook (bytes) {
  let nb
  try { nb = JSON.parse(bytes.toString('utf8')) } catch { throw new Error('This notebook couldn’t be read. It may be damaged, or saved with an unfinished merge in it.') }
  // (Before 2015, cells were kept in worksheets, under other names.)
  const list = nb.cells || (nb.worksheets || []).flatMap((w) => w.cells || [])
  const cells = list.slice(0, 5000).map((c) => {
    const m = c.metadata || {}
    const type = c.cell_type === 'heading' ? 'markdown' : c.cell_type === 'markdown' || c.cell_type === 'code' ? c.cell_type : 'raw'
    const source = (c.cell_type === 'heading' ? `${'#'.repeat(c.level || 1)} ` : '') + joined(c.source ?? c.input).slice(0, 1000000)
    const out = { type, source, count: c.execution_count ?? c.prompt_number ?? null, outputs: type === 'code' ? outputsOf(c.outputs || []) : [] }
    if (m.jupyter?.source_hidden || m.collapsed_input || m.cellView === 'form') out.hidden = true
    if (m.jupyter?.outputs_hidden || m.collapsed === true) out.folded = true
    if (c.attachments) out.pictures = Object.fromEntries(Object.entries(c.attachments).map(([k, v]) => [k, imageIn(v)?.src]).filter(([, v]) => v))
    return out
  })
  return { lang: nb.metadata?.language_info?.name || nb.metadata?.kernelspec?.language || nb.metadata?.language || 'python', kernel: nb.metadata?.kernelspec?.display_name || null, cells }
}

const PICTURES = ['image/svg+xml', 'image/png', 'image/jpeg', 'image/webp', 'image/gif']
function imageIn (data, meta) {
  const type = PICTURES.find((t) => data?.[t])
  if (!type) return null
  const body = type === 'image/svg+xml' ? Buffer.from(joined(data[type])).toString('base64') : joined(data[type]).replace(/\s/g, '')
  return { kind: 'image', src: `data:${type};base64,${body}`, width: Number(meta?.[type]?.width) || null }
}

function outputsOf (list) {
  const out = []
  for (const o of list.slice(0, 500)) {
    if (o.output_type === 'stream') {
      const err = (o.name || o.stream) === 'stderr'
      const last = out.at(-1)
      const text = joined(o.text)
      if (last?.stream && last.err === err) last.text += text
      else out.push({ kind: 'text', stream: true, err, text })
      continue
    }
    if (o.output_type === 'error' || o.output_type === 'pyerr') { out.push({ kind: 'error', name: String(o.ename || 'Error'), value: String(o.evalue || ''), trace: (o.traceback || []).join('\n').slice(0, MAX_OUTPUT) }); continue }
    // (In the old layout an output is its own data: { png, html, text }.)
    const d = o.data || { 'image/png': o.png, 'image/jpeg': o.jpeg, 'image/svg+xml': o.svg, 'text/html': o.html, 'text/latex': o.latex, 'text/plain': o.text }
    const plain = joined(d['text/plain']).slice(0, MAX_OUTPUT)
    const chart = d['application/vnd.plotly.v1+json']
    const vega = Object.keys(d).find((k) => /^application\/vnd\.vega(lite)?\.v\d/.test(k))
    if (chart?.data) out.push({ kind: 'plotly', data: chart.data, layout: chart.layout })
    else if (vega) out.push({ kind: 'vega', spec: d[vega], lite: /vegalite/.test(vega) })
    else if (d['application/vnd.jupyter.widget-view+json'] && !d['text/html']) out.push({ kind: 'widget' })
    else if (d['text/html']) out.push({ kind: 'html', text: joined(d['text/html']), plain })
    else if (imageIn(d)) out.push(imageIn(d, o.metadata))
    else if (d['text/markdown']) out.push({ kind: 'markdown', text: joined(d['text/markdown']) })
    else if (d['text/latex']) out.push({ kind: 'latex', text: joined(d['text/latex']) })
    else if (plain) out.push({ kind: 'text', text: plain })
    else if (d['application/json']) out.push({ kind: 'text', text: JSON.stringify(d['application/json'], null, 2).slice(0, MAX_OUTPUT) })
  }
  for (const o of out) {
    if (!o.stream) continue
    // A progress bar goes back and writes over its own line: only the last is kept.
    o.text = o.text.replace(/\r\n/g, '\n').split('\n').map((l) => (l.includes('\r') ? l.split('\r').filter(Boolean).at(-1) ?? '' : l)).join('\n').trimEnd()
    if (o.text.length > MAX_OUTPUT) { o.text = o.text.slice(0, MAX_OUTPUT); o.cut = true }
    delete o.stream
  }
  return out.filter((o) => o.kind !== 'text' || o.text)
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

// Pages, Numbers and Keynote (and Sketch, Procreate and Krita) keep a picture of the file inside; that's
// what can be shown (they can't be read otherwise).
export async function readApplePreview (bytes) {
  let zip
  try { zip = await JSZip.loadAsync(bytes) } catch { return { src: null } }
  const names = Object.keys(zip.files)
  const want = ['preview.jpg', 'QuickLook/Preview.jpg', 'preview-web.jpg', 'previews/preview.png', 'QuickLook/Thumbnail.png', 'mergedimage.png', 'QuickLook/Thumbnail.jpg', 'preview-micro.jpg']
  const name = want.find((w) => names.includes(w)) || names.find((n) => /preview.*\.(jpe?g|png)$/i.test(n))
  return { src: name ? dataUrl(name, await zip.file(name).async('uint8array')) : null }
}
