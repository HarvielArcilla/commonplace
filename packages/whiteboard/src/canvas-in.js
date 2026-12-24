// An Obsidian canvas (.canvas, the JSON Canvas format) as a whiteboard:
// cards as sticky notes and boxes, groups as frames of a kind, and the
// arrows between them. https://jsoncanvas.org

import { addShape, STICKY_COLORS } from './model.js'

const COLOR = { 1: '#ffc8dd', 2: '#ffd6a5', 3: '#fff1a8', 4: '#c9f2d9', 5: '#cde7ff', 6: '#e4d7ff' }
const colorOf = (c, none) => COLOR[c] || (/^#[\da-f]{6}$/i.test(c || '') ? c : none)

// nameOf(path): what a file on it is called. Returns how many things came.
export function importCanvas (ydoc, text, { nameOf = (p) => p.split('/').pop() } = {}) {
  const { nodes = [], edges = [] } = JSON.parse(String(text).trim() || '{}')
  const ids = new Map()
  ydoc.transact(() => {
    // (Groups first, so what's in them is on top.)
    for (const n of [...nodes].sort((a, b) => (b.type === 'group') - (a.type === 'group'))) {
      const at = { x: Number(n.x) || 0, y: Number(n.y) || 0, w: Math.max(40, Number(n.width) || 200), h: Math.max(30, Number(n.height) || 100) }
      const words = n.type === 'file' ? nameOf(n.file || '') : n.type === 'link' ? n.url : n.type === 'group' ? n.label : n.text
      ids.set(n.id, addShape(ydoc, { ...at, type: n.type === 'text' ? 'sticky' : 'rect', color: colorOf(n.color, n.type === 'text' ? STICKY_COLORS[6] : '#ffffff'), text: plain(words || ''), size: 16 }))
    }
    for (const e of edges) {
      const [from, to] = [ids.get(e.fromNode), ids.get(e.toNode)]
      if (from && to) addShape(ydoc, { type: 'connector', x: 0, y: 0, from, to, text: String(e.label || ''), head: e.toEnd === 'none' ? 'none' : 'arrow', tail: e.fromEnd === 'arrow' ? 'arrow' : 'none' })
    }
  }, 'local')
  return ids.size
}

// A card's Markdown as words.
const plain = (md) => md.replace(/!?\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_a, p, alias) => alias || p).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^#+\s+/gm, '').replace(/(\*\*|__|==|~~)(.+?)\1/g, '$2').slice(0, 5000)
