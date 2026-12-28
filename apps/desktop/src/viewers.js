// Showing kinds of file the window can't read by itself, for uploads and
// for files on this computer alike: what's in a database or a
// data file such as Parquet, Stata or HDF5 (as tables), a TIFF or HEIC picture (as a picture the
// window can show), a notebook, a comic's pages, an Apple Pages, Numbers
// or Keynote file's preview, a font. Read-only, always; and each read is
// capped, so a huge file can't take the computer with it.

import { $t } from '@commonplace/words'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { Worker } from 'node:worker_threads'
import { nativeImage } from 'electron'
import { MAP_FILES } from '@commonplace/core/map-files'
import { openZip } from '@commonplace/formats/zip'
import UTIF from 'utif'
import { readPsd, initializeCanvas } from 'ag-psd'
import { fitSize } from '@commonplace/paint/model'
import { layersOf } from '@commonplace/paint/psd'
import { DATA_EXTS } from '@commonplace/formats/data'
import { rawPreview, orientationOf } from '@commonplace/formats/raw'

const require = createRequire(import.meta.url)
export const MAX_VIEW_BYTES = 200 * 1024 * 1024
const MAX_SIDE = 2400 // px: pictures are made no bigger than this to show

// The kind of viewer a file needs here, by its extension (or null).
const KINDS = {
  database: 'sqlite sqlite3 db db3 s3db gpkg',
  table: DATA_EXTS.join(' '),
  picture: 'psd psb tif tiff heic heif cr2 cr3 crw nef nrw arw srf sr2 dng raf rw2 orf pef srw 3fr erf kdc mrw iiq',
  model: 'stl obj ply 3mf glb gltf fbx dae usdz step stp iges igs brep',
  drawing: 'dxf',
  map: MAP_FILES.join(' '),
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
    const timer = setTimeout(() => done(reject, new Error($t('This file is taking too long to open. It may be damaged, or too large to display here.'))), TIME_LIMIT)
    worker.on('message', ({ result, error }) => (error ? done(reject, new Error(error)) : done(resolve, result)))
    worker.on('error', (err) => done(reject, new Error(err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? $t('There isn’t enough memory to open this file.') : $t('This file couldn’t be read. It may be damaged.'))))
    worker.on('exit', () => done(reject, new Error($t('This file couldn’t be read. It may be damaged.'))))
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
  if (!picture) throw new Error($t('This image couldn’t be read.'))
  const [width, height] = [picture.get_width(), picture.get_height()]
  const data = new Uint8ClampedArray(width * height * 4)
  await new Promise((resolve, reject) => picture.display({ data, width, height }, (ok) => (ok ? resolve() : reject(new Error($t('This image couldn’t be read.'))))))
  picture.free()
  return fromRgba(data, width, height)
}

// (ag-psd asks a browser for somewhere to put pixels; plain memory will do.)
initializeCanvas(() => { throw new Error($t('The drawing area isn’t available.')) }, (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }))

// A PNG data URL, no bigger than MAX_SIDE, from a TIFF (anywhere) or a
// HEIC (where the system reads them: macOS).
export async function readPicture (bytes, ext) {
  let img
  if (KIND_OF.get(ext) === 'picture' && !/^(tiff?|hei[cf]|ps[db])$/.test(ext)) {
    // Camera RAW: the finished picture the camera put inside.
    const raw = rawPreview(bytes)
    if (!raw) throw new Error($t('This RAW file contains no embedded preview. Open it in a photo app.'))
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
    try { psd = readPsd(bytes, { skipLayerImageData: true, useImageData: true, skipThumbnail: true }) } catch { throw new Error($t('This Photoshop file couldn’t be read. It may use an unsupported color mode. RGB and grayscale are supported.')) }
    if (!psd.imageData) throw new Error($t('This Photoshop file was saved without a composite image. In Photoshop, save it with “Maximize Compatibility” turned on.'))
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

// A Photoshop file's layers, each as a mark for commonPaint, scaled down
// when it's bigger than can be painted on.
const MOST_LAYERS = 40e6 // bytes of pictures, all together: every one is sent to everybody
export async function readPsdLayers (bytes) {
  let psd
  try { psd = readPsd(bytes, { useImageData: true, skipThumbnail: true }) } catch { throw new Error($t('This Photoshop file couldn’t be read. It may use an unsupported color mode. RGB and grayscale are supported.')) }
  const { w, h } = fitSize(psd.width, psd.height)
  const k = w / psd.width
  let { layers, left } = layersOf(psd)
  // (One made of a single background has no layers to list.)
  if (!layers.length && psd.imageData) layers = [{ name: $t('Background'), visible: true, opacity: 1, blend: 'normal', x: 0, y: 0, width: psd.width, height: psd.height, data: psd.imageData.data }]
  if (!layers.length) throw new Error($t('This Photoshop file contains no layers that can be painted on.'))
  let size = 0
  const made = layers.map(({ data, x, y, width, height, ...l }) => {
    let img = fromRgba(data, width, height)
    if (k < 1) img = img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), quality: 'best' })
    const src = img.toDataURL()
    size += src.length
    if (size > MOST_LAYERS) throw new Error($t('This Photoshop file’s layers are too large to share as a painting. Flatten some layers or reduce the image size first.'))
    return { ...l, mark: { t: 'image', src, x: x * k, y: y * k, w: width * k, h: height * k } }
  })
  return { page: { x: 0, y: 0, w, h, paper: null }, layers: made, left }
}

// ---- zips: comics and Apple's files ---------------------------------------------------

const PICTURE = /\.(jpe?g|png|gif|webp|avif|bmp)$/i
const naturally = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp' }
const dataUrl = (name, bytes) => `data:${MIME[name.split('.').pop().toLowerCase()] || 'image/jpeg'};base64,${Buffer.from(bytes).toString('base64')}`

// A comic (.cbz): its pages, in order. page: which one to give.
export async function readComic (bytes, page = null) {
  const zip = await openZip(bytes)
  const pages = Object.values(zip.files).filter((f) => !f.dir && PICTURE.test(f.name) && !/(^|\/)(__macosx|\.)/i.test(f.name)).map((f) => f.name).sort(naturally)
  if (page == null) return { pages: pages.length }
  const name = pages[Math.max(0, Math.min(pages.length - 1, Number(page) || 0))]
  return name ? { src: dataUrl(name, await zip.file(name).async('uint8array')) } : null
}

// Pages, Numbers and Keynote (and Sketch, Procreate and Krita) keep a picture of the file inside; that's
// what can be shown (they can't be read otherwise).
export async function readApplePreview (bytes) {
  let zip
  try { zip = await openZip(bytes) } catch { return { src: null } }
  const names = Object.keys(zip.files)
  const want = ['preview.jpg', 'QuickLook/Preview.jpg', 'preview-web.jpg', 'previews/preview.png', 'QuickLook/Thumbnail.png', 'mergedimage.png', 'QuickLook/Thumbnail.jpg', 'preview-micro.jpg']
  const name = want.find((w) => names.includes(w)) || names.find((n) => /preview.*\.(jpe?g|png)$/i.test(n))
  return { src: name ? dataUrl(name, await zip.file(name).async('uint8array')) : null }
}
