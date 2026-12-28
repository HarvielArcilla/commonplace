// What can be done to shapes in a design besides moving and coloring them:
// simpler, larger, rounder, its line or its words as shapes, steps from one to
// another, over and over, and a picture as shapes. The sums are
// @commonplace/design/ops, fit and trace.

import { $t } from '@commonplace/words'
import { allShapes, bounds, makeGroup, readShape, updateShape } from '@commonplace/whiteboard/model'
import { FILLED, addPathLike, copyShapes, removeShapes, setPath } from '@commonplace/design/model'
import { asOne, backwards, blended, grown, joinedUp, outlined, rounded, simplified, smoothed } from '@commonplace/design/ops'
import { linesOf } from '@commonplace/design/render'
import { newNode, outlineOf, turnNodes } from '@commonplace/design/path'
import { cp } from './state.js'
import { cleanError, dialog, el, toast } from './ui.js'
import { button, buttons, num, row, section } from './insp-parts.js'
import { render, shareSelf } from './canvas-view.js'

const pick = (v, ids) => { v.selected = new Set(ids); shareSelf(v); render(v) }
const change = (v, fn) => { v.undo.stopCapturing(); const done = v.ydoc.transact(fn); render(v); return done }
const lined = (s) => ['line', 'pen'].includes(s.type)
const nothing = () => toast($t('This would leave nothing.'))

// How much, as typed: remembered while the design is open.
const amounts = (v) => (v.amounts ||= { grow: 10, round: 12, steps: 5 })
const withNumber = (v, key, label, run, more = {}) => row(label, el('span', { class: 'motion-value' },
  num(amounts(v)[key], (n) => { amounts(v)[key] = n }, { label, ...more }), button($t('Apply'), () => run(amounts(v)[key]))))

export function modifySection ({ v, sel, one }) {
  if (!sel.length || sel.some((s) => ['frame', 'component', 'story'].includes(s.type))) return null
  const shaped = one && (FILLED.has(one.type) || lined(one))
  const replaced = (nodes, open = Boolean(one.open || lined(one))) => change(v, () => setPath(v.ydoc, one.id, nodes, open)) || nothing()
  const two = sel.length === 2 && sel.every((s) => FILLED.has(s.type))
  const ends = sel.length === 2 && sel.every((s) => s.type === 'path' && s.open)
  const less = () => Math.max(0.6, Math.min(4, Math.hypot(one.w || 100, one.h || 100) / 180))
  const strokeWide = one && (lined(one) || (one.stroke && one.stroke !== 'none')) ? one.strokeWidth ?? (lined(one) ? 3 : 2) : 0
  return section($t('Modify'),
    shaped && one.type !== 'line' ? buttons(
      button($t('Simplify'), () => replaced(simplified(one, less())), { title: $t('Remove points that aren’t needed') }),
      button($t('Smooth'), () => replaced(smoothed(one, less() * 1.5)))) : null,
    strokeWide ? button($t('Outline stroke'), () => outlineStroke(v, one, strokeWide), { title: $t('Convert the line to a filled shape') }) : null,
    shaped && one.type === 'path' && one.open ? button($t('Reverse direction'), () => replaced(backwards(turnedNodes(one)))) : null,
    shaped && !one.open && !lined(one) ? withNumber(v, 'grow', $t('Offset'), (n) => { const nodes = grown(one, n); nodes.length ? replaced(nodes, false) : nothing() }) : null,
    shaped && ['path', 'polygon'].includes(one.type) ? withNumber(v, 'round', $t('Round corners'), (n) => replaced(rounded(one, n)), { min: 0 }) : null,
    one?.type === 'text' ? button($t('Convert text to shapes'), () => textToShapes(v, one)) : null,
    one?.type === 'image' ? button($t('Trace to shapes…'), () => traceImage(v, one)) : null,
    ends ? button($t('Join paths'), () => joinPaths(v, sel)) : null,
    two ? withNumber(v, 'steps', $t('Blend steps'), (n) => blend(v, sel, Math.round(n)), { min: 1, max: 60 }) : null,
    button($t('Repeat…'), () => repeat(v, sel)))
}

const turnedNodes = (s) => turnNodes(outlineOf(s), s.turn || 0, s.x + s.w / 2, s.y + s.h / 2)

// Its line as a shape over it, and what's filled left as it was.
function outlineStroke (v, s, width) {
  const nodes = outlined(s, width)
  if (!nodes.length) { nothing(); return }
  const color = lined(s) ? s.color : s.stroke
  change(v, () => {
    const id = addPathLike(v.ydoc, s, nodes, false, { color, color2: null, stroke: 'none', profile: null, headStart: null, headEnd: null, dash: null })
    const filled = !lined(s) && s.color && s.color !== 'none'
    if (filled) updateShape(v.ydoc, s.id, { stroke: 'none' }); else removeShapes(v.ydoc, [s.id])
    pick(v, [id])
  })
}

function joinPaths (v, [a, b]) {
  const nodes = joinedUp(a, b)
  change(v, () => { setPath(v.ydoc, a.id, nodes, true); removeShapes(v.ydoc, [b.id]); pick(v, [a.id]) })
}

function blend (v, sel, n) {
  // (From the lower one to the upper.)
  const [a, b] = allShapes(v.ydoc).filter((s) => sel.some((x) => x.id === s.id)).map((s) => ({ ...s, ...pickLook(v.shapeOf(s.id)) }))
  const [low, high] = [a.z || 0, b.z || 0]
  change(v, () => {
    const made = blended(a, b, n).map(({ look, nodes, open }, i) => {
      const z = low + ((high - low) * (i + 1)) / (n + 1)
      if (nodes) return addPathLike(v.ydoc, a, nodes, open, { ...withoutBox(look), z })
      const [id] = copyShapes(v.ydoc, [a.id], 0)
      updateShape(v.ydoc, id, { ...look, z })
      return id
    })
    makeGroup(v.ydoc, [a.id, ...made, b.id])
    pick(v, [a.id, ...made, b.id])
  })
}
const pickLook = (s) => Object.fromEntries(['color', 'color2', 'stroke'].filter((k) => s?.[k]).map((k) => [k, s[k]])) // (looked up, not named)
const withoutBox = ({ x, y, w, h, turn, ...rest }) => rest

// ---- over and over -----------------------------------------------------------------------

async function repeat (v, sel) {
  const field = (name, label, value, min = 1, max = 100) => el('label', { class: 'field' }, label, el('input', { type: 'number', name, value: String(value), min: String(min), max: String(max), step: 'any' }))
  const how = el('select', { name: 'how', onchange: () => show() }, el('option', { value: 'grid' }, $t('In a grid')), el('option', { value: 'round' }, $t('Around a point')), el('option', { value: 'mirror' }, $t('Mirrored')))
  const grid = el('div', { class: 'field-pair' }, field('across', $t('Columns'), 3), field('down', $t('Rows'), 3), field('gap', $t('Gap'), 20, -2000, 5000))
  const round = el('div', { class: 'field-pair' }, field('count', $t('Copies'), 8, 2), field('radius', $t('Radius'), Math.round(Math.max(...sel.map((s) => Math.max(bounds(s).w, bounds(s).h))) * 1.5), 0, 20000))
  const show = () => { grid.hidden = how.value !== 'grid'; round.hidden = how.value !== 'round' }
  show()
  const res = await dialog({ title: $t('Repeat'), confirm: $t('Repeat'), fields: [el('label', { class: 'field' }, $t('Arrangement'), how), grid, round] })
  if (!res) return
  const n = (k, or) => { const x = Number(res.data[k]); return Number.isFinite(x) ? x : or }
  const ids = sel.map((s) => s.id)
  const boxes = sel.map(bounds)
  const [x0, y0] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))]
  const [w, h] = [Math.max(...boxes.map((b) => b.x + b.w)) - x0, Math.max(...boxes.map((b) => b.y + b.h)) - y0]
  const all = [...ids]
  // A copy of all of them, each put where `to` says.
  const again = (to) => copyShapes(v.ydoc, ids, 0).forEach((id) => { const s = readShape(v.ydoc, id); updateShape(v.ydoc, id, to(s)); all.push(id) })
  if (res.data.how === 'grid') {
    const [across, down, gap] = [Math.min(100, Math.max(1, Math.round(n('across', 3)))), Math.min(100, Math.max(1, Math.round(n('down', 3)))), n('gap', 20)]
    if (across * down * ids.length > 2000) { toast($t('That would make too many copies.')); return }
    change(v, () => { for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) if (i || j) again((s) => ({ x: s.x + i * (w + gap), y: s.y + j * (h + gap) })) })
  } else if (res.data.how === 'round') {
    const [count, radius] = [Math.min(200, Math.max(2, Math.round(n('count', 8)))), n('radius', 100)]
    // (The first stays where it is, at the top.)
    const [cx, cy] = [x0 + w / 2, y0 + h / 2 + radius]
    change(v, () => {
      for (let i = 1; i < count; i++) {
        const a = (i / count) * 2 * Math.PI
        const [cos, sin] = [Math.cos(a), Math.sin(a)]
        again((s) => { const [mx, my] = [s.x + (s.w || 0) / 2 - cx, s.y + (s.h || 0) / 2 - cy]; return { x: cx + cos * mx - sin * my - (s.w || 0) / 2, y: cy + sin * mx + cos * my - (s.h || 0) / 2, turn: Math.round(((s.turn || 0) + (a * 180) / Math.PI) * 100) / 100 } })
      }
    })
  } else {
    // (Only what has an outline can be the other way round.)
    if (!sel.every((s) => FILLED.has(s.type))) { toast($t('Only shapes and paths can be mirrored. Convert text to shapes first.')); return }
    change(v, () => { for (const s of sel) all.push(addPathLike(v.ydoc, s, turnedNodes(s).map((m) => ({ ...m, x: 2 * (x0 + w) - m.x, ix: -m.ix, ox: -m.ox })), Boolean(s.open))) })
  }
  pick(v, all)
}

// ---- words and pictures as shapes ----------------------------------------------------------

async function textToShapes (v, s) {
  try {
    const { size, box, pad, align, track, wide, lines, lh, base } = linesOf(s, v.measure)
    const nodes = []
    let part = -1
    for (const [i, text] of lines.entries()) {
      const left = align === 'center' ? box.x + (box.w - wide(text)) / 2 : align === 'right' ? box.x + box.w - pad - wide(text) : box.x + pad
      const y = base + i * lh
      // (With space between them, a letter at a time.)
      const some = track ? [...text].map((c, k, all) => [c, wide(all.slice(0, k).join(''))]) : [[text, 0]]
      for (const [t, dx] of some) {
        if (!t.trim()) continue
        let last = null
        const put = ([px, py]) => [left + dx + px * size, y - py * size]
        for (const q of await cp.letters(s.font || 'Source Serif 4', t, { weight: s.weight || 400, size })) {
          const [a, b, c, d] = (q.k === 'line' ? [q.a, q.a, q.b, q.b] : q.p).map(put)
          if (!last || Math.hypot(last.x - a[0], last.y - a[1]) > 1e-3) { closeUp(nodes, part); part++; nodes.push(last = newNode(part, 0, ...a)) }
          Object.assign(last, { ox: b[0] - a[0], oy: b[1] - a[1] })
          nodes.push(last = newNode(part, last.order + 1, ...d, { ix: c[0] - d[0], iy: c[1] - d[1] }))
        }
        closeUp(nodes, part)
      }
    }
    if (!nodes.length) { nothing(); return }
    // (Parts of a letter that overlap are one.)
    const turned = turnNodes(asOne(nodes), s.turn || 0, s.x + s.w / 2, s.y + s.h / 2)
    change(v, () => { const id = addPathLike(v.ydoc, s, turned, false, { stroke: 'none', name: s.name || s.text.trim().slice(0, 40) }); removeShapes(v.ydoc, [s.id]); pick(v, [id]) })
  } catch (err) { toast(cleanError(err)) }
}
// (A letter's outline ends where it began: one point, not two.)
function closeUp (nodes, part) {
  const [first, last] = [nodes.find((n) => n.part === part), nodes.at(-1)]
  if (!first || last === first || last.part !== part || Math.hypot(first.x - last.x, first.y - last.y) > 1e-3) return
  Object.assign(first, { ix: last.ix, iy: last.iy })
  nodes.pop()
}

const SIDE = 900 // looked at no larger than this
async function traceImage (v, s) {
  const said = el('output', {}, '8')
  const colors = el('input', { type: 'range', name: 'colors', min: '2', max: '24', value: '8', oninput: () => { said.textContent = colors.value } })
  const res = await dialog({
    title: $t('Trace to shapes'),
    confirm: $t('Trace'),
    fields: [
      el('label', { class: 'photo-slider' }, el('span', {}, $t('Colors')), colors, said),
      el('label', { class: 'field' }, $t('Detail'), el('select', { name: 'detail' }, el('option', { value: '0.2' }, $t('Low, for logos and icons')), el('option', { value: '0.5', selected: '' }, $t('Medium')), el('option', { value: '0.9' }, $t('High, for photos')))),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'keep' }), $t('Keep the image'))
    ]
  })
  if (!res) return
  const done = toast($t('Tracing the image…'), null, { timeout: 60e3 })
  try {
    const img = new Image()
    img.src = s.src
    await img.decode()
    const k = Math.min(1, SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const [w, h] = [Math.max(1, Math.round(img.naturalWidth * k)), Math.max(1, Math.round(img.naturalHeight * k))]
    const c = new OffscreenCanvas(w, h).getContext('2d')
    c.imageSmoothingQuality = 'high'
    c.drawImage(img, 0, 0, w, h)
    const worker = new Worker('dist/trace-worker.js', { type: 'module' })
    const px = c.getImageData(0, 0, w, h).data
    const list = await new Promise((resolve, reject) => { worker.onmessage = (e) => resolve(e.data); worker.onerror = () => reject(new Error($t('This image couldn’t be traced.'))); worker.postMessage({ px, w, h, how: { colors: Number(res.data.colors), detail: Number(res.data.detail) } }, [px.buffer]) }).finally(() => worker.terminate())
    done()
    if (!list.length || !readShape(v.ydoc, s.id)) { nothing(); return }
    // (Over the image, as it's shown: filling its box, or fitted into it.)
    const to = Math[s.fit === 'contain' ? 'min' : 'max'](s.w / w, s.h / h)
    const [x, y] = [s.x + (s.w - w * to) / 2, s.y + (s.h - h * to) / 2]
    change(v, () => {
      const ids = list.map(({ color, nodes }) => addPathLike(v.ydoc, { parent: s.parent, z: s.z }, turnNodes(nodes.map((n) => ({ ...n, x: x + n.x * to, y: y + n.y * to, ix: n.ix * to, iy: n.iy * to, ox: n.ox * to, oy: n.oy * to })), s.turn || 0, s.x + s.w / 2, s.y + s.h / 2), false, { color, stroke: color, strokeWidth: Math.max(0.5, to) }))
      if (ids.length > 1) makeGroup(v.ydoc, ids)
      if (!res.data.keep) removeShapes(v.ydoc, [s.id])
      pick(v, ids)
    })
  } catch (err) { done(); toast(cleanError(err)) }
}
