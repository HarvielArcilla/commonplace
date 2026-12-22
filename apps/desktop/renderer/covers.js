// Covers for uploaded files in the Drive's grid: a PDF's first page, a
// camera RAW picture, a moment of a video, a 3D model, a map. Made here, the first time each
// comes into view, one at a time, and kept while the window is open.

import { cp } from './state.js'

const WIDTH = 420
const HEIGHT = 264
const made = new Map() // docId|version -> data URL, or null when there's none to make
const queue = []
let busy = false

export const canCover = (ext) => MAKERS_OF.has(String(ext || '').toLowerCase())

const watch = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue
    watch.unobserve(e.target)
    queue.push(e.target)
  }
  next()
}, { rootMargin: '120px' })

// Fills `box` with the file's cover when there is one; until then (and
// when there can't be) it keeps what it has.
export function cover (box, f) {
  const ext = f.thumb?.ext
  const key = `${f.docId}|${f.upload?.at || ''}|${document.documentElement.dataset.theme === 'dark' && INKED.has(ext?.toLowerCase())}`
  box.coverOf = { key, docId: f.docId, name: f.thumb?.name || f.title, ext }
  if (INKED.has(ext?.toLowerCase())) inked.add(box)
  if (made.has(key)) { if (made.get(key)) show(box, made.get(key)); return }
  watch.observe(box)
}

// Maps and drawings are drawn in the theme's own ink: again when it changes.
const INKED = new Set('gpx kml kmz geojson topojson dxf'.split(' '))
const inked = new Set()
new MutationObserver(() => {
  for (const box of inked) {
    if (!box.isConnected) { inked.delete(box); continue }
    made.delete(box.coverOf.key)
    watch.observe(box)
  }
}).observe(document.documentElement, { attributeFilter: ['data-theme'] })

function show (box, src) {
  const img = document.createElement('img')
  img.src = src
  img.alt = ''
  box.classList.add('covered')
  box.classList.toggle('page', box.coverOf?.ext === 'pdf')
  box.replaceChildren(img)
}

async function next () {
  if (busy) return
  const box = queue.shift()
  if (!box) return
  busy = true
  const { key, docId, name, ext } = box.coverOf
  try {
    if (!made.has(key)) made.set(key, await MAKERS_OF.get(ext.toLowerCase())(docId, name))
    if (made.get(key) && box.isConnected) show(box, made.get(key))
  } catch { made.set(key, null) }
  busy = false
  next()
}

async function pdf (docId) {
  const p = await cp.previewFile(docId)
  if (!p?.src) return null
  const { firstPage } = await import('./pdf-view.js')
  return firstPage(p.src, WIDTH)
}

async function picture (docId) {
  const p = await cp.viewPicture({ docId })
  const img = new Image()
  img.src = p.src
  await img.decode()
  const k = WIDTH / img.naturalWidth
  const c = document.createElement('canvas')
  c.width = WIDTH
  c.height = Math.round(img.naturalHeight * k)
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}

// A frame a little way in (the first is often black).
async function film (docId) {
  const p = await cp.previewFile(docId)
  if (!p?.src) return null
  const v = document.createElement('video')
  v.crossOrigin = 'anonymous'
  v.muted = true
  v.preload = 'auto'
  const on = (name) => new Promise((resolve, reject) => { v.addEventListener(name, resolve, { once: true }); v.addEventListener('error', reject, { once: true }); setTimeout(reject, 8000) })
  const ready = on('loadeddata')
  v.src = p.src
  try {
    await ready
    const seeked = on('seeked')
    v.currentTime = Math.min(3, (v.duration || 0) / 4)
    await seeked
    const c = document.createElement('canvas')
    c.width = WIDTH
    c.height = Math.round(v.videoHeight * WIDTH / v.videoWidth)
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.85)
  } finally { v.removeAttribute('src'); v.load() }
}

// The viewer itself, drawn once out of sight.
const from = (load) => async (docId, name) => {
  const box = document.createElement('div')
  box.className = 'cover-studio'
  box.style.cssText = `position:fixed;left:-9999px;top:0;width:${WIDTH}px;height:${HEIGHT}px;display:flex;flex-direction:column`
  document.body.append(box)
  const done = []
  try {
    const { still } = await (await load())(box, { docId }, name, done, { cover: true })
    return await still()
  } finally {
    for (const fn of done) fn()
    box.remove()
  }
}

const MAKERS_OF = new Map([
  ['pdf', pdf],
  ['ai', pdf],
  ['dxf', from(async () => (await import('./drawing-view.js')).drawing)],
  ...'mp4 m4v webm mov mkv ogv'.split(' ').map((e) => [e, film]),
  ...'psd psb tif tiff heic heif cr2 cr3 crw nef nrw arw srf sr2 dng raf rw2 orf pef srw 3fr erf kdc mrw iiq'.split(' ').map((e) => [e, picture]),
  ...'stl obj ply 3mf glb gltf fbx dae usdz step stp iges igs brep'.split(' ').map((e) => [e, from(async () => (await import('./model-view.js')).model)]),
  ...'gpx kml kmz geojson topojson'.split(' ').map((e) => [e, from(async () => (await import('./map-view.js')).map)])
])
