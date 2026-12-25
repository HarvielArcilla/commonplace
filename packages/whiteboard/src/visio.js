// A Visio drawing (.vsdx) onto a commonBoard: each page's boxes with their
// words and fills, in their places, and its connectors, joined to what
// they join. Pages sit side by side. Groups come apart into their shapes;
// pictures and embedded objects don't come over (they're counted), and
// nothing is rotated. Visio's older .vsd isn't read. No DOM code.

import { $t } from '@commonplace/words'
import { openZip } from '@commonplace/formats/zip'
import { DOMParser } from '@xmldom/xmldom'
import { addShape } from './model.js'

const INCH = 96 // board units to an inch, Visio's own unit
const PAGE_GAP = 240

const kids = (node, name) => (node ? [...node.childNodes].filter((n) => n.nodeType === 1 && (!name || n.localName === name)) : [])
const kid = (node, name) => kids(node, name)[0] || null
const parse = (text) => new DOMParser({ onError: () => {} }).parseFromString(text, 'text/xml')
const add = (ydoc, fields) => addShape(ydoc, Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null)))

// The shapes Visio's masters stand for, by name.
const KINDS = [
  [/decision|diamond/i, 'diamond'],
  [/start\/end|terminator|rounded process|pill/i, 'terminal'],
  [/ellipse|circle|oval/i, 'ellipse'],
  [/database|cylinder|stored data|disk/i, 'cylinder'],
  [/document/i, 'document'],
  [/^data$|parallelogram|input\/output|i\/o/i, 'parallelogram'],
  [/hexagon|preparation/i, 'hexagon'],
  [/cloud/i, 'cloud'],
  [/^text$|text block|callout/i, 'text'],
  [/sticky|note/i, 'sticky']
]

// A shape's cells: its own, over its master's.
function cellsOf (shape, inherited = {}) {
  const out = { ...inherited }
  for (const c of kids(shape, 'Cell')) out[c.getAttribute('N')] = c.getAttribute('V')
  return out
}

const num = (v, fallback = 0) => (v == null || v === '' || Number.isNaN(Number(v)) ? fallback : Number(v))
const hex = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v) : null)
const textOf = (shape) => {
  const t = kid(shape, 'Text')
  return t ? t.textContent.replace(/\r\n?/g, '\n').replace(/\u2028|\u2029/g, '\n').trim() : ''
}

// A part's relationships: id -> path.
async function relsOf (zip, path) {
  const dir = path.slice(0, path.lastIndexOf('/') + 1)
  const file = zip.file(`${dir}_rels/${path.slice(dir.length)}.rels`)
  const out = new Map()
  if (!file) return out
  for (const r of [...parse(await file.async('string')).getElementsByTagName('Relationship')]) {
    const target = r.getAttribute('Target')
    out.set(r.getAttribute('Id'), target.startsWith('/') ? target.slice(1) : normal(dir + target))
  }
  return out
}
const normal = (p) => p.split('/').reduce((a, part) => (part === '..' ? a.slice(0, -1) : part === '.' ? a : [...a, part]), []).join('/')
const relId = (node) => {
  const rel = kid(node, 'Rel')
  return rel && (rel.getAttribute('r:id') || rel.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'))
}

export async function importVsdx (ydoc, bytes, { x = 0, y = 0 } = {}) {
  let zip
  try { zip = await openZip(bytes, { max: 512 * 1024 * 1024 }) } catch (err) { throw err.said ? err : new Error($t('This isn’t a Visio drawing.')) }
  const pagesPath = 'visio/pages/pages.xml'
  if (!zip.file(pagesPath)) throw new Error(zip.file('visio/document.xml') ? $t('This Visio file has no pages.') : $t('This isn’t a Visio drawing.'))

  // Masters: their names, and their shapes' cells.
  const masters = new Map()
  const mastersPath = 'visio/masters/masters.xml'
  if (zip.file(mastersPath)) {
    const rels = await relsOf(zip, mastersPath)
    for (const m of [...parse(await zip.file(mastersPath).async('string')).getElementsByTagName('Master')]) {
      const entry = { name: m.getAttribute('NameU') || m.getAttribute('Name') || '', shapes: new Map(), top: {} }
      const file = zip.file(rels.get(relId(m)) || '')
      if (file) {
        const doc = parse(await file.async('string'))
        const all = [...doc.getElementsByTagName('Shape')]
        for (const s of all) entry.shapes.set(s.getAttribute('ID'), { cells: cellsOf(s), text: textOf(s) })
        entry.top = all[0] ? entry.shapes.get(all[0].getAttribute('ID')) : { cells: {}, text: '' }
      }
      masters.set(m.getAttribute('ID'), entry)
    }
  }

  const pageRels = await relsOf(zip, pagesPath)
  const pages = [...parse(await zip.file(pagesPath).async('string')).getElementsByTagName('Page')].filter((p) => p.getAttribute('Background') !== '1')
  let left = 0
  let added = 0
  let offsetX = x

  for (const page of pages) {
    const file = zip.file(pageRels.get(relId(page)) || '')
    if (!file) continue
    const sheet = cellsOf(kid(page, 'PageSheet') || page)
    const pageH = num(sheet.PageHeight, 11)
    const doc = parse(await file.async('string'))
    const root = doc.documentElement

    const boxes = new Map() // Visio id -> board id
    const lines = [] // 1-D shapes, joined once every box is placed
    let right = 0

    // A shape, where it is on the page (origin: the group it's in).
    const walk = (shape, ox, oy, masterId, inGroup) => {
      const id = shape.getAttribute('ID')
      const mid = shape.getAttribute('Master') || masterId
      const master = masters.get(mid)
      const fromMaster = (inGroup && shape.getAttribute('MasterShape') ? master?.shapes.get(shape.getAttribute('MasterShape')) : master?.top) || { cells: {}, text: '' }
      const c = cellsOf(shape, fromMaster.cells)
      const type = shape.getAttribute('Type')
      const w = num(c.Width)
      const h = num(c.Height)
      const left0 = ox + num(c.PinX) - num(c.LocPinX, w / 2)
      const bottom0 = oy + num(c.PinY) - num(c.LocPinY, h / 2)
      const text = textOf(shape) || fromMaster.text || ''

      if (type === 'Foreign' || type === 'Guide') { if (type === 'Foreign') left++; return }
      if (c.BeginX != null && c.EndX != null) { // (a 1-D shape: a connector or line)
        lines.push({ id, begin: [ox + num(c.BeginX), oy + num(c.BeginY)], end: [ox + num(c.EndX), oy + num(c.EndY)], text, name: master?.name || '', head: c.EndArrow, tail: c.BeginArrow, color: hex(c.LineColor) })
        return
      }
      if (type === 'Group') {
        const inner = kid(shape, 'Shapes')
        const children = kids(inner, 'Shape')
        for (const s of children) walk(s, left0, bottom0, mid, true)
        if (text) { boxes.set(id, place({ type: 'text', left: left0, bottom: bottom0, w, h, text })); added++ }
        else { const first = children.map((s) => boxes.get(s.getAttribute('ID'))).find(Boolean); if (first) boxes.set(id, first) } // (lines to the group join its first box)
        return
      }
      if (!(w > 0 && h > 0) && !text) return
      const kind = KINDS.find(([re]) => re.test(master?.name || shape.getAttribute('NameU') || ''))?.[1] || 'rect'
      const fill = c.FillPattern === '0' ? null : hex(c.FillForegnd)
      boxes.set(id, place({ type: kind, left: left0, bottom: bottom0, w, h, text, color: kind === 'text' ? null : fill || (kind === 'sticky' ? null : '#ffffff') }))
      added++
    }
    const place = ({ type, left: l, bottom, w, h, text, color }) => {
      const bx = offsetX + l * INCH
      const by = y + (pageH - (bottom + h)) * INCH
      right = Math.max(right, l + w)
      return add(ydoc, { type, x: Math.round(bx), y: Math.round(by), w: Math.max(12, Math.round(w * INCH)), h: Math.max(12, Math.round(h * INCH)), text, color: color || undefined })
    }

    ydoc.transact(() => {
      for (const s of kids(kid(root, 'Shapes'), 'Shape')) walk(s, 0, 0, null, false)

      // Connectors: joined at each end where Visio says they're glued.
      const glued = new Map() // connector id -> { from, to }
      for (const g of [...root.getElementsByTagName('Connect')]) {
        const end = g.getAttribute('FromCell') === 'BeginX' ? 'from' : g.getAttribute('FromCell') === 'EndX' ? 'to' : null
        if (!end) continue
        const entry = glued.get(g.getAttribute('FromSheet')) || {}
        entry[end] = boxes.get(g.getAttribute('ToSheet')) || null
        glued.set(g.getAttribute('FromSheet'), entry)
      }
      for (const l of lines) {
        const j = glued.get(l.id) || {}
        const [ax, ay] = [offsetX + l.begin[0] * INCH, y + (pageH - l.begin[1]) * INCH]
        const [bx, by] = [offsetX + l.end[0] * INCH, y + (pageH - l.end[1]) * INCH]
        right = Math.max(right, l.begin[0], l.end[0])
        const connector = /connector/i.test(l.name)
        add(ydoc, {
          type: 'connector',
          from: j.from || null,
          to: j.to || null,
          x: Math.round(ax),
          y: Math.round(ay),
          w: Math.round(bx - ax),
          h: Math.round(by - ay),
          color: l.color || undefined,
          head: l.head != null ? (num(l.head) > 0 ? 'arrow' : 'none') : connector ? 'arrow' : 'none',
          tail: num(l.tail) > 0 ? 'arrow' : 'none',
          route: /dynamic/i.test(l.name) ? 'elbow' : 'straight',
          text: l.text
        })
        added++
      }
    })
    offsetX += Math.max(right * INCH, 200) + PAGE_GAP
  }
  return { pages: pages.length, added, left }
}
