// The merge rules described in docs/CRDTS.md: that every piece of shared
// data is in there, and that the ones we wrote ourselves come out the same
// whoever hears of whose change first. (Access logs: order.test.js.)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import { Batch, blanked } from '@commonplace/core/batch'
import { idsIn, placeAt, takeOut } from '@commonplace/core/order'
import { drop, gather, inOrder, put, reorder } from '@commonplace/core/fields'

const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : /\.js$/.test(e.name) && !/bundle/.test(e.name) ? [path.join(dir, e.name)] : []))

// Every name a Yjs type is got by, written out or as a constant.
function shared () {
  const sources = fs.readdirSync('packages').map((p) => `packages/${p}/src`).filter(fs.existsSync).flatMap(files).map((f) => [f, fs.readFileSync(f, 'utf8')])
  const constants = new Map()
  for (const [, text] of sources) for (const [, name, value] of text.matchAll(/^(?:export )?const ([A-Z][A-Z_]*) = '([^']+)'/gm)) constants.set(name, [...(constants.get(name) || []), value])
  const names = new Map()
  for (const [file, text] of sources) {
    const own = new Map([...text.matchAll(/^(?:export )?const ([A-Z][A-Z_]*) = '([^']+)'/gm)].map((m) => [m[1], [m[2]]]))
    const renamed = new Map([...text.matchAll(/(\w+) as ([A-Z][A-Z_]*)/g)].map((m) => [m[2], m[1]]))
    for (const [, literal, constant] of text.matchAll(/\.get(?:Map|Array|Text|XmlFragment)\((?:'([^']+)'|([A-Z][A-Z_]*))\)/g)) {
      const found = literal ? [literal] : own.get(constant) || constants.get(renamed.get(constant) || constant) || []
      for (const name of found) names.set(name, file)
    }
  }
  return names
}

test('every piece of shared data is described in docs/CRDTS.md', () => {
  const doc = fs.readFileSync('docs/CRDTS.md', 'utf8')
  const missing = [...shared()].filter(([name]) => !doc.includes(`\`${name}\``)).map(([name, file]) => `${name} (${file})`)
  assert.deepEqual(missing, [])
})

// Two computers with the same thing, that then both change it, apart.
function apart (setup, one, other) {
  const start = new Y.Doc()
  setup(start)
  const docs = [one, other].map((change) => { const d = new Y.Doc(); Y.applyUpdate(d, Y.encodeStateAsUpdate(start)); change(d); return d })
  const [a, b] = docs.map((d) => Y.encodeStateAsUpdate(d))
  Y.applyUpdate(docs[0], b); Y.applyUpdate(docs[1], a)
  return docs
}

test('two people move the same thing at once: it’s in one place, and moves again as it should', () => {
  const order = (d) => d.getArray('order')
  const docs = apart((d) => order(d).insert(0, ['a', 'b', 'c', 'd', 'e']), (d) => placeAt(order(d), 'c', 0), (d) => placeAt(order(d), 'c', 4))
  assert.deepEqual(idsIn(order(docs[0])), idsIn(order(docs[1])))
  assert.deepEqual([...idsIn(order(docs[0]))].sort(), ['a', 'b', 'c', 'd', 'e'])
  for (const to of [3, 1, 4, 0]) {
    placeAt(order(docs[0]), 'c', to)
    assert.equal(idsIn(order(docs[0])).indexOf('c'), to)
    assert.equal(order(docs[0]).length, 5, 'only once in there')
  }
  takeOut(order(docs[1]), 'c')
  assert.deepEqual(order(docs[1]).toArray(), ['a', 'b', 'd', 'e'])
})

test('records kept as fields: different fields both count, and one that’s gone stays gone', () => {
  const map = (d) => d.getMap('m')
  const read = (d) => inOrder([...gather(map(d), 'kind')].map(([id, r]) => ({ id, ...r })))
  const setup = (d) => { put(map(d), 'x', { kind: 'k', order: 0, size: 1, color: 'red' }); put(map(d), 'y', { kind: 'k', order: 1 }) }
  const both = apart(setup, (d) => put(map(d), 'x', { size: 9 }), (d) => put(map(d), 'x', { color: 'blue' }))
  for (const d of both) assert.deepEqual(read(d)[0], { id: 'x', kind: 'k', order: 0, size: 9, color: 'blue' })
  const gone = apart(setup, (d) => drop(map(d), 'x'), (d) => put(map(d), 'x', { size: 9 }))
  for (const d of gone) assert.deepEqual(read(d).map((r) => r.id), ['y'])
  const moved = apart(setup, (d) => reorder(map(d), read(d), 'x'), (d) => put(map(d), 'z', { kind: 'k', order: 2 }))
  assert.deepEqual(read(moved[0]), read(moved[1]))
})

test('changes sent as one: the same document as one by one, whoever else is changing it', () => {
  const pick = (n) => Math.floor(Math.random() * n)
  const edit = (d) => {
    const [m, t, l] = [d.getMap('m'), d.getText('t'), d.getArray('l')]
    const does = [
      () => m.set(`k${pick(4)}`, pick(100)), () => m.set(`k${pick(4)}`, { x: pick(9) }), () => m.delete(`k${pick(4)}`),
      () => t.insert(pick(t.length + 1), 'abcdefg'.slice(0, 1 + pick(6))), () => t.length && t.delete(pick(t.length), 1),
      () => l.insert(pick(l.length + 1), [pick(9), 'x']), () => l.length && l.delete(pick(l.length), 1)
    ]
    does[pick(does.length)]()
  }
  const says = (d) => JSON.stringify([Object.entries(d.getMap('m').toJSON()).sort(), d.getText('t').toString(), d.getArray('l').toJSON()])
  let [sent, whole] = [0, 0]
  for (let round = 0; round < 200; round++) {
    // Two people from the same start; one sends each change, and batches.
    const start = new Y.Doc()
    for (let i = 0; i < 10; i++) edit(start)
    const from = Y.encodeStateAsUpdate(start)
    const [me, other, single, batched] = Array.from({ length: 4 }, () => { const d = new Y.Doc(); Y.applyUpdate(d, from); return d })
    const batch = new Batch()
    const theirs = []
    other.on('update', (u) => theirs.push(u))
    me.on('update', (u) => { whole += u.length; Y.applyUpdate(single, u); batch.add(u) })
    for (let i = 0; i < 30; i++) {
      edit(me)
      if (pick(3) === 0) { edit(other); for (const u of theirs.splice(0)) for (const d of [single, batched]) Y.applyUpdate(d, u) }
      if (pick(6) === 0 && batch.size) { const u = batch.take(); sent += u.length; Y.applyUpdate(batched, u) }
    }
    if (batch.size) Y.applyUpdate(batched, batch.take())
    assert.equal(says(batched), says(single))
    // ...and goes on being the same once everybody has everything.
    for (const d of [me, single, batched]) Y.applyUpdate(d, Y.encodeStateAsUpdate(other))
    for (const d of [single, batched, me]) assert.equal(says(d), says(me))
    assert.deepEqual(Y.encodeStateVector(batched), Y.encodeStateVector(single))
  }
  assert.ok(sent < whole)
  assert.equal(blanked(Y.encodeStateAsUpdate(new Y.Doc())).length, 2, 'nothing to send')
})
