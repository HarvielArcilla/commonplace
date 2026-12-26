// Drawings of a model: views of it on paper, with sizes that change when it
// does. What's on one, and how it's drawn, is @commonplace/solids/drawing;
// the kernel's thread does the looking.

import { $t, locale } from '@commonplace/words'
import { addDrawing, readDrawings, readMarks, removeDrawing, setDrawing, setMark } from '@commonplace/solids/model'
import { EDGE, PAPERS, SCALES, SEEN, flatten, laidOut, measures, paperOf, scaleName, sheetDxf, sheetSvg, sight } from '@commonplace/solids/drawing'
import { MATERIALS } from '@commonplace/solids/hardware'
import { newId } from '@commonplace/core/ids'
import { el, openMenu, promptText, toast } from './ui.js'
import { setToolbar, toolButton, toolbarGroups, labeledButton } from './toolbar.js'
import { choice, note, row, section, tick } from './insp-parts.js'
import { state } from './state.js'
import { undoTools } from './solid-view.js'

const I = (d) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
const ICON = {
  view: I('<path d="M2 3h12v10H2z"/><path d="M4.500 6h4v4h-4zM10.500 6h1.500M10.500 8h1.500"/>'), size: I('<path d="M2.500 5v6M13.500 5v6M2.500 8h11M4.500 6.200 2.500 8l2 1.800M11.500 6.200l2 1.800-2 1.800"/>'),
  words: I('<path d="M3.500 4.500V3h9v1.500M8 3v10M6.500 13h3"/>'), parts: I('<path d="M2.500 3.500h11v9h-11zM2.500 6.500h11M2.500 9.500h11M6 3.500v9"/>'), pick: I('<path d="M4 2.500v10l2.700-2.400 1.700 3.600 1.600-.8-1.700-3.500 3.500-.4z"/>')
}
export const drawingFormats = { pdf: 'PDF (.pdf)', dxf: $t('Drawing (.dxf)'), svg: $t('Vector image (.svg)') }

export async function newDrawing (v) {
  await v.settled()
  const box = v.scene.box
  if (!box) { toast($t('Create a body first.')); return }
  const american = v.unit === 'in' || v.unit === 'ft' || /-(US|CA)\b/i.test(navigator.language)
  const wide = { wide: true, paper: american ? 'Letter' : 'A4' }
  // (Laid out as people expect in North America, or everywhere else.)
  const { scale, marks } = laidOut([box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z], wide, american)
  let id
  v.ydoc.transact(() => { id = addDrawing(v.ydoc, { ...wide, scale }); for (const m of marks) setMark(v.ydoc, id, newId(), m) })
  openDrawing(v, id)
}

export function drawingMenu (v, d, at) {
  openMenu(at, [
    { label: $t('Rename…'), onSelect: async () => { const name = await promptText({ title: $t('Rename'), label: $t('Name'), value: d.name }); if (name?.trim()) setDrawing(v.ydoc, d.id, { name: name.trim() }) } },
    { label: $t('Delete'), danger: true, onSelect: () => { if (v.drawing?.id === d.id) closeDrawing(v); removeDrawing(v.ydoc, d.id) } }
  ], { label: d.name })
}

export function openDrawing (v, id) {
  if (v.drawing?.id === id) return
  closeDrawing(v)
  v.draw = null
  v.step = v.field = null
  v.picked = []
  v.scene.setDim(false)
  delete v.root.dataset.drawing
  const paper = el('div', { class: 'solid-paper' })
  const stage = el('div', { class: 'solid-sheet' }, paper)
  v.holder.append(stage)
  const w = v.drawing = { id, stage, paper, tool: 'pick', picked: null, refs: [], views: new Map(), cursor: null, zoom: 1, x: 0, y: 0 }
  w.panel = () => panel(v)
  w.watch = new ResizeObserver(() => place(v))
  w.watch.observe(stage)
  wire(v)
  bar(v)
  refreshDrawing(v)
  v.say()
  v.o?.refreshMargin?.()
}
export function closeDrawing (v) {
  if (!v.drawing) return
  v.drawing.watch.disconnect()
  v.drawing.stop()
  v.drawing.stage.remove()
  v.drawing = null
  v.changedMode()
  v.scene.redraw()
}
const now = (v) => readDrawings(v.ydoc).find((d) => d.id === v.drawing?.id)

// Views as they are now: asked for again only when the model, or the view,
// has changed.
export async function refreshDrawing (v) {
  const w = v.drawing
  if (!w) return
  const d = now(v)
  if (!d) { closeDrawing(v); return }
  w.d = d
  w.marks = readMarks(v.ydoc, d.id)
  const all = v.bodies()
  const shown = all.filter((b) => !b.hidden)
  const wants = [...w.marks].filter(([, m]) => m.t === 'view' && Object.hasOwn(SEEN, m.from)).map(([id, m]) => { const list = m.bodies?.length ? all.filter((b) => m.bodies.includes(b.id)) : shown; return { id, m, key: JSON.stringify([m.from, m.cut || null, list.map((b) => [b.id, b.ver])]), bodies: list.map((b) => b.id) } })
  draw(v)
  const old = wants.filter((x) => w.views.get(x.id)?.key !== x.key)
  if (old.length) {
    try {
      const got = await v.kernel.ask('seen', { views: old.map((x) => ({ sight: sight(x.m.from), bodies: x.bodies, cut: x.m.cut ? Number(x.m.cut.off) || 0 : null })) })
      if (v.drawing !== w) return
      old.forEach((x, i) => { if (got[i]) w.views.set(x.id, { ...got[i], key: x.key }); else w.views.delete(x.id) })
    } catch (err) { if (v.drawing === w) toast(err.message) }
  }
  w.lines = null
  draw(v)
}

const find = (v) => (r) => { const f = v.scene.factsOf({ ...r, kind: 'edge' }); return f && (r.end != null ? { ...f, end: r.end } : f) }
// What it's made of, the same things together.
function partsList (v) {
  const out = new Map()
  for (const b of v.bodies()) {
    if (b.hidden) continue
    const key = JSON.stringify([b.name.replace(/ \d+$/, ''), b.material])
    const was = out.get(key)
    if (was) was.count++; else out.set(key, { name: b.name.replace(/ \d+$/, ''), material: MATERIALS[b.material]?.[0] || '', count: 1 })
  }
  return [...out.values()]
}
function sheet (v, { picked = null } = {}) {
  const w = v.drawing
  return sheetSvg(w.d, w.marks, { views: w.views, find: find(v), unit: v.unit, parts: partsList(v), title: v.ydoc.getMap('meta').get('title') || '', by: state.me?.name || '', date: new Date().toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' }), picked })
}
function draw (v) {
  const w = v.drawing
  if (!w.d) return
  w.paper.innerHTML = sheet(v, { picked: w.picked })
  w.over = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  w.paper.firstChild.append(w.over)
  place(v)
  over(v)
}
// The paper, as big as fits, or as it's been zoomed.
function place (v) {
  const w = v.drawing
  if (!w?.d) return
  const [W, H] = paperOf(w.d)
  const fit = Math.min((w.stage.clientWidth - 48) / W, (w.stage.clientHeight - 110) / H)
  w.k = Math.max(0.5, fit) * w.zoom
  Object.assign(w.paper.style, { width: `${W * w.k}px`, height: `${H * w.k}px`, transform: `translate(${w.x}px, ${w.y}px)` })
}
const onPaper = (v, e) => { const r = v.drawing.paper.getBoundingClientRect(); return [(e.clientX - r.left) / v.drawing.k, (e.clientY - r.top) / v.drawing.k] }
const viewScale = (w, m) => m.scale || w.d.scale || 1

// The model's edges on each view, on paper, to be clicked: [{ view, ref, pts, ends }].
function edgesOn (v) {
  const w = v.drawing
  if (w.lines) return w.lines
  w.lines = []
  for (const [id, m] of w.marks) {
    const seen = m.t === 'view' && w.views.get(id)
    if (!seen) continue
    const s = sight(m.from)
    const k = viewScale(w, m)
    const put = (p) => { const [x, y] = flatten(s, p); return [m.x + (x - seen.middle[0]) * k, m.y - (y - seen.middle[1]) * k] }
    const list = m.bodies?.length ? v.bodies().filter((b) => m.bodies.includes(b.id)) : v.bodies().filter((b) => !b.hidden)
    for (const b of list) for (const part of b.parts) for (let i = 0; i + 2 < part.lineGroups.length; i += 3) {
      const e = part.edges[part.lineGroups[i + 2]]
      if (!e?.n.includes('|')) continue
      const pts = []
      for (let j = part.lineGroups[i]; j + 2 < part.lineGroups[i] + part.lineGroups[i + 1]; j += 3) pts.push(put([part.lines[j], part.lines[j + 1], part.lines[j + 2]]))
      if (Math.max(...pts.map((p) => Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]))) < 0.05) continue // (seen end on)
      w.lines.push({ view: id, ref: { n: e.n, b: b.id, at: e.at }, pts, ends: e.kind === 'circle' && Math.hypot(...e.ends[0].map((n, q) => n - e.ends[1][q])) < 1e-6 ? [] : e.ends.map(put) })
    }
  }
  return w.lines
}
function near (v, p, only = null) {
  const reach = 6 / v.drawing.k
  let best = null
  for (const l of edgesOn(v)) {
    if (only && l.view !== only) continue
    l.ends.forEach((q, end) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) - reach * 0.4; if (d < reach * 0.6 && (!best || d < best.d)) best = { d, view: l.view, ref: { ...l.ref, end }, pts: [q] } })
    for (let i = 1; i < l.pts.length; i++) {
      const [a, b] = [l.pts[i - 1], l.pts[i]]
      const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2))
      const d = Math.hypot(a[0] + (b[0] - a[0]) * t - p[0], a[1] + (b[1] - a[1]) * t - p[1])
      if (d < reach && (!best || d < best.d)) best = { d, view: l.view, ref: l.ref, pts: l.pts }
    }
  }
  return best
}

// What's half done, and what's under the pointer, over the paper.
function over (v) {
  const w = v.drawing
  const line = (pts, c) => (pts.length > 1 ? `<path d="M${pts.map((p) => p.join(' ')).join('L')}" stroke="${c}" stroke-width=".7" fill="none"/>` : `<circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="1.1" fill="${c}" stroke="none"/>`)
  let out = w.refs.map((r) => line(r.pts, '#2f6b4f')).join('') + (w.at ? line(w.at.pts, '#7fc4a4') : '')
  const m = w.refs.length && w.cursor && sizeFrom(v, w.cursor)
  if (m) {
    const marks = new Map([[m.view, w.marks.get(m.view)], ['new', m]])
    const s = sheetSvg(w.d, marks, { views: new Map([[m.view, { middle: w.views.get(m.view).middle }]]), find: find(v), unit: v.unit, picked: 'new' })
    out += s.slice(s.indexOf('<g data-mark="new"'), s.indexOf('<g data-mark="title"'))
  }
  if (w.box) out += `<rect x="${w.box[0]}" y="${w.box[1]}" width="${w.box[2]}" height="${w.box[3]}" fill="none" stroke="#2f6b4f" stroke-width=".3" stroke-dasharray="1.2 .8"/>`
  w.over.innerHTML = out
}
// A size of what's been clicked, with its number here.
function sizeFrom (v, p) {
  const w = v.drawing
  const found = w.refs.map((r) => find(v)(r.ref))
  if (found.some((f) => !f)) return null
  const ways = measures(found)
  if (!ways.length) return null
  const id = w.refs[0].view
  const m = w.marks.get(id)
  let how = ways[0]
  // (A length across a slant: straight across, or up, by where it's put.)
  if (how === 'length' && ways.includes('across')) {
    const pts = w.refs.length > 1 ? w.refs.map((r) => r.pts.at(0)) : [w.refs[0].pts[0], w.refs[0].pts.at(-1)]
    const [a, b] = pts
    if (Math.abs(a[0] - b[0]) > 0.05 && Math.abs(a[1] - b[1]) > 0.05) {
      const [ix, iy] = [p[0] > Math.min(a[0], b[0]) && p[0] < Math.max(a[0], b[0]), p[1] > Math.min(a[1], b[1]) && p[1] < Math.max(a[1], b[1])]
      if (ix && !iy) how = 'across'
      if (iy && !ix) how = 'up'
    } else how = Math.abs(a[0] - b[0]) > Math.abs(a[1] - b[1]) ? 'across' : 'up'
  }
  return { t: 'size', view: id, how, of: w.refs.map((r) => r.ref), x: p[0] - m.x, y: m.y - p[1] }
}

const markAt = (e) => e.target.closest?.('[data-mark]')?.dataset.mark || null
function wire (v) {
  const w = v.drawing
  let down = null
  const set = (tool) => { w.tool = tool; w.refs = []; w.at = null; bar(v); over(v); v.say() }
  w.set = set
  w.stage.addEventListener('pointerdown', (e) => {
    v.root.focus({ preventScroll: true })
    const p = onPaper(v, e)
    if (e.button === 1 || e.button === 2) { down = { pan: [e.clientX - w.x, e.clientY - w.y] }; w.stage.setPointerCapture(e.pointerId); return }
    if (w.tool === 'size') { sizeDown(v, p); return }
    if (w.tool === 'words') { set('pick'); addWords(v, p); return }
    const id = markAt(e)
    const m = id && w.marks.get(id)
    w.picked = m ? id : null
    if (m && v.writable) { down = { id, m, p }; w.stage.setPointerCapture(e.pointerId) } else if (!m) { down = { pan: [e.clientX - w.x, e.clientY - w.y] }; w.stage.setPointerCapture(e.pointerId) }
    draw(v)
    v.say()
  })
  w.stage.addEventListener('pointermove', (e) => {
    const p = onPaper(v, e)
    w.cursor = p
    if (down?.pan) { w.x = e.clientX - down.pan[0]; w.y = e.clientY - down.pan[1]; place(v); return }
    if (down) {
      const { m } = down
      const [dx, dy] = [p[0] - down.p[0], p[1] - down.p[1]]
      if (!down.moved && Math.hypot(dx, dy) * w.k < 3) return
      down.moved = true
      const next = m.t === 'size' ? { ...m, x: m.x + dx, y: m.y - dy } : { ...m, ...lined(v, down.id, m, m.x + dx, m.y + dy, e.altKey) }
      w.marks = new Map(w.marks).set(down.id, next)
      down.next = next
      w.lines = null
      draw(v)
      return
    }
    if (w.tool === 'size') { w.at = near(v, p, w.refs[0]?.view); w.stage.style.cursor = w.at ? 'pointer' : 'crosshair'; over(v) } else w.stage.style.cursor = w.tool === 'words' ? 'text' : markAt(e) && w.marks.has(markAt(e)) ? 'move' : ''
  })
  w.stage.addEventListener('pointerup', () => { if (down?.next) setMark(v.ydoc, w.id, down.id, round(down.next)); down = null })
  w.stage.addEventListener('contextmenu', (e) => e.preventDefault())
  w.stage.addEventListener('dblclick', (e) => { const id = markAt(e); if (w.marks.get(id)?.t === 'words') editWords(v, id) })
  w.stage.addEventListener('wheel', (e) => {
    e.preventDefault()
    if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaX) + Math.abs(e.deltaY) < 40 && e.deltaMode === 0 && e.deltaX) { w.x -= e.deltaX; w.y -= e.deltaY; place(v); return }
    const r = w.stage.getBoundingClientRect()
    const by = Math.exp(-e.deltaY * 0.0015)
    const z = Math.max(0.5, Math.min(12, w.zoom * by))
    const k = z / w.zoom
    const [cx, cy] = [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]
    w.x = cx - (cx - w.x) * k; w.y = cy - (cy - w.y) * k; w.zoom = z
    place(v)
  }, { passive: false })
  const onKey = (e) => {
    if (!v.root.isConnected || v.root.hidden || e.target.closest?.('input, textarea, select, [contenteditable=true], dialog, .menu')) return
    if (e.key === 'Escape') { if (w.refs.length) { w.refs = []; over(v) } else if (w.tool !== 'pick') set('pick'); else if (w.picked) { w.picked = null; draw(v); v.say() } else closeDrawing(v) } else if ((e.key === 'Delete' || e.key === 'Backspace') && w.picked && v.writable) { e.preventDefault(); drop(v) } else if (e.key === 'Home') { w.zoom = 1; w.x = w.y = 0; place(v) } else if (e.key.toLowerCase() === 'd' && !e.metaKey && !e.ctrlKey && v.writable) { e.preventDefault(); set('size') }
  }
  document.addEventListener('keydown', onKey)
  w.stop = () => document.removeEventListener('keydown', onKey)
}
const round = (m) => ({ ...m, x: Math.round(m.x * 100) / 100, y: Math.round(m.y * 100) / 100 })
// A view stays in line with the one beside it.
function lined (v, id, m, x, y, free) {
  if (m.t !== 'view' || free) return { x, y }
  for (const [other, o] of v.drawing.marks) {
    if (other === id || o.t !== 'view' || o.from.startsWith('corner')) continue
    if (Math.abs(o.x - x) < 2.5) x = o.x
    if (Math.abs(o.y - y) < 2.5) y = o.y
  }
  return { x, y }
}
function drop (v) {
  const w = v.drawing
  v.ydoc.transact(() => { setMark(v.ydoc, w.id, w.picked, null); for (const [id, m] of w.marks) if (m.view === w.picked) setMark(v.ydoc, w.id, id, null) })
  w.picked = null
}
function sizeDown (v, p) {
  const w = v.drawing
  const at = near(v, p, w.refs[0]?.view)
  if (at && w.refs.length < 2 && !w.refs.some((r) => r.ref.n === at.ref.n && r.ref.end === at.ref.end)) {
    const next = [...w.refs, at]
    // (One end of something means nothing until there's another.)
    if (next.length < 2 || measures(next.map((r) => find(v)(r.ref))).length) { w.refs = next; over(v); v.say(); return }
  }
  const m = w.refs.length && sizeFrom(v, p)
  if (!m) return
  const id = newId()
  setMark(v.ydoc, w.id, id, round(m))
  w.refs = []
  w.at = null
  w.picked = id
}
async function addWords (v, p) {
  const text = await promptText({ title: $t('Text'), label: $t('Note'), confirm: $t('Add') })
  if (text?.trim() && v.drawing) setMark(v.ydoc, v.drawing.id, newId(), round({ t: 'words', x: p[0], y: p[1], text: text.trim() }))
}
async function editWords (v, id) {
  const m = v.drawing.marks.get(id)
  const text = await promptText({ title: $t('Text'), label: $t('Note'), value: m.text })
  if (text?.trim() && v.drawing) setMark(v.ydoc, v.drawing.id, id, { ...m, text: text.trim() })
}

function bar (v) {
  const w = v.drawing
  if (!v.writable) { setToolbar([]); return }
  const tool = (id, name, key) => { const b = toolButton(id, name, ICON[id], () => w.set(w.tool === id ? 'pick' : id), { key }); b.setAttribute('aria-pressed', String(w.tool === id)); return b }
  const addView = (from, cut) => { const [W, H] = paperOf(w.d); setMark(v.ydoc, w.id, newId(), { t: 'view', from, x: Math.round(W * 0.78), y: Math.round(H * 0.42), ...(cut ? { cut: { off: 0 } } : {}) }) }
  setToolbar(toolbarGroups([
    [tool('pick', $t('Select and move'))],
    [labeledButton('add-view', $t('Add a view'), ICON.view, (at) => openMenu(at, [...Object.entries(SEEN).map(([id, [name]]) => ({ label: name, onSelect: () => addView(id) })), { sep: true }, { heading: $t('Section view') }, ...['front', 'right', 'top'].map((id) => ({ label: $t('View from the {SEEN}', { SEEN: SEEN[id][0].toLowerCase() }), onSelect: () => addView(id, true) }))], { label: $t('Add a view') })), tool('size', $t('Dimension: click what to measure, then where to place it'), 'D'), tool('words', $t('Text')), toolButton('parts', $t('Parts list'), ICON.parts, () => setMark(v.ydoc, w.id, newId(), { t: 'parts', x: EDGE + 4, y: EDGE + 4 }))],
    undoTools(v),
    [el('button', { type: 'button', class: 'btn btn-primary solid-done', onclick: () => closeDrawing(v) }, $t('Back to the model'))]
  ]))
}

function panel (v) {
  const w = v.drawing
  const d = w.d || now(v)
  if (!d) return []
  const ro = !v.writable
  const text = (label, value, onChange) => row(label, el('input', { type: 'text', class: 'insp-num', value: value || '', disabled: ro || null, onchange: (e) => onChange(e.target.value.trim() || null) }))
  const scales = (value, onChange, extra = []) => choice(value, [...extra, ...SCALES.map(([a, b]) => [a / b, `${a}:${b}`]), ...(value && value !== '' && !SCALES.some(([a, b]) => Math.abs(a / b - value) < 1e-9) ? [[value, scaleName(value)]] : [])], (x) => onChange(x === '' ? null : Number(x)), $t('drawing|Scale'))
  const m = w.picked && w.marks?.get(w.picked)
  const set = (fields) => setMark(v.ydoc, w.id, w.picked, { ...m, ...fields })
  const out = [el('header', { class: 'solid-head' }, el('h2', {}, m ? { view: SEEN[m.from]?.[0] || $t('View'), size: $t('Size'), words: 'Words', parts: $t('Parts') }[m.t] : d.name))]
  if (m?.t === 'view') {
    const bodies = v.bodies()
    out.push(row($t('Orientation'), choice(m.from, Object.entries(SEEN).map(([id, [name]]) => [id, name]), (from) => set({ from }), $t('Orientation'))), row($t('drawing|Scale'), scales(m.scale || '', (scale) => set({ scale: scale || undefined }), [['', $t('Same as sheet')]])))
    if (!m.cut) out.push(tick($t('Show hidden lines'), m.hidden !== false, (on) => set({ hidden: on ? undefined : false })))
    out.push(tick($t('Section'), Boolean(m.cut), (on) => set({ cut: on ? { off: 0 } : undefined })))
    if (m.cut) out.push(row($t('Offset from center'), el('input', { type: 'number', class: 'insp-num', step: 'any', value: (m.cut.off || 0) / v.mm, onchange: (e) => set({ cut: { off: (Number(e.target.value) || 0) * v.mm } }) })))
    if (bodies.length > 1) out.push(section($t('Bodies shown'), ...bodies.map((b) => tick(b.name, m.bodies?.length ? m.bodies.includes(b.id) : !b.hidden, (on) => { const were = m.bodies?.length ? m.bodies : bodies.filter((x) => !x.hidden).map((x) => x.id); const next = on ? [...were, b.id] : were.filter((x) => x !== b.id); if (next.length) set({ bodies: next }) }))))
  }
  if (m?.t === 'words') out.push(row($t('Size'), el('input', { type: 'number', class: 'insp-num', step: 'any', min: 1, value: m.size || 3.5, onchange: (e) => set({ size: Number(e.target.value) || 3.5 }) })), el('div', { class: 'insp-buttons' }, el('button', { type: 'button', class: 'insp-button', onclick: () => editWords(v, w.picked) }, $t('Override text'))))
  if (m) { if (!ro) out.push(el('section', { class: 'insp-section solid-foot' }, el('button', { type: 'button', class: 'insp-button', onclick: () => drop(v) }, $t('Delete')))); return out }
  if (w.tool === 'size') out.push(note(w.refs.length ? $t('Click where to place it, or a second object to measure to.') : $t('Click an edge, or one end of it.')))
  const put = (fields) => setDrawing(v.ydoc, d.id, fields)
  out.push(row($t('Paper'), choice(d.paper, Object.keys(PAPERS).map((p) => [p, p]), (paper) => put({ paper }), $t('Paper'))), row($t('Orientation'), choice(d.wide === false ? 'tall' : 'wide', [['wide', $t('Landscape')], ['tall', $t('Portrait')]], (x) => put({ wide: x === 'wide' }), $t('Orientation'))), row($t('drawing|Scale'), scales(d.scale || 1, (scale) => put({ scale }))),
    row($t('Decimals'), choice(d.places ?? 2, [0, 1, 2, 3].map((n) => [n, [$t('None'), '0.0', '0.00', '0.000'][n]]), (n) => put({ places: Number(n) }), $t('Decimal places in dimensions'))),
    section($t('Title block'), text($t('Title'), d.title, (title) => put({ title })), text($t('Drawn by'), d.by, (by) => put({ by })), text($t('Note'), d.note, (x) => put({ note: x }))))
  return out
}

// What goes to be saved. A model without a drawing open saves its first, or
// (as DXF) itself, seen from above.
export async function drawingPayload (v, format) {
  if (!v.drawing) {
    const [seen] = await v.kernel.ask('seen', { views: [{ sight: sight('top'), bodies: v.bodies().filter((b) => !b.hidden).map((b) => b.id), cut: null }] })
    if (!seen) throw new Error($t('There’s nothing to save yet.'))
    const { dxf } = await import('@commonplace/solids/drawing')
    return { bytes: new TextEncoder().encode(dxf({ Visible: seen.lines })) }
  }
  const w = v.drawing
  if (format === 'dxf') return { bytes: new TextEncoder().encode(sheetDxf(w.d, w.marks, w.views)) }
  const [W, H] = paperOf(w.d)
  return { svg: sheet(v), width: W, height: H, name: w.d.name }
}
