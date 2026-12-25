// Excalidraw drawings (.excalidraw, its JSON) on a commonBoard: brought
// onto one, or opened and saved where they are. Boxes, ellipses and
// diamonds with their words, text, pictures, arrows and lines (joined
// arrows stay joined) and free drawing; what else there is (frames, embeds)
// is a box with its name on it. Saving changes only what changed here:
// strokes, roughness, groups and links stay as they were. No DOM code.

import { $t } from '@commonplace/words'
import { decodeFile, encodeFile } from '@commonplace/formats/text-file'
import { takeRecords, changedRecords } from '@commonplace/core/records'
import { addShape, readShape, allShapes, SHAPES, HAS_TEXT } from './model.js'
import { connectorPoints } from './diagram.js'

const SHAPE = { rectangle: 'rect', ellipse: 'ellipse', diamond: 'diamond' }
const AS = { ellipse: 'ellipse', cloud: 'ellipse', diamond: 'diamond' } // (the rest are rectangles there)
const PEN = '#1f2430'
const FILE = 'application/json'
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d)
const hex = (c) => (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(c || '')) ? c : null)

function read (text) {
  let data
  try { data = JSON.parse(String(text || '')) } catch { throw new Error($t('This isn’t an Excalidraw drawing.')) }
  if (!data || !Array.isArray(data.elements)) throw new Error($t('This isn’t an Excalidraw drawing.'))
  return data
}

// The drawing's shapes as a board has them: Map(id -> fields).
function shapesOf (data) {
  const els = data.elements.filter((e) => e && !e.isDeleted && e.id != null)
  const known = new Set(els.map((e) => e.id))
  // Words inside a box or on an arrow belong to it.
  const words = new Map()
  for (const e of els) if (e.type === 'text' && e.containerId && known.has(e.containerId)) words.set(e.containerId, e)
  const out = new Map()
  const left = new Set()
  let z = 0
  const put = (e, fields) => out.set(e.id, { ...fields, z: ++z })
  for (const e of els) {
    const at = { x: num(e.x), y: num(e.y) }
    const box = { ...at, w: Math.max(4, num(e.width)), h: Math.max(4, num(e.height)) }
    const own = e.customData?.commonplace || {}
    const said = (w) => (w ? w.originalText ?? w.text ?? '' : '')
    if (SHAPE[e.type]) put(e, { ...own, type: own.type || SHAPE[e.type], ...box, color: hex(e.backgroundColor) || '#ffffff', size: Math.round(words.get(e.id)?.fontSize || 18), text: said(words.get(e.id)) })
    else if (e.type === 'text') { if (words.get(e.containerId) !== e) put(e, { type: 'text', ...(e.autoResize === false ? {} : { nowrap: true }), ...box, color: hex(e.strokeColor) || PEN, size: Math.round(e.fontSize || 20), text: said(e) }) } else if (e.type === 'image') {
      const src = data.files?.[e.fileId]?.dataURL
      if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/.test(src || '')) put(e, { type: 'image', ...box, src })
      else { left.add($t('images missing from the file')); put(e, { type: 'kept', ...box, label: $t('Image') }) }
    } else if (e.type === 'freedraw' && Array.isArray(e.points)) put(e, { type: 'pen', ...at, w: 0, h: 0, color: hex(e.strokeColor) || PEN, points: e.points.flatMap(([x, y]) => [x, y]) })
    else if (e.type === 'arrow' || e.type === 'line') {
      const pts = Array.isArray(e.points) && e.points.length > 1 ? e.points : [[0, 0], [num(e.width), num(e.height)]]
      const from = known.has(e.startBinding?.elementId) ? e.startBinding.elementId : null
      const to = known.has(e.endBinding?.elementId) ? e.endBinding.elementId : null
      const ink = hex(e.strokeColor) || PEN
      // A free line with bends: drawn as it is.
      if (!from && !to && pts.length > 2) { put(e, { type: 'pen', ...at, w: 0, h: 0, color: ink, points: pts.flatMap(([x, y]) => [x, y]) }); continue }
      const [a, b] = [pts[0], pts[pts.length - 1]]
      put(e, { type: 'connector', from, to, x: at.x + a[0], y: at.y + a[1], w: b[0] - a[0], h: b[1] - a[1], color: ink, head: e.type === 'arrow' && e.endArrowhead !== null ? 'arrow' : 'none', tail: e.startArrowhead ? 'arrow' : 'none', route: e.elbowed ? 'elbow' : 'straight', size: Math.round(words.get(e.id)?.fontSize || 15), text: said(words.get(e.id)) })
    } else {
      const name = { frame: $t('Frame'), magicframe: $t('Frame'), iframe: $t('Web page'), embeddable: $t('Web page') }[e.type] || $t('Something else')
      left.add(name === 'Frame' ? 'frames' : $t('embedded pages'))
      put(e, { type: 'kept', ...box, label: e.name || e.link || name })
    }
  }
  return { shapes: out, left: [...left] }
}

// Adds the drawing to a board at (x, y). Returns how many shapes came over,
// and how many things didn't.
export function importExcalidraw (ydoc, text, { x = 0, y = 0 } = {}) {
  const { shapes } = shapesOf(read(text))
  const all = [...shapes]
  const minX = all.reduce((n, [, s]) => Math.min(n, s.x), 0)
  const minY = all.reduce((n, [, s]) => Math.min(n, s.y), 0)
  const ids = new Map()
  let added = 0
  let left = 0
  ydoc.transact(() => {
    // (Arrows after the boxes they join.)
    for (const [id, s] of all.sort((a, b) => (a[1].type === 'connector') - (b[1].type === 'connector'))) {
      if (s.type === 'kept') { left++; continue }
      const { z, ...fields } = s
      if (s.type === 'connector') Object.assign(fields, { from: ids.get(s.from) || null, to: ids.get(s.to) || null })
      ids.set(id, addShape(ydoc, { ...fields, x: x + s.x - minX, y: y + s.y - minY }))
      added++
    }
  })
  return { added, left }
}

// ---- a file of its own ------------------------------------------------------------

export async function openExcalidraw (ydoc, bytes) {
  const { left } = take(ydoc, bytes)
  return { left }
}
export function updateFromExcalidraw (ydoc, bytes) { take(ydoc, bytes) }
function take (ydoc, bytes) {
  const got = shapesOf(read(decodeFile(bytes).text))
  ydoc.transact(() => takeRecords(ydoc.getMap(SHAPES), got.shapes, { texts: ['text'] }))
  return got
}

export async function saveExcalidraw (bytes, base, now) {
  const { text, like } = decodeFile(bytes)
  const data = read(text)
  const { gone, fresh, changed } = changedRecords(base.getMap(SHAPES), now.getMap(SHAPES))
  if (!gone.length && !fresh.length && !changed.length) return bytes
  write(data, base, now, { gone, fresh, changed })
  const indent = /^\{\n([ \t]+)"/.exec(text)?.[1] || 0
  return encodeFile(JSON.stringify(data, null, indent) + (/\n$/.test(text) ? '\n' : ''), like)
}

// A board as a new drawing.
export function exportExcalidraw (ydoc) {
  const data = { type: 'excalidraw', version: 2, source: 'commonplace', elements: [], appState: { viewBackgroundColor: '#ffffff' }, files: {} }
  write(data, null, ydoc, { gone: [], changed: [], fresh: allShapes(ydoc).map(({ id, ...s }) => ({ id, now: s })) })
  return JSON.stringify(data, null, 2) + '\n'
}

function write (data, base, now, { gone, fresh, changed }) {
  const els = new Map(data.elements.filter((e) => e?.id != null).map((e) => [e.id, e]))
  const wordsOf = new Map()
  for (const e of data.elements) if (e?.type === 'text' && e.containerId && !e.isDeleted) wordsOf.set(e.containerId, e)
  const touch = (e) => { e.version = num(e.version, 1) + 1; e.versionNonce = Math.floor(Math.random() * 2 ** 31); e.updated = Date.now() }
  const shape = (id) => readShape(now, id)
  const cut = new Set()
  const join = (id, by, type) => { const e = els.get(id); if (!e) return; const list = e.boundElements || []; if (!list.some((b) => b.id === by)) { e.boundElements = [...list, { id: by, type }]; touch(e) } }

  // Its words: a text of its own there, inside it.
  const say = (e, s) => {
    let t = wordsOf.get(e.id)
    if (!s.text) { if (t) { cut.add(t.id); wordsOf.delete(e.id); e.boundElements = (e.boundElements || []).filter((b) => b.id !== t.id) } return }
    if (!t) {
      t = { ...plain('text', `${e.id}-text`), strokeColor: e.strokeColor || PEN, fontSize: s.size || 18, fontFamily: 5, textAlign: 'center', verticalAlign: 'middle', containerId: e.id, lineHeight: 1.25, autoResize: true, groupIds: e.groupIds || [], frameId: e.frameId ?? null }
      data.elements.splice(data.elements.indexOf(e) + 1, 0, t)
      els.set(t.id, t)
      wordsOf.set(e.id, t)
      join(e.id, t.id, 'text')
    }
    const lines = s.text.split('\n')
    const size = s.size || t.fontSize || 18
    const w = Math.min(s.type === 'connector' ? Infinity : Math.max(20, s.w - 10), Math.max(...lines.map((l) => l.length)) * size * 0.55)
    const h = lines.length * size * 1.25
    const mid = s.type === 'connector' ? { x: e.x + (e.width || 0) / 2, y: e.y + (e.height || 0) / 2 } : { x: s.x + s.w / 2, y: s.y + s.h / 2 }
    Object.assign(t, { text: s.text, originalText: s.text, fontSize: size, width: w, height: h, x: mid.x - w / 2, y: mid.y - h / 2 })
    touch(t)
  }

  // A connector's line, from where the shapes it joins are now.
  const draw = (e, s) => {
    const pts = connectorPoints(s, shape)
    const [a] = pts
    Object.assign(e, { x: a.x, y: a.y, points: pts.map((p) => [p.x - a.x, p.y - a.y]), width: Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x)), height: Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y)) })
    if ('lastCommittedPoint' in e) e.lastCommittedPoint = null
  }

  const set = (e, s, fields) => {
    const has = (...k) => k.some((x) => fields.includes(x))
    if (s.type === 'connector') {
      for (const [k, there, point] of [['from', 'startBinding', [0.5, 0.5]], ['to', 'endBinding', [0.5, 0.5]]]) {
        if (!has(k)) continue
        const was = e[there]?.elementId
        const o = was && els.get(was)
        if (o?.boundElements) o.boundElements = o.boundElements.filter((b) => b.id !== e.id)
        e[there] = s[k] ? { elementId: s[k], focus: 0, gap: 1, ...(e.elbowed || s.route === 'elbow' ? { fixedPoint: point } : {}) } : null
        if (s[k]) join(s[k], e.id, 'arrow')
      }
      if (has('from', 'to') || (has('x', 'y', 'w', 'h', 'route'))) draw(e, s)
      if (has('route')) e.elbowed = s.route === 'elbow'
      if (has('head')) e.endArrowhead = s.head === 'none' ? null : 'arrow'
      if (has('tail')) e.startArrowhead = s.tail === 'arrow' ? 'arrow' : null
      if (has('head', 'tail') && e.type === 'line' && (s.head !== 'none' || s.tail === 'arrow')) e.type = 'arrow'
      if (has('color')) e.strokeColor = s.color
      if (has('text', 'size')) say(e, s)
      return
    }
    if (has('x')) e.x = s.x
    if (has('y')) e.y = s.y
    if (s.type === 'pen') {
      if (has('points')) { e.points = pairs(s.points); Object.assign(e, span(s.points)); if (e.pressures) { e.pressures = []; e.simulatePressure = true } }
    } else { if (has('w')) e.width = s.w; if (has('h')) e.height = s.h }
    if (has('color')) e[['text', 'pen'].includes(s.type) ? 'strokeColor' : 'backgroundColor'] = s.color
    if (s.type === 'text') { if (has('text')) { e.text = s.text; e.originalText = s.text } if (has('size')) e.fontSize = s.size } else if (HAS_TEXT.has(s.type) && has('text', 'size', 'x', 'y', 'w', 'h')) {
      const t = wordsOf.get(e.id)
      if (has('text', 'size', 'w', 'h')) say(e, s); else if (t) { t.x = num(t.x) + s.x - at.get(e.id).x; t.y = num(t.y) + s.y - at.get(e.id).y; touch(t) }
    }
  }
  const at = new Map(changed.map((c) => [c.id, c.was]))

  for (const id of gone) {
    cut.add(id)
    if (wordsOf.has(id)) cut.add(wordsOf.get(id).id)
    for (const e of data.elements) if (e?.boundElements?.some((b) => b.id === id)) e.boundElements = e.boundElements.filter((b) => b.id !== id)
  }
  for (const { id, now: s } of fresh) {
    const e = made(id, s, data)
    data.elements.push(e)
    els.set(id, e)
  }
  for (const { id, now: s } of fresh) {
    const e = els.get(id)
    if (s.type === 'connector') set(e, { ...s }, ['from', 'to', 'x', 'head', 'tail', 'route', 'color', 'text'])
    else if (s.text && s.type !== 'text' && HAS_TEXT.has(s.type)) say(e, s)
  }
  for (const c of changed) { const e = els.get(c.id); if (e && c.fields.some((f) => f !== 'z')) { set(e, c.now, c.fields); touch(e) } }
  // Arrows joined to something that moved.
  const moved = new Set(changed.filter((c) => ['x', 'y', 'w', 'h'].some((k) => c.fields.includes(k))).map((c) => c.id))
  for (const s of allShapes(now)) if (s.type === 'connector' && (moved.has(s.from) || moved.has(s.to))) { const e = els.get(s.id); if (e) { draw(e, s); if (wordsOf.has(s.id)) say(e, s); touch(e) } }

  data.elements = data.elements.filter((e) => !cut.has(e?.id))
  // In another order, if it's in another order here.
  const order = allShapes(now).map((s) => s.id).filter((id) => els.has(id))
  const have = data.elements.map((e) => e.id).filter((id) => order.includes(id))
  if (order.some((id, i) => id !== have[i])) {
    const inOrder = order.map((id) => els.get(id))
    const rest = new Map() // (what follows something, like its words, still does)
    let last = null
    for (const e of data.elements) { if (order.includes(e.id)) last = e.id; else rest.set(last, [...(rest.get(last) || []), e]) }
    data.elements = [...(rest.get(null) || []), ...inOrder.flatMap((e) => [e, ...(rest.get(e.id) || [])])]
    for (const e of data.elements) delete e.index // (where it was: worked out again as it's opened)
  }
}

const pairs = (list) => { const out = []; for (let i = 0; i < list.length; i += 2) out.push([list[i], list[i + 1]]); return out }
const span = (list) => { const p = pairs(list); const of = (k) => { const v = p.map((x) => x[k]); return v.length ? Math.max(...v) - Math.min(...v) : 0 }; return { width: of(0), height: of(1) } }

const plain = (type, id) => ({ id, type, x: 0, y: 0, width: 0, height: 0, angle: 0, strokeColor: PEN, backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: Math.floor(Math.random() * 2 ** 31), version: 1, versionNonce: Math.floor(Math.random() * 2 ** 31), isDeleted: false, boundElements: null, updated: Date.now(), link: null, locked: false })

// A new shape's element.
function made (id, s, data) {
  const at = { x: s.x, y: s.y, width: s.w, height: s.h }
  if (s.type === 'text') return { ...plain('text', id), ...at, strokeColor: s.color, fontSize: s.size || 20, fontFamily: 5, text: s.text || '', originalText: s.text || '', textAlign: 'left', verticalAlign: 'top', containerId: null, autoResize: false, lineHeight: 1.25 }
  if (s.type === 'pen') return { ...plain('freedraw', id), x: s.x, y: s.y, ...span(s.points), strokeColor: s.color, points: pairs(s.points), pressures: [], simulatePressure: true, lastCommittedPoint: null }
  if (s.type === 'connector' || s.type === 'arrow' || s.type === 'line') return { ...plain(s.type === 'line' ? 'line' : 'arrow', id), x: s.x, y: s.y, width: Math.abs(s.w), height: Math.abs(s.h), points: [[0, 0], [s.w, s.h]], strokeColor: s.color, lastCommittedPoint: null, startBinding: null, endBinding: null, startArrowhead: s.tail === 'arrow' ? 'arrow' : null, endArrowhead: s.type === 'line' || s.head === 'none' ? null : 'arrow', elbowed: s.route === 'elbow' }
  if (s.type === 'image' && s.src) {
    const mimeType = /^data:([^;,]+)/.exec(s.src)?.[1] || FILE
    data.files ||= {}
    data.files[id] = { id, mimeType, dataURL: s.src, created: Date.now(), lastRetrieved: Date.now() }
    return { ...plain('image', id), ...at, fileId: id, status: 'saved', scale: [1, 1] }
  }
  const type = AS[s.type] || 'rectangle'
  return { ...plain(type, id), ...at, backgroundColor: s.color || '#ffffff', ...(s.type === 'sticky' ? { strokeColor: 'transparent' } : {}), ...(type === 'rectangle' && s.type !== 'sticky' ? { roundness: { type: 3 } } : {}), ...(SHAPE[type] === s.type ? {} : { customData: { commonplace: { type: s.type, ...(s.icon ? { icon: s.icon } : {}) } } }) }
}
