// An Excalidraw drawing (.excalidraw, its JSON) onto a commonBoard: boxes,
// ellipses and diamonds with their words, text, arrows and lines (joined
// arrows stay joined), and free drawing. Pictures and frames don't come
// over; they're counted. No DOM code.

import { addShape } from './model.js'

const SHAPE = { rectangle: 'rect', ellipse: 'ellipse', diamond: 'diamond' }
// (Only what's set: a missing color keeps the board's own.)
const add = (ydoc, fields) => addShape(ydoc, Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)))
const hex = (c) => (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(c || '')) ? c : null)

export function readExcalidraw (text) {
  let data
  try { data = JSON.parse(String(text || '')) } catch { throw new Error('That isn’t an Excalidraw drawing.') }
  if (!data || !Array.isArray(data.elements)) throw new Error('That isn’t an Excalidraw drawing.')
  return data.elements.filter((e) => e && !e.isDeleted)
}

// Adds the drawing at (x, y). Returns how many shapes came over, and how
// many things didn't.
export function importExcalidraw (ydoc, text, { x = 0, y = 0 } = {}) {
  const els = readExcalidraw(text)
  const minX = Math.min(0, ...els.map((e) => Number(e.x) || 0))
  const minY = Math.min(0, ...els.map((e) => Number(e.y) || 0))
  const at = (e) => ({ x: x + (Number(e.x) || 0) - minX, y: y + (Number(e.y) || 0) - minY })

  // Words inside a box or on an arrow belong to it.
  const words = new Map()
  for (const e of els) if (e.type === 'text' && e.containerId) words.set(e.containerId, [words.get(e.containerId), e.originalText ?? e.text].filter(Boolean).join('\n'))

  const ids = new Map()
  let added = 0
  let left = 0
  ydoc.transact(() => {
    for (const e of els) {
      const fill = hex(e.backgroundColor)
      if (SHAPE[e.type]) {
        ids.set(e.id, add(ydoc, { type: SHAPE[e.type], ...at(e), w: Math.max(8, e.width || 0), h: Math.max(8, e.height || 0), color: fill || '#ffffff', text: words.get(e.id) || '' }))
        added++
      } else if (e.type === 'text' && !e.containerId) {
        add(ydoc, { type: 'text', ...at(e), w: Math.max(40, e.width || 0), h: Math.max(20, e.height || 0), color: hex(e.strokeColor) || undefined, size: Math.round(e.fontSize || 20), text: e.originalText ?? e.text ?? '' })
        added++
      } else if (e.type === 'freedraw' && Array.isArray(e.points)) {
        add(ydoc, { type: 'pen', ...at(e), color: hex(e.strokeColor) || undefined, points: e.points.flatMap(([px, py]) => [px, py]) })
        added++
      } else if (e.type === 'arrow' || e.type === 'line') {
        // (Arrows go after the boxes they join; see below.)
      } else if (e.type !== 'text') left++ // (pictures, frames, embeds)
    }
    for (const e of els) {
      if (e.type !== 'arrow' && e.type !== 'line') continue
      const pts = Array.isArray(e.points) && e.points.length ? e.points : [[0, 0], [e.width || 0, e.height || 0]]
      const from = ids.get(e.startBinding?.elementId) || null
      const to = ids.get(e.endBinding?.elementId) || null
      const { x: sx, y: sy } = at(e)
      if (!from && !to && pts.length > 2) {
        // A free line with bends: drawn as it is.
        add(ydoc, { type: 'pen', x: sx, y: sy, color: hex(e.strokeColor) || undefined, points: pts.flatMap(([px, py]) => [px, py]) })
      } else {
        const [ax, ay] = pts[0]
        const [bx, by] = pts[pts.length - 1]
        add(ydoc, {
          type: 'connector',
          from,
          to,
          x: sx + ax,
          y: sy + ay,
          w: bx - ax,
          h: by - ay,
          color: hex(e.strokeColor) || undefined,
          head: e.type === 'arrow' && e.endArrowhead !== null ? 'arrow' : 'none',
          tail: e.startArrowhead ? 'arrow' : 'none',
          route: e.elbowed ? 'elbow' : 'straight',
          text: words.get(e.id) || ''
        })
      }
      added++
    }
  })
  return { added, left }
}
