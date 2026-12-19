// Sealed at rest (docs/MODEL.md): what's on this computer's disk is
// encrypted with its storage key; plain files from before are read and then
// encrypted; moving a document re-encrypts it under the other computer's key.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import * as Y from 'yjs'
import { FileStore, BlobStore, sha256 } from '@commonplace/core'
import { Drive } from '@commonplace/drive'
import { docsApp } from '@commonplace/docs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-sealed-'))
const everyFile = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile())
const contains = (dir, text) => everyFile(dir).some((f) => fs.readFileSync(f).includes(Buffer.from(text)))

test('the store and chunks are encrypted on disk, and read back', () => {
  const dir = tmp()
  const key = crypto.randomBytes(32)
  const store = new FileStore(dir, { key })
  const doc = new Y.Doc()
  doc.getText('t').insert(0, 'Secret plans for the garden')
  store.load('d1', new Y.Doc())
  store.append('d1', Y.encodeStateAsUpdate(doc))
  store.writeJSON('d1', 'keys', { note: 'Secret key notes' })
  assert.ok(!contains(dir, 'Secret'), 'nothing readable on disk')
  const back = new Y.Doc()
  new FileStore(dir, { key }).load('d1', back)
  assert.equal(back.getText('t').toString(), 'Secret plans for the garden')
  assert.equal(new FileStore(dir, { key }).readJSON('d1', 'keys').note, 'Secret key notes')
  assert.throws(() => new FileStore(dir, { key: crypto.randomBytes(32) }).load('d1', new Y.Doc()), /storage key/)

  const blobsDir = tmp()
  const blobs = new BlobStore(blobsDir, { key })
  const chunk = Buffer.from('Secret chunk of a video')
  blobs.write(sha256(chunk), chunk)
  assert.ok(!contains(blobsDir, 'Secret'))
  assert.deepEqual(blobs.read(sha256(chunk)), chunk)
})

test('plain files from before are read, then encrypted; a move re-encrypts', () => {
  const dir = tmp()
  const plain = new FileStore(dir)
  const doc = new Y.Doc()
  doc.getText('t').insert(0, 'Secret from before')
  plain.load('d1', new Y.Doc())
  plain.append('d1', Y.encodeStateAsUpdate(doc))
  plain.writeJSON('d1', 'members', { who: 'Secret members' })
  assert.ok(contains(dir, 'Secret'))
  const key = crypto.randomBytes(32)
  const store = new FileStore(dir, { key })
  assert.ok(store.sealExisting() >= 2)
  assert.ok(!contains(dir, 'Secret'))
  const back = new Y.Doc()
  store.load('d1', back)
  assert.equal(back.getText('t').toString(), 'Secret from before')

  // Moving: plain over the (encrypted) connection, encrypted under the new key.
  const other = tmp()
  const theirs = new FileStore(other, { key: crypto.randomBytes(32) })
  theirs.importDoc('d1', store.exportDoc('d1'))
  assert.ok(!contains(other, 'Secret'))
  const moved = new Y.Doc()
  theirs.load('d1', moved)
  assert.equal(moved.getText('t').toString(), 'Secret from before')
  assert.equal(theirs.readJSON('d1', 'members').who, 'Secret members')
})

test('a Drive keeps its files encrypted, with its key in a file when there is no keychain', async (t) => {
  const dataDir = tmp()
  const drive = new Drive({ dataDir, apps: [docsApp], swarm: false, transport: false, lan: false })
  const id = await drive.create('docs', 'Secret title of a plan')
  await drive.stop()
  t.after(() => {})
  assert.ok(!contains(path.join(dataDir, 'files'), 'Secret title'))
  assert.equal(fs.statSync(path.join(dataDir, 'storage.key')).mode & 0o777, 0o600)
  const again = new Drive({ dataDir, apps: [docsApp], swarm: false, transport: false, lan: false })
  t.after(() => again.stop())
  assert.equal(again.describe(id).title, 'Secret title of a plan')
})
