// commonDesign: posters, social images and screen mockups. Frames in set
// sizes, with shapes, text, images and components on them, a style panel at
// the side, and exports of frames as .png, .svg and .pdf.
// It's drawn on the same canvas as commonBoard (canvas-view.js); what a
// design is, and how it's drawn, is @commonplace/design.

import { readShape, addShape, updateShape, bringToFront, allShapes, bounds } from '@commonplace/whiteboard/model'
import {
  FRAME_SIZES, FONTS, FONT_NAMES, BOX_TYPES, TEXT_TYPES, CONTAINERS,
  paintOrder, childrenOf, withChildren, adopt, removeShapes, copyShapes, makeComponent, addInstance, detachInstance, components, frames
} from '@commonplace/design/model'
import { shapeSvg, clipOf, frameClips, designSvg, frameSvg } from '@commonplace/design/render'
import { hits } from '@commonplace/whiteboard/render'
import { el, openMenu, toast } from './ui.js'
import { cp } from './state.js'
import { toolButton, toolbarGroups, setToolbar } from './toolbar.js'
import { mountCanvas, render, finishCreate, setTool, shareSelf, freeSpot, viewCenter, showBox, removeSelected, toBoard, toPng, I, SELECT_TOOL, HAND_TOOL } from './canvas-view.js'

const TOOLS = [
  SELECT_TOOL,
  HAND_TOOL,
  ['frame', 'Frame: draw one of any size', 'F', I('<path d="M4.5 1.5v13M11.5 1.5v13M1.5 4.5h13M1.5 11.5h13"/>')],
  ['rect', 'Rectangle', 'R', I('<rect x="2" y="3.5" width="12" height="9" rx="1"/>')],
  ['ellipse', 'Ellipse', 'O', I('<ellipse cx="8" cy="8" rx="6" ry="4.5"/>')],
  ['text', 'Text', 'T', I('<path d="M3 3.5h10M8 3.5v9.5M6 13h4"/>')],
  ['line', 'Line', 'L', I('<path d="M2.5 13.5 13.5 2.5"/>')],
  ['pen', 'Draw', 'P', I('<path d="M2.5 13.5c1.5-3 3-4 4.5-2.5s3 .5 3.5-2 2-4 3-5"/>')]
]

const designApp = {
  label: 'Design',
  empty: 'Add a frame above: a poster, a post or a screen.',
  rootClass: 'design-app',
  tools: TOOLS,
  boxes: BOX_TYPES,
  hasText: TEXT_TYPES,
  fontFamily: (font) => FONTS[font],
  order: paintOrder,
  draw: (v, s, { editing }) => shapeSvg(s, { measure: v.measure, editing, shapeOf: v.shapeOf, childrenOf: (id) => childrenOf(v.shapes, id) }),
  // (A copy of a component is drawn again when the component changes.)
  depends: (v, s) => (s.type === 'instance' ? JSON.stringify([v.shapeOf(s.ref), childrenOf(v.shapes, s.ref)]) : ''),
  clip: (v, s) => clipOf(s, v.shapeOf),
  defs: frameClips,
  pick (v, s, p, shapes) {
    // A frame or component with things on it is picked up by its name, so
    // a drag on its empty part can select what's on it.
    if (CONTAINERS.has(s.type) && shapes.some((c) => c.parent === s.id)) {
      return p.x >= s.x && p.x <= s.x + Math.max(s.w, 120 / v.cam.k) && p.y <= s.y && p.y >= s.y - 34 / v.cam.k
    }
    // What's on a frame can't be picked outside it, where it's cut off.
    const f = s.parent && v.shapeOf(s.parent)
    if (f?.type === 'frame' && !hits(f, p.x, p.y, 0)) return false
    return undefined
  },
  together: (v, ids) => withChildren(v.ydoc, ids),
  placed: (v, ids) => adopt(v.ydoc, ids),
  remove: (v, ids) => removeShapes(v.ydoc, ids),
  copy: (v, ids, offset) => copyShapes(v.ydoc, ids, offset),
  styleFor: designStyle,
  clickSize: (type) => (type === 'frame' ? [1080, 1080] : null),
  typesOnCreate: (type) => type === 'text',
  editorStyle: (s) => ({ fontFamily: FONTS[s.font] || '', fontWeight: s.weight || '', textAlign: s.align || (s.type === 'text' ? 'left' : 'center') }),
  setup (v) {
    v.inspector = el('aside', { class: 'design-inspector', 'aria-label': 'Style' })
    v.root.append(v.inspector)
    v.margin = el('nav', { class: 'layers', 'aria-label': 'Frames and layers' })
    // Images dropped on a design go where they're dropped.
    v.svg.addEventListener('dragover', (e) => { if (v.writable && e.dataTransfer.types.includes('Files')) e.preventDefault() })
    v.svg.addEventListener('drop', (e) => {
      if (!v.writable) return
      const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))
      if (!files.length) return
      e.preventDefault()
      const p = toBoard(v, e.clientX, e.clientY)
      files.forEach((f, i) => addImageFile(v, f, { x: p.x + i * 24, y: p.y + i * 24 }))
    })
  },
  toolbar: designToolbar,
  sync: (v) => { designInspector(v); drawLayers(v) },
  notes (v) {
    const n = frames(v.ydoc).length
    return [{ text: n ? `${n} frame${n === 1 ? '' : 's'}` : 'No frames yet' }]
  },
  shapeLabel,
  previewSvg: (shapes, measure) => designSvg(shapes, { measure }),
  exportFormats: { png: 'Image (.png)', svg: 'Vector image (.svg)', pdf: 'PDF (.pdf)' },
  exportHints: { png: 'The selected frame (or the first), at twice its size', svg: 'The selected frame (or the first), for browsers, Figma, Illustrator and Inkscape', pdf: 'Every frame, a page each, for printing' },
  exportPayload: designExport
}

export const mountDesign = (o) => mountCanvas(o, designApp)

// How a comment names a shape.
function shapeLabel (s) {
  if (CONTAINERS.has(s.type)) return `the ${s.type} “${s.name || s.type}”`
  const words = s.text?.trim().replace(/\s+/g, ' ')
  const kind = { image: 'image', instance: 'component copy', rect: 'rectangle', ellipse: 'ellipse', text: 'text', line: 'line', pen: 'drawing' }[s.type] || 'shape'
  return words ? `the ${kind} “${words.slice(0, 40)}${words.length > 40 ? '…' : ''}”` : `a ${kind}`
}

const MAX_SIDE = 2400 // px: big enough for print at A4, small enough to sync

// How new shapes look: the last fill, color and type used.
function designStyle (v, type) {
  if (type === 'rect' || type === 'ellipse') return { color: v.fill || '#d9d2c3', stroke: 'none', radius: 0 }
  if (type === 'text') return { color: v.ink || '#1f2430', size: v.textSize || 48, font: v.font || 'serif', weight: v.weight || 400 }
  if (type === 'line' || type === 'pen') return { color: v.ink || '#1f2430' }
  if (type === 'frame') return { color: '#ffffff', name: 'Frame' }
  return {}
}

// ---- toolbar ---------------------------------------------------------------------

function designToolbar (v) {
  const tools = TOOLS.map(([id, label, key, icon]) => toolButton(`tool-${id}`, `${label} (${key})`, icon, () => setTool(v, id)))
  const frameBtn = toolButton('frame-sizes', 'Add a frame: poster, post or screen', I('<rect x="2.5" y="1.5" width="11" height="13" rx="1"/><path d="M5 5h6M5 7.5h4"/>'), (b) => frameMenu(v, b))
  const imageBtn = toolButton('image', 'Add an image', I('<rect x="1.5" y="2.5" width="13" height="11" rx="1"/><circle cx="5.5" cy="6" r="1.25"/><path d="m1.5 12 4-4 3 3 2-2 4 4"/>'), () => pickImage(v))
  const compBtn = toolButton('components', 'Components: make one, or place a copy', I('<path d="m8 1.5 3 3-3 3-3-3zM4.5 5l3 3-3 3-3-3zM11.5 5l3 3-3 3-3-3zM8 8.5l3 3-3 3-3-3z"/>'), (b) => componentMenu(v, b))
  setToolbar(toolbarGroups([
    tools,
    [frameBtn, imageBtn, compBtn],
    [toolButton('front', 'Bring to front', I('<rect x="2" y="2" width="7" height="7" rx="1"/><rect x="7" y="7" width="7" height="7" rx="1" fill="currentColor"/>'), () => bringToFront(v.ydoc, [...v.selected])),
      toolButton('delete', 'Delete', I('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9"/>'), () => removeSelected(v))],
    [toolButton('undo', 'Undo', I('<path d="M5 4 2 7l3 3"/><path d="M2.5 7H10a3.5 3.5 0 0 1 0 7H7"/>'), () => v.undo.undo(), { key: 'Mod-Z' }),
      toolButton('redo', 'Redo', I('<path d="m11 4 3 3-3 3"/><path d="M13.5 7H6a3.5 3.5 0 0 0 0 7h3"/>'), () => v.undo.redo(), { key: 'Mod-Shift-Z' })]
  ]))
}

function frameMenu (v, anchor) {
  const items = []
  FRAME_SIZES.forEach(([group, sizes], i) => {
    if (i) items.push({ sep: true })
    items.push({ heading: group })
    for (const [name, w, h] of sizes) items.push({ label: name, hint: `${w} × ${h}`, onSelect: () => addFrame(v, name, w, h) })
  })
  items.push({ sep: true }, { label: 'Draw your own', hint: 'F, then drag', onSelect: () => setTool(v, 'frame') })
  openMenu(anchor, items, { label: 'Frames' })
}

function addFrame (v, name, w, h) {
  if (!v.writable) return
  // Beside the frames already there, or in the middle of the view.
  const others = frames(v.ydoc)
  let at
  if (others.length) {
    const right = Math.max(...others.map((f) => f.x + f.w))
    const top = Math.min(...others.map((f) => f.y))
    at = { x: right + 120, y: top }
  } else {
    const c = viewCenter(v)
    at = { x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2) }
  }
  const id = addShape(v.ydoc, { type: 'frame', x: at.x, y: at.y, w, h, name, color: '#ffffff' })
  finishCreate(v, id)
  showBox(v, { x: at.x, y: at.y, w, h })
}

// ---- images ----------------------------------------------------------------------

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

// ---- components -------------------------------------------------------------------

function componentMenu (v, anchor) {
  const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).filter(Boolean)
  const list = components(v.ydoc)
  const items = [{ label: 'Make a component', hint: 'From what’s selected', disabled: !sel.length || !v.writable, onSelect: () => toComponent(v, sel) }]
  if (list.length) {
    items.push({ sep: true }, { heading: 'Place a copy of' })
    for (const c of list) items.push({ label: c.name || 'Component', onSelect: () => placeCopy(v, c) })
  }
  openMenu(anchor, items, { label: 'Components' })
}

function toComponent (v, sel) {
  const n = components(v.ydoc).length + 1
  const id = makeComponent(v.ydoc, sel.map((s) => s.id), `Component ${n}`)
  if (!id) { toast('Frames, components and copies can’t go into a component.'); return }
  v.selected = new Set([id])
  shareSelf(v)
  render(v)
  toast('Made a component. Place copies of it from Components; change it and they all change.')
}

function placeCopy (v, c) {
  if (!v.writable) return
  // Into the selected frame, if there is one.
  const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).find((s) => s?.type === 'frame')
  const at = sel ? { x: sel.x + (sel.w - c.w) / 2, y: sel.y + (sel.h - c.h) / 2 } : freeSpot(v, c.w, c.h)
  const id = addInstance(v.ydoc, c.id, at)
  if (id) finishCreate(v, id)
}

// ---- the style panel ----------------------------------------------------------------

// Drawn again whenever the selection or the shapes change, but not while
// something in it is being typed in (that would lose the caret).
function designInspector (v) {
  const panel = v.inspector
  if (!panel) return
  const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).filter(Boolean)
  const sig = JSON.stringify([sel, v.writable])
  if (panel.contains(document.activeElement) && document.activeElement.matches('input[type="text"], input[type="number"]') && panel.dataset.ids === sel.map((s) => s.id).join()) return
  if (panel.dataset.sig === sig) return
  panel.dataset.sig = sig
  panel.dataset.ids = sel.map((s) => s.id).join()
  panel.replaceChildren(...(sel.length ? inspectorFor(v, sel) : framesList(v)))
}

const set = (v, sel, patch) => v.ydoc.transact(() => { for (const s of sel) updateShape(v.ydoc, s.id, patch) })

function section (title, ...rows) { return el('section', { class: 'insp-section' }, el('h3', {}, title), ...rows.filter(Boolean)) }
function row (label, control) { return el('label', { class: 'insp-row' }, el('span', {}, label), control) }

function num (value, onChange, { min, max, step = 1, label } = {}) {
  return el('input', {
    type: 'number', class: 'insp-num', value: value == null ? '' : String(Math.round(value)), min, max, step, 'aria-label': label,
    onchange: (e) => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(n) },
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur() }
  })
}
function color (value, onChange, label) {
  const hex = /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#ffffff'
  return el('input', { type: 'color', class: 'insp-color', value: hex, 'aria-label': label, onchange: (e) => onChange(e.target.value) })
}
function choice (value, options, onChange, label) {
  const s = el('select', { class: 'insp-select', 'aria-label': label, onchange: (e) => onChange(e.target.value) }, ...options.map(([val, name]) => el('option', { value: String(val) }, name)))
  s.value = String(value)
  return s
}
const button = (label, onClick, extra = {}) => el('button', { type: 'button', class: 'insp-button', onclick: onClick, ...extra }, label)

// With nothing selected (the frames and layers are in the margin).
function framesList (v) {
  return [el('p', { class: 'insp-empty' }, frames(v.ydoc).length
    ? 'Select something to style it. Frames and their layers are in the margin.'
    : 'Add a frame from the toolbar to start: a poster, a post or a screen.')]
}

// ---- the margin: frames, and the layers on each ----------------------------------

const LAYER_NAME = { image: 'Image', instance: 'Component copy', rect: 'Rectangle', ellipse: 'Ellipse', text: 'Text', line: 'Line', pen: 'Drawing' }
const layerName = (s) => (CONTAINERS.has(s.type) ? s.name || (s.type === 'frame' ? 'Frame' : 'Component') : s.text?.trim().replace(/\s+/g, ' ').slice(0, 40) || LAYER_NAME[s.type] || 'Shape')

// Top of the list is on top, as in other design apps.
function drawLayers (v) {
  if (!v.margin) return
  const shapes = v.shapes || []
  const sig = JSON.stringify([shapes.map((s) => [s.id, s.parent, s.type, s.name, s.text, s.w, s.h]), [...v.selected]])
  if (v.layersSig === sig) return
  v.layersSig = sig
  const under = new Map()
  for (const s of paintOrder(shapes)) {
    const p = s.parent && v.shapeOf(s.parent) ? s.parent : null
    if (!under.has(p)) under.set(p, [])
    under.get(p).push(s)
  }
  const go = (s, e) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) { v.selected.has(s.id) ? v.selected.delete(s.id) : v.selected.add(s.id) } else v.selected = new Set([s.id])
    shareSelf(v)
    if (CONTAINERS.has(s.type) || !e.shiftKey) showBox(v, CONTAINERS.has(s.type) ? s : (v.shapeOf(s.parent) || s))
    render(v)
  }
  const items = (pid, depth) => [...(under.get(pid) || [])].reverse().flatMap((s) => [
    el('li', { class: `layer depth-${Math.min(depth, 3)}${CONTAINERS.has(s.type) ? ' container' : ''}` },
      el('button', { type: 'button', class: 'nav-row', 'aria-pressed': v.selected.has(s.id) ? 'true' : null, title: layerName(s), onclick: (e) => go(s, e) },
        el('span', { class: 'nav-row-label' }, layerName(s)),
        CONTAINERS.has(s.type) ? el('span', { class: 'nav-row-count' }, `${Math.round(s.w)} × ${Math.round(s.h)}`) : null)),
    ...items(s.id, depth + 1)
  ])
  const rows = items(null, 0)
  v.margin.replaceChildren(
    el('p', { class: 'margin-heading' }, 'Layers'),
    rows.length ? el('ul', { class: 'layer-list' }, ...rows) : el('p', { class: 'nav-empty' }, 'Add a frame from the toolbar to start.'))
}

function inspectorFor (v, sel) {
  const out = []
  const one = sel.length === 1 ? sel[0] : null
  const ro = !v.writable
  if (one) {
    const title = { frame: 'Frame', image: 'Image', component: 'Component', instance: 'Copy of a component', text: 'Text', rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', pen: 'Drawing' }[one.type] || 'Shape'
    out.push(el('h2', { class: 'insp-title' }, title))
    if (one.type === 'frame' || one.type === 'component') {
      out.push(row('Name', el('input', { type: 'text', class: 'insp-text', value: one.name || '', disabled: ro, onchange: (e) => set(v, sel, { name: e.target.value.trim() || title }), onkeydown: (e) => { if (e.key === 'Enter') e.target.blur() } })))
    }
    out.push(section('Place',
      el('div', { class: 'insp-grid' },
        row('X', num(one.x - (parentOf(v, one)?.x || 0), (n) => set(v, sel, { x: n + (parentOf(v, one)?.x || 0) }), { label: 'X' })),
        row('Y', num(one.y - (parentOf(v, one)?.y || 0), (n) => set(v, sel, { y: n + (parentOf(v, one)?.y || 0) }), { label: 'Y' })),
        one.type === 'pen' ? null : row('W', num(one.w, (n) => set(v, sel, { w: n }), { label: 'Width' })),
        one.type === 'pen' ? null : row('H', num(one.h, (n) => set(v, sel, { h: n }), { label: 'Height' })))))
  } else {
    out.push(el('h2', { class: 'insp-title' }, `${sel.length} selected`))
    out.push(section('Line up', el('div', { class: 'insp-buttons' },
      ...[['left', 'Left'], ['center', 'Centres'], ['right', 'Right'], ['top', 'Tops'], ['middle', 'Middles'], ['bottom', 'Bottoms']].map(([how, label]) => button(label, () => align(v, sel, how), { disabled: ro })))))
  }
  const types = new Set(sel.map((s) => s.type))
  const only = (...t) => [...types].every((x) => t.includes(x))

  if (one?.type === 'frame') {
    out.push(section('Frame',
      row('Background', color(one.color, (c) => set(v, sel, { color: c }), 'Background')),
      row('Size', choice('', [['', 'Pick a size…'], ...FRAME_SIZES.flatMap(([, sizes]) => sizes.map(([name, w, h]) => [`${w}x${h}`, `${name} · ${w} × ${h}`]))], (val) => { const [w, h] = val.split('x').map(Number); if (w) set(v, sel, { w, h }) }, 'Size'))))
  }
  if (only('rect', 'ellipse')) {
    out.push(section('Fill and line',
      row('Fill', color(one?.color ?? sel[0].color, (c) => { v.fill = c; set(v, sel, { color: c }) }, 'Fill')),
      row('Line', el('span', { class: 'insp-pair' },
        color(sel[0].stroke === 'none' ? '#1f2430' : sel[0].stroke, (c) => set(v, sel, { stroke: c, strokeWidth: sel[0].strokeWidth || 2 }), 'Line color'),
        choice(sel[0].stroke === 'none' ? 0 : sel[0].strokeWidth ?? 2, [[0, 'None'], [1, '1'], [2, '2'], [4, '4'], [8, '8'], [16, '16']], (w) => set(v, sel, Number(w) ? { strokeWidth: Number(w), stroke: sel[0].stroke === 'none' ? '#1f2430' : sel[0].stroke } : { stroke: 'none' }), 'Line width'))),
      only('rect') ? row('Corners', num(sel[0].radius ?? 10, (n) => set(v, sel, { radius: Math.max(0, n) }), { min: 0, label: 'Corner radius' })) : null))
  }
  if (only('image')) {
    out.push(section('Image',
      row('Fit', choice(sel[0].fit || 'cover', [['cover', 'Fill the box'], ['contain', 'Show it all']], (fit) => set(v, sel, { fit }), 'Fit')),
      row('Corners', num(sel[0].radius || 0, (n) => set(v, sel, { radius: Math.max(0, n) }), { min: 0, label: 'Corner radius' })),
      one ? button('Original proportions', () => { const img = new Image(); img.onload = () => set(v, sel, { h: Math.round(one.w * img.naturalHeight / img.naturalWidth) }); img.src = one.src }, { disabled: ro }) : null))
  }
  const withText = sel.filter((s) => TEXT_TYPES.has(s.type))
  if (withText.length === sel.length) {
    const t = withText[0]
    out.push(section('Text',
      row('Font', choice(t.font || 'serif', Object.entries(FONT_NAMES), (font) => { v.font = font; set(v, sel, { font }) }, 'Font')),
      row('Size', num(t.size || 18, (n) => { v.textSize = n; set(v, sel, { size: Math.max(4, n) }) }, { min: 4, label: 'Text size' })),
      row('Weight', choice(t.weight || 400, [[300, 'Light'], [400, 'Regular'], [600, 'Semibold'], [700, 'Bold'], [900, 'Black']], (w) => { v.weight = Number(w); set(v, sel, { weight: Number(w) }) }, 'Weight')),
      row('Align', choice(t.align || (t.type === 'text' ? 'left' : 'center'), [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], (a) => set(v, sel, { align: a }), 'Align')),
      only('text') ? row('Color', color(t.color, (c) => { v.ink = c; set(v, sel, { color: c }) }, 'Text color')) : row('Color', color(t.ink || '#1f2430', (c) => set(v, sel, { ink: c }), 'Text color'))))
  }
  if (only('line', 'pen')) out.push(section('Line', row('Color', color(sel[0].color, (c) => { v.ink = c; set(v, sel, { color: c }) }, 'Line color'))))
  if (!types.has('frame') && !types.has('component')) {
    out.push(section('Look', row('Opacity', choice(Math.round((sel[0].opacity ?? 1) * 100), [[100, '100%'], [90, '90%'], [75, '75%'], [50, '50%'], [25, '25%'], [10, '10%']], (o) => set(v, sel, { opacity: Number(o) / 100 }), 'Opacity'))))
  }
  if (one?.type === 'component') {
    out.push(section('Component',
      el('p', { class: 'insp-note' }, 'Copies of it change when it changes.'),
      button('Place a copy', () => placeCopy(v, one), { disabled: ro })))
  }
  if (one?.type === 'instance') {
    const c = readShape(v.ydoc, one.ref)
    out.push(section('Component',
      el('p', { class: 'insp-note' }, c ? `A copy of “${c.name || 'Component'}”.` : 'Its component was deleted.'),
      c ? button('Go to the component', () => { v.selected = new Set([c.id]); shareSelf(v); showBox(v, c); render(v) }) : null,
      button('Detach', () => { v.selected = new Set(detachInstance(v.ydoc, one.id)); shareSelf(v); render(v) }, { disabled: ro || !c, title: 'Make this copy shapes of its own' })))
  }
  if (sel.length > 1 && !types.has('frame') && !types.has('component') && !types.has('instance')) {
    out.push(section('Component', button('Make a component', () => toComponent(v, sel), { disabled: ro })))
  }
  if (ro) for (const n of out) n.querySelectorAll?.('input, select, button').forEach((c) => { if (!c.classList.contains('insp-frame')) c.disabled = true })
  return out
}

const parentOf = (v, s) => (s.parent ? readShape(v.ydoc, s.parent) : null)

function align (v, sel, how) {
  const boxes = sel.map((s) => ({ s, b: bounds(s) }))
  const left = Math.min(...boxes.map(({ b }) => b.x))
  const right = Math.max(...boxes.map(({ b }) => b.x + b.w))
  const top = Math.min(...boxes.map(({ b }) => b.y))
  const bottom = Math.max(...boxes.map(({ b }) => b.y + b.h))
  v.ydoc.transact(() => {
    for (const { s, b } of boxes) {
      const dx = how === 'left' ? left - b.x : how === 'right' ? right - b.x - b.w : how === 'center' ? (left + right) / 2 - b.x - b.w / 2 : 0
      const dy = how === 'top' ? top - b.y : how === 'bottom' ? bottom - b.y - b.h : how === 'middle' ? (top + bottom) / 2 - b.y - b.h / 2 : 0
      updateShape(v.ydoc, s.id, { x: s.x + dx, y: s.y + dy })
    }
  })
  adopt(v.ydoc, sel.map((s) => s.id))
}

// ---- exports ---------------------------------------------------------------------------

// The frames to export: those selected (or holding something selected),
// else every frame.
function framesFor (v) {
  const shapes = allShapes(v.ydoc)
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const frameOf = (s) => { while (s && s.type !== 'frame') s = byId.get(s.parent); return s }
  const picked = [...new Set([...v.selected].map((id) => frameOf(byId.get(id))).filter(Boolean))]
  return { picked, all: shapes.filter((s) => s.type === 'frame').sort((a, b) => a.y - b.y || a.x - b.x) }
}

async function designExport (v, format) {
  const shapes = allShapes(v.ydoc)
  const { picked, all } = framesFor(v)
  if (!all.length) throw new Error('There’s no frame to export. Add one from the toolbar.')
  const svgOf = (f) => frameSvg(shapes, f.id, { measure: v.measure })
  if (format === 'pdf') {
    const list = picked.length ? picked : all
    return { payload: { frames: list.map((f) => ({ svg: svgOf(f), w: f.w, h: f.h })) }, note: `${list.length} page${list.length === 1 ? '' : 's'}` }
  }
  const f = picked[0] || all[0]
  const svg = svgOf(f)
  if (format === 'svg') return { payload: { svg } }
  return { payload: { png: await toPng(svg) } }
}
