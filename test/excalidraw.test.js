import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { importExcalidraw } from '@commonplace/whiteboard/excalidraw'
import { allShapes } from '@commonplace/whiteboard/model'

export const SAMPLE = JSON.stringify({
  type: 'excalidraw',
  version: 2,
  elements: [
    { id: 'a', type: 'rectangle', x: 100, y: 100, width: 160, height: 80, strokeColor: '#1e1e1e', backgroundColor: '#a5d8ff', boundElements: [{ id: 't1', type: 'text' }] },
    { id: 't1', type: 'text', x: 120, y: 130, width: 100, height: 25, text: 'Compost', originalText: 'Compost', containerId: 'a', fontSize: 20 },
    { id: 'b', type: 'ellipse', x: 400, y: 100, width: 160, height: 80, strokeColor: '#1e1e1e', backgroundColor: 'transparent' },
    { id: 'c', type: 'diamond', x: 100, y: 300, width: 120, height: 100, backgroundColor: '#ffec99' },
    { id: 'r', type: 'arrow', x: 260, y: 140, width: 140, height: 0, points: [[0, 0], [140, 0]], startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, endArrowhead: 'arrow', startArrowhead: null, strokeColor: '#1e1e1e' },
    { id: 'l', type: 'line', x: 0, y: 500, width: 200, height: 40, points: [[0, 0], [100, 40], [200, 0]] },
    { id: 'p', type: 'freedraw', x: 300, y: 300, points: [[0, 0], [4, 6], [9, 3]], strokeColor: '#e03131' },
    { id: 'n', type: 'text', x: 400, y: 300, width: 200, height: 30, text: 'Spring plan', fontSize: 28, strokeColor: '#1e1e1e' },
    { id: 'img', type: 'image', x: 0, y: 0, width: 10, height: 10 },
    { id: 'gone', type: 'rectangle', x: 0, y: 0, width: 10, height: 10, isDeleted: true }
  ],
  appState: {},
  files: {}
})

test('Excalidraw: boxes with words, joined arrows, lines, drawing and text', () => {
  const ydoc = new Y.Doc()
  const { added, left } = importExcalidraw(ydoc, SAMPLE)
  assert.equal(added, 7)
  assert.equal(left, 1) // (the picture)
  const shapes = allShapes(ydoc)
  const rect = shapes.find((s) => s.type === 'rect')
  assert.equal(rect.text, 'Compost')
  assert.equal(rect.color, '#a5d8ff')
  assert.deepEqual([rect.x, rect.y, rect.w, rect.h], [100, 100, 160, 80])
  const ellipse = shapes.find((s) => s.type === 'ellipse')
  assert.equal(ellipse.color, '#ffffff')
  assert.ok(shapes.find((s) => s.type === 'diamond'))
  const arrow = shapes.find((s) => s.type === 'connector')
  assert.equal(arrow.from, rect.id)
  assert.equal(arrow.to, ellipse.id)
  assert.equal(arrow.head, 'arrow')
  const pens = shapes.filter((s) => s.type === 'pen')
  assert.equal(pens.length, 2) // (the bent line, and the drawing)
  assert.deepEqual(pens.find((p) => p.color === '#e03131').points, [0, 0, 4, 6, 9, 3])
  const text = shapes.find((s) => s.type === 'text')
  assert.equal(text.text, 'Spring plan')
  assert.equal(text.size, 28)
})

test('Excalidraw: not a drawing', () => {
  assert.throws(() => importExcalidraw(new Y.Doc(), '{"hello":1}'), /isn’t an Excalidraw drawing/)
})
