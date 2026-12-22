// commonBoard: an open canvas for thinking and explaining. Sticky notes,
// shapes, text, arrows, lines and freehand drawing, with everyone's cursor;
// and diagrams: shapes from libraries, connectors that stay attached to
// what they join, tidy layouts, Mermaid in and draw.io in and out.
// The canvas itself (panning, selecting, moving, typing) is canvas-view.js;
// shapes are drawn by @commonplace/whiteboard/render, the same code that
// makes the SVG and PNG exports.

import { allShapes, readShape, addShape, updateShape, deleteShapes, bringToFront, duplicateShapes, addDiagram, tidy, STICKY_COLORS, INKS, BOXES, HAS_TEXT } from '@commonplace/whiteboard/model'
import { shapeSvg, boardSvg } from '@commonplace/whiteboard/render'
import { LIBRARY, DIAGRAM_BOXES, parseMermaid } from '@commonplace/whiteboard/diagram'
import { el, openMenu, dialog, toast } from './ui.js'
import { toolButton, toolbarGroups, setToolbar, swatchMenu } from './toolbar.js'
import { pickImage, wireImages } from './canvas-images.js'
import { mountCanvas, render, setTool, shareSelf, freeSpot, viewCenter, fit, removeSelected, toPng, I, SELECT_TOOL, HAND_TOOL } from './canvas-view.js'

const TOOLS = [
  SELECT_TOOL,
  HAND_TOOL,
  ['sticky', 'Sticky note', 'S', I('<path d="M2.5 2.5h11v7l-4 4h-7z"/><path d="M13.5 9.5h-4v4"/>')],
  ['rect', 'Rectangle', 'R', I('<rect x="2" y="3.5" width="12" height="9" rx="2"/>')],
  ['ellipse', 'Ellipse', 'O', I('<ellipse cx="8" cy="8" rx="6" ry="4.5"/>')],
  ['text', 'Text', 'T', I('<path d="M3 3.5h10M8 3.5v9.5M6 13h4"/>')],
  ['arrow', 'Arrow', 'A', I('<path d="M2.5 13.5 13 3M13 3H7.5M13 3v5.5"/>')],
  ['line', 'Line', 'L', I('<path d="M2.5 13.5 13.5 2.5"/>')],
  ['connect', 'Connector: joins shapes and stays joined', 'C', I('<rect x="1.5" y="2" width="5" height="4" rx="1"/><rect x="9.5" y="10" width="5" height="4" rx="1"/><path d="M4 6v4h5.5"/><path d="m8 8.5 1.5 1.5L8 11.5"/>')],
  ['pen', 'Draw', 'P', I('<path d="M2.5 13.5c1.5-3 3-4 4.5-2.5s3 .5 3.5-2 2-4 3-5"/>')]
]
const SIZES = [['Small', 14], ['Medium', 18], ['Large', 24], ['Huge', 36]]

const boardApp = {
  label: 'Whiteboard',
  margin: false, // (an open canvas)
  empty: 'Pick a tool above, or double-click anywhere to write.',
  tools: TOOLS,
  boxes: BOXES,
  hasText: HAS_TEXT,
  draw: (v, s, { editing }) => shapeSvg(s, { measure: v.measure, editing, shapeOf: v.shapeOf }),
  styleFor (v, type) {
    if (type === 'sticky') return { color: v.stickyColor || STICKY_COLORS[0] }
    if (type === 'text') return { color: v.ink || INKS[0], size: v.textSize || 24 }
    return {}
  },
  setup: wireImages,
  remove: (v, ids) => deleteShapes(v.ydoc, ids),
  copy: (v, ids, offset) => duplicateShapes(v.ydoc, ids, offset),
  toolbar: renderToolbar,
  sync: syncToolbar,
  notes (v) {
    const n = allShapes(v.ydoc).length
    return [{ text: n ? `${n} thing${n === 1 ? '' : 's'} on the board` : 'Empty board' }]
  },
  shapeLabel,
  previewSvg: (shapes, measure) => boardSvg(shapes, { measure }),
  exportFormats: { png: 'Image (.png)', svg: 'Vector image (.svg)', drawio: 'draw.io diagram (.drawio)', excalidraw: 'Excalidraw drawing (.excalidraw)' },
  exportHints: { png: 'The whole board, at twice its size', svg: 'Opens in browsers, Figma, Illustrator and Inkscape', drawio: 'Shapes and connectors, for draw.io (diagrams.net)', excalidraw: 'Everything on the board, for excalidraw.com and Obsidian' },
  async exportPayload (v, format) {
    if (format === 'drawio' || format === 'excalidraw') return { payload: {} }
    const svg = boardSvg(allShapes(v.ydoc), { measure: v.measure })
    if (format === 'svg') return { payload: { svg } }
    return { payload: { png: await toPng(svg) } }
  }
}

export const mountWhiteboard = (o) => mountCanvas(o, boardApp)

// How a comment names a shape: its words, or what kind of shape it is.
function shapeLabel (s) {
  const words = s.text?.trim().replace(/\s+/g, ' ')
  const kind = { sticky: 'sticky note', rect: 'rectangle', ellipse: 'ellipse', text: 'text', arrow: 'arrow', line: 'line', pen: 'drawing', connector: 'connector', diamond: 'decision', terminal: 'start or end', card: 'card', icon: 'icon', image: 'picture', kept: 'thing' }[s.type] || 'shape'
  return words ? `the ${kind} “${words.slice(0, 40)}${words.length > 40 ? '…' : ''}”` : `a ${kind}`
}

// ---- toolbar ---------------------------------------------------------------------

function renderToolbar (v) {
  const tools = TOOLS.map(([id, label, key, icon]) => toolButton(`tool-${id}`, `${label} (${key})`, icon, () => setTool(v, id)))
  const colorBtn = toolButton('color', 'Color', I('<circle cx="8" cy="8" r="5.5" fill="var(--swatch, #fff1a8)" stroke="currentColor"/>'), (b) => {
    const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).filter(Boolean)
    const stickyish = sel.length ? sel.every((s) => s.type === 'sticky' || s.type === 'rect' || s.type === 'ellipse') : v.tool === 'sticky' || v.tool === 'rect' || v.tool === 'ellipse'
    const colors = stickyish ? STICKY_COLORS.map((c, i) => [['Yellow', 'Orange', 'Pink', 'Blue', 'Green', 'Lilac', 'Gray'][i], c]).concat([['White', '#ffffff']]) : INKS.map((c, i) => [['Ink', 'Blue', 'Green', 'Rust', 'Red', 'Plum', 'Slate'][i], c])
    swatchMenu(b, 'Color', colors, (hex) => {
      if (sel.length) v.ydoc.transact(() => { for (const s of sel) updateShape(v.ydoc, s.id, { color: hex }) })
      if (stickyish) v.stickyColor = hex
      else v.ink = hex
    })
  })
  const sizeBtn = el('select', {
    class: 'tool-select',
    'data-cmd': 'size',
    'aria-label': 'Text size',
    title: 'Text size',
    onchange: (e) => {
      const size = Number(e.target.value)
      v.textSize = size
      v.ydoc.transact(() => { for (const id of v.selected) { const s = readShape(v.ydoc, id); if (s && HAS_TEXT.has(s.type)) updateShape(v.ydoc, id, { size }) } })
    }
  }, ...SIZES.map(([label, n]) => el('option', { value: String(n) }, label)))
  const shapesBtn = toolButton('shapes', 'Shapes: flowcharts, org charts, network and cloud', I('<rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1"/><circle cx="11.75" cy="4.25" r="2.75"/><path d="m4.25 9 3 3-3 3-3-3z"/><path d="M9.5 10h5v4.5h-5z"/>'), (b) => shapesMenu(v, b))
  const imageBtn = toolButton('image', 'Add a picture', I('<rect x="1.5" y="2.5" width="13" height="11" rx="1"/><circle cx="5.5" cy="6" r="1.25"/><path d="m1.5 12 4-4 3 3 2-2 4 4"/>'), () => pickImage(v))
  const tidyBtn = toolButton('tidy', 'Tidy up the diagram', I('<rect x="6" y="1.5" width="4" height="3" rx=".5"/><rect x="1.5" y="11.5" width="4" height="3" rx=".5"/><rect x="10.5" y="11.5" width="4" height="3" rx=".5"/><path d="M8 4.5v3.5M3.5 11.5V8h9v3.5"/>'), (b) => tidyMenu(v, b))
  const lineBtn = toolButton('connector', 'Connector style', I('<path d="M2 12h5V4h7"/><path d="m11.5 1.5 2.5 2.5-2.5 2.5"/>'), (b) => connectorMenu(v, b))
  const moreBtn = toolButton('diagramMore', 'Diagram from text (Mermaid)', I('<path d="M3 3.5h10M3 8h6M3 12.5h8"/><path d="m12 10 2 2.5-2 2.5"/>'), () => mermaidDialog(v))
  setToolbar(toolbarGroups([
    tools,
    [shapesBtn, imageBtn, lineBtn, tidyBtn, moreBtn],
    [colorBtn, sizeBtn],
    [toolButton('front', 'Bring to front', I('<rect x="2" y="2" width="7" height="7" rx="1"/><rect x="7" y="7" width="7" height="7" rx="1" fill="currentColor"/>'), () => bringToFront(v.ydoc, [...v.selected])),
      toolButton('delete', 'Delete', I('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9"/>'), () => removeSelected(v))],
    [toolButton('undo', 'Undo', I('<path d="M5 4 2 7l3 3"/><path d="M2.5 7H10a3.5 3.5 0 0 1 0 7H7"/>'), () => v.undo.undo(), { key: 'Mod-Z' }),
      toolButton('redo', 'Redo', I('<path d="m11 4 3 3-3 3"/><path d="M13.5 7H6a3.5 3.5 0 0 0 0 7h3"/>'), () => v.undo.redo(), { key: 'Mod-Shift-Z' })]
  ]))
}

function syncToolbar (v) {
  const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).filter(Boolean)
  const size = document.querySelector('.tool-select[data-cmd="size"]')
  const withText = sel.filter((s) => HAS_TEXT.has(s.type))
  if (size && document.activeElement !== size) size.value = String(withText[0]?.size || v.textSize || 24)
  const swatch = document.querySelector('.tool[data-cmd="color"]')
  if (swatch) swatch.style.setProperty('--swatch', sel[0]?.color || (v.tool === 'sticky' ? v.stickyColor || STICKY_COLORS[0] : v.ink || INKS[0]))
}

// ---- diagrams ------------------------------------------------------------------------

function shapesMenu (v, anchor) {
  const items = []
  for (const [section, list] of LIBRARY) {
    items.push({ heading: section })
    for (const [label, fields] of list) {
      items.push({
        label,
        onSelect: () => {
          const [w, h] = DIAGRAM_BOXES[fields.type] || ({ sticky: [180, 160], rect: [200, 120], ellipse: [180, 120] })[fields.type] || [180, 100]
          const at = freeSpot(v, w, h)
          const id = addShape(v.ydoc, { ...fields, x: at.x, y: at.y, w, h })
          v.selected = new Set([id])
          v.undo.stopCapturing()
          shareSelf(v)
          render(v)
        }
      })
    }
  }
  openMenu(anchor, items, { label: 'Shapes' })
}

function tidyMenu (v, anchor) {
  const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).filter((s) => s && BOXES.has(s.type))
  // Nothing (or one thing) chosen: everything joined by connectors.
  const joined = () => {
    const ids = new Set()
    for (const c of allShapes(v.ydoc)) if (c.type === 'connector') { if (c.from) ids.add(c.from); if (c.to) ids.add(c.to) }
    return [...ids]
  }
  const run = (direction) => {
    const ids = sel.length > 1 ? sel.map((s) => s.id) : joined()
    if (!tidy(v.ydoc, ids, { direction })) { toast('Join a few shapes with connectors (C), or select them, then tidy up.'); return }
    v.undo.stopCapturing()
    render(v)
  }
  openMenu(anchor, [
    { heading: sel.length > 1 ? `The ${sel.length} selected shapes` : 'Everything joined by connectors' },
    { label: 'Top to bottom', onSelect: () => run('down') },
    { label: 'Left to right', onSelect: () => run('right') }
  ], { label: 'Tidy up' })
}

// How connectors look: the selected ones, and new ones.
function connectorMenu (v, anchor) {
  const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).filter((s) => s?.type === 'connector')
  const set = (patch) => {
    if (patch.route) v.route = patch.route
    if (sel.length) v.ydoc.transact(() => { for (const s of sel) updateShape(v.ydoc, s.id, patch) })
  }
  const now = sel[0] || { route: v.route || 'straight', head: 'arrow', tail: 'none' }
  openMenu(anchor, [
    { heading: sel.length ? 'Selected connectors' : 'New connectors' },
    { label: 'Straight', checked: now.route !== 'elbow', onSelect: () => set({ route: 'straight' }) },
    { label: 'Elbow', checked: now.route === 'elbow', onSelect: () => set({ route: 'elbow' }) },
    ...(sel.length ? [
      { sep: true },
      { label: 'Arrow at the end', checked: now.head !== 'none', onSelect: () => set({ head: now.head === 'none' ? 'arrow' : 'none' }) },
      { label: 'Arrow at the start', checked: now.tail === 'arrow', onSelect: () => set({ tail: now.tail === 'arrow' ? 'none' : 'arrow' }) }
    ] : [])
  ], { label: 'Connector style' })
}

// A diagram written as a Mermaid flowchart, drawn on the board.
async function mermaidDialog (v) {
  const area = el('textarea', { name: 'text', rows: '10', spellcheck: 'false', class: 'mermaid-input', placeholder: 'flowchart TD\n  A[Idea] --> B{Worth it?}\n  B -->|Yes| C[Build it]\n  B -->|No| D[Write it down]' })
  const res = await dialog({
    title: 'A diagram from text',
    body: el('p', {}, 'Write a Mermaid flowchart (or paste one), and it’s drawn here as shapes and connectors you can move and change.'),
    fields: [area],
    confirm: 'Draw it',
    wide: true,
    validate: (d) => { try { parseMermaid(d.text); return null } catch (err) { return err.message } }
  })
  if (!res) return
  const graph = parseMermaid(res.data.text)
  const c = viewCenter(v)
  const ids = addDiagram(v.ydoc, graph, { x: c.x - 200, y: c.y - 150 })
  v.selected = new Set(ids)
  v.undo.stopCapturing()
  shareSelf(v)
  render(v)
  fit(v, { maxK: 1 })
}
