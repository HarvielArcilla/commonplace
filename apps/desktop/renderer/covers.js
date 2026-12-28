// Covers for the Drive's tiles that the Drive can't draw from what it knows
// of a file: a PDF's first page, a camera RAW picture, a moment of a video, a
// 3D model, a map, a design, a slide or a board with pictures on it. Made
// here, when each comes into view, one at a time, and kept while the window is
// open.

import { MAP_FILES } from '@commonplace/core/map-files'
import { cp } from './state.js'

const WIDTH = 420
const HEIGHT = 264
const LONGEST = 20000 // ms: a file that takes longer doesn't hold up the rest
const TRIES = 2
const made = new Map() // docId -> { key, look: a picture's address, or a node }
const failed = new Map() // key -> how many times
const queue = []
let busy = false

const extOf = (f) => String(f.thumb?.ext || '').toLowerCase()
export const canCover = (f) => Boolean(f.docId && {
  map: () => f.thumb?.items,
  design: () => f.thumb?.shapes?.length,
  whiteboard: () => f.thumb?.shapes?.some((s) => s.type === 'image'),
  slides: () => f.thumb?.boxes.some((b) => b.type === 'image'),
  file: () => f.upload?.ready && MAKERS_OF.has(extOf(f))
}[f.kind]?.())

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
  box.coverOf = f
  if (isInked(f)) inked.add(box)
  // (The one from before it changed, meanwhile.)
  const have = made.get(f.docId)
  if (have) show(box, have.look)
  if (have?.key !== keyOf(f) && (failed.get(keyOf(f)) || 0) < TRIES) watch.observe(box)
}

// Maps and drawings are drawn in the theme's own ink: again when it changes.
const isInked = (f) => f.kind === 'map' || MAP_FILES.includes(extOf(f)) || extOf(f) === 'dxf'
const keyOf = (f) => [f.docId, f.kind === 'map' ? JSON.stringify(f.thumb.items) : f.kind === 'file' ? f.upload.at : f.lastChangeAt, isInked(f) && document.documentElement.dataset.theme === 'dark'].join('|')
const inked = new Set()
new MutationObserver(() => {
  for (const box of inked) {
    if (box.isConnected) cover(box, box.coverOf)
    else inked.delete(box)
  }
}).observe(document.documentElement, { attributeFilter: ['data-theme'] })

function show (box, look) {
  box.classList.add('covered')
  box.classList.toggle('page', extOf(box.coverOf) === 'pdf' || box.coverOf.kind === 'design')
  if (typeof look !== 'string') { box.replaceChildren(look.cloneNode(true)); return }
  const img = document.createElement('img')
  img.src = look
  img.alt = ''
  box.replaceChildren(img)
}

const make = (f) => (f.kind === 'map' ? ourMap(f) : f.kind === 'file' ? MAKERS_OF.get(extOf(f))(f.docId, f.thumb.name || f.title) : firstPart(f))
const firstPart = async (f) => {
  const source = await (await import('./embed-sources.js')).openSource(f)
  try { return await source.cover() } finally { source.close() }
}

async function next () {
  if (busy) return
  const box = queue.shift()
  if (!box) return
  busy = true
  const f = box.coverOf
  const key = keyOf(f)
  try {
    if (made.get(f.docId)?.key !== key) {
      const late = new Promise((resolve, reject) => setTimeout(reject, LONGEST, new Error('late')))
      const look = await Promise.race([make(f), late])
      if (!look) throw new Error('nothing to show')
      made.set(f.docId, { key, look })
    }
    if (box.isConnected) show(box, made.get(f.docId).look)
  } catch { failed.set(key, (failed.get(key) || 0) + 1) }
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

// A map of commonMaps', from the few points of it that the Drive is told.
const ourMap = (f) => from(async () => {
  const [{ mapPlate }, { closestTo, paintThings, thingsFrom }, { boundsOf }] = await Promise.all([import('./map-plate.js'), import('./map-paint.js'), import('@commonplace/maps/model')])
  return (box, _source, label, done) => {
    const things = thingsFrom(f.thumb.items.map((i) => ({ ...i, holes: [] })))
    const plate = mapPlate({ label, bounds: () => boundsOf(f.thumb.items), plain: true, closest: closestTo(() => things), paint: (g, c) => paintThings(plate, g, c, things, { color: c('--mark'), ends: true }) })
    done.push(plate.stop)
    box.append(plate.stage)
    return plate
  }
})(f.docId, f.title)

const MAKERS_OF = new Map([
  ['pdf', pdf],
  ['ai', pdf],
  ['dxf', from(async () => (await import('./drawing-view.js')).drawing)],
  ...'mp4 m4v webm mov mkv ogv'.split(' ').map((e) => [e, film]),
  ...'psd psb tif tiff heic heif cr2 cr3 crw nef nrw arw srf sr2 dng raf rw2 orf pef srw 3fr erf kdc mrw iiq'.split(' ').map((e) => [e, picture]),
  ...'stl obj ply 3mf glb gltf fbx dae usdz step stp iges igs brep'.split(' ').map((e) => [e, from(async () => (await import('./model-view.js')).model)]),
  ...MAP_FILES.map((e) => [e, from(async () => (await import('./map-view.js')).map)])
])
