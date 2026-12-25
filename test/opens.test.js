// "Open with commonplace": the files it offers to open, and finding them.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LocalFolders } from '@commonplace/drive/local-folders'

const desktop = new URL('../apps/desktop/', import.meta.url)

test('the Mac and Windows offer to open the same kinds of file', () => {
  const mac = JSON.parse(fs.readFileSync(new URL('package.json', desktop))).build.mac.fileAssociations
  const windows = [...fs.readFileSync(new URL('build/installer.nsh', desktop), 'utf8').matchAll(/insertmacro \$\{Do\} (\S+)/g)].map((m) => m[1])
  assert.deepEqual(windows, mac.flatMap((g) => g.ext))
  assert.ok(mac.every((g) => g.rank === 'Alternate')) // (never taking a file over)
})

test('a file opened from outside is found in a folder you added, or its own', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cp-opens-')))
  try {
    for (const d of ['data', 'work/plans', 'else']) fs.mkdirSync(path.join(dir, d), { recursive: true })
    for (const f of ['work/plans/a.md', 'else/b.md', 'else/c.md', 'data/x.json']) fs.writeFileSync(path.join(dir, f), 'hi')
    const folders = new LocalFolders({ dataDir: path.join(dir, 'data') })
    const work = folders.add(path.join(dir, 'work'))
    assert.deepEqual(folders.place(path.join(dir, 'work/plans/a.md')), { rootId: work.id, rel: 'plans/a.md' })
    const at = folders.place(path.join(dir, 'else/b.md'))
    assert.equal(folders.read(at.rootId, at.rel).bytes.toString(), 'hi')
    assert.deepEqual(folders.roots().map((r) => [r.name, Boolean(r.visiting)]), [['work', false], ['else', true]])
    // Only while it's open, unless it's kept.
    assert.equal(new LocalFolders({ dataDir: path.join(dir, 'data') }).roots().length, 1)
    folders.add(path.join(dir, 'else'))
    assert.deepEqual(folders.roots().map((r) => Boolean(r.visiting)), [false, false])
    assert.throws(() => folders.place(path.join(dir, 'data/x.json')), /belongs to commonplace/)
    assert.throws(() => folders.place(path.join(dir, 'else')), /isn’t a file/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
