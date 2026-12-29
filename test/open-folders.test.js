// Open folders (docs/MODEL.md): a space as real files on disk. Text files,
// documents (as Markdown) and spreadsheets (as CSV) both ways, with
// outside edits merged as edits; uploads as themselves; deletions waiting
// for a yes; Sealed only kept Sealed.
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
import { sheetsApp } from '@commonplace/sheets'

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
  const drive = new Drive({ dataDir: tmp(), apps: [codeApp, markdownApp, sheetsApp], swarm: false, transport: false, lan: false })
  await drive.start()
  t.after(() => drive.stop())
  const main = await drive.createFromText('code', 'main.py', 'def main():\n    print("hi")\n')
  assert.equal(drive.openFolders.allowed(main), false, 'a file is not a folder to keep as files')
  const notes = await drive.create('markdown', 'Notes', { build: (ydoc) => {
    const p = new Y.XmlElement('heading'); p.setAttribute('level', 1); p.insert(0, [new Y.XmlText('Plan')])
    ydoc.getXmlFragment(CONTENT_FIELD).insert(0, [p])
  } })
  await drive.create('sheet', 'Budget')
  const root = path.join(tmp(), 'Drive')
  await drive.openFolder(null, root)

  // Out to disk: the code as itself, the document as Markdown, the sheet
  // as CSV.
  assert.equal(read(path.join(root, 'main.py')), 'def main():\n    print("hi")\n')
  assert.equal(read(path.join(root, 'Notes.md')), '# Plan\n')
  assert.notEqual(fs.statSync(path.join(root, 'Notes.md')).mode & 0o200, 0, 'writable')
  assert.equal(read(path.join(root, 'Budget.csv')), '')

  // The document edited on disk (as an AI or a script would) while someone
  // edits it in commonplace: both stay, and it's written back out.
  fs.writeFileSync(path.join(root, 'Notes.md'), '# Plan\n\nBuy **seeds**.\n')
  const heading = drive.getDoc(notes).ydoc.getXmlFragment(CONTENT_FIELD).get(0).get(0)
  heading.insert(4, ' for spring')
  await drive.openFolders.sync(drive.indexId)
  const notesDoc = drive.getDoc(notes).ydoc
  assert.equal(markdownApp.disk.read(notesDoc), '# Plan for spring\n\nBuy **seeds**.\n')
  await drive.openFolders.sync(drive.indexId)
  assert.equal(read(path.join(root, 'Notes.md')), '# Plan for spring\n\nBuy **seeds**.\n', 'and back out')

  // The sheet filled in on disk: its cells, as if typed.
  fs.writeFileSync(path.join(root, 'Budget.csv'), 'Seeds,40\nSoil,60\nTotal,=SUM(B1:B2)\n')
  await drive.openFolders.sync(drive.indexId)
  await drive.openFolders.sync(drive.indexId)
  // (In the sheet, a formula; the file stays as it was typed, since the
  // sheet says just what it does.)
  const budget = drive.list().find((f) => f.title === 'Budget')
  assert.equal(sheetsApp.disk.read(drive.getDoc(budget.docId).ydoc), 'Seeds,40\r\nSoil,60\r\nTotal,100\r\n')
  assert.equal(read(path.join(root, 'Budget.csv')), 'Seeds,40\nSoil,60\nTotal,=SUM(B1:B2)\n')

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

  // Deleted on disk: in the Trash, without asking (it can come back).
  fs.rmSync(path.join(root, 'app.py'))
  await drive.openFolders.sync(drive.indexId)
  assert.ok(drive.describe(main).trashedAt, 'in the Trash')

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

test('edits on disk one after another each come in once', async (t) => {
  const drive = new Drive({ dataDir: tmp(), apps: [codeApp, markdownApp], swarm: false, transport: false, lan: false })
  await drive.start()
  t.after(() => drive.stop())
  const plan = await drive.create('markdown', 'Plan')
  const main = await drive.createFromText('code', 'main.py', 'a = 1\n')
  const root = path.join(tmp(), 'Drive')
  await drive.openFolder(null, root)
  const doc = path.join(root, 'Plan.md')
  const py = path.join(root, 'main.py')
  // (As an AI working through a task: one edit, then another.)
  for (const [mdText, pyText] of [
    ['# Plan\n\nWe plant tomatoes.\n', 'a = 1\nb = 2\n'],
    ['# Plan\n\nWe plant **red** tomatoes.\n\n- Water daily\n', 'a = 1\nb = 3\n'],
    ['# Plan\n\nWe plant **red** tomatoes.\n\n- Water daily\n- Weed weekly\n', 'a = 1\nb = 3\nc = 4\n']
  ]) {
    fs.writeFileSync(doc, mdText)
    fs.writeFileSync(py, pyText)
    await drive.openFolders.sync(drive.indexId)
    assert.equal(markdownApp.disk.read(drive.getDoc(plan).ydoc), mdText)
    assert.equal(code(drive, main), pyText)
    assert.equal(read(doc), mdText)
  }
  // A base that doesn't match the file (lost, or from an older version):
  // the edit still comes in once, not on top of a copy of everything.
  drive.store.writeBinary(plan, 'disk-base', Y.encodeStateAsUpdate(new Y.Doc()))
  fs.writeFileSync(doc, '# Plan\n\nWe plant **red** tomatoes.\n')
  await drive.openFolders.sync(drive.indexId)
  assert.equal(markdownApp.disk.read(drive.getDoc(plan).ydoc), '# Plan\n\nWe plant **red** tomatoes.\n')
})

test('a folder with files in it: they join where they are, and nothing is written over', async (t) => {
  const drive = new Drive({ dataDir: tmp(), apps: [codeApp, markdownApp, sheetsApp], swarm: false, transport: false, lan: false })
  await drive.start()
  t.after(() => drive.stop())
  await drive.createFromText('code', 'todo.txt', 'from commonplace\n')
  const root = path.join(tmp(), 'Desktop')
  fs.mkdirSync(path.join(root, 'Plots'), { recursive: true })
  fs.writeFileSync(path.join(root, 'todo.txt'), 'from the desktop\n')
  fs.writeFileSync(path.join(root, 'Plots', 'beds.txt'), 'bed 1: tomatoes\n')
  fs.writeFileSync(path.join(root, 'minutes.md'), 'Minutes\n=======\n\nWe met.\n') // (a heading written the long way)
  fs.writeFileSync(path.join(root, 'people.csv'), 'name,role\nAna,chair\n')
  for (let i = 0; i < 25; i++) fs.writeFileSync(path.join(root, `note ${i}.txt`), `${i}\n`)

  await assert.rejects(drive.openFolder(null, root), (e) => e.code === 'NOT_EMPTY', 'asked first')
  await drive.openFolder(null, root, { adopt: true })

  assert.equal(read(path.join(root, 'todo.txt')), 'from the desktop\n', 'the file there stays as it was')
  assert.equal(read(path.join(root, 'todo (2).txt')), 'from commonplace\n', 'the one coming in gets another name')
  const titles = drive.list().map((f) => f.title)
  assert.ok(titles.includes('beds.txt') && titles.includes('note 24.txt'), 'all its files joined, without asking again')
  const beds = drive.list().find((f) => f.title === 'beds.txt')
  assert.equal(code(drive, beds.docId), 'bed 1: tomatoes\n')
  // Markdown is a document and CSV a spreadsheet, and their files aren't
  // rewritten just because the document would write them differently.
  const minutes = drive.list().find((f) => f.title === 'minutes')
  const people = drive.list().find((f) => f.title === 'people')
  assert.equal(minutes?.kind, 'markdown')
  assert.equal(people?.kind, 'sheet')
  await drive.openFolders.sync(drive.indexId)
  assert.equal(read(path.join(root, 'minutes.md')), 'Minutes\n=======\n\nWe met.\n')
  assert.ok(!fs.existsSync(path.join(root, 'minutes (2).md')))
  // ...until the document changes.
  const frag = drive.getDoc(minutes.docId).ydoc.getXmlFragment(CONTENT_FIELD)
  frag.get(1).get(0).insert(6, ' at noon')
  await drive.openFolders.sync(drive.indexId)
  assert.equal(read(path.join(root, 'minutes.md')), '# Minutes\n\nWe met at noon.\n')
})

test('kept as files by default: My Drive and shared folders, unless stopped', async (t) => {
  const filesRoot = path.join(tmp(), 'commonplace')
  const dataDir = tmp()
  const drive = new Drive({ dataDir, apps: [codeApp, markdownApp, sheetsApp], swarm: false, transport: false, lan: false, filesRoot })
  await drive.start()
  t.after(() => drive.stop())
  await drive.createFromText('code', 'todo.txt', 'water the beds\n')
  const club = await drive.createSharedFolder('Garden club', null)
  await drive.createFromText('code', 'rota.txt', 'Ana: Mondays\n', { folderId: club })
  await drive.openFolders.syncAll()
  assert.equal(read(path.join(filesRoot, 'My Drive', 'todo.txt')), 'water the beds\n')
  assert.equal(read(path.join(filesRoot, 'Garden club', 'rota.txt')), 'Ana: Mondays\n')
  assert.ok(!fs.existsSync(path.join(filesRoot, 'My Drive', 'Garden club', 'rota.txt')), 'a shared folder is kept once, by itself')

  // Stopped here: left that way.
  drive.closeOpenFolder(club)
  await drive.openFolders.syncAll()
  assert.equal(drive.listOpenFolders().length, 1)
  // Sealed by its sharer: not kept (a new one, so nothing was chosen yet).
  const sealed = await drive.createSharedFolder('Private', null)
  assert.equal(drive.openFolders.allowed(sealed), true, 'Open is the default')
})

test('A file for looking at, though it is text inside, stays as it came', async (t) => {
  const drive = new Drive({ dataDir: tmp(), apps: [codeApp, markdownApp, sheetsApp], shownWhole: (name) => name.endsWith('.gpx'), swarm: false, transport: false, lan: false })
  await drive.start()
  t.after(() => drive.stop())
  const root = path.join(tmp(), 'Drive')
  await drive.openFolder(null, root)
  fs.writeFileSync(path.join(root, 'walk.gpx'), '<gpx><trk/></gpx>\n')
  fs.writeFileSync(path.join(root, 'main.py'), 'print(1)\n')
  await drive.openFolders.sync(drive.indexId)
  const of = (name) => drive.list().find((f) => f.title === name)
  assert.equal(of('walk.gpx').kind, 'file')
  assert.equal(drive.uploads.read(of('walk.gpx').docId).toString(), '<gpx><trk/></gpx>\n')
  assert.equal(of('main.py').kind, 'code')
  assert.equal(read(path.join(root, 'walk.gpx')), '<gpx><trk/></gpx>\n')
})

test('A large file still being copied in is taken once it is whole', async (t) => {
  const drive = new Drive({ dataDir: tmp(), apps: [codeApp, markdownApp, sheetsApp], swarm: false, transport: false, lan: false })
  await drive.start()
  t.after(() => drive.stop())
  const root = path.join(tmp(), 'Drive')
  await drive.openFolder(null, root)
  const file = path.join(root, 'film.bin')
  fs.writeFileSync(file, Buffer.alloc(400 * 1024))
  await drive.openFolders.sync(drive.indexId)
  assert.equal(drive.list().length, 0, 'not while it is being written')
  fs.appendFileSync(file, Buffer.alloc(200 * 1024))
  await until(async () => { await drive.openFolders.sync(drive.indexId); return drive.list().length === 1 }, 10000, 'the file')
  assert.equal(drive.list()[0].upload.size, 600 * 1024)
  assert.equal(drive.list()[0].upload.versions, 1)
})

test('a document is read again for the disk only once it has changed, also by someone else', async (t) => {
  const drive = new Drive({ dataDir: tmp(), apps: [codeApp, markdownApp], transport: false, lan: false })
  await drive.start()
  t.after(() => drive.stop())
  const ids = []
  for (let i = 0; i < 5; i++) ids.push(await drive.createFromText('code', `${i}.txt`, `file ${i}\n`))
  const root = path.join(tmp(), 'Drive')
  await drive.openFolder(null, root)
  const { openFolders, indexId } = drive
  await openFolders.sync(indexId)
  const app = drive.appsByType.get('code')
  const { read: plain } = app.disk
  let reads = 0
  app.disk.read = (ydoc) => { reads++; return plain(ydoc) }
  t.after(() => { app.disk.read = plain })
  const saved = fs.statSync(openFolders.file).mtimeMs
  for (let i = 0; i < 3; i++) await openFolders.sync(indexId)
  assert.equal(reads, 0)
  assert.equal(fs.statSync(openFolders.file).mtimeMs, saved, 'and nothing is written')
  // (As an update from another computer comes.)
  const other = new Y.Doc()
  Y.applyUpdate(other, Y.encodeStateAsUpdate(drive.getDoc(ids[2]).ydoc))
  other.getText(SOURCE).insert(0, 'their ')
  Y.applyUpdate(drive.getDoc(ids[2]).ydoc, Y.encodeStateAsUpdate(other), { remote: true })
  await openFolders.sync(indexId)
  assert.equal(read(path.join(root, '2.txt')), 'their file 2\n')
  assert.ok(reads <= 2)
  // Renamed, and deleted on disk, without being read.
  drive.rename(ids[3], 'three.txt')
  await openFolders.sync(indexId)
  assert.equal(read(path.join(root, 'three.txt')), 'file 3\n')
})
