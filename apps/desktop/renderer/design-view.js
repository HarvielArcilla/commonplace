// commonDesign: posters, social images and screen mockups. Frames in set
// sizes, with shapes, text, images and components on them, a style panel at
// the side, and exports of frames as .png, .svg and .pdf.
// It's drawn on the same canvas as commonBoard (canvas-view.js); what a
// design is, and how it's drawn, is @commonplace/design.

import { $t } from '@commonplace/words'
import { readShape, addShape, updateShape, bringToFront, sendToBack, allShapes, makeGroup, ungroup } from '@commonplace/whiteboard/model'
import {
  FACE, FRAME_SIZES, BOX_TYPES, TEXT_TYPES, CONTAINERS, FILLED, STYLE,
  paintOrder, childrenOf, withChildren, adopt, removeShapes, copyShapes, makeComponent, addInstance, components, frames, facesIn, letGo, readyShapes, keepInside, combine
} from '@commonplace/design/model'
import { COMBINES } from '@commonplace/design/combine'
import { COLORS } from '@commonplace/design/colors'
import { BOOK, pagesIn, readBook } from '@commonplace/design/book'
import { FROM, STORIES, STYLES } from '@commonplace/design/story'
import { insidePath, onCanvas, nearest, outlineOf, pathFields } from '@commonplace/design/path'
import { shapeSvg, clipOf, frameClips, blendOf, designSvg, frameSvg } from '@commonplace/design/render'
import { unturned } from '@commonplace/whiteboard/transform'
import { hits } from '@commonplace/whiteboard/render'
import { el, svg, openMenu, toast, cleanError } from './ui.js'
import { cp } from './state.js'
import { toolButton, toolbarGroups, setToolbar } from './toolbar.js'
import { imageMenu, wireImages } from './canvas-images.js'
import { penDown, editDown, editPath, editOpen, penKeys, drawPen } from './design-path.js'
import { designInspector } from './design-inspector.js'
import { bookGuides, bookLines, closeStory, drawPages, editStory, pagesMenu, storyStyle } from './design-book.js'
import { askHow } from './design-print.js'
import { atTheLine, closeMotion, drawTimeline, motionDown, motionKeys, motionOverlay, openMotion } from './design-motion.js'
import { MOTION, readMotion } from '@commonplace/design/motion'
import { cssFor, facesReady, stackOf, withFaces } from './typefaces.js'
import { playDesign } from './design-play.js'
import { svgIn, cssOf } from './design-svg.js'
import { mountCanvas, render, finishCreate, setTool, shareSelf, freeSpot, viewCenter, showBox, removeSelected, shapeNow, toPng, I, SELECT_TOOL, HAND_TOOL } from './canvas-view.js'

const TOOLS = [
  SELECT_TOOL,
  HAND_TOOL,
  ['frame', $t('Frame: draw one at any size'), 'F', I('<path d="M4.5 1.5v13M11.5 1.5v13M1.5 4.5h13M1.5 11.5h13"/>')],
  ['rect', $t('Rectangle'), 'R', I('<rect x="2" y="3.5" width="12" height="9" rx="1"/>')],
  ['ellipse', $t('Ellipse'), 'O', I('<ellipse cx="8" cy="8" rx="6" ry="4.5"/>')],
  ['polygon', $t('Polygon or star'), 'S', I('<path d="m8 2 1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.4l-3.7 2.1.8-4.2L2 6.4l4.2-.5z"/>')],
  ['text', $t('Text'), 'T', I('<path d="M3 3.5h10M8 3.5v9.5M6 13h4"/>')],
  ['line', $t('Line'), 'L', I('<path d="M2.5 13.5 13.5 2.5"/>')],
  ['path', $t('Pen: click for corners, drag for curves'), 'P', I('<path d="m3 13 1.2-4.6L10.5 2 14 5.5 7.6 11.8zM3 13l4-4"/>')],
  ['pen', $t('Freehand'), 'B', I('<path d="M2.5 13.5c1.5-3 3-4 4.5-2.5s3 .5 3.5-2 2-4 3-5"/>')]
]

const STILL = { png: $t('Image (.png)'), svg: $t('Vector image (.svg)'), pdf: 'PDF (.pdf)' }
// (In a publication.)
const STORY_TOOL = ['story', $t('Text frame: text that flows between frames'), 'W', I('<path d="M2 2.5h5v11H2zM9 2.5h5v11H9z"/><path d="M3.5 5h2M3.5 7.5h2M3.5 10h2M10.5 5h2M10.5 7.5h2"/>')]

const designApp = {
  label: $t('Design'),
  empty: $t('Add a frame above to start, such as a poster, a social post or a screen.'),
  rootClass: 'design-app',
  tools: TOOLS,
  boxes: BOX_TYPES,
  hasText: TEXT_TYPES,
  kept: [BOOK, STYLES, STORIES, FROM, COLORS, MOTION],
  fontFamily: (font) => stackOf(font || FACE),
  order: paintOrder,
  shapes: (v) => (v.motion ? atTheLine(v) : readyShapes(v.ydoc, v.moving, v.measure)),
  guides: bookGuides,
  lineUps: bookLines,
  // (A story’s frame that fills its page stops doing that when it’s moved.)
  held: (v, ids) => letGo(v.ydoc, ids),
  startAt: (v) => (v.book ? pagesIn(v.shapes)[0] : null),
  draw: (v, s, { editing }) => shapeSvg(s, { measure: v.measure, editing, shapeOf: v.shapeOf, childrenOf: (id) => childrenOf(v.shapes, id), masks: v.shapes }),
  // (A copy of a component is drawn again when the component changes.)
  depends: (v, s) => (s.type === 'instance' ? JSON.stringify([v.shapeOf(s.ref), childrenOf(v.shapes, s.ref)]) : s.group ? String(v.shapes.find((m) => m.mask && m.group === s.group)?.id) : ''),
  clip: (v, s) => clipOf(s, v.shapeOf),
  defs: frameClips,
  blend: blendOf,
  container: (s) => CONTAINERS.has(s.type),
  pick (v, s, p, shapes) {
    // A frame or component with things on it is picked up by its name, so
    // a drag on its empty part can select what's on it.
    if (CONTAINERS.has(s.type) && shapes.some((c) => c.parent === s.id)) {
      return p.x >= s.x && p.x <= s.x + Math.max(s.w, 120 / v.cam.k) && p.y <= s.y && p.y >= s.y - 34 / v.cam.k
    }
    // What's on a frame can't be picked outside it, where it's cut off.
    const f = s.parent && v.shapeOf(s.parent)
    if (f?.type === 'frame' && !hits(f, p.x, p.y, 0)) return false
    // A path is where it's drawn, not all of its box.
    if (s.type === 'path') {
      const q = unturned(s, p)
      const nodes = onCanvas(s)
      const reach = Math.max(6 / v.cam.k, (s.strokeWidth || 0) / 2)
      return (s.color !== 'none' && !s.open && insidePath(nodes, q.x, q.y)) || (nearest(nodes, s.open, q.x, q.y)?.far ?? Infinity) < reach
    }
    return undefined
  },
  together: (v, ids) => withChildren(v.ydoc, ids),
  placed: (v, ids) => adopt(v.ydoc, ids),
  remove: (v, ids) => removeShapes(v.ydoc, ids),
  copy: (v, ids, offset) => copyShapes(v.ydoc, ids, offset),
  styleFor: designStyle,
  inside: (v, s) => (CONTAINERS.has(s.type) ? childrenOf(allShapes(v.ydoc), s.id) : []),
  keep: (v, id, from, kids) => keepInside(v.ydoc, id, from, kids),
  // The pen, and a path whose points are being changed, come before the
  // canvas's own.
  begin: (v, e, p) => (v.motion ? motionDown(v, e, p) : v.tool === 'path' ? penDown(v, e, p) : v.path && v.tool === 'select' ? editDown(v, e, p) : null),
  overlay: (v) => { if (!v.motion) return drawPen(v); motionOverlay(v); return true },
  open (v, hit, p) {
    if (v.motion) return true
    if (hit?.type === 'story') { v.selected = new Set([hit.id]); editStory(v, hit.story); return true }
    if (v.path) { editOpen(v, p); return true }
    if (hit?.type !== 'path') return false
    editPath(v, hit.id)
    return true
  },
  keys: designKeys,
  toComponent,
  placeCopy,
  clickSize: (type) => (type === 'frame' ? [1080, 1080] : null),
  typesOnCreate: (type) => type === 'text',
  editorStyle: (s) => ({ fontFamily: stackOf(s.font || FACE), fontWeight: s.weight || '', textAlign: s.align || (s.type === 'text' ? 'left' : 'center') }),
  setup (v) {
    v.inspector = el('aside', { class: 'design-inspector', 'aria-label': $t('Style') })
    v.root.append(v.inspector)
    v.margin = el('nav', { class: 'layers', 'aria-label': $t('Frames and layers') })
    wireImages(v)
    readySettings(v)
    const paste = (e) => {
      if (!v.root.isConnected) { document.removeEventListener('paste', paste); return }
      const text = e.clipboardData?.getData('text/plain') || ''
      if (v.writable && !v.root.hidden && !v.editing && !e.target.closest?.('input, textarea, [contenteditable=true]') && /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text)) { e.preventDefault(); bringSvg(v, text) }
    }
    document.addEventListener('paste', paste)
  },
  toolbar: designToolbar,
  sync: (v) => { loadFaces(v); drawTimeline(v); designInspector(v); drawLayers(v); if (v.storyBox && !v.shapes.some((s) => s.story === v.storyBox.story)) closeStory(v) },
  notes (v) {
    if (v.book) { const n = pagesIn(v.shapes).length; return [{ text: $t('{n, plural, one {# page} other {# pages}}', { n }) }] }
    const n = frames(v.ydoc).length
    return [{ text: n ? $t('{n, plural, one {# frame} other {# frames}}', { n }) : $t('No frames yet') }]
  },
  shapeLabel,
  previewSvg: (shapes, measure, ydoc) => designSvg(readyShapes(ydoc, undefined, measure), { measure }),
  exportFormats: STILL,
  // (Videos, once something moves.)
  formatsOf: (v) => (v.ydoc.getMap(MOTION).size ? { ...STILL, mp4: $t('Video (.mp4)'), gif: $t('Animated image (.gif)'), webm: $t('Video with a transparent background (.webm)') } : STILL),
  exportHints: { png: $t('The selected frame (or the first), at 2× size'), svg: $t('The selected frame (or the first), for browsers, Figma, Illustrator and Inkscape'), pdf: $t('Every frame on its own page, for printing'), mp4: $t('The selected frame (or the first with animation)'), gif: $t('Small, and plays anywhere'), webm: $t('For overlaying on another video') },
  exportPayload: designExport
}

export const mountDesign = (o) => mountCanvas(o, readBook(o.ydoc) ? { ...designApp, tools: [...TOOLS.filter(([id]) => id !== 'frame'), STORY_TOOL] } : designApp)

// Whether it's a publication, read again when that changes.
function readySettings (v) {
  const read = () => { v.book = readBook(v.ydoc); v.bookSig = JSON.stringify([v.book, v.ydoc.getMap(STYLES).toJSON(), v.ydoc.getMap(FROM).toJSON()]) }
  read()
  for (const name of [BOOK, STYLES, FROM]) v.ydoc.getMap(name).observe(read)
}

// The typefaces in use, loaded; what was measured before they were is
// measured again.
function loadFaces (v) {
  const names = facesIn(v.shapes)
  const key = names.sort().join()
  if (key === v.faces) return
  v.faces = key
  facesReady(names, ['', 'italic ', '600 ', '700 ']).then(() => { if (!v.root.isConnected) return; v.measure.version = (v.measure.version || 0) + 1; for (const n of v.nodes.values()) n.sig = ''; render(v) })
}

// How a comment names a shape.
function shapeLabel (s) {
  const kind = { image: $t('Image'), instance: $t('Component instance'), rect: $t('Rectangle'), ellipse: $t('Ellipse'), polygon: $t('Polygon'), path: $t('Path'), text: $t('Text'), line: $t('Line'), pen: $t('Drawing'), story: $t('Story'), frame: $t('Frame'), component: $t('Component') }[s.type] || $t('Shape')
  const words = CONTAINERS.has(s.type) ? s.name : s.text?.trim().replace(/\s+/g, ' ')
  return words ? `${kind} “${words.slice(0, 40)}${words.length > 40 ? '…' : ''}”` : kind
}


// How new shapes look: the last fill, color and type used.
function designStyle (v, type) {
  if (type === 'rect' || type === 'ellipse') return { color: v.fill || '#d9d2c3', stroke: 'none', radius: 0 }
  if (type === 'polygon') return { color: v.fill || '#d9d2c3', stroke: 'none', sides: 5, star: 0.5 }
  if (type === 'text') return { color: v.ink || '#1f2430', size: v.textSize || (v.book ? 16 : 48), font: v.font || FACE, weight: v.weight || 400 }
  if (type === 'story') return storyStyle(v)
  if (type === 'line' || type === 'pen') return { color: v.ink || '#1f2430' }
  if (type === 'frame') return { color: '#ffffff', name: $t('Frame') }
  return {}
}

// ---- toolbar ---------------------------------------------------------------------

function designToolbar (v) {
  const tools = v.tools.map(([id, label, key, icon]) => toolButton(`tool-${id}`, `${label} (${key})`, icon, () => setTool(v, id)))
  const frameBtn = v.book ? toolButton('pages', $t('Pages: add a page, a master or a text frame'), I('<path d="M8 4C6.500 2.700 4.500 2.500 2 2.500v10c2.500 0 4.500.200 6 1.500 1.500-1.300 3.500-1.500 6-1.500v-10c-2.500 0-4.500.200-6 1.500zM8 4v10"/>'), (b) => pagesMenu(v, b)) : toolButton('frame-sizes', $t('Add a frame: poster, social post or screen'), I('<rect x="2.5" y="1.5" width="11" height="13" rx="1"/><path d="M5 5h6M5 7.5h4"/>'), (b) => frameMenu(v, b))
  const imageBtn = toolButton('image', $t('Image or content from another file'), I('<rect x="1.5" y="2.5" width="13" height="11" rx="1"/><circle cx="5.5" cy="6" r="1.25"/><path d="m1.5 12 4-4 3 3 2-2 4 4"/>'), (b) => imageMenu(v, b))
  const compBtn = toolButton('components', $t('Components: create one or insert an instance'), I('<path d="m8 1.5 3 3-3 3-3-3zM4.5 5l3 3-3 3-3-3zM11.5 5l3 3-3 3-3-3zM8 8.5l3 3-3 3-3-3z"/>'), (b) => componentMenu(v, b))
  const joinBtn = toolButton('join', $t('Combine, subtract or intersect shapes'), I('<path d="M1.5 1.5h8v8h-8z"/><path d="M6.5 6.5h8v8h-8z"/>'), (b) => joinMenu(v, b))
  setToolbar(toolbarGroups([
    tools,
    [frameBtn, imageBtn, compBtn, joinBtn, toolButton('animate', $t('Animate the objects on a frame'), I('<path d="M1.500 8h3M2.500 4.500h2.500M2.500 11.500h2.500"/><circle cx="10.500" cy="8" r="4"/>'), () => (v.motion ? closeMotion(v) : openMotion(v))), toolButton('try', $t('Preview the prototype'), I('<path d="M4.75 3v10l8-5z"/>'), () => playDesign(v))],
    [toolButton('front', $t('Bring to front'), I('<rect x="2" y="2" width="7" height="7" rx="1"/><rect x="7" y="7" width="7" height="7" rx="1" fill="currentColor"/>'), () => bringToFront(v.ydoc, [...v.selected])),
      toolButton('delete', $t('Delete'), I('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9"/>'), () => removeSelected(v))],
    [toolButton('undo', $t('Undo'), I('<path d="M5 4 2 7l3 3"/><path d="M2.5 7H10a3.5 3.5 0 0 1 0 7H7"/>'), () => v.undo.undo(), { key: 'Mod-Z' }),
      toolButton('redo', $t('Redo'), I('<path d="m11 4 3 3-3 3"/><path d="M13.5 7H6a3.5 3.5 0 0 0 0 7h3"/>'), () => v.undo.redo(), { key: 'Mod-Shift-Z' })]
  ]))
}

function frameMenu (v, anchor) {
  const items = []
  FRAME_SIZES.forEach(([group, sizes], i) => {
    if (i) items.push({ sep: true })
    items.push({ heading: group })
    for (const [name, w, h] of sizes) items.push({ label: name, hint: `${w} × ${h}`, onSelect: () => addFrame(v, name, w, h) })
  })
  items.push({ sep: true }, { label: $t('Custom size'), hint: $t('F, then drag'), onSelect: () => setTool(v, 'frame') })
  openMenu(anchor, items, { label: $t('Frames') })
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

// ---- joining, grouping, SVG ---------------------------------------------------------

function joinMenu (v, anchor) {
  const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).filter(Boolean)
  const solid = sel.filter((s) => FILLED.has(s.type)).length > 1
  const off = !v.writable || !sel.length
  openMenu(anchor, [
    { heading: $t('Combine shapes') },
    ...COMBINES.map(([how, label]) => ({ label, disabled: off || !solid, onSelect: () => { const id = combine(v.ydoc, sel.map((s) => s.id), how); if (id) { v.selected = new Set([id]); shareSelf(v); render(v) } else toast($t('This would leave nothing.')) } })),
    { label: $t('Edit points'), hint: $t('Convert to path'), disabled: off || sel.length !== 1 || !outlineOf(sel[0]) || sel[0].type === 'frame', onSelect: () => toPath(v, sel[0]) },
    { sep: true },
    { label: $t('Group'), hint: $t('Ctrl or ⌘ G'), disabled: off || sel.length < 2, onSelect: () => makeGroup(v.ydoc, sel.map((s) => s.id)) },
    { label: $t('Ungroup'), hint: $t('With Shift'), disabled: off || !sel.some((s) => s.group), onSelect: () => ungroup(v.ydoc, sel.map((s) => s.id)) },
    { label: $t('Use the bottom layer as a mask'), hint: $t('The other layers are clipped to it'), disabled: off || sel.length < 2, onSelect: () => mask(v, sel) },
    { sep: true },
    { label: $t('Send to back'), hint: '[', disabled: off, onSelect: () => sendToBack(v.ydoc, sel.map((s) => s.id)) },
    { label: $t('Copy as CSS'), disabled: sel.length !== 1, onSelect: async () => { await cp.copyText(cssOf(shapeNow(v, sel[0].id))); toast($t('Copied as CSS')) } },
    { label: $t('Import an SVG…'), hint: $t('As editable shapes'), disabled: !v.writable, onSelect: () => pickSvg(v) }
  ], { label: $t('Shapes') })
}

function toPath (v, s) {
  if (s.type !== 'path') {
    const now = outlineOf(s)
    updateShape(v.ydoc, s.id, { ...pathFields(now), stroke: s.stroke || 'none' })
  }
  editPath(v, s.id)
}

function mask (v, sel) {
  const list = allShapes(v.ydoc).filter((s) => sel.some((x) => x.id === s.id))
  if (!FILLED.has(list[0].type) && list[0].type !== 'image') { toast($t('The bottom layer must be a shape: a rectangle, ellipse, star or path.')); return }
  v.ydoc.transact(() => { makeGroup(v.ydoc, list.map((s) => s.id)); updateShape(v.ydoc, list[0].id, { mask: true }) })
}

function pickSvg (v) {
  const file = el('input', { type: 'file', accept: '.svg,image/svg+xml', onchange: async () => { if (file.files[0]) bringSvg(v, await file.files[0].text()) } })
  file.click()
}
function bringSvg (v, text) {
  try {
    if (text.length > 8e6) throw new Error($t('This SVG is too large to import as shapes.'))
    const c = viewCenter(v)
    v.undo.stopCapturing()
    v.selected = new Set(svgIn(v.ydoc, text, { x: c.x - 200, y: c.y - 200 }))
    shareSelf(v)
    render(v)
  } catch (err) { toast(cleanError(err)) }
}

function designKeys (v, e) {
  if (v.motion) return motionKeys(v, e)
  if (penKeys(v, e)) return true
  if (!(e.ctrlKey || e.metaKey) || !e.altKey || !v.selected.size) return false
  // Its look, copied and put on something else.
  if (e.code === 'KeyC') { const s = readShape(v.ydoc, [...v.selected][0]); v.look = Object.fromEntries(STYLE.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])); toast($t('Style copied. Press Ctrl or ⌘ + Alt + V to apply it to another object.')); return true }
  if (e.code === 'KeyV' && v.look) { v.ydoc.transact(() => { for (const id of v.selected) updateShape(v.ydoc, id, v.look) }); return true }
  return false
}

// ---- components -------------------------------------------------------------------

function componentMenu (v, anchor) {
  const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).filter(Boolean)
  const list = components(v.ydoc)
  const items = [{ label: $t('Create component'), hint: $t('From the selection'), disabled: !sel.length || !v.writable, onSelect: () => toComponent(v, sel) }]
  if (list.length) {
    items.push({ sep: true }, { heading: $t('Insert an instance of') })
    for (const c of list) items.push({ label: c.name || $t('Component'), onSelect: () => placeCopy(v, c) })
  }
  openMenu(anchor, items, { label: $t('Components') })
}

function toComponent (v, sel) {
  const n = components(v.ydoc).length + 1
  const id = makeComponent(v.ydoc, sel.map((s) => s.id), $t('Component {n}', { n }))
  if (!id) { toast($t('Frames, components and instances can’t be added to a component.')); return }
  v.selected = new Set([id])
  shareSelf(v)
  render(v)
  toast($t('Component created. Insert instances from Components. When you change the component, every instance is updated.'))
}

function placeCopy (v, c) {
  if (!v.writable) return
  // Into the selected frame, if there is one.
  const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).find((s) => s?.type === 'frame')
  const at = sel ? { x: sel.x + (sel.w - c.w) / 2, y: sel.y + (sel.h - c.h) / 2 } : freeSpot(v, c.w, c.h)
  const id = addInstance(v.ydoc, c.id, at)
  if (id) finishCreate(v, id)
}

// ---- the margin: frames, and the layers on each ----------------------------------

const LAYER_NAME = { image: $t('Image'), instance: $t('Component instance'), rect: $t('Rectangle'), ellipse: $t('Ellipse'), polygon: $t('Polygon'), path: $t('Path'), text: $t('Text'), line: $t('Line'), pen: $t('Drawing'), story: $t('Story') }
const layerName = (s) => (CONTAINERS.has(s.type) ? s.name || (s.type === 'frame' ? $t('Frame') : $t('Component')) : s.text?.trim().replace(/\s+/g, ' ').slice(0, 40) || LAYER_NAME[s.type] || $t('Shape'))

const LOCK = I('<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>')
const EYE = I('<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>')
const toggle = (v, s, key, icon, off, on) => el('button', { type: 'button', class: `btn-icon layer-tool${s[key] ? ' on' : ''}`, title: s[key] ? on : off, 'aria-label': `${s[key] ? on : off} ${layerName(s)}`, 'aria-pressed': String(Boolean(s[key])), onclick: (e) => { e.stopPropagation(); updateShape(v.ydoc, s.id, { [key]: !s[key] }) } }, svg(icon))

// Top of the list is on top, as in other design apps.
function drawLayers (v) {
  if (!v.margin) return
  const shapes = allShapes(v.ydoc) // (what's hidden is listed too)
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const sig = JSON.stringify([shapes.map((s) => [s.id, s.parent, s.type, s.name, s.text, Math.round(s.w), Math.round(s.h), s.hidden, s.locked, s.group, s.mask, s.page, s.from]), [...v.selected], v.writable, v.bookSig])
  if (v.layersSig === sig) return
  v.layersSig = sig
  const under = new Map()
  for (const s of paintOrder(shapes)) {
    const p = s.parent && byId.has(s.parent) ? s.parent : null
    if (!under.has(p)) under.set(p, [])
    under.get(p).push(s)
  }
  const go = (s, e) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) { v.selected.has(s.id) ? v.selected.delete(s.id) : v.selected.add(s.id) } else v.selected = new Set([s.id])
    shareSelf(v)
    if (CONTAINERS.has(s.type) || !e.shiftKey) showBox(v, v.shapeOf(CONTAINERS.has(s.type) || !s.parent ? s.id : s.parent) || s)
    render(v)
  }
  const items = (pid, depth) => [...(under.get(pid) || [])].reverse().flatMap((s) => [
    el('li', { class: `layer depth-${Math.min(depth + (s.group ? 1 : 0), 3)}${CONTAINERS.has(s.type) ? ' container' : ''}${s.hidden ? ' unseen' : ''}` },
      el('button', { type: 'button', class: 'nav-row', 'aria-pressed': v.selected.has(s.id) ? 'true' : null, title: layerName(s), onclick: (e) => go(s, e) },
        el('span', { class: 'nav-row-label' }, layerName(s)),
        CONTAINERS.has(s.type) ? el('span', { class: 'nav-row-count' }, `${Math.round(s.w)} × ${Math.round(s.h)}`) : s.mask ? el('span', { class: 'nav-row-count' }, $t('mask')) : null),
      v.writable ? el('span', { class: 'layer-tools' }, toggle(v, s, 'locked', LOCK, $t('Lock'), $t('Unlock')), toggle(v, s, 'hidden', EYE, $t('Hide'), $t('Show'))) : null),
    ...items(s.id, depth + 1)
  ])
  if (v.book) {
    // (What's on the page being worked on.)
    let on = byId.get([...v.selected][0])
    while (on && !(Number.isFinite(on.page) || Number.isFinite(on.master))) on = byId.get(on.parent)
    const list = on ? items(on.id, 0) : []
    v.margin.replaceChildren(...drawPages(v), ...(list.length ? [el('p', { class: 'margin-heading' }, $t('On this page')), el('ul', { class: 'layer-list' }, ...list)] : []))
    return
  }
  const rows = items(null, 0)
  v.margin.replaceChildren(
    el('p', { class: 'margin-heading' }, $t('Layers')),
    rows.length ? el('ul', { class: 'layer-list' }, ...rows) : el('p', { class: 'nav-empty' }, $t('Add a frame from the toolbar to start.')))
}

// ---- exports ---------------------------------------------------------------------------

// The frames to export: those selected (or holding something selected),
// else every frame.
function framesFor (v) {
  const shapes = readyShapes(v.ydoc, undefined, v.measure)
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const frameOf = (s) => { while (s && s.type !== 'frame') s = byId.get(s.parent); return s }
  const picked = [...new Set([...v.selected].map((id) => frameOf(byId.get(id))).filter(Boolean))]
  return { picked, all: shapes.filter((s) => s.type === 'frame').sort((a, b) => a.y - b.y || a.x - b.x) }
}

// plain: the pages as they are, without asking what for.
async function designExport (v, format, { plain = false } = {}) {
  const shapes = readyShapes(v.ydoc, undefined, v.measure)
  const { picked, all } = framesFor(v)
  const list = v.book ? pagesIn(shapes) : all
  if (!list.length) throw new Error($t('There’s no frame to export. Add one from the toolbar.'))
  const svgOf = (f, how) => frameSvg(shapes, f.id, { measure: v.measure, ...how })
  if (format === 'pdf') {
    const faces = cssFor(facesIn(shapes))
    if (!v.book) { const some = picked.length ? picked : list; return { payload: { frames: some.map((f) => ({ svg: svgOf(f), w: f.w, h: f.h })), faces }, note: $t('{n, plural, one {# page} other {# pages}}', { n: some.length }) } }
    const how = plain ? {} : await askHow(v)
    if (!how) return null
    const bleed = how.shop ? v.book.bleed : 0
    return { payload: { frames: list.map((f) => ({ svg: svgOf(f, { bleed }), w: f.w + bleed * 2, h: f.h + bleed * 2 })), faces, print: { ...how, bleed, facing: v.book.facing } }, note: $t('{n, plural, one {# page} other {# pages}}', { n: list.length }) }
  }
  if (['mp4', 'gif', 'webm'].includes(format)) {
    const motion = readMotion(v.ydoc)
    const moves = (f) => childrenOf(shapes, f.id).some((s) => motion.has(s.id))
    const f = (v.motion && shapes.find((s) => s.id === v.motion.frame && moves(s))) || picked.find(moves) || list.find(moves)
    if (!f) throw new Error($t('No frame has animation yet. Choose Animate in the toolbar.'))
    const { saveMoving } = await import('./motion-save.js')
    return saveMoving({ shapes, motion, frame: f.id, name: f.name }, format)
  }
  const f = (v.book ? list.find((p) => picked.some((x) => x.id === p.id)) : picked[0]) || list[0]
  const svg = await withFaces(svgOf(f), facesIn(shapes))
  if (format === 'svg') return { payload: { svg } }
  return { payload: { png: await toPng(svg) } }
}
