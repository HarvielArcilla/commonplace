// commonSolids: sizes as they're typed, sketches that keep their rules, what
// they enclose, and the solids worked out from them with the real kernel.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { OcctKernel } from 'occt-wasm'
import { createBuilder } from '@commonplace/solids/build'
import { work, workAll, nameFits } from '@commonplace/solids/sums'
import { settle, curvesOf, rulesFrom, sizeNow } from '@commonplace/solids/sketch'
import { findRegion, regionsOf, together } from '@commonplace/solids/regions'
import * as E from '@commonplace/solids/edit'
import { addStep, addValue, moveStep, readPlan, readSketch, readSteps, readValues, removeStep, renameValue, setSketch, setStep, setValue, uses } from '@commonplace/solids/model'
import { TEMPLATES } from '@commonplace/solids/templates'
import { dxf, laidOut, sheetSvg, sight, sized } from '@commonplace/solids/drawing'
import { stl, threeMf, welded } from '@commonplace/solids/save'

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`)
const kernel = await OcctKernel.init()
const builder = createBuilder(kernel)
const volume = (made, id = null) => (id ? [made.bodies.get(id)] : [...made.bodies.values()]).flatMap((b) => b.solids).reduce((n, s) => { assert.ok(kernel.isValid(s.shape), 'a valid solid'); return n + kernel.getVolume(s.shape) }, 0)
const fine = (made) => { for (const [id, s] of Object.entries(made.steps)) assert.equal(s.error, undefined, `${id}: ${s.error}`); return made }

const P = (x, y) => ({ t: 'point', x, y })
const L = (a, b, more = {}) => ({ t: 'line', a, b, ...more })
const R = (how, ...of) => ({ t: 'rule', how, of })
const S = (how, value, ...of) => ({ t: 'size', how, value, of })
const rect = (w, h) => ({ a: P(1, 2), b: P(38, -1), c: P(41, 31), d: P(0, 29), ab: L('a', 'b'), bc: L('b', 'c'), cd: L('c', 'd'), da: L('d', 'a'), r1: R('level', 'ab'), r2: R('upright', 'bc'), r3: R('level', 'cd'), r4: R('upright', 'da'), r5: R('together', 'a', 'o'), s1: S('length', w, 'ab'), s2: S('length', h, 'bc') })
const map = (o) => new Map(Object.entries(o))
const plan = (steps, sketches, values = {}) => ({ unit: 'mm', values: Object.entries(values).map(([name, value]) => ({ name, value: String(value) })), steps, sketches })

test('sizes can be sums, in any unit, with names; nothing else gets in', () => {
  const value = (n) => ({ w: 9 })[n]
  for (const [text, unit, want] of [['40', 'mm', 40], ['1/4 in', 'mm', 6.35], ['1 1/2"', 'mm', 38.1], ['2in + 1', 'mm', 51.8], ['25.4 mm', 'in', 1], ['-2^2', 'mm', -4], ['sin(30) * 10', 'mm', 5], ['w / 2', 'mm', 4.5], ['max(1, w)', 'mm', 9]]) near(work(text, { unit, value }), want)
  for (const bad of ['', '1+', '(1', '1/0', 'foo', '1 2', 'a;b', 'constructor', '__proto__', 'toString()', 'x'.repeat(500)]) assert.throws(() => work(bad))
  const { values, wrong } = workAll([{ name: 'a', value: 'b * 2' }, { name: 'b', value: '4' }, { name: 'c', value: 'd' }, { name: 'd', value: 'c' }])
  assert.equal(values.a, 8)
  assert.match(wrong.c, /itself/)
  assert.equal(nameFits('mm'), false)
  assert.equal(nameFits('sin'), false)
})

test('a sketch keeps its rules, says what can still move, and which rules fight', () => {
  const loose = settle(map({ ...rect('50', '25'), s1: undefined, s2: undefined, r5: undefined }).entries().filter(([, v]) => v).reduce((m, [k, v]) => m.set(k, v), new Map()))
  assert.equal(loose.free, 4)
  const held = settle(map(rect('w', 'w / 2')), { value: () => 50 })
  assert.equal(held.free, 0)
  near(held.all.get('c').x, 50, 1e-7)
  near(held.all.get('c').y, 25, 1e-7)
  const twice = settle(map({ ...rect('50', '25'), s3: S('across', '50', 'd', 'c') }))
  assert.deepEqual([twice.ok, twice.idle], [true, ['s3']])
  const fight = settle(map({ ...rect('50', '25'), s3: S('across', '60', 'd', 'c') }))
  assert.equal(fight.ok, false)
  assert.ok(fight.wrong.length)
  // A circle touching two sides, and a slot.
  const round = settle(map({ ...rect('50', '25'), m: P(20, 10), k: { t: 'circle', c: 'm', r: 3 }, t1: R('touch', 'ab', 'k'), t2: R('touch', 'da', 'k'), s9: S('wide', '10', 'k') }))
  near(round.all.get('m').x, 5)
  near(round.all.get('m').y, 5)
  const lean = settle(map({ a: P(0, 0), b: P(10, 0), c: P(5, 5), l: L('a', 'b'), m: L('a', 'c'), q: R('together', 'a', 'o'), v: R('level', 'l'), s: S('angle', '60', 'l', 'm'), s1: S('length', '10', 'l'), s2: S('length', '10', 'm') }))
  near(lean.all.get('c').y, Math.sqrt(75))
  assert.deepEqual(rulesFrom(['ab', 'bc'], map(rect('1', '1'))), ['parallel', 'square', 'same'])
  near(sizeNow({ how: 'length', of: ['ab'] }, held.all), 50)
})

test('what can’t be true is left where it was, not thrown about', () => {
  const m = map({ a: P(0, 0), b: P(10, 0), l: L('a', 'b'), s1: S('length', '10', 'l'), s2: S('length', '20', 'l') })
  const got = settle(m)
  assert.equal(got.ok, false)
  near(got.all.get('b').x - got.all.get('a').x, 10, 10)
  assert.ok([...got.all.values()].every((e) => e.x == null || Number.isFinite(e.x)))
  // Something it was drawn on is gone: so is it.
  assert.equal(settle(map({ a: P(0, 0), l: L('a', 'gone'), s: S('length', '4', 'l') })).all.has('l'), false)
})

test('shapes are found, with holes, whatever crosses or dangles', () => {
  let n = 0
  const line = (...v) => ({ k: 'line', a: [v[0], v[1]], b: [v[2], v[3]], of: `l${n++}` })
  const circle = (x, y, r) => ({ k: 'arc', c: [x, y], r, from: 0, turn: 2 * Math.PI, of: `c${n++}` })
  const box = (x, y, w, h) => [line(x, y, x + w, y), line(x + w, y, x + w, y + h), line(x + w, y + h, x, y + h), line(x, y + h, x, y)]
  const areas = (list) => regionsOf(list).map((r) => r.area)
  const [plate, hole] = areas([...box(0, 0, 40, 30), circle(20, 20, 4), line(10, 10, 20, 10), line(30, -10, 30, 10)])
  near(plate, 1200 - 16 * Math.PI)
  near(hole, 16 * Math.PI)
  const venn = regionsOf([circle(0, 0, 10), circle(5, 0, 10), line(-20, 0, 20, 0)])
  assert.equal(venn.length, 6)
  const [one] = together(venn)
  near(one.area, venn.reduce((s, r) => s + r.area, 0))
  assert.equal(regionsOf([...box(0, 0, 40, 20), circle(5, 10, 5)]).length, 2, 'touching a side from inside')
  assert.equal(regionsOf([...box(0, 0, 10, 10), ...box(0, 0, 10, 10)]).length, 1, 'drawn twice')
  const want = { by: venn[0].by, spot: venn[0].spot }
  assert.equal(findRegion(venn, want), venn[0])
  const many = [...box(0, 0, 300, 300)]
  for (let i = 0; i < 400; i++) many.push(circle(10 + (i % 20) * 14, 10 + Math.floor(i / 20) * 14, 4))
  assert.equal(regionsOf(many).length, 401)
})

test('tools change a sketch and keep it whole', () => {
  let m = new Map()
  const go = (changes, fresh) => { const got = E.withChanges(m, changes, {}, fresh); if (got.why) return got; for (const [id, e] of Object.entries(got.changes)) e ? m.set(id, e) : m.delete(id); return got.made }
  const area = (made) => regionsOf(curvesOf(made.all)).reduce((s, r) => s + r.area, 0)
  let c = {}
  const { ids, sides } = E.rectangle(c, { id: 'o', p: [0, 0] }, { p: [40, 30] })
  go(c)
  go({ w: S('length', '50', sides[0]) }, ['w'])
  assert.match(go({ q: S('length', '50', sides[2]) }, ['q']).why, /already/)
  assert.match(go({ q: S('length', '60', sides[2]) }, ['q']).why, /This conflicts with the other constraints\./)
  const round = E.corner(settle(m).all, ids[2], 5)
  near(area(go(round.changes)), 1500 - (25 - 25 * Math.PI / 4), 1e-3)
  c = {}
  const disc = E.circle(c, { p: [0, 15] }, 6)
  const cut = E.trim(go(c).all, disc, [-6, 15])
  const made = go(cut)
  assert.equal(made.ok, true)
  assert.equal(m.has(disc), false)
  const other = E.mirrored(made.all, [sides[0], sides[1]], 'y')
  assert.equal(go(other).ok, true)
  // Taking a point away takes what was drawn to it, and what was said of that.
  const left = go(E.without(settle(m).all, [ids[1]]))
  assert.ok(![...left.all.values()].some((e) => (e.of || []).includes(sides[0])))
})

test('a plate, drilled, rounded, bevelled and repeated, is as big as it should be', () => {
  const steps = [
    { id: 's1', type: 'sketch', on: 'xy' }, { id: 'e1', type: 'extrude', regions: { sketch: 's1' }, how: 'add', to: 'size', size: '10' },
    { id: 's2', type: 'sketch', on: { n: 'e1.end', b: 'e1' } }, { id: 'h1', type: 'hole', spots: { sketch: 's2' }, size: '4', kind: 'plain', to: 'through' },
    { id: 'r1', type: 'row', of: 'steps', steps: ['h1'], along: 'x', size: '10', count: '3', along2: 'y', size2: '10', count2: '2' },
    { id: 'f1', type: 'fillet', edges: [{ n: 'e1.ab|e1.bc', b: 'e1' }], size: '4' }
  ]
  const at = (w) => plan(steps, { s1: rect('w', '30'), s2: { p: P(8, 9) } }, { w })
  const want = (w) => w * 30 * 10 - 6 * 4 * Math.PI * 10 - (16 - 4 * Math.PI) * 10
  near(volume(fine(builder.build(at(40)))), want(40), 1e-3)
  // Its first size changed: the rounded edge is still the same edge.
  near(volume(fine(builder.build(at(60)))), want(60), 1e-3)
})

test('each way of making something', () => {
  const base = [{ id: 's1', type: 'sketch', on: 'xy' }, { id: 'e1', type: 'extrude', regions: { sketch: 's1' }, how: 'new', to: 'size', size: '10' }]
  const with_ = (steps, sketches = {}) => volume(fine(builder.build(plan([...base, ...steps], { s1: rect('40', '30'), ...sketches }))))
  const disc = { m: P(20, 15), c: { t: 'circle', c: 'm', r: 5 } }
  near(with_([{ id: 's2', type: 'sketch', on: 'xy' }, { id: 'x', type: 'extrude', regions: { sketch: 's2' }, how: 'cut', to: 'through' }], { s2: disc }), 12000 - 250 * Math.PI, 1e-3)
  near(with_([{ id: 's2', type: 'sketch', on: { n: 'e1.end' } }, { id: 'x', type: 'extrude', regions: { sketch: 's2' }, how: 'add', to: 'size', size: '10', wall: '1' }], { s2: disc }), 12000 + (25 - 16) * Math.PI * 10, 1e-3)
  near(with_([{ id: 's2', type: 'sketch', on: 'xz' }, { id: 'x', type: 'revolve', regions: { sketch: 's2' }, how: 'new', axis: 'z', angle: '360' }], { s2: { m: P(100, 15), c: { t: 'circle', c: 'm', r: 5 } } }), 12000 + 2 * Math.PI * 100 * 25 * Math.PI, 1e-2)
  near(with_([{ id: 'm', type: 'mirror', on: 'yz', of: 'bodies', bodies: ['e1'], join: true }]), 24000, 1e-6)
  near(with_([{ id: 'm', type: 'ring', of: 'bodies', bodies: ['e1'], axis: 'z', count: '4', angle: '360' }]), 48000, 1e-6)
  near(with_([{ id: 'p', type: 'plane', on: 'yz', off: '20' }, { id: 'm', type: 'split', bodies: ['e1'], on: 'p' }]), 12000, 1e-6)
  near(with_([{ id: 'm', type: 'pull', faces: [{ n: 'e1.ab', b: 'e1' }], size: '5' }]), 40 * 35 * 10, 1e-6)
  near(with_([{ id: 'm', type: 'shell', faces: [{ n: 'e1.end', b: 'e1' }], size: '1' }]), 12000 - 38 * 28 * 9, 1e-6)
  near(with_([{ id: 'c', type: 'cylinder', on: 'xy', d: '20', z: '10', how: 'new' }, { id: 'm', type: 'combine', body: 'e1', how: 'keep', bodies: ['c'] }]), 250 * Math.PI, 1e-3)
  near(with_([{ id: 'b', type: 'box', x: '10', y: '10', z: '10', how: 'new' }, { id: 'm', type: 'put', face: { n: 'b.start', b: 'b' }, against: { n: 'e1.end', b: 'e1' }, middle: true }]), 13000, 1e-6)
  for (const s of [{ type: 'ball', d: '10' }, { type: 'torus', d: '30', w: '5' }, { type: 'coil', d: '20', w: '2', pitch: '5', turns: '3' }, { type: 'gear', module: '2', teeth: '12', z: '5', bore: '6' }, { type: 'part', kind: 'cap', screw: 'M6', length: '12' }, { type: 'part', kind: 'nut', screw: 'M6' }, { type: 'part', kind: 'washer', screw: 'M6' }]) assert.ok(with_([{ id: 'n', how: 'new', ...s }]) > 12000)
})

test('what goes wrong is said, on its own step, and the rest goes on', () => {
  const made = builder.build(plan([
    { id: 's1', type: 'sketch', on: 'xy' }, { id: 'e1', type: 'extrude', regions: { sketch: 's1' }, how: 'new', to: 'size', size: '10' },
    { id: 'f1', type: 'fillet', edges: [{ n: 'e1.zz|e1.bc' }], size: '4' }, { id: 'f2', type: 'fillet', edges: [{ n: 'e1.ab|e1.bc' }], size: '400' }, { id: 'x', type: 'extrude', regions: { sketch: 's1' }, how: 'add', to: 'size', size: 'nope' }, { id: 'b', type: 'box', x: '1', y: '1', z: '1', on: 'xy', how: 'new' }
  ], { s1: rect('40', '30') }))
  assert.match(made.steps.f1.error, /not found|no longer|doesn’t exist|isn’t there|deleted/)
  assert.match(made.steps.f2.error, /doesn’t fit/)
  assert.match(made.steps.x.error, /nope/)
  near(volume(made), 12001, 1e-6)
})

test('kept work gives what doing it all again would', () => {
  // (proofs/Steps.lean, tried: one builder that remembers, one that can't.)
  const steps = (o) => [
    { id: 's1', type: 'sketch', on: 'xy' }, { id: 'e1', type: 'extrude', regions: { sketch: 's1' }, how: 'new', to: 'size', size: o.high },
    { id: 'b1', type: 'box', on: 'xy', x: '20', y: '20', z: o.box, how: 'new' }, { id: 'mv', type: 'move', bodies: ['b1'], x: '-40' },
    { id: 'f1', type: 'fillet', edges: [{ n: 'e1.bc|e1.cd', b: 'e1' }], size: o.round }, { id: 'c1', type: 'cylinder', on: { n: 'e1.end', b: 'e1' }, d: '6', z: '4', how: 'add' }
  ]
  const o = { high: '10', box: '5', round: '2' }
  const tries = [['high', '12'], ['box', '7'], ['round', '3'], ['high', '10'], ['round', '2'], ['box', '5'], ['high', '15']]
  for (const [key, value] of tries) {
    o[key] = value
    const p = plan(steps(o), { s1: rect('40', '30') })
    const [a, b] = [builder.build(p), createBuilder(kernel).build(p)]
    near(volume(a), volume(b), 1e-6)
    assert.deepEqual([...a.bodies].map(([id, x]) => [id, x.solids.map((s) => s.names)]), [...b.bodies].map(([id, x]) => [id, x.solids.map((s) => s.names)]))
  }
})

test('every template can be made, and made bigger', () => {
  for (const t of TEMPLATES) {
    const ydoc = new Y.Doc()
    t.build(ydoc)
    const was = volume(fine(builder.build(readPlan(ydoc))))
    const [first] = readValues(ydoc)
    setValue(ydoc, first.id, { value: `${first.value} * 1.3` })
    assert.ok(volume(fine(builder.build(readPlan(ydoc)))) > was, t.name)
  }
})

test('two people work on one model at once', () => {
  const [a, b] = [new Y.Doc(), new Y.Doc()]
  const meet = () => { const [x, y] = [Y.encodeStateAsUpdate(a), Y.encodeStateAsUpdate(b)]; Y.applyUpdate(b, x); Y.applyUpdate(a, y) }
  const s = addStep(a, 'sketch', { on: 'xy' })
  setSketch(a, s, rect('40', '30'))
  const e = addStep(a, 'extrude', { regions: { sketch: s } })
  addValue(a, 'wide', '40')
  meet()
  // One changes how high it is, one how it joins, and both add a step.
  setStep(a, e, { size: '12' })
  setStep(b, e, { how: 'new' })
  addStep(a, 'fillet', { size: '1' })
  addStep(b, 'chamfer', { size: '1' })
  setSketch(a, s, { p: P(5, 5) })
  setSketch(b, s, { q: P(6, 6) })
  meet()
  assert.deepEqual(readPlan(a), readPlan(b))
  const now = readSteps(a).find((x) => x.id === e)
  assert.deepEqual([now.size, now.how], ['12', 'new'])
  assert.equal(readSteps(a).length, 4)
  assert.ok(readSketch(a, s).has('p') && readSketch(a, s).has('q'))
  assert.ok(uses(now).has(s))
  // A value renamed is renamed everywhere it's written.
  setStep(a, e, { size: 'wide / 4 + widest' })
  renameValue(a, readValues(a)[0].id, 'width')
  assert.equal(readSteps(a).find((x) => x.id === e).size, 'width / 4 + widest')
  assert.match(renameValue(a, readValues(a)[0].id, 'sin'), /letters/)
  moveStep(a, readSteps(a).at(-1).id, e)
  removeStep(a, s)
  assert.equal(readSketch(a, s).size, 0)
})

test('drawings show what’s there, with sizes that follow it', () => {
  const made = fine(builder.build(plan([{ id: 's1', type: 'sketch', on: 'xy' }, { id: 'e1', type: 'extrude', regions: { sketch: 's1' }, how: 'new', to: 'size', size: '10' }, { id: 'c', type: 'cylinder', on: { n: 'e1.end' }, d: '12', z: '14', how: 'add' }], { s1: rect('70', '40') })))
  const body = made.bodies.get('e1')
  const { box } = builder.facts(body)
  const d = { paper: 'A4', wide: true }
  const { scale, marks } = laidOut(box, d)
  assert.equal(marks.length, 4)
  const views = new Map(marks.map((m, i) => [`v${i}`, builder.seen([body], sight(m.from))]))
  const edges = new Map(builder.drawn(body).flatMap((p) => p.edges).map((e) => [e.n, e]))
  const find = (r) => edges.get(r.n) && { ...edges.get(r.n), ...(r.end != null ? { end: r.end } : {}) }
  near(sized({ how: 'length', x: 0, y: 30 }, [find({ n: 'e1.cd|e1.end' })], sight('top'), 1, 'mm').value, 70, 1e-6)
  near(sized({ how: 'wide', x: 30, y: 30 }, [find({ n: 'c.end|c.side' })], sight('top'), 1, 'mm').value, 12, 1e-6)
  const page = sheetSvg({ ...d, scale }, new Map([...marks.map((m, i) => [`v${i}`, m]), ['s', { t: 'size', view: 'v1', how: 'length', of: [{ n: 'e1.cd|e1.end' }], x: 0, y: 30 }], ['w', { t: 'words', x: 20, y: 20, text: '<b>&' }]]), { views, find, title: 'A "plate"' })
  assert.match(page, />70</)
  assert.match(page, /&lt;b&gt;&amp;/)
  const cut = builder.seen([body], sight('front'), { cut: 0 })
  assert.equal(cut.cut.length, 1)
  assert.match(dxf({ Visible: views.get('v1').lines }), /CIRCLE/)
})

test('models are saved closed, for a printer, and as STEP that comes back', async () => {
  const made = fine(builder.build(plan([{ id: 'b', type: 'box', on: 'xy', x: '10', y: '20', z: '5', how: 'new' }], {})))
  const parts = builder.drawn(made.bodies.get('b'))
  const file = stl(parts)
  assert.equal(new DataView(file.buffer).getUint32(80, true), 12)
  const { points, triangles } = welded(parts[0])
  assert.equal(points.length, 8)
  const sides = new Map()
  for (const t of triangles) for (let i = 0; i < 3; i++) { const key = [t[i], t[(i + 1) % 3]]; sides.set(key.join(), (sides.get(key.join()) || 0) + 1); assert.ok(sides.get(key.join()) === 1) }
  for (const key of sides.keys()) assert.ok(sides.has(key.split(',').reverse().join()), 'every side has another')
  assert.equal(new TextDecoder().decode((await threeMf([{ name: 'A & B', parts }])).slice(0, 2)), 'PK')
  const step = kernel.exportStep(made.bodies.get('b').solids[0].shape)
  const back = fine(builder.build({ unit: 'mm', steps: [{ id: 'z', type: 'bring', file: { id: 'f', ext: 'step' } }], sketches: {} }, { files: new Map([['f', new TextEncoder().encode(step)]]) }))
  near(volume(back), 1000, 1e-6)
})
