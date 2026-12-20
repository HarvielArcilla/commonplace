// commonDesign (packages/design): frames, components and their copies,
// exports; and commonBoard staying free of all of it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { addShape, readShape, allShapes, moveShapes, updateShape } from '@commonplace/whiteboard/model'
import { boardSvg } from '@commonplace/whiteboard/render'
import { paintOrder, containerAt, withChildren, adopt, initDesign, makeComponent, addInstance, detachInstance, removeShapes, copyShapes } from '@commonplace/design/model'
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
