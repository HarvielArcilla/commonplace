// commonDesign (packages/design): frames, components and their copies,
// exports; and commonBoard staying free of all of it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { addShape, readShape, allShapes, moveShapes, updateShape, makeGroup, ungroup, withGroups, sendToBack } from '@commonplace/whiteboard/model'
import { resized, turnTo, lineUp, around, middle } from '@commonplace/whiteboard/transform'
import { boardSvg } from '@commonplace/whiteboard/render'
import { paintOrder, containerAt, withChildren, adopt, initDesign, makeComponent, addInstance, detachInstance, removeShapes, copyShapes, readyShapes, settle, keepInside, combine } from '@commonplace/design/model'
import { newNode, pathFields, nodeField, nodesOf, onCanvas, refit, nodesBox, insidePath, cutCurve, pointOn } from '@commonplace/design/path'
import { nodesFrom } from '@commonplace/design/combine'
import { addColor, setColor, removeColor, readColors } from '@commonplace/design/colors'
import { designSvg, frameSvg } from '@commonplace/design/render'
import { designApp } from '@commonplace/design'
import { whiteboardApp } from '@commonplace/whiteboard'

const measure = (t, size) => t.length * size * 0.5

test('a design starts with a frame, and shapes land on the frame under them', () => {
  const d = new Y.Doc()
  designApp.initContent(d)
  initDesign(d) // (only once)
  const [frame] = allShapes(d)
  assert.equal(allShapes(d).length, 1)
  assert.equal(frame.type, 'frame')
  assert.equal(designApp.preview(d), 'Square post')
  const on = addShape(d, { type: 'rect', x: 100, y: 100, w: 200, h: 100 })
  const off = addShape(d, { type: 'rect', x: 2000, y: 100, w: 200, h: 100 })
  adopt(d, [on, off])
  assert.equal(readShape(d, on).parent, frame.id)
  assert.equal(readShape(d, off).parent, undefined)
  // Moved off it: back on the board.
  moveShapes(d, [on], 3000, 0, new Map([[on, { x: 100, y: 100 }]]))
  adopt(d, [on])
  assert.equal(readShape(d, on).parent, undefined)
  // The smallest container wins where two overlap.
  const small = addShape(d, { type: 'frame', x: 50, y: 50, w: 300, h: 300 })
  assert.equal(containerAt(allShapes(d), 100, 100).id, small)
})

test('a frame carries, copies and deletes what is on it, and is drawn first', () => {
  const d = new Y.Doc()
  const f = addShape(d, { type: 'frame', x: 0, y: 0, w: 500, h: 500 })
  const r = addShape(d, { type: 'rect', x: 10, y: 10, w: 50, h: 50 })
  adopt(d, [r])
  // A newer frame is above the rectangle by z, but still drawn under it.
  updateShape(d, f, { z: 99 })
  assert.deepEqual(paintOrder(allShapes(d)).map((s) => s.id), [f, r])
  const ids = withChildren(d, [f])
  assert.deepEqual(new Set(ids), new Set([f, r]))
  moveShapes(d, ids, 100, 0, new Map(ids.map((id) => [id, readShape(d, id)])))
  assert.equal(readShape(d, r).x, 110)
  const copies = copyShapes(d, [f])
  assert.equal(copies.length, 2)
  const copyFrame = copies.map((id) => readShape(d, id)).find((s) => s.type === 'frame')
  const copyRect = copies.map((id) => readShape(d, id)).find((s) => s.type === 'rect')
  assert.equal(copyRect.parent, copyFrame.id, 'the copy is on the new frame')
  removeShapes(d, [f])
  assert.equal(readShape(d, r), null)
  assert.equal(allShapes(d).length, 2)
})

test('copies of a component follow it, until detached', () => {
  const d = new Y.Doc()
  const a = addShape(d, { type: 'ellipse', x: 0, y: 0, w: 100, h: 100, color: '#aa0000', text: 'Free' })
  const b = addShape(d, { type: 'text', x: 0, y: 110, w: 100, h: 30, text: 'entry' })
  const comp = makeComponent(d, [a, b], 'Badge')
  assert.equal(readShape(d, comp).w, 100)
  assert.equal(readShape(d, comp).h, 140)
  const copy = addInstance(d, comp, { x: 500, y: 0 })
  let svg = designSvg(allShapes(d), { measure })
  assert.equal(svg.match(/#aa0000/g).length, 2, 'drawn in the component and the copy')
  updateShape(d, a, { color: '#00aa00' })
  svg = designSvg(allShapes(d), { measure })
  assert.equal(svg.match(/#00aa00/g).length, 2, 'the copy changed with it')
  // Twice the size: drawn scaled.
  updateShape(d, copy, { w: 200, h: 280 })
  assert.match(designSvg(allShapes(d), { measure }), /scale\(2 2\)/)
  const parts = detachInstance(d, copy)
  assert.equal(parts.length, 2)
  assert.equal(readShape(d, copy), null)
  const ell = parts.map((id) => readShape(d, id)).find((s) => s.type === 'ellipse')
  assert.deepEqual([ell.x, ell.y, ell.w, ell.text], [500, 0, 200, 'Free'])
  // Deleting a component takes its copies with it.
  const again = addInstance(d, comp, { x: 900, y: 0 })
  removeShapes(d, [comp])
  assert.equal(readShape(d, again), null)
  assert.equal(readShape(d, a), null)
  // Frames can't go into components.
  const f = addShape(d, { type: 'frame', x: 0, y: 0, w: 10, h: 10 })
  assert.equal(makeComponent(d, [f]), null)
})

test('a frame exports at its own size, cut to it, without the working marks', () => {
  const d = new Y.Doc()
  const f = addShape(d, { type: 'frame', x: 1000, y: 200, w: 1080, h: 1350, name: 'Portrait post', color: '#f4efe6' })
  const t = addShape(d, { type: 'text', x: 1040, y: 240, w: 600, h: 80, text: 'Plant swap & <tea>', font: 'display', weight: 700, align: 'center' })
  const img = addShape(d, { type: 'image', x: 900, y: 300, w: 400, h: 300, src: 'data:image/png;base64,AAAA', radius: 12 })
  const comp = makeComponent(d, [addShape(d, { type: 'rect', x: 0, y: 0, w: 50, h: 50 })])
  addInstance(d, comp, { x: 1100, y: 400 })
  adopt(d, [t, img])
  const svg = frameSvg(allShapes(d), f, { measure })
  assert.match(svg, /^<svg [^>]*width="1080" height="1350" viewBox="1000 200 1080 1350"/)
  assert.match(svg, /fill="#f4efe6"/)
  assert.match(svg, /clip-path="url\(#cp-frame\)"/)
  assert.match(svg, /Plant swap &amp; &lt;tea&gt;/)
  assert.match(svg, /font-weight="700"/)
  assert.match(svg, /text-anchor="middle"/)
  assert.match(svg, /Didot/)
  assert.match(svg, /<image href="data:image\/png;base64,AAAA"/)
  assert.doesNotMatch(svg, /Portrait post/, 'no frame name')
  assert.doesNotMatch(svg, /stroke-dasharray/, 'no component outline')
  assert.equal(frameSvg(allShapes(d), 'nope', { measure }), null)
  // On the board, what's on a frame is clipped to it.
  const board = designSvg(allShapes(d), { measure })
  assert.match(board, new RegExp(`<clipPath id="clip-${f}">`))
  assert.match(board, new RegExp(`clip-path="url\\(#clip-${f}\\)"`))
})

test('commonBoard and commonDesign are separate apps on one kind of file', () => {
  assert.equal(designApp.type, 'design')
  assert.equal(whiteboardApp.type, 'whiteboard')
  assert.deepEqual(designApp.exports, ['png', 'svg', 'pdf'])
  assert.equal(designApp.units, whiteboardApp.units, 'merged shape by shape, like a board')
  // A board knows nothing of frames: a new board is empty, and a frame
  // pasted onto one isn't drawn.
  const d = new Y.Doc()
  whiteboardApp.initContent(d)
  assert.equal(allShapes(d).length, 0)
  addShape(d, { type: 'frame', x: 0, y: 0, w: 100, h: 100, color: '#123456' })
  assert.doesNotMatch(boardSvg(allShapes(d), { measure }), /#123456/)
})

// ---- the pen, joining shapes, flows, groups, colors ----------------------------------

const sync = (a, b) => { Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); Y.applyUpdate(a, Y.encodeStateAsUpdate(b)) }
const box = (s) => [s.x, s.y, s.w, s.h].map((n) => Math.round(n * 10) / 10)

test('a path: its box fits its curves, and two people moving points and the whole of it all keep what they did', () => {
  const d = new Y.Doc()
  const nodes = [newNode(0, 0, 0, 0, { oy: -80 }), newNode(0, 1, 100, 0, { iy: -80 }), newNode(0, 2, 100, 50), newNode(0, 3, 0, 50)]
  const id = addShape(d, { ...pathFields(nodes), color: '#335577' })
  assert.deepEqual(box(readShape(d, id)), [0, -60, 100, 110], 'as far as the curve goes, not its handles')
  const e = new Y.Doc()
  sync(d, e)
  // One drags a corner; the other moves the path and makes it twice as wide.
  updateShape(d, id, nodeField({ ...nodes[2], x: 100, y: 90 }))
  updateShape(e, id, { x: 500, w: 200 })
  sync(d, e)
  assert.deepEqual(readShape(d, id), readShape(e, id))
  const s = readShape(d, id)
  const at = onCanvas(s)
  assert.deepEqual([at[2].x, at[2].y, at[1].x], [700, 90, 700])
  assert.deepEqual(box({ ...s, ...refit(s) }), [500, -60, 200, 150])
  // (Fitting its box again moves nothing.)
  assert.deepEqual(onCanvas({ ...s, ...refit(s) }).map((n) => [Math.round(n.x), Math.round(n.y)]), at.map((n) => [n.x, n.y].map(Math.round)))
  assert.ok(insidePath(at, 600, 30) && !insidePath(at, 510, 80))
  // Cut where it's cut, a curve goes the same way.
  const c = [[0, 0], [0, -80], [100, -80], [100, 0]]
  const cut = cutCurve(c, 0.3)
  assert.deepEqual(cut.at.map((n) => n.toFixed(6)), pointOn(c, 0.3).map((n) => n.toFixed(6)))
})

test('shapes joined, cut and overlapped, curves staying curves', () => {
  const area = (s) => { // (by counting points inside)
    const n = onCanvas(s)
    let k = 0
    for (let x = -50; x < 250; x += 5) for (let y = -50; y < 150; y += 5) if (insidePath(n, x + 2.51, y + 2.52)) k += 25
    return k
  }
  for (const [how, want] of [['join', 14000], ['cut', 6000], ['overlap', 4000], ['apart', 10000]]) {
    const d = new Y.Doc()
    const a = addShape(d, { type: 'rect', x: 0, y: 0, w: 100, h: 100, color: '#aa3322', shadow: 8 })
    const b = addShape(d, { type: 'rect', x: 60, y: 0, w: 80, h: 100, color: '#000000' })
    const id = combine(d, [a, b], how)
    const s = readShape(d, id)
    assert.deepEqual([s.type, s.color, s.shadow, allShapes(d).length], ['path', '#aa3322', 8, 1], 'looks like the lowest')
    assert.ok(Math.abs(area(s) - want) <= 500, `${how}: ${area(s)}`)
  }
  const d = new Y.Doc()
  const ring = combine(d, [addShape(d, { type: 'ellipse', x: 0, y: 0, w: 100, h: 100 }), addShape(d, { type: 'ellipse', x: 25, y: 25, w: 50, h: 50 })], 'cut')
  const s = readShape(d, ring)
  assert.deepEqual(box(s), [0, 0, 100, 100])
  assert.equal(new Set(nodesOf(s).map((n) => n.part)).size, 2, 'a hole is a piece of its own')
  assert.ok(nodesOf(s).length <= 10 && nodesOf(s).every((n) => n.ix || n.iy), 'still curves')
  assert.ok(!insidePath(onCanvas(s), 50, 50) && insidePath(onCanvas(s), 10, 50))
  assert.equal(combine(d, [ring], 'join'), null, 'one alone isn’t joined to anything')
  const far = [addShape(d, { type: 'rect', x: 500, y: 0, w: 10, h: 10 }), addShape(d, { type: 'rect', x: 900, y: 0, w: 10, h: 10 })]
  assert.equal(combine(d, far, 'overlap'), null, 'nothing in common: they stay')
  assert.ok(readShape(d, far[0]))
})

test('SVG paths of every kind come in as points', () => {
  const { nodes, open } = nodesFrom('M0 0h100v50q-50 50 -100 0z M200 0a50 50 0 1 1 0.001 0')
  assert.equal(new Set(nodes.map((n) => n.part)).size, 2)
  const b = nodesBox(nodes, open)
  assert.ok(Math.abs(b.x) < 0.01 && Math.abs(b.w - 250) < 0.5 && Math.abs(b.h - 175) < 0.5, JSON.stringify(b))
  assert.equal(nodesFrom('M0 0L10 10L20 0').open, true)
})

test('a frame lays out what’s on it, in the order it was put, for everyone alike', () => {
  const d = new Y.Doc()
  const f = addShape(d, { type: 'frame', x: 100, y: 100, w: 400, h: 200, flow: 'row', gap: 10, pad: 20, lined: 'center' })
  const [a, b] = [addShape(d, { type: 'rect', x: 300, y: 120, w: 50, h: 40, parent: f }), addShape(d, { type: 'rect', x: 150, y: 250, w: 30, h: 80, parent: f })]
  const at = (id, moving) => box(readyShapes(d, moving).find((s) => s.id === id))
  assert.deepEqual([at(b), at(a)], [[120, 160, 30, 80], [160, 180, 50, 40]])
  // Dragged past the other: they change places, and it stays under the hand.
  updateShape(d, b, { x: 400 })
  assert.deepEqual([at(a, new Set([b])), at(b, new Set([b]))], [[120, 180, 50, 40], [400, 250, 30, 80]])
  settle(d)
  assert.deepEqual([box(readShape(d, a)), box(readShape(d, b))], [[120, 180, 50, 40], [180, 160, 30, 80]])
  // As large as what's in it; a frame in a frame takes its own along.
  updateShape(d, f, { hugs: true })
  assert.deepEqual(at(f), [100, 100, 130, 120])
  const outer = addShape(d, { type: 'frame', x: 1000, y: 0, w: 500, h: 500, flow: 'column', pad: 0 })
  updateShape(d, f, { parent: outer })
  assert.deepEqual([at(f), at(a)], [[1000, 0, 130, 120], [1020, 40, 50, 40]])
  // Two people adding at once see the same row.
  const e = new Y.Doc()
  sync(d, e)
  addShape(d, { type: 'rect', x: 1300, y: 40, w: 10, h: 10, parent: f })
  addShape(e, { type: 'rect', x: 1300, y: 40, w: 10, h: 10, parent: f })
  sync(d, e)
  assert.deepEqual(readyShapes(d), readyShapes(e))
})

test('a plain frame resized keeps each thing where it was told to', () => {
  const d = new Y.Doc()
  const f = addShape(d, { type: 'frame', x: 0, y: 0, w: 100, h: 100 })
  const make = (keepX) => addShape(d, { type: 'rect', x: 20, y: 10, w: 30, h: 10, parent: f, keepX })
  const ids = ['start', 'end', 'center', 'both', 'scale'].map(make)
  const kids = ids.map((id) => readShape(d, id))
  const was = readShape(d, f)
  updateShape(d, f, { w: 200 })
  keepInside(d, f, was, kids)
  assert.deepEqual(ids.map((id) => box(readShape(d, id)).slice(0, 3)), [[20, 10, 30], [120, 10, 30], [70, 10, 30], [20, 10, 130], [40, 10, 60]])
})

test('groups are picked, copied and masked together', () => {
  const d = new Y.Doc()
  const [a, b, c] = [0, 100, 200].map((x) => addShape(d, { type: 'ellipse', x, y: 0, w: 50, h: 50, color: '#112233' }))
  makeGroup(d, [a, b])
  assert.deepEqual(new Set(withGroups(allShapes(d), [b])), new Set([a, b]))
  const copies = copyShapes(d, [a, b])
  const groups = new Set(copies.map((id) => readShape(d, id).group))
  assert.equal(groups.size, 1)
  assert.notEqual([...groups][0], readShape(d, a).group)
  updateShape(d, a, { mask: true })
  const svg = designSvg(readyShapes(d), { measure })
  assert.match(svg, new RegExp(`<clipPath id="mask-${a}">`))
  assert.equal(svg.match(new RegExp(`url\\(#mask-${a}\\)`, 'g')).length, 1, 'only what’s in its group is cut')
  ungroup(d, [a, b])
  assert.equal(readShape(d, a).mask, undefined)
  sendToBack(d, [c])
  assert.equal(allShapes(d)[0].id, c)
})

test('named colors change everywhere, and leave their color behind when taken out', () => {
  const d = new Y.Doc()
  const id = addColor(d, '#ff0000', 'Brand')
  const s = addShape(d, { type: 'rect', x: 0, y: 0, w: 10, h: 10, color: `use:${id}` })
  setColor(d, id, { value: '#00ff00' })
  assert.equal(readyShapes(d)[0].color, '#00ff00')
  assert.equal(readShape(d, s).color, `use:${id}`)
  removeColor(d, d.getMap('shapes'), id)
  assert.equal(readShape(d, s).color, '#00ff00')
  assert.equal(readColors(d).length, 0)
})

test('gradients, shadows and words of its own in a copy, and only pictures kept in the file', () => {
  const d = new Y.Doc()
  const t = addShape(d, { type: 'text', x: 0, y: 0, w: 100, h: 30, text: 'Buy' })
  const comp = makeComponent(d, [t], 'Button')
  const copy = addInstance(d, comp, { x: 500, y: 0 })
  updateShape(d, copy, { [`say.${t}`]: 'Sell' })
  addShape(d, { type: 'rect', x: 0, y: 200, w: 50, h: 50, color: '#111111', color2: '#eeeeee', fillStyle: 'line', shadow: 10, blend: 'multiply', hidden: false })
  addShape(d, { type: 'image', x: 0, y: 300, w: 50, h: 50, src: 'https://example.com/a.png' })
  addShape(d, { type: 'rect', x: 0, y: 400, w: 5, h: 5, color: '#abcdef', hidden: true })
  const svg = designSvg(readyShapes(d), { measure })
  for (const x of [/>Sell</, /<linearGradient/, /feDropShadow/, /mix-blend-mode:multiply/]) assert.match(svg, x)
  assert.equal(svg.match(/>Buy</g).length, 1)
  assert.doesNotMatch(svg, /example\.com|#abcdef/)
  assert.ok(detachInstance(d, copy).some((id) => readShape(d, id).text === 'Sell'))
})

test('resizing by any handle, turned or not, holds the far side still', () => {
  for (const turn of [0, 30, -120]) {
    const s = { x: 100, y: 50, w: 200, h: 80, turn }
    const corner = (b, kx, ky) => around({ x: b.x + b.w * kx, y: b.y + b.h * ky }, middle(b), turn)
    const to = around({ x: 340, y: 170 }, middle(s), turn)
    const r = { ...resized(s, 'se', to), turn }
    const [p, q] = [corner(s, 0, 0), corner(r, 0, 0)]
    assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 1e-6, `${turn}`)
    assert.ok(Math.hypot(corner(r, 1, 1).x - to.x, corner(r, 1, 1).y - to.y) < 1e-6)
    const n = { ...resized(s, 'n', around({ x: 0, y: 20 }, middle(s), turn)), turn }
    assert.deepEqual([Math.round(n.w), Math.round(n.h)], [200, 110])
    const k = resized(s, 'nw', to, { keep: true, least: [10, 4] })
    assert.ok(Math.abs(k.w / k.h - 2.5) < 1e-9)
  }
  assert.equal(turnTo({ x: 0, y: 0, w: 100, h: 100 }, { x: 101, y: 52 }), 90)
  const { dx, dy, lines } = lineUp({ x: 103, y: 200, w: 50, h: 50 }, [{ x: 100, y: 0, w: 80, h: 40 }], 5)
  assert.deepEqual([dx, dy, lines.length], [-3, 0, 1])
})
