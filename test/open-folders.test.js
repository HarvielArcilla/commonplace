// Open folders (docs/MODEL.md): a space as real files on disk. Text files
// both ways, with outside edits merged as edits; documents as read-only
// Markdown; uploads as themselves; deletions waiting for a yes; Sealed
// only kept Sealed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { docsApp, markdownApp, CONTENT_FIELD } from '@commonplace/docs'
import { codeApp, SOURCE } from '@commonplace/code'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-open-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, ms = 30000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(100) }
  throw new Error(`timed out waiting for ${what}`)
}
const code = (d, id) => d.getDoc(id).ydoc.getText(SOURCE).toString()
const read = (f) => { try { return fs.readFileSync(f, 'utf8') } catch { return null } }

test('My Drive as an Open folder: both ways, merged, asked before deleting', async (t) => {
  const drive = new Drive({ dataDir: tmp(), apps: [codeApp, markdownApp], swarm: false, transport: false, lan: false })
  await drive.start()
  t.after(() => drive.stop())
  const main = await drive.createFromText('code', 'main.py', 'def main():\n    print("hi")\n')
  assert.equal(drive.openFolders.allowed(main), false, 'a file is not a folder to keep as files')
  const notes = await drive.create('markdown', 'Notes', { build: (ydoc) => {
    const p = new Y.XmlElement('heading'); p.setAttribute('level', 1); p.insert(0, [new Y.XmlText('Plan')])
    ydoc.getXmlFragment(CONTENT_FIELD).insert(0, [p])
  } })
  const root = path.join(tmp(), 'Drive')
  await drive.openFolder(null, root)

  // Out to disk: the code as itself, the document as read-only Markdown.
  assert.equal(read(path.join(root, 'main.py')), 'def main():\n    print("hi")\n')
  assert.equal(read(path.join(root, 'Notes.md')), '# Plan\n')
  assert.equal(fs.statSync(path.join(root, 'Notes.md')).mode & 0o222, 0, 'read-only')

  // Changed anyway: kept as a file of its own; the copy is written again.
  fs.chmodSync(path.join(root, 'Notes.md'), 0o644)
  fs.writeFileSync(path.join(root, 'Notes.md'), '# Plan\n\nMine.\n')
  await drive.openFolders.sync(drive.indexId)
  assert.equal(read(path.join(root, 'Notes.md')), '# Plan\n')
  assert.equal(read(path.join(root, 'Notes (edited).md')), '# Plan\n\nMine.\n')
  assert.ok([...drive.files.values()].some((e) => e.title === 'Notes (edited).md'), 'and in the Drive')

  // An edit on disk while someone edits elsewhere in the file: both stay.
  fs.writeFileSync(path.join(root, 'main.py'), 'def main():\n    print("hello")\n')
  const t1 = drive.getDoc(main).ydoc.getText(SOURCE)
  t1.insert(0, '# app\n')
  await drive.openFolders.sync(drive.indexId)
  assert.equal(code(drive, main), '# app\ndef main():\n    print("hello")\n')
  await drive.openFolders.sync(drive.indexId)
  assert.equal(read(path.join(root, 'main.py')), '# app\ndef main():\n    print("hello")\n', 'and back out')

  // A new file on disk joins: text as a code file.
  fs.mkdirSync(path.join(root, 'src'))
  fs.writeFileSync(path.join(root, 'src', 'util.js'), 'export const x = 1\n')
  await drive.openFolders.sync(drive.indexId)
  const util = [...drive.files.values()].find((e) => e.title === 'util.js')
  assert.ok(util, 'util.js is in the Drive')
  assert.equal(code(drive, util.docId), 'export const x = 1\n')
  assert.equal(drive.describe(util.docId).folderId && drive.listFolders().find((f) => f.id === drive.describe(util.docId).folderId)?.name, 'src', 'in a folder named src')
  await drive.openFolders.sync(drive.indexId)
  assert.equal(read(path.join(root, 'src', 'util.js')), 'export const x = 1\n', 'and stays there')

  // Renamed in commonplace: renamed on disk.
  drive.getDoc(main).ydoc.getMap('meta').set('title', 'app.py')
  await sleep(50)
  await drive.openFolders.sync(drive.indexId)
  assert.ok(!fs.existsSync(path.join(root, 'main.py')))
  assert.match(read(path.join(root, 'app.py')), /hello/)

  // A deletion waits for a yes.
  fs.rmSync(path.join(root, 'app.py'))
  await drive.openFolders.sync(drive.indexId)
  assert.equal(drive.listOpenFolders()[0].pending.deletions, 1)
  assert.ok(!drive.describe(main).trashedAt)
  await drive.resolveOpenFolder(null, 'keep')
  assert.match(read(path.join(root, 'app.py')), /hello/, 'kept: back on disk')
  fs.rmSync(path.join(root, 'app.py'))
  await drive.openFolders.sync(drive.indexId)
  await drive.resolveOpenFolder(null, 'share')
  assert.ok(drive.describe(main).trashedAt, 'shared: in the Trash')

  // The same name twice: the second gets a number.
  await drive.createFromText('code', 'util.js', 'other\n', { folderId: drive.describe(util.docId).folderId })
  await drive.openFolders.sync(drive.indexId)
  assert.equal(read(path.join(root, 'src', 'util (2).js')), 'other\n')
  void notes
})

test('a shared folder is Open only where its sharer allows', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const make = async (name) => { const d = new Drive({ dataDir: tmp(), apps: [codeApp, docsApp], swarm: swarm(), lan: false }); d.setProfile({ name }); await d.start(); return d }
  const maya = await make('Maya')
  const sam = await make('Sam')
  t.after(async () => { await maya.stop(); await sam.stop(); await testnet.destroy() })
  const folder = await maya.createSharedFolder('Site')
  const page = await maya.createFromText('code', 'index.html', '<h1>Hi</h1>\n', { folderId: folder })
  await sam.join(maya.invite(folder, 'editor'))
  await until(() => sam.getDoc(page) && code(sam, page) === '<h1>Hi</h1>\n', 30000, 'Sam to get the page')

  const samRoot = path.join(tmp(), 'Site')
  await assert.rejects(sam.openFolder(folder, samRoot), /Sealed/)
  maya.setFolderOpen(folder, true)
  await until(() => sam.getDoc(folder).members.open === 'allowed', 30000, 'Sam to hear it may be Open')
  await sam.openFolder(folder, samRoot)
  assert.equal(read(path.join(samRoot, 'index.html')), '<h1>Hi</h1>\n')

  // Sam edits on disk; Maya gets it.
  fs.writeFileSync(path.join(samRoot, 'index.html'), '<h1>Hi, all</h1>\n')
  await sam.openFolders.sync(folder)
  await until(() => code(maya, page) === '<h1>Hi, all</h1>\n', 30000, 'Maya to get Sam’s outside edit')

  // Back to Sealed only: Sam's computer stops keeping it Open.
  maya.setFolderOpen(folder, false)
  await until(() => sam.getDoc(folder).members.open === 'sealed', 30000, 'Sam to hear it’s Sealed only')
  await sam.openFolders.syncAll()
  assert.equal(sam.listOpenFolders().length, 0)
})
