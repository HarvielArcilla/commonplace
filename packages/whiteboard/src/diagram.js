// Diagrams on a commonBoard: shapes from libraries (flowcharts, org charts,
// network and cloud), connectors that stay attached to what they join, a
// tidy layered layout, and the diagram formats people already have:
// draw.io files (in and out) and Mermaid flowcharts (in). No DOM code.
//
// A connector is a shape too (type 'connector'):
//   from, to:  the ids of the shapes it joins, or null for a free end
//   x, y, w, h: where a free end is (start, and the end relative to it)
//   route:     'straight' | 'elbow'
//   head, tail: 'arrow' | 'none' (the end, the start)
//   text:      its label (Y.Text)
// Its ends are worked out from where its shapes are now, so moving a shape
// brings its connectors with it, on every computer.

// ---- the libraries --------------------------------------------------------------

// Boxes beyond sticky / rect / ellipse / text. Each has a usual size.
export const DIAGRAM_BOXES = {
  diamond: [160, 110],
  parallelogram: [190, 90],
  terminal: [170, 70],
  document: [170, 100],
  cylinder: [130, 110],
  hexagon: [170, 90],
  cloud: [190, 120],
  card: [200, 84],
  icon: [104, 104]
}

// Line drawings in a 24-unit square (stroked, not filled): drawn for
// commonplace, not taken from any icon set.
export const ICONS = {
  server: 'M5 3h14v6H5zM5 9h14v6H5zM5 15h14v6H5zM8 6h.01M8 12h.01M8 18h.01M12 6h4M12 12h4M12 18h4',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  laptop: 'M5 5h14v10H5zM2 18h20l-2 2H4z',
  phone: 'M7 2h10v20H7zM11 18h2',
  router: 'M3 13h18v6H3zM7 16h.01M11 16h.01M8 13l-2-6M16 13l2-6M9.5 9.5a4 4 0 0 1 5 0M7.5 7a7 7 0 0 1 9 0',
  firewall: 'M3 4h18v16H3zM3 9h18M3 15h18M9 4v5M15 9v6M9 15v5',
  cloud: 'M7 18a4 4 0 0 1-.5-8 6 6 0 0 1 11.5-1.5A4.5 4.5 0 0 1 17.5 18z',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.5 3.7 5.5 3.7 9s-1.2 6.5-3.7 9c-2.5-2.5-3.7-5.5-3.7-9S9.5 5.5 12 3z',
  user: 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 3.6-7 8-7s8 3 8 7',
  users: 'M9 4a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.2 3.2 0 0 1 0 6.2M17.5 14c2.4.6 4 2.8 4 5.5',
  storage: 'M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4',
  queue: 'M3 6h4v12H3zM10 6h4v12h-4zM17 6h4v12h-4z',
  lock: 'M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11M12 15v2',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1',
  api: 'M8 6 3 12l5 6M16 6l5 6-5 6M14 4l-4 16',
  function: 'M6 20c3 0 3-4 4-8s1-8 4-8M7 11h8'
}

// What the Shapes menu offers: [section, [[label, fields]...]].
export const LIBRARY = [
  ['Basic', [['Rectangle', { type: 'rect' }], ['Ellipse', { type: 'ellipse' }], ['Diamond', { type: 'diamond' }], ['Hexagon', { type: 'hexagon' }], ['Cloud', { type: 'cloud' }], ['Sticky note', { type: 'sticky' }]]],
  ['Flowchart', [['Start or end', { type: 'terminal', text: 'Start' }], ['Step', { type: 'rect', text: 'Step' }], ['Decision', { type: 'diamond', text: 'Yes?' }], ['Input or output', { type: 'parallelogram', text: 'Input' }], ['Document', { type: 'document', text: 'Report' }], ['Data', { type: 'cylinder', text: 'Data' }], ['Preparation', { type: 'hexagon', text: 'Prepare' }]]],
  ['Org chart', [['Person', { type: 'card', text: 'Name\nRole' }], ['Team', { type: 'card', text: 'Team\nWhat they do', color: '#eef3fb' }]]],
  ['Network and cloud', Object.keys(ICONS).map((icon) => [icon[0].toUpperCase() + icon.slice(1), { type: 'icon', icon, text: icon[0].toUpperCase() + icon.slice(1) }])]
]

// ---- connectors ---------------------------------------------------------------------

const center = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })

// Where a line from a box's center toward (tx, ty) leaves the box (a
// diamond or an ellipse by its own outline).
export function edgePoint (s, tx, ty) {
  const c = center(s)
  const dx = tx - c.x
  const dy = ty - c.y
  if (!dx && !dy) return c
  const hw = Math.abs(s.w) / 2
  const hh = Math.abs(s.h) / 2
  let t
  if (s.type === 'ellipse' || s.type === 'cylinder' || s.type === 'terminal' || s.type === 'cloud') t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh))
  else if (s.type === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh)
  else t = Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9))
  return { x: c.x + dx * t, y: c.y + dy * t }
}

// The middle of a box's side facing a point: for elbows.
function sidePoint (s, tx, ty, horizontal) {
  const c = center(s)
  if (horizontal) return { x: tx > c.x ? s.x + s.w : s.x, y: c.y }
  return { x: c.x, y: ty > c.y ? s.y + s.h : s.y }
}

// The points a connector passes through: [{ x, y }, ...] (two for straight,
// up to four for an elbow). shapeOf(id) gives a shape, or null.
export function connectorPoints (c, shapeOf) {
  const a = c.from ? shapeOf(c.from) : null
  const b = c.to ? shapeOf(c.to) : null
  const freeStart = { x: c.x, y: c.y }
  const freeEnd = { x: c.x + c.w, y: c.y + c.h }
  const ca = a ? center(a) : freeStart
  const cb = b ? center(b) : freeEnd
  if (c.route !== 'elbow') {
    const p1 = a ? edgePoint(a, cb.x, cb.y) : freeStart
    const p2 = b ? edgePoint(b, ca.x, ca.y) : freeEnd
    return [p1, p2]
  }
  // Along the way with the wider gap between the boxes (a layered chart's
  // layers are far apart), or the centres' when an end is free.
  const gap = (lo1, len1, lo2, len2) => Math.max(lo2 - (lo1 + len1), lo1 - (lo2 + len2))
  const horizontal = a && b ? gap(a.x, a.w, b.x, b.w) > gap(a.y, a.h, b.y, b.h) : Math.abs(cb.x - ca.x) >= Math.abs(cb.y - ca.y)
  // Going back against the flow (up, or to the left) and off to one side:
  // an L that goes around what's between rather than through it.
  const back = horizontal ? cb.x < ca.x : cb.y < ca.y
  if (a && b && back && Math.abs(cb.x - ca.x) > (a.w + b.w) / 2 && Math.abs(cb.y - ca.y) > (a.h + b.h) / 2) {
    if (horizontal) {
      const p1 = sidePoint(a, cb.x, cb.y, true)
      const p2 = sidePoint(b, ca.x, ca.y, false)
      return [p1, { x: p2.x, y: p1.y }, p2]
    }
    const p1 = sidePoint(a, cb.x, cb.y, false)
    const p2 = sidePoint(b, ca.x, ca.y, true)
    return [p1, { x: p1.x, y: p2.y }, p2]
  }
  const p1 = a ? sidePoint(a, cb.x, cb.y, horizontal) : freeStart
  const p2 = b ? sidePoint(b, ca.x, ca.y, horizontal) : freeEnd
  if (horizontal) {
    if (Math.abs(p1.y - p2.y) < 1) return [p1, p2]
    const mx = (p1.x + p2.x) / 2
    return [p1, { x: mx, y: p1.y }, { x: mx, y: p2.y }, p2]
  }
  if (Math.abs(p1.x - p2.x) < 1) return [p1, p2]
  const my = (p1.y + p2.y) / 2
  return [p1, { x: p1.x, y: my }, { x: p2.x, y: my }, p2]
}

// The middle of a connector's path, for its label.
export function midpoint (points) {
  let total = 0
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
  let half = total / 2
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
    if (half <= len && len) return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * (half / len), y: points[i - 1].y + (points[i].y - points[i - 1].y) * (half / len) }
    half -= len
  }
  return points[0]
}

// ---- tidy layout --------------------------------------------------------------------

// A layered layout (the usual way for flowcharts and org charts): each box
// goes one layer below the boxes that point to it, boxes in a layer are
// ordered to cross as few connectors as they can, and layers are centered.
// nodes: [{ id, w, h }], edges: [{ from, to }]. Returns Map id -> { x, y }
// (top-left), starting at (0, 0).
export function layout (nodes, edges, { direction = 'down', gap = 48, layerGap = 80 } = {}) {
  const ids = nodes.map((n) => n.id)
  const known = new Set(ids)
  const out = new Map(ids.map((id) => [id, []]))
  const into = new Map(ids.map((id) => [id, []]))
  // Loops would never settle: the edges that close one point back up instead.
  const state = new Map()
  const back = new Set()
  const visit = (id) => {
    state.set(id, 1)
    for (const e of edges) {
      if (e.from !== id || !known.has(e.to) || e.from === e.to) continue
      if (state.get(e.to) === 1) back.add(e)
      else if (!state.get(e.to)) visit(e.to)
    }
    state.set(id, 2)
  }
  for (const id of ids) if (!state.get(id)) visit(id)
  for (const e of edges) {
    if (!known.has(e.from) || !known.has(e.to) || e.from === e.to) continue
    const [f, t] = back.has(e) ? [e.to, e.from] : [e.from, e.to]
    out.get(f).push(t)
    into.get(t).push(f)
  }
  // Layers: the longest way down from a box with nothing above it.
  const layer = new Map()
  const depth = (id, seen = new Set()) => {
    if (layer.has(id)) return layer.get(id)
    if (seen.has(id)) return 0
    seen.add(id)
    const d = into.get(id).length ? Math.max(...into.get(id).map((p) => depth(p, seen) + 1)) : 0
    layer.set(id, d)
    return d
  }
  for (const id of ids) depth(id)
  const layers = []
  for (const id of ids) (layers[layer.get(id)] ||= []).push(id)
  // Order within layers: each box near the middle of its neighbours, a few
  // times down and up.
  const pos = new Map()
  const index = () => layers.forEach((l) => l.forEach((id, i) => pos.set(id, i)))
  index()
  const bary = (id, near) => { const n = near.get(id); return n.length ? n.reduce((s, x) => s + pos.get(x), 0) / n.length : pos.get(id) }
  for (let round = 0; round < 6; round++) {
    const down = round % 2 === 0
    const order = down ? layers.slice(1) : layers.slice(0, -1).reverse()
    for (const l of order) { l.sort((a, b) => bary(a, down ? into : out) - bary(b, down ? into : out)); l.forEach((id, i) => pos.set(id, i)) }
  }
  // Places: across a layer one after another, layers centered on the widest.
  const size = new Map(nodes.map((n) => [n.id, n]))
  const across = (id) => (direction === 'down' ? size.get(id).w : size.get(id).h)
  const along = (id) => (direction === 'down' ? size.get(id).h : size.get(id).w)
  const widths = layers.map((l) => l.reduce((s, id) => s + across(id), 0) + gap * (l.length - 1))
  const widest = Math.max(0, ...widths)
  const result = new Map()
  let at = 0
  layers.forEach((l, li) => {
    const thick = Math.max(...l.map(along))
    let x = (widest - widths[li]) / 2
    for (const id of l) {
      const offset = (thick - along(id)) / 2
      result.set(id, direction === 'down' ? { x, y: at + offset } : { x: at + offset, y: x })
      x += across(id) + gap
    }
    at += thick + layerGap
  })
  return result
}

// ---- Mermaid ------------------------------------------------------------------------

// A Mermaid flowchart ("flowchart TD" / "graph LR") as
// { direction: 'down' | 'right', nodes: [{ id, label, type }], edges: [{ from, to, label, head }] }.
export function parseMermaid (text) {
  const lines = String(text || '').replace(/%%.*$/gm, '').split(/\n|;/).map((l) => l.trim()).filter(Boolean)
  const first = /^(flowchart|graph)\s+(TB|TD|BT|LR|RL)\b/i.exec(lines[0] || '')
  if (!first) throw new Error('Only Mermaid flowcharts can come in so far: they start with “flowchart TD” or “graph LR”.')
  const direction = /LR|RL/i.test(first[2]) ? 'right' : 'down'
  const nodes = new Map()
  const edges = []
  // A node, written id, id[text], id(text), id{text} and so on.
  const NODE = /^([A-Za-z0-9_\u00C0-\uFFFF-]+)\s*(\(\[.*?\]\)|\[\(.*?\)\]|\(\(.*?\)\)|\{\{.*?\}\}|\[\/.*?\/\]|\[\\.*?\\\]|>.*?\]|\[.*?\]|\(.*?\)|\{.*?\})?/u
  const SHAPE = [['([', '])', 'terminal'], ['[(', ')]', 'cylinder'], ['((', '))', 'ellipse'], ['{{', '}}', 'hexagon'], ['[/', '/]', 'parallelogram'], ['[\\', '\\]', 'parallelogram'], ['>', ']', 'rect'], ['[', ']', 'rect'], ['(', ')', 'terminal'], ['{', '}', 'diamond']]
  const node = (src) => {
    const m = NODE.exec(src)
    if (!m) return null
    const id = m[1]
    let label = null
    let type = 'rect'
    if (m[2]) {
      const [open, close, t] = SHAPE.find(([o, c]) => m[2].startsWith(o) && m[2].endsWith(c))
      label = m[2].slice(open.length, m[2].length - close.length).trim().replace(/^"(.*)"$/, '$1')
      type = t
    }
    const had = nodes.get(id)
    if (!had) nodes.set(id, { id, label: label ?? id, type })
    else if (label != null) Object.assign(had, { label, type })
    return { id, rest: src.slice(m[0].length).trim() }
  }
  // A link: -->, ---, -.->, ==>, with |text| or -- text --> on it.
  const LINK = /^(?:--\s*(.+?)\s*(-->|---)|-\.\s*(.+?)\s*\.->|==\s*(.+?)\s*==>|(-->|---|-\.->|-\.-|==>|===|--o|--x|<-->))\s*(?:\|([^|]*)\|)?\s*/
  for (const line of lines.slice(1)) {
    if (/^(subgraph|end|classDef|class|style|linkStyle|click|direction)\b/i.test(line)) continue
    let cur = node(line)
    while (cur && cur.rest) {
      const l = LINK.exec(cur.rest)
      if (!l) break
      const arrow = l[2] || (l[3] != null ? '.->' : null) || (l[4] != null ? '==>' : null) || l[5]
      const label = (l[1] || l[3] || l[4] || l[6] || '').trim()
      const next = node(cur.rest.slice(l[0].length))
      if (!next) break
      edges.push({ from: cur.id, to: next.id, label, head: /-$|---|===|-\.-$/.test(arrow) && !/>/.test(arrow) ? 'none' : 'arrow', tail: arrow === '<-->' ? 'arrow' : 'none' })
      cur = next
    }
  }
  if (!nodes.size) throw new Error('That flowchart has nothing in it.')
  return { direction, nodes: [...nodes.values()], edges }
}

// ---- draw.io ------------------------------------------------------------------------

const DRAWIO_SHAPES = [
  [/shape=(rhombus)|rhombus/, 'diamond'],
  [/ellipse|shape=doubleEllipse/, 'ellipse'],
  [/shape=parallelogram/, 'parallelogram'],
  [/shape=hexagon/, 'hexagon'],
  [/shape=cylinder|shape=datastore/, 'cylinder'],
  [/shape=document/, 'document'],
  [/shape=cloud/, 'cloud'],
  [/rounded=1.*arcSize=50|shape=terminator/, 'terminal'],
  [/^text;|shape=text/, 'text'],
  [/shape=note|sticky/, 'sticky']
]
const styleOf = (style) => Object.fromEntries(String(style || '').split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return i < 0 ? [kv, true] : [kv.slice(0, i), kv.slice(i + 1)] }))
const unhtml = (s) => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\n{2,}/g, '\n').trim()
const attrsOf = (tag) => {
  const out = {}
  for (const m of tag.matchAll(/([\w:-]+)="([^"]*)"/g)) out[m[1]] = m[2].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#10;/g, '\n').replace(/&#xa;/gi, '\n').replace(/&amp;/g, '&')
  return out
}

// A draw.io file's first page as { nodes: [{ id, label, type, x, y, w, h,
// color }], edges: [{ from, to, label, head, route }] }. Compressed pages
// are opened with inflate(base64) -> the page's XML (given by the caller,
// which has zlib or the browser's DecompressionStream).
export async function parseDrawio (xml, { inflate = null } = {}) {
  let model = String(xml || '')
  if (!/<mxGraphModel/.test(model)) {
    const page = /<diagram[^>]*>([\s\S]*?)<\/diagram>/.exec(model)?.[1]?.trim()
    if (!page) throw new Error('That isn’t a draw.io diagram.')
    if (!inflate) throw new Error('This draw.io file is compressed.')
    model = decodeURIComponent(await inflate(page))
  }
  const nodes = []
  const edges = []
  for (const m of model.matchAll(/<mxCell\b([^>]*?)(\/>|>([\s\S]*?)<\/mxCell>)/g)) {
    const a = attrsOf(m[1])
    const geo = m[3] ? attrsOf(/<mxGeometry\b([^>]*)/.exec(m[3])?.[1] || '') : {}
    const st = styleOf(a.style)
    if (a.vertex === '1') {
      const type = DRAWIO_SHAPES.find(([re]) => re.test(a.style || ''))?.[1] || (st.rounded === '1' || st.rounded === true ? 'rect' : 'rect')
      nodes.push({ id: a.id, label: unhtml(a.value), type, x: Number(geo.x) || 0, y: Number(geo.y) || 0, w: Number(geo.width) || 120, h: Number(geo.height) || 60, color: /^#[0-9a-f]{6}$/i.test(st.fillColor || '') ? st.fillColor : null })
    } else if (a.edge === '1') {
      edges.push({ from: a.source || null, to: a.target || null, label: unhtml(a.value), head: st.endArrow === 'none' ? 'none' : 'arrow', tail: st.startArrow && st.startArrow !== 'none' ? 'arrow' : 'none', route: /orthogonalEdgeStyle|elbowEdgeStyle/.test(a.style || '') ? 'elbow' : 'straight' })
    }
  }
  // (Labels on edges are sometimes separate cells with the edge as parent.)
  return { nodes, edges: edges.filter((e) => e.from || e.to) }
}

const xmlEscape = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;')
// (draw.io's labels are HTML: words are escaped for HTML, then for XML.)
const label = (text) => xmlEscape(String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>'))
const TO_DRAWIO = {
  rect: 'rounded=1;whiteSpace=wrap;html=1;',
  sticky: 'shape=note;whiteSpace=wrap;html=1;size=14;',
  ellipse: 'ellipse;whiteSpace=wrap;html=1;',
  text: 'text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;',
  diamond: 'rhombus;whiteSpace=wrap;html=1;',
  parallelogram: 'shape=parallelogram;perimeter=parallelogramPerimeter;whiteSpace=wrap;html=1;',
  terminal: 'rounded=1;whiteSpace=wrap;html=1;arcSize=50;',
  document: 'shape=document;whiteSpace=wrap;html=1;boundedLbl=1;',
  cylinder: 'shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;',
  hexagon: 'shape=hexagon;perimeter=hexagonPerimeter2;whiteSpace=wrap;html=1;',
  cloud: 'ellipse;shape=cloud;whiteSpace=wrap;html=1;',
  card: 'rounded=1;whiteSpace=wrap;html=1;',
  icon: 'rounded=1;whiteSpace=wrap;html=1;dashed=1;'
}

// A board's boxes and connectors as a draw.io file (uncompressed, so it
// stays readable). Drawings and free lines don't go.
export function toDrawio (shapes, { title = 'Board' } = {}) {
  const cells = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>']
  const boxes = new Set()
  for (const s of shapes) {
    const style = TO_DRAWIO[s.type]
    if (!style) continue
    boxes.add(s.id)
    const fill = /^#[0-9a-f]{6}$/i.test(s.color || '') && s.type !== 'text' ? `fillColor=${s.color};` : ''
    cells.push(`<mxCell id="${xmlEscape(s.id)}" value="${label(s.text)}" style="${style}${fill}" vertex="1" parent="1"><mxGeometry x="${Math.round(s.x)}" y="${Math.round(s.y)}" width="${Math.round(s.w)}" height="${Math.round(s.h)}" as="geometry"/></mxCell>`)
  }
  for (const s of shapes) {
    if (s.type !== 'connector' && s.type !== 'arrow' && s.type !== 'line') continue
    const style = `${s.route === 'elbow' ? 'edgeStyle=orthogonalEdgeStyle;' : ''}html=1;endArrow=${s.type === 'line' || s.head === 'none' ? 'none' : 'classic'};${s.tail === 'arrow' ? 'startArrow=classic;' : ''}`
    const src = s.from && boxes.has(s.from) ? ` source="${xmlEscape(s.from)}"` : ''
    const tgt = s.to && boxes.has(s.to) ? ` target="${xmlEscape(s.to)}"` : ''
    const free = `${src ? '' : `<mxPoint x="${Math.round(s.x)}" y="${Math.round(s.y)}" as="sourcePoint"/>`}${tgt ? '' : `<mxPoint x="${Math.round(s.x + s.w)}" y="${Math.round(s.y + s.h)}" as="targetPoint"/>`}`
    cells.push(`<mxCell id="${xmlEscape(s.id)}" value="${label(s.text)}" style="${style}" edge="1" parent="1"${src}${tgt}><mxGeometry relative="1" as="geometry">${free}</mxGeometry></mxCell>`)
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="commonplace"><diagram name="${xmlEscape(title)}" id="page-1"><mxGraphModel grid="1" gridSize="10"><root>${cells.join('')}</root></mxGraphModel></diagram></mxfile>\n`
}
