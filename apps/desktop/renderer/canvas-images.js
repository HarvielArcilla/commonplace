// Pictures on a canvas (commonBoard, commonDesign): chosen from a file,
// dropped on it, or pasted. They're kept inside the file.

import { addShape, allShapes } from '@commonplace/whiteboard/model'
import { cp } from './state.js'
import { toast } from './ui.js'
import { finishCreate, freeSpot, toBoard } from './canvas-view.js'

const MAX_SIDE = 2400

// Dropped, they go where they're dropped; pasted, in the middle.
export function wireImages (v) {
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

// From a file, chosen.
export async function pickImage (v) {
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

// Images are kept inside the file, so big ones are made smaller first.
async function placeImage (v, src, at) {
  const img = new Image()
  img.src = src
  try { await img.decode() } catch { toast('That image couldn’t be read.'); return }
  let { naturalWidth: w, naturalHeight: h } = img
  if (Math.max(w, h) > MAX_SIDE || src.length > 1.5e6) {
    const k = Math.min(1, MAX_SIDE / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * k)
    canvas.height = Math.round(h * k)
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    src = canvas.toDataURL('image/webp', 0.88)
    w = canvas.width
    h = canvas.height
  }
  // Shown at a size that fits the frame it lands on (or 480 wide).
  const frame = at && allShapes(v.ydoc).find((s) => s.type === 'frame' && at.x >= s.x && at.x <= s.x + s.w && at.y >= s.y && at.y <= s.y + s.h)
  const room = frame ? Math.min(frame.w, frame.h) * 0.8 : 480
  const k = Math.min(1, room / Math.max(w, h))
  const size = { w: Math.round(w * k), h: Math.round(h * k) }
  const spot = at ? { x: at.x - size.w / 2, y: at.y - size.h / 2 } : freeSpot(v, size.w, size.h)
  const id = addShape(v.ydoc, { type: 'image', src, ...spot, ...size })
  finishCreate(v, id)
}
