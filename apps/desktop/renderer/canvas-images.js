// Pictures on a canvas (commonBoard, commonDesign): chosen from a file,
// dropped on it, or pasted. They're kept inside the file.

import { $t } from '@commonplace/words'
import { addShape, allShapes, updateShape } from '@commonplace/whiteboard/model'
import { cp } from './state.js'
import { cleanFrom } from '@commonplace/core/embed'
import { pickPicture, pictureEmbeds, watchEmbeds } from './embed.js'
import { cleanError, openMenu, toast } from './ui.js'
import { finishCreate, freeSpot, toBoard } from './canvas-view.js'

const MAX_SIDE = 2400

// Pictures are kept inside the file, so a big one is made smaller first:
// { src, w, h }, or null (and it's said) when it can't be read.
export async function toKeep (src) {
  const img = new Image()
  img.src = src
  try { await img.decode() } catch { toast($t('This image couldn’t be read.')); return null }
  const { naturalWidth: w, naturalHeight: h } = img
  if (Math.max(w, h) <= MAX_SIDE && src.length <= 1.5e6) return { src, w, h }
  const k = Math.min(1, MAX_SIDE / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * k)
  canvas.height = Math.round(h * k)
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  return { src: canvas.toDataURL('image/webp', 0.88), w: canvas.width, h: canvas.height }
}

// Dropped, they go where they're dropped; pasted, in the middle.
export function wireImages (v) {
  wireOrigins(v)
  const pictures = (data) => [...(data?.files || [])].filter((f) => f.type.startsWith('image/'))
  v.svg.addEventListener('dragover', (e) => { if (v.writable && e.dataTransfer.types.includes('Files')) e.preventDefault() })
  v.svg.addEventListener('drop', (e) => {
    const files = v.writable ? pictures(e.dataTransfer) : []
    if (!files.length) return
    e.preventDefault()
    const p = toBoard(v, e.clientX, e.clientY)
    files.forEach((f, i) => addImageFile(v, f, { x: p.x + i * 24, y: p.y + i * 24 }))
  })
  const paste = (e) => {
    if (!v.root.isConnected) { document.removeEventListener('paste', paste); return }
    if (!v.writable || v.root.hidden || v.editing || e.target.closest?.('input, textarea, [contenteditable=true]')) return
    const files = pictures(e.clipboardData)
    if (files.length) { e.preventDefault(); files.forEach((f) => addImageFile(v, f, null)) }
  }
  document.addEventListener('paste', paste)
}

// Chosen: a file on this computer, or part of another file of ours (which
// keeps where it's from, as `origin`).
export function imageMenu (v, anchor) {
  openMenu(anchor, [
    { label: $t('Image from this computer…'), onSelect: () => pickImage(v) },
    { label: $t('From another file…'), hint: $t('A chart, a slide, a drawing, a photo or a map'), onSelect: async () => { try { const p = await pickPicture(v.o.docId); if (p) { await placeImage(v, p.src, null, { origin: p.from }); v.o.lookAtEmbeds() } } catch (err) { toast(cleanError(err)) } } }
  ], { label: $t('Insert') })
}
function wireOrigins (v) {
  v.o.embeds = pictureEmbeds({
    all: () => allShapes(v.ydoc).filter((s) => s.type === 'image').map((s) => ({ id: s.id, from: cleanFrom(s.origin) })),
    set: (id, { src, from }) => updateShape(v.ydoc, id, { ...(src ? { src } : {}), origin: from }),
    editable: () => v.writable
  })
  watchEmbeds(v.o)
}

async function pickImage (v) {
  if (!v.writable) return
  let picked
  try { picked = await cp.pickImage() } catch (err) { toast(err.message); return }
  if (!picked) return
  await placeImage(v, picked.src, null)
}

async function addImageFile (v, file, at) {
  const src = await new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
  await placeImage(v, src, at)
}

async function placeImage (v, src, at, more = {}) {
  const kept = await toKeep(src)
  if (!kept) return
  const { w, h } = kept
  // Shown at a size that fits the frame it lands on (or 480 wide).
  const frame = at && allShapes(v.ydoc).find((s) => s.type === 'frame' && at.x >= s.x && at.x <= s.x + s.w && at.y >= s.y && at.y <= s.y + s.h)
  const room = frame ? Math.min(frame.w, frame.h) * 0.8 : 480
  const k = Math.min(1, room / Math.max(w, h))
  const size = { w: Math.round(w * k), h: Math.round(h * k) }
  const spot = at ? { x: at.x - size.w / 2, y: at.y - size.h / 2 } : freeSpot(v, size.w, size.h)
  const id = addShape(v.ydoc, { type: 'image', src: kept.src, ...more, ...spot, ...size })
  finishCreate(v, id)
}
