// The power goes in the middle of a save. Whatever was whole stays, and what
// comes after is kept as ever.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import { FileStore } from '../packages/core/src/store.js'
import { readSaved, writeSaved, writeWhole } from '../packages/core/src/whole.js'
import { storageKeyFile } from '@commonplace/drive'
import { loadKeyPair } from '../packages/server/src/relay.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-cut-'))
const ID = 'a'.repeat(32)

for (const [name, key] of [['plain', null], ['sealed', crypto.randomBytes(32)]]) {
  test(`an edit cut off halfway doesn’t take the ones after it along (${name})`, () => {
    const dir = tmp()
    const store = new FileStore(dir, { key })
    const open = () => { const d = new Y.Doc(); store.load(ID, d); d.on('update', (u, origin) => { if (origin !== 'disk') store.append(ID, u) }); return d }
    const text = (d) => d.getText('t')
    const log = path.join(dir, ID, 'updates.log')
    text(open()).insert(0, 'one ')
    for (const half of [[0, 0], [0, 0, 0, 90, 1, 2, 3]]) {
      fs.appendFileSync(log, Buffer.from(half))
      const d = open()
      text(d).insert(text(d).length, 'more ')
    }
    assert.equal(text(open()).toString(), 'one more more ')
    // The same for the logs of signed changes.
    store.append(ID, Buffer.from('first'), 'signed.log')
    fs.appendFileSync(path.join(dir, ID, 'signed.log'), Buffer.from([0, 0, 1, 0, 7]))
    assert.deepEqual([...store.records(ID, 'signed.log')].map(String), ['first'])
    store.append(ID, Buffer.from('second'), 'signed.log')
    assert.deepEqual([...store.records(ID, 'signed.log')].map(String), ['first', 'second'])
  })
}

test('a file from before, with edits after half of one, opens with all but that one', () => {
  for (const key of [null, crypto.randomBytes(32)]) {
    const dir = tmp()
    const store = new FileStore(dir, { key })
    const log = path.join(dir, ID, 'updates.log')
    fs.mkdirSync(path.dirname(log))
    // Three people's edits, the second cut off halfway.
    const texts = ['one', 'two', 'three'].map((word) => { const d = new Y.Doc(); d.getMap('m').set(word, 'a longer text '.repeat(4)); return Y.encodeStateAsUpdate(d) })
    store.append(ID, texts[0])
    const whole = fs.statSync(log).size
    store.append(ID, texts[1])
    fs.truncateSync(log, whole + Math.floor((fs.statSync(log).size - whole) / 2))
    store.append(ID, texts[2])
    const open = () => { const d = new Y.Doc(); store.load(ID, d); return Object.keys(d.getMap('m').toJSON()).sort() }
    assert.deepEqual(open(), key ? ['one', 'three'] : ['one'])
    store.append(ID, texts[1])
    assert.ok(open().includes('two'), 'what comes after is kept')
    assert.ok(fs.existsSync(`${log}.damaged`))
    assert.ok(!Object.keys(store.exportDoc(ID)).some((f) => f.endsWith('.damaged')))
  }
  // With the wrong key nothing is touched.
  const dir = tmp()
  new FileStore(dir, { key: crypto.randomBytes(32) }).writeJSON(ID, 'state', {})
  new FileStore(dir, { key: crypto.randomBytes(32) }).append(ID, Buffer.from('x'))
  const before = fs.readFileSync(path.join(dir, ID, 'updates.log'))
  assert.throws(() => new FileStore(dir, { key: crypto.randomBytes(32) }).load(ID, new Y.Doc()))
  assert.deepEqual(fs.readFileSync(path.join(dir, ID, 'updates.log')), before)
})

test('a key that can’t be read is never replaced by a new one', () => {
  const dir = tmp()
  const key = storageKeyFile(dir)
  assert.deepEqual(storageKeyFile(dir), key)
  const file = path.join(dir, 'storage.key')
  fs.writeFileSync(file, 'half a k')
  assert.throws(() => storageKeyFile(dir), /storage key/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'half a k', 'left as it was')
  // An always-on computer's address, too: people find it by that.
  const box = tmp()
  const at = loadKeyPair(box).publicKey.toString('hex')
  assert.equal(loadKeyPair(box).publicKey.toString('hex'), at)
  fs.writeFileSync(path.join(box, 'key.json'), '{"publicKey":')
  assert.throws(() => loadKeyPair(box), /key\.json/)
  assert.equal(fs.readFileSync(path.join(box, 'key.json'), 'utf8'), '{"publicKey":')
})

test('settings are written whole, and damaged ones are put aside, not written over', () => {
  const file = path.join(tmp(), 'settings.json')
  assert.deepEqual(readSaved(file, {}), {})
  writeSaved(file, { a: 1 })
  assert.deepEqual(readSaved(file), { a: 1 })
  fs.writeFileSync(file, '{"a": 1, "b')
  assert.deepEqual(readSaved(file, { fresh: true }), { fresh: true })
  assert.equal(fs.readFileSync(`${file}.damaged`, 'utf8'), '{"a": 1, "b')
  assert.equal(fs.existsSync(file), false)
  // What it was allowed to be stays; and one that can't be finished leaves
  // the old one, and nothing beside it.
  if (process.platform !== 'win32') {
    writeWhole(file, 'run me', { mode: 0o775 })
    assert.equal(fs.statSync(file).mode & 0o777, 0o775)
  } else writeWhole(file, 'run me')
  assert.throws(() => writeWhole(file, { toString () { throw new Error('full') } }))
  assert.equal(fs.readFileSync(file, 'utf8'), 'run me')
  assert.equal(fs.existsSync(`${file}.new`), false)
  fs.unlinkSync(file)
  fs.mkdirSync(file) // (something that can't be read at all)
  assert.throws(() => readSaved(file, {}))
})
