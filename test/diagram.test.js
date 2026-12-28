// Diagrams on commonBoard (packages/whiteboard/src/diagram.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import * as Y from 'yjs'
import { connectorPoints, edgePoint, layout, parseMermaid } from '@commonplace/whiteboard/diagram'
import { importDrawio, exportDrawio } from '@commonplace/whiteboard/drawio'
import { addShape, addDiagram, readShape, allShapes, deleteShapes, duplicateShapes, moveShapes, tidy } from '@commonplace/whiteboard/model'
import { boardSvg } from '@commonplace/whiteboard/render'

const measure = (t, size) => t.length * size * 0.5

test('connectors stay attached as shapes move', () => {
  const d = new Y.Doc()
  const a = addShape(d, { type: 'rect', x: 0, y: 0, w: 100, h: 50 })
  const b = addShape(d, { type: 'diamond', x: 300, y: 0, w: 100, h: 50 })
  const c = addShape(d, { type: 'connector', from: a, to: b })
  const of = (id) => readShape(d, id)
  let [p1, p2] = connectorPoints(of(c), of)
  assert.deepEqual([p1, p2], [{ x: 100, y: 25 }, { x: 300, y: 25 }], 'from edge to edge')
  moveShapes(d, [b], 0, 200, new Map([[b, { x: 300, y: 0 }]]))
  ;[p1, p2] = connectorPoints(of(c), of)
  assert.ok(p2.y > 150 && p1.x <= 100, 'followed the shape')
  const elbow = connectorPoints({ ...of(c), route: 'elbow' }, of)
  assert.equal(elbow.length, 4)
  assert.ok(elbow.every((p, i) => !i || p.x === elbow[i - 1].x || p.y === elbow[i - 1].y), 'only straight runs')
  // A diamond's edge is on its outline, not its box.
  const e = edgePoint({ type: 'diamond', x: 0, y: 0, w: 100, h: 100 }, 100, 100)
  assert.ok(Math.abs(e.x - 75) < 0.01 && Math.abs(e.y - 75) < 0.01)
  // In the SVG.
  assert.match(boardSvg(allShapes(d), { measure }), /<path d="M87.5 50 L/)
})

test('deleting and copying keep connectors sensible', () => {
  const d = new Y.Doc()
  const a = addShape(d, { type: 'rect', x: 0, y: 0, w: 100, h: 50 })
  const b = addShape(d, { type: 'rect', x: 300, y: 0, w: 100, h: 50 })
  const c = addShape(d, { type: 'connector', from: a, to: b })
  const [ca, cb, cc] = duplicateShapes(d, [c, a, b])
  const copies = [ca, cb, cc].map((id) => readShape(d, id))
  const conn = copies.find((s) => s.type === 'connector')
  assert.ok([cb, cc, ca].includes(conn.from) && conn.from !== a, 'the copy joins the copies')
  deleteShapes(d, [b])
  const left = readShape(d, c)
  assert.equal(left.from, a)
  assert.equal(left.to, null, 'let go')
  assert.ok(Math.abs(left.x + left.w - 300) < 1, 'its end stays where the shape was')
  deleteShapes(d, [a])
  assert.equal(readShape(d, c), null, 'nothing left to join: gone')
})

test('a tidy layered layout', () => {
  const nodes = ['a', 'b', 'c', 'd'].map((id) => ({ id, w: 100, h: 50 }))
  const edges = [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'b', to: 'd' }, { from: 'c', to: 'd' }, { from: 'd', to: 'a' }]
  const at = layout(nodes, edges)
  assert.equal(at.get('a').y, 0)
  assert.equal(at.get('b').y, at.get('c').y)
  assert.ok(at.get('d').y > at.get('b').y, 'a loop still settles')
  assert.ok(at.get('b').x !== at.get('c').x)
  assert.equal(at.get('a').x + 50, at.get('d').x + 50, 'centred')
  const right = layout(nodes, edges, { direction: 'right' })
  assert.ok(right.get('d').x > right.get('b').x)
})

test('Mermaid flowcharts come in', () => {
  const g = parseMermaid(`flowchart LR
    %% a comment
    A([Start]) --> B{Is it raining?}
    B -->|Yes| C[Take an umbrella]
    B -- No --> D[(Weather data)]
    C & D
    D -.-> E((Done))
    C --- E`)
  assert.equal(g.direction, 'right')
  assert.deepEqual(g.nodes.map((n) => `${n.id}:${n.type}:${n.label}`), ['A:terminal:Start', 'B:diamond:Is it raining?', 'C:rect:Take an umbrella', 'D:cylinder:Weather data', 'E:ellipse:Done'])
  assert.deepEqual(g.edges.map((e) => `${e.from}>${e.to}:${e.label}:${e.head}`), ['A>B::arrow', 'B>C:Yes:arrow', 'B>D:No:arrow', 'D>E::arrow', 'C>E::none'])
  assert.throws(() => parseMermaid('sequenceDiagram\nA->>B: hi'), /flowcharts/)
  const d = new Y.Doc()
  const ids = addDiagram(d, g, { x: 100, y: 100 })
  assert.equal(ids.length, 10)
  assert.equal(allShapes(d).filter((s) => s.type === 'connector').length, 5)
})

test('draw.io in and out, compressed too', async () => {
  const d = new Y.Doc()
  const a = addShape(d, { type: 'terminal', x: 10, y: 20, w: 120, h: 50, text: 'Start <here>' })
  const b = addShape(d, { type: 'diamond', x: 10, y: 140, w: 120, h: 80, text: 'OK?', color: '#ffd6a5' })
  addShape(d, { type: 'connector', from: a, to: b, text: 'then', route: 'elbow' })
  addShape(d, { type: 'pen', x: 0, y: 0, points: [0, 0, 5, 5] })
  const xml = exportDrawio(d, { title: 'Flow' })
  assert.match(xml, /<mxfile host="commonplace"><diagram name="Flow"/)
  const read = (text) => { const y = new Y.Doc(); importDrawio(y, text); return allShapes(y) }
  const back = read(xml)
  const boxes = back.filter((n) => !['connector', 'pen'].includes(n.type))
  assert.deepEqual(boxes.map((n) => `${n.type}:${n.text}:${n.x},${n.y}`), ['terminal:Start <here>:0,0', 'diamond:OK?:0,120'])
  assert.equal(boxes[1].color, '#ffd6a5')
  const line = back.find((n) => n.type === 'connector')
  assert.deepEqual([line.text, line.route, line.from, line.to], ['then', 'elbow', boxes[0].id, boxes[1].id])
  // The way draw.io saves by default: the page deflated and base64'd.
  const model = /<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(xml)[0]
  const packed = zlib.deflateRawSync(Buffer.from(encodeURIComponent(model))).toString('base64')
  assert.equal(read(`<mxfile><diagram id="x" name="P">${packed}</diagram></mxfile>`).length, back.length)
  assert.throws(() => read('<svg/>'), /isn’t a draw.io/)
})

test('tidy lays out what’s selected', () => {
  const d = new Y.Doc()
  const ids = ['a', 'b', 'c'].map((t, i) => addShape(d, { type: 'rect', x: 500 + i * 7, y: 300 - i * 3, text: t }))
  addShape(d, { type: 'connector', from: ids[0], to: ids[1] })
  addShape(d, { type: 'connector', from: ids[0], to: ids[2] })
  assert.ok(tidy(d, ids))
  const [a, b, c] = ids.map((id) => readShape(d, id))
  assert.ok(b.y > a.y && c.y === b.y && b.x !== c.x)
  assert.equal(Math.min(a.x, b.x, c.x), 500)
})

test('a connector that skips a layer goes beside the boxes there, not through them', () => {
  const nodes = ['ask', 'enough', 'board', 'yes'].map((id) => ({ id, w: 140, h: 70 }))
  const at = layout(nodes, [{ from: 'ask', to: 'enough' }, { from: 'enough', to: 'board' }, { from: 'enough', to: 'yes' }, { from: 'board', to: 'yes' }])
  assert.equal(at.size, 4)
  const middle = at.get('enough').x + 70
  assert.equal(middle, at.get('yes').x + 70)
  assert.ok(at.get('board').x > middle || at.get('board').x + 140 < middle, JSON.stringify([...at]))
})
