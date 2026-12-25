import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LocalFolders, HISTORY_KEEP } from '@commonplace/drive/local-folders'

function setup () {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-local-'))
  const data = path.join(base, 'data'); fs.mkdirSync(data)
  const desk = path.join(base, 'Desktop'); fs.mkdirSync(desk)
  const outside = path.join(base, 'secret'); fs.mkdirSync(outside)
  fs.writeFileSync(path.join(outside, 'key.txt'), 'nope')
  fs.writeFileSync(path.join(desk, 'notes.md'), '# Notes\n')
  fs.mkdirSync(path.join(desk, 'Plots'))
  fs.writeFileSync(path.join(desk, '.DS_Store'), '')
  const trashed = []
  const lf = new LocalFolders({ dataDir: data, trash: async (p) => { trashed.push(p); fs.rmSync(p, { recursive: true }) } })
  return { base, data, desk, outside, lf, trashed }
}

test('a folder you add is listed as it is, folders first, clutter left out', () => {
  const { lf, desk } = setup()
  const root = lf.add(desk)
  assert.equal(root.name, 'Desktop')
  assert.equal(lf.add(desk).id, root.id) // (once)
  const { entries } = lf.list(root.id)
  assert.deepEqual(entries.map((e) => e.name), ['Plots', 'notes.md'])
  assert.equal(entries[1].kind, 'text')
})

test('nothing outside the folder can be reached, by .. or by a link', () => {
  const { lf, desk, outside } = setup()
  const root = lf.add(desk)
  assert.throws(() => lf.read(root.id, '../secret/key.txt'), /This isn’t in the folder\./)
  fs.symlinkSync(outside, path.join(desk, 'sneaky'))
  assert.throws(() => lf.read(root.id, 'sneaky/key.txt'), /This isn’t in the folder\./)
  assert.throws(() => lf.read('nope', 'notes.md'), /You haven’t added this folder\./)
})

test('not commonplace’s own folder, and not a whole disk', () => {
  const { lf, data } = setup()
  assert.throws(() => lf.add(data), /commonplace’s own/)
  assert.throws(() => lf.add(path.parse(data).root), /Choose a folder, not an entire disk\./)
})

test('saving keeps the version before, and an earlier one comes back', () => {
  const { lf, desk } = setup()
  const root = lf.add(desk)
  const { mtime } = lf.read(root.id, 'notes.md')
  lf.write(root.id, 'notes.md', '# Notes\nOne\n', { expectMtime: mtime })
  lf.write(root.id, 'notes.md', '# Notes\nTwo\n')
  const h = lf.history(root.id, 'notes.md')
  assert.equal(h.length, 2)
  assert.equal(lf.historyBytes(root.id, 'notes.md', h[1].id).toString(), '# Notes\n')
  lf.restore(root.id, 'notes.md', h[1].id)
  assert.equal(fs.readFileSync(path.join(desk, 'notes.md'), 'utf8'), '# Notes\n')
  for (let i = 0; i < HISTORY_KEEP + 5; i++) lf.write(root.id, 'notes.md', `v${i}`)
  assert.equal(lf.history(root.id, 'notes.md').length, HISTORY_KEEP)
})

test('a save over a file that changed meanwhile is refused', () => {
  const { lf, desk } = setup()
  const root = lf.add(desk)
  assert.throws(() => lf.write(root.id, 'notes.md', 'x', { expectMtime: 1 }), (e) => e.code === 'CHANGED')
})

test('new folder and file, rename, and the Trash', async () => {
  const { lf, desk, trashed } = setup()
  const root = lf.add(desk)
  assert.equal(lf.newFolder(root.id, '', 'Plots'), 'Plots (2)')
  const f = lf.newFile(root.id, 'Plots', 'beds.csv', 'a,b\n')
  assert.equal(f, 'Plots/beds.csv')
  assert.equal(lf.rename(root.id, f, 'beds 2027.csv'), 'Plots/beds 2027.csv')
  assert.throws(() => lf.rename(root.id, 'Plots/beds 2027.csv', '../x'), /without slashes/)
  await lf.trash(root.id, 'Plots (2)')
  assert.equal(trashed.length, 1)
  await assert.rejects(lf.trash(root.id, ''), /sidebar/)
})

test('saves as someone types keep what the file was before they began', () => {
  const root = lfRoot()
  const { lf, id } = root
  const said = () => lf.history(id, 'a.txt').map((v) => lf.historyBytes(id, 'a.txt', v.id).toString())
  for (let i = 0; i < 50; i++) lf.write(id, 'a.txt', `draft ${i}`, { autosave: true })
  assert.deepEqual(said(), ['before'])
  lf.keepVersion(id, 'a.txt', Buffer.from('draft 49')) // (changed by something else)
  assert.deepEqual(said(), ['draft 49', 'before'])
})

function lfRoot () {
  const [dir, data] = ['cp-a-', 'cp-b-'].map((n) => fs.mkdtempSync(path.join(os.tmpdir(), n)))
  fs.writeFileSync(path.join(dir, 'a.txt'), 'before')
  const lf = new LocalFolders({ dataDir: data })
  return { lf, id: lf.add(dir).id }
}
