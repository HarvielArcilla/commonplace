// draw.io diagrams (.drawio): brought onto a commonBoard, or opened and
// saved where they are. Boxes, pictures and the lines that join them are
// shapes here; saving changes only what changed, so styles, layers, links
// and a file's other pages stay as they were. No DOM code.

import { $t } from '@commonplace/words'
import zlib from 'node:zlib'
import { decodeFile, encodeFile } from '@commonplace/formats/text-file'
import { parseXml, kids, kid, attr, textOf, xmlOf, openTag, withAttrs, splice, esc, find } from '@commonplace/formats/ooxml'
import { takeRecords, changedRecords } from '@commonplace/core/records'
import { addShape, allShapes, SHAPES } from './model.js'

const NOT = $t('This isn’t a draw.io diagram.')
const BY_STYLE = [
  [/shape=rhombus|(^|;)rhombus/, 'diamond'],
  [/shape=cloud/, 'cloud'],
  [/shape=parallelogram/, 'parallelogram'],
  [/shape=hexagon/, 'hexagon'],
  [/shape=(cylinder|datastore)/, 'cylinder'],
  [/shape=document/, 'document'],
  [/rounded=1.*arcSize=50|shape=(mxgraph\.flowchart\.)?terminator/, 'terminal'],
  [/(^|;)text(;|$)|shape=text/, 'text'],
  [/shape=note|sticky/, 'sticky'],
  [/(^|;)ellipse|shape=(doubleEllipse|ellipse)/, 'ellipse']
]
const STYLES = {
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
const num = (v, d = 0) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d)
const color = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : null)

// "rounded=1;fillColor=#fff;" one key at a time.
const styleOf = (style) => Object.fromEntries(String(style || '').split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return i < 0 ? [kv, true] : [kv.slice(0, i), kv.slice(i + 1)] }))
function styled (style, patch) {
  const parts = String(style || '').split(';').filter(Boolean)
  for (const [k, v] of Object.entries(patch)) {
    const i = parts.findIndex((p) => p.split('=')[0] === k)
    if (v == null) { if (i >= 0) parts.splice(i, 1) } else if (i >= 0) parts[i] = `${k}=${v}`; else parts.push(`${k}=${v}`)
  }
  return parts.length ? `${parts.join(';')};` : ''
}
// (A label is HTML, unless its style says it isn't.)
const words = (value, style) => (/html=1/.test(style || '') ? String(value || '').replace(/\n/g, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|h\d|li)>(?!$)/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\n{2,}/g, '\n') : String(value || '')).trim()
const label = (text, style) => (/html=1/.test(style || '') ? String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>') : String(text || ''))
// A picture in a style has no ";base64", as the style is in parts by ";".
const picture = (st) => { const m = /^data:image\/(png|jpe?g|gif|webp|svg\+xml),(.+)$/.exec(String(st.image || '')); return m ? `data:image/${m[1]};base64,${m[2]}` : null }

const attrText = (v) => esc(v).replace(/\n/g, '&#xa;')

// The first page of a file: its XML, and how to put another in its place.
function firstPage (text) {
  if (!/<(mxfile|mxGraphModel|diagram)\b/.test(text)) throw new Error(NOT)
  const root = parseXml(text)
  const model = root.name === 'mxGraphModel' ? root : find(root, 'mxGraphModel')
  if (model) return { xml: xmlOf(model), put: (xml) => splice(text, [{ from: model.start, to: model.end, text: xml }]), pages: kids(root, 'diagram').length }
  const page = root.name === 'diagram' ? root : kid(root, 'diagram')
  const packed = page && textOf(page).trim()
  if (!packed) throw new Error(NOT)
  let xml
  try { xml = decodeURIComponent(zlib.inflateRawSync(Buffer.from(packed, 'base64')).toString('utf8')) } catch { throw new Error(NOT) }
  return { xml, put: (next) => splice(text, [{ from: page.from, to: page.to, text: zlib.deflateRawSync(encodeURIComponent(next)).toString('base64') }]), pages: kids(root, 'diagram').length }
}

// What's on a page: Map(id -> { node, cell, geo, style, at, fields }), at
// being where its parent puts it.
function readPage (xml) {
  const root = kid(parseXml(xml), 'root')
  const cells = new Map()
  for (const node of kids(root)) {
    // (One with a link or data of its own is wrapped in an <object>.)
    const cell = node.name === 'mxCell' ? node : kid(node, 'mxCell')
    const id = attr(node, 'id') || attr(cell, 'id')
    if (cell && id != null) cells.set(id, { id, node, cell, geo: kid(cell, 'mxGeometry'), style: attr(cell, 'style') || '', parent: attr(cell, 'parent'), value: node === cell ? attr(cell, 'value') : attr(node, 'label'), vertex: attr(cell, 'vertex') === '1', edge: attr(cell, 'edge') === '1' })
  }
  const place = (c, seen = 0) => {
    if (c.at) return c.at
    const up = cells.get(c.parent)
    c.at = up?.vertex && seen < 50 ? { x: place(up, seen + 1).x + num(attr(up.geo, 'x')), y: place(up, seen + 1).y + num(attr(up.geo, 'y')) } : { x: 0, y: 0 }
    return c.at
  }
  const left = new Set()
  const shapes = new Map()
  let z = 0
  const point = (c, as) => { const p = kids(c.geo, 'mxPoint').find((x) => attr(x, 'as') === as); return p && { x: num(attr(p, 'x')) + c.at.x, y: num(attr(p, 'y')) + c.at.y } }
  for (const c of cells.values()) {
    place(c)
    const st = styleOf(c.style)
    const up = cells.get(c.parent)
    if (c.vertex && up?.edge) {
      // Words on a line are a little box of the line's.
      if (!up.words && !words(up.value, up.style) && c.value) up.words = c
      continue
    }
    if (c.vertex) {
      if (/(^|;)group(;|$)/.test(c.style) && !c.value) continue
      const box = { x: c.at.x + num(attr(c.geo, 'x')), y: c.at.y + num(attr(c.geo, 'y')), w: Math.max(1, num(attr(c.geo, 'width'), 120)), h: Math.max(1, num(attr(c.geo, 'height'), 60)) }
      const text = words(c.value, c.style)
      if (st.image && st.image !== true) {
        const src = picture(st)
        if (!src) left.add($t('externally stored images'))
        c.fields = src ? { type: 'image', ...box, src } : { type: 'kept', ...box, label: text || $t('Image') }
      } else {
        const own = st.cpShape
        const type = STYLES[own] ? own : BY_STYLE.find(([re]) => re.test(c.style))?.[1] || 'rect'
        c.fields = { type, ...(own === 'icon' && st.cpIcon ? { icon: st.cpIcon } : {}), ...box, color: type === 'text' ? color(st.fontColor) || '#1f2430' : color(st.fillColor) || '#ffffff', size: Math.round(num(st.fontSize, 12)), text }
      }
    } else if (c.edge) {
      const from = cells.has(attr(c.cell, 'source')) ? attr(c.cell, 'source') : null
      const to = cells.has(attr(c.cell, 'target')) ? attr(c.cell, 'target') : null
      const a = point(c, 'sourcePoint') || { x: 0, y: 0 }
      const b = point(c, 'targetPoint') || a
      const bends = kids(kid(c.geo, 'Array'), 'mxPoint').map((p) => ({ x: num(attr(p, 'x')) + c.at.x, y: num(attr(p, 'y')) + c.at.y }))
      if (!from && !to && bends.length) {
        // A free line with bends: drawn as it is.
        c.fields = { type: 'pen', x: a.x, y: a.y, w: 0, h: 0, color: color(st.strokeColor) || '#1f2430', points: [a, ...bends, b].flatMap((p) => [p.x - a.x, p.y - a.y]) }
      } else c.fields = { type: 'connector', from, to, x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y, color: color(st.strokeColor) || '#1f2430', head: st.endArrow === 'none' ? 'none' : 'arrow', tail: st.startArrow && st.startArrow !== 'none' ? 'arrow' : 'none', route: /(orthogonal|elbow|entityRelation|segment)EdgeStyle/.test(c.style) ? 'elbow' : 'straight', size: Math.round(num(st.fontSize, 11)), text: words(c.value, c.style) }
    }
  }
  for (const c of cells.values()) {
    if (!c.fields) continue
    if (c.words && !c.fields.text) c.fields.text = words(c.words.value, c.words.style)
    // (A line to a group, which isn't shown, has a free end there.)
    if (c.edge) for (const k of ['from', 'to']) if (c.fields[k] && !cells.get(c.fields[k]).fields) c.fields[k] = null
    shapes.set(c.id, { ...c.fields, z: ++z })
  }
  return { root, cells, shapes, left: [...left] }
}

// Adds a diagram's first page to a board.
export function importDrawio (ydoc, text) {
  const { xml } = firstPage(String(text || ''))
  const { shapes } = readPage(xml)
  const all = [...shapes].filter(([, s]) => s.type !== 'kept').sort((a, b) => (a[1].type === 'connector') - (b[1].type === 'connector'))
  const boxes = all.filter(([, s]) => s.type !== 'connector')
  const [x, y] = ['x', 'y'].map((k) => (boxes.length ? boxes.reduce((n, [, s]) => Math.min(n, s[k]), Infinity) : 0))
  const ids = new Map()
  ydoc.transact(() => {
    for (const [id, { z, ...s }] of all) {
      if (s.type === 'connector') { s.from = ids.get(s.from) || null; s.to = ids.get(s.to) || null }
      ids.set(id, addShape(ydoc, { ...s, x: s.x - x, y: s.y - y }))
    }
  })
  return { added: all.length, left: shapes.size - all.length }
}

// ---- a file of its own ------------------------------------------------------------

function take (ydoc, bytes) {
  const page = firstPage(decodeFile(bytes).text)
  const { shapes, left } = readPage(page.xml)
  ydoc.transact(() => takeRecords(ydoc.getMap(SHAPES), shapes, { texts: ['text'] }))
  return { left: [...(page.pages > 1 ? [page.pages > 2 ? $t('{pages} more pages', { pages: page.pages - 1 }) : $t('another page')] : []), ...left] }
}
export const openDrawio = async (ydoc, bytes) => take(ydoc, bytes)
export const updateFromDrawio = async (ydoc, bytes) => { take(ydoc, bytes) }

export async function saveDrawio (bytes, base, now) {
  const { text, like } = decodeFile(bytes)
  const { gone, fresh, changed } = changedRecords(base.getMap(SHAPES), now.getMap(SHAPES))
  if (!gone.length && !fresh.length && !changed.length) return bytes
  const page = firstPage(text)
  return encodeFile(page.put(write(page.xml, now, { gone, fresh, changed })), like)
}

const EMPTY = '<mxGraphModel grid="1" gridSize="10"><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>'
// A board as a new diagram (not compressed, so it stays readable).
export function exportDrawio (ydoc, { title = $t('Board') } = {}) {
  const fresh = allShapes(ydoc).map(({ id, ...s }) => ({ id, now: s }))
  return `<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="commonplace"><diagram name="${attrText(title)}" id="page-1">${write(EMPTY, ydoc, { gone: [], changed: [], fresh })}</diagram></mxfile>\n`
}

function write (xml, now, { gone, fresh, changed }) {
  const { root, cells } = readPage(xml)
  const shapes = new Map(allShapes(now).map((s) => [s.id, s]))
  const text = new Map([...cells.values()].map((c) => [c, xmlOf(c.node)]))
  const lost = new Set(gone)
  // Where a cell's parent puts it now, and which parent: one that's gone
  // leaves its place to the one around it.
  const parentOf = (c) => { let up = cells.get(c.parent); while (up && lost.has(up.id)) up = cells.get(up.parent); return up || null }
  const offset = (up, seen = 0) => {
    if (!up?.vertex || seen > 50) return { x: 0, y: 0 }
    const s = shapes.get(up.id)
    if (s && up.fields) return { x: s.x, y: s.y }
    const o = offset(parentOf(up), seen + 1)
    return { x: o.x + num(attr(up.geo, 'x')), y: o.y + num(attr(up.geo, 'y')) }
  }
  const layer = [...cells.values()].find((c) => c.parent === '0' && !c.vertex && !c.edge)?.id || '1'

  // A cell's XML with these attributes, geometry and label.
  const rewrite = (c, { cell = {}, geo = null, points = null, value }) => {
    const wrapped = c.node !== c.cell
    let inner = c.geo ? xmlOf(c.geo) : '<mxGeometry as="geometry"/>'
    if (geo) { const more = innerXml(inner); inner = more ? `${withAttrs(openTag(parseXml(inner)), geo)}${more}</mxGeometry>` : withAttrs(inner, geo) }
    if (points) inner = withPoints(inner, points)
    const rest = kids(c.cell).filter((k) => k.name !== 'mxGeometry').map(xmlOf).join('')
    const own = `${attrs(openTag(c.cell), { ...cell, ...(value !== undefined && !wrapped ? { value } : {}) })}${inner}${rest}</mxCell>`
    if (!wrapped) return own
    return `${attrs(openTag(c.node), value === undefined ? {} : { label: value })}${kids(c.node).map((k) => (k === c.cell ? own : xmlOf(k))).join('')}</${c.node.name}>`
  }
  const was = new Map(changed.map((x) => [x.id, x]))
  for (const c of cells.values()) {
    if (!c.fields || lost.has(c.id)) continue
    const s = shapes.get(c.id)
    const fields = was.get(c.id)?.fields || []
    const has = (...k) => k.some((x) => fields.includes(x))
    const up = parentOf(c)
    const patch = { cell: {} }
    const old = c.at
    const at = offset(up)
    if ((up?.id ?? null) !== (cells.get(c.parent)?.id ?? null)) patch.cell.parent = up?.id || layer
    if (c.vertex && (has('x', 'y', 'w', 'h') || at.x !== old.x || at.y !== old.y)) patch.geo = { x: trim(s.x - at.x), y: trim(s.y - at.y), ...(has('w') ? { width: trim(s.w) } : {}), ...(has('h') ? { height: trim(s.h) } : {}) }
    const look = {}
    if (c.edge) {
      if (has('from')) patch.cell.source = s.from
      if (has('to')) patch.cell.target = s.to
      if (has('head')) look.endArrow = s.head === 'none' ? 'none' : 'classic'
      if (has('tail')) look.startArrow = s.tail === 'arrow' ? 'classic' : 'none'
      if (has('route')) look.edgeStyle = s.route === 'elbow' ? 'orthogonalEdgeStyle' : 'none'
      if (has('color')) look.strokeColor = s.color
      if (s.type === 'pen') { if (has('x', 'y', 'points')) patch.points = drawn(s, at) } else if (has('from', 'to', 'x', 'y', 'w', 'h')) patch.points = { sourcePoint: s.from ? null : { x: s.x - at.x, y: s.y - at.y }, targetPoint: s.to ? null : { x: s.x + s.w - at.x, y: s.y + s.h - at.y } }
    } else if (has('color') && s.type !== 'image') look[s.type === 'text' ? 'fontColor' : 'fillColor'] = s.color
    if (has('src')) look.image = s.src.replace(';base64,', ',')
    if (has('size')) look.fontSize = s.size
    if (Object.keys(look).length) patch.cell.style = styled(c.style, look)
    if (has('text')) { if (c.words) { text.set(c.words, rewrite(c.words, { value: label(s.text, c.words.style) })) } else patch.value = label(s.text, c.style) }
    if (Object.keys(patch.cell).length || patch.geo || patch.points || patch.value !== undefined) text.set(c, rewrite(c, patch))
  }
  // (Words on a line that's gone go with it.)
  for (const c of cells.values()) if (lost.has(c.parent) && cells.get(c.parent).edge) lost.add(c.id)
  const parts = new Map(fresh.map(({ id, now: s }) => [id, newCell(id, s, layer, (x) => cells.has(x) || fresh.some((f) => f.id === x))]))
  const order = [...shapes.keys()].filter((id) => parts.has(id) || cells.has(id))
  const had = [...cells.values()].filter((c) => c.fields && !lost.has(c.id)).map((c) => c.id)
  const stays = order.filter((id) => !parts.has(id))
  let out = ''
  if (stays.every((id, i) => id === had[i])) {
    for (const c of cells.values()) if (!lost.has(c.id)) out += text.get(c)
    out += order.filter((id) => parts.has(id)).map((id) => parts.get(id)).join('')
  } else {
    const rest = new Map() // (what isn't shown stays after what it followed)
    let last = null
    for (const c of cells.values()) { if (lost.has(c.id)) continue; if (c.fields) last = c.id; else rest.set(last, (rest.get(last) || '') + text.get(c)) }
    out = (rest.get(null) || '') + order.map((id) => (parts.get(id) ?? text.get(cells.get(id))) + (rest.get(id) || '')).join('')
  }
  return `${xml.slice(0, root.start)}${openTag(root)}${out}</root>${xml.slice(root.end)}`
}

const trim = (v) => Math.round(v * 100) / 100
const attrs = (tag, patch) => withAttrs(tag, patch).replace(/="[^"]*"/g, (v) => v.replace(/\n/g, '&#xa;'))
const innerXml = (xml) => { const n = parseXml(xml); return xml.slice(n.from, n.to) }
const pointXml = (p, as) => `<mxPoint x="${trim(p.x)}" y="${trim(p.y)}"${as ? ` as="${as}"` : ''}/>`
// A line's ends (and the bends between, if they're given).
function withPoints (geo, { bends, ...ends }) {
  const node = parseXml(geo)
  const rest = kids(node).filter((k) => !(k.name === 'mxPoint' && attr(k, 'as') in ends) && !(bends && k.name === 'Array')).map(xmlOf).join('')
  return `${openTag(node)}${Object.entries(ends).filter(([, p]) => p).map(([as, p]) => pointXml(p, as)).join('')}${bends?.length ? `<Array as="points">${bends.map((p) => pointXml(p)).join('')}</Array>` : ''}${rest}</mxGeometry>`
}
// A drawing as a line with many bends.
function drawn (s, at = { x: 0, y: 0 }) {
  const pts = []
  for (let i = 0; i + 1 < (s.points || []).length; i += 2) pts.push({ x: s.x + s.points[i] - at.x, y: s.y + s.points[i + 1] - at.y })
  return { sourcePoint: pts[0] || { x: s.x, y: s.y }, bends: pts.slice(1, -1), targetPoint: pts.at(-1) || { x: s.x, y: s.y } }
}

function newCell (id, s, layer, known) {
  const cell = (style, more, geo) => `<mxCell id="${attrText(id)}" value="${attrText(label(s.text, style))}" style="${attrText(style)}" parent="${attrText(layer)}"${more}>${geo}</mxCell>`
  if (['connector', 'arrow', 'line', 'pen'].includes(s.type)) {
    const plain = s.type === 'line' || s.type === 'pen'
    const style = styled('html=1;', { ...(s.route === 'elbow' ? { edgeStyle: 'orthogonalEdgeStyle' } : {}), ...(s.type === 'pen' ? { curved: 1 } : {}), endArrow: plain || s.head === 'none' ? 'none' : 'classic', ...(s.tail === 'arrow' ? { startArrow: 'classic' } : {}), strokeColor: s.color, fontSize: s.text ? s.size : null })
    const [from, to] = [s.from, s.to].map((x) => (x && known(x) ? x : null))
    const ends = s.type === 'pen' ? drawn(s) : { sourcePoint: from ? null : { x: s.x, y: s.y }, targetPoint: to ? null : { x: s.x + s.w, y: s.y + s.h } }
    return cell(style, ` edge="1"${from ? ` source="${attrText(from)}"` : ''}${to ? ` target="${attrText(to)}"` : ''}`, withPoints('<mxGeometry relative="1" as="geometry"></mxGeometry>', ends))
  }
  const style = s.type === 'image'
    ? `shape=image;imageAspect=0;aspect=fixed;image=${s.src.replace(';base64,', ',')};`
    : styled(STYLES[s.type] || STYLES.rect, { [s.type === 'text' ? 'fontColor' : 'fillColor']: s.color, fontSize: s.size, ...(['card', 'icon'].includes(s.type) ? { cpShape: s.type, cpIcon: s.icon || null } : {}) })
  return cell(style, ' vertex="1"', `<mxGeometry x="${trim(s.x)}" y="${trim(s.y)}" width="${trim(s.w)}" height="${trim(s.h)}" as="geometry"/>`)
}
