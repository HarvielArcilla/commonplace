// commonCode (packages/code) and showing uploads without loading them whole
// (Uploads.range): text detection, files made from text, restoring old
// versions of text, and reading a file in ranges across its chunks.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import * as Y from 'yjs'
import { Drive } from '@commonplace/drive'
import { codeApp, looksLikeText, decodeText, extensionOf, SOURCE } from '@commonplace/code'
import { restoreContent, CHUNK_SIZE } from '@commonplace/core'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-code-'))

test('text or not', () => {
  assert.ok(looksLikeText(Buffer.from('def main():\n\tprint("héllo")\n')))
  assert.ok(looksLikeText(Buffer.from('')))
  assert.ok(looksLikeText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('hi', 'utf16le')])), 'UTF-16 with a byte-order mark')
  assert.ok(!looksLikeText(Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x00, 0x00])), 'a compiled program')
  assert.ok(!looksLikeText(crypto.randomBytes(4096)), 'random bytes')
  assert.ok(!looksLikeText(Buffer.from([0xc3, 0x28, 0x41, 0x42])), 'invalid UTF-8')
  // A slice that cuts a character in half is still text.
  const long = Buffer.from('é'.repeat(40000))
  assert.ok(looksLikeText(long.subarray(0, 65535)))
  assert.equal(decodeText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('x = 1')])), 'x = 1')
  assert.equal(extensionOf('main.PY'), 'py')
  assert.equal(extensionOf('Dockerfile'), 'dockerfile')
})

test('a code file made from text, and an old version of it put back', async (t) => {
  const drive = new Drive({ dataDir: tmp(), apps: [codeApp], swarm: false, transport: false, lan: false })
  t.after(() => drive.stop())
  const docId = await drive.createFromText('code', 'main.rs', 'fn main() {\n    println!("hi");\n}\n')
  const ydoc = drive.getDoc(docId).ydoc
  assert.equal(drive.describe(docId).title, 'main.rs')
  assert.equal(drive.describe(docId).kind, 'code')
  assert.match(drive.describe(docId).preview, /fn main/)
  const past = new Y.Doc()
  Y.applyUpdate(past, Y.encodeStateAsUpdate(ydoc))
  const text = ydoc.getText(SOURCE)
  ydoc.transact(() => { text.delete(0, 2); text.insert(0, 'pub fn') }, 'local')
  restoreContent(ydoc, past, codeApp.history.roots)
  assert.equal(text.toString(), 'fn main() {\n    println!("hi");\n}\n')
  await assert.rejects(drive.createFromText('folder', 'x', 'y'), /can’t be made from text/)
})

test('an upload read in ranges, across its chunks', async (t) => {
  const dir = tmp()
  const drive = new Drive({ dataDir: dir, apps: [codeApp], swarm: false, transport: false, lan: false })
  t.after(() => drive.stop())
  const bytes = crypto.randomBytes(CHUNK_SIZE * 3 + 1234)
  const file = path.join(dir, 'clip.bin')
  fs.writeFileSync(file, bytes)
  const docId = await drive.upload(file)
  const read = (start, end) => { const r = drive.uploads.range(docId, start, end); return Buffer.concat([...r.chunks()]) }
  assert.deepEqual(read(0, Infinity), bytes)
  assert.deepEqual(read(10, 20), bytes.subarray(10, 21))
  assert.deepEqual(read(CHUNK_SIZE - 5, CHUNK_SIZE + 5), bytes.subarray(CHUNK_SIZE - 5, CHUNK_SIZE + 6), 'across a chunk boundary')
  assert.deepEqual(read(CHUNK_SIZE * 3, Infinity), bytes.subarray(CHUNK_SIZE * 3), 'the last, short chunk')
  const r = drive.uploads.range(docId, bytes.length - 10, bytes.length + 100)
  assert.equal(r.length, 10)
  assert.equal(r.end, bytes.length - 1)
  assert.equal(drive.uploads.range('0'.repeat(32), 0, 1), null)
})
