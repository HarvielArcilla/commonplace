// The window's list of files, described again only where it may differ
// (Drive.listAgain), against the whole of it described afresh, after every
// kind of change (proofs/Dirty.lean says why that's enough).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Drive } from '@commonplace/drive'
import { markdownApp } from '@commonplace/docs'
import { sheetsApp } from '@commonplace/sheets'
import { projectsApp } from '@commonplace/projects'
import { taskApp } from '@commonplace/tasks/file'
import { addThread } from '@commonplace/core/threads'

const random = (seed) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }

test('described again only where it may differ, the list is the same as all of it afresh', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'list-'))
  const drive = new Drive({ dataDir, apps: [markdownApp, sheetsApp, projectsApp, taskApp], transport: false, lan: false })
  await drive.start()
  const rnd = random(11)
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const files = []
  const folders = []
  for (let i = 0; i < 12; i++) files.push(await drive.create(i % 3 ? 'markdown' : 'sheet', `File ${i}`))
  folders.push(await drive.createFolder('Mine'), await drive.createSharedFolder('Ours'))
  const project = await drive.create('project', 'Boats', { folderId: folders[1] })
  const task = await drive.create('task', 'Mend the net', { folderId: folders[1] })
  const words = (id) => { const y = drive.getDoc(id).ydoc; y.getMap('props').set('n', String(rnd())) }
  const kinds = {
    edit: () => { const id = pick(files); words(id); drive.engine.emit('update', id, new Uint8Array(), 'renderer') },
    comment: () => { const id = pick(files); addThread(drive.getDoc(id).ydoc, { userId: drive.identity.userId, text: 'Look' }) },
    open: () => drive.markOpened(pick(files)),
    star: () => drive.star(pick(files), rnd() < 0.5),
    rename: () => drive.rename(pick(files), `Named ${Math.floor(rnd() * 5)}`),
    renameProject: () => drive.rename(project, `Boats ${Math.floor(rnd() * 9)}`),
    renameTask: () => drive.rename(task, `Net ${Math.floor(rnd() * 9)}`),
    trash: () => drive.trash(pick(files)),
    untrash: () => drive.untrash(pick(files)),
    move: () => drive.moveFile(pick(files), pick([null, ...folders])).catch?.(() => {}),
    folder: () => drive.renameFolder(pick(folders), `Folder ${Math.floor(rnd() * 9)}`),
    tag: () => drive.setTag(pick(files), pick(['a', 'b']), rnd() < 0.6),
    profile: () => drive.setProfile({ name: `Me ${Math.floor(rnd() * 5)}` }),
    share: () => drive.invite(pick(files), 'viewer'),
    make: async () => { files.push(await drive.create('markdown', 'New', { folderId: pick([null, ...folders]) })) }
  }
  drive.listAgain()
  let quiet = 0
  for (let i = 0; i < 260; i++) {
    const kind = pick(Object.keys(kinds))
    try { await kinds[kind]() } catch (err) { if (!/trash|already|can’t|isn’t|Everyone in this file’s folder/i.test(err.message)) throw err }
    if (rnd() < 0.3) continue // (two or more at once)
    if (rnd() < 0.2) await new Promise((resolve) => setTimeout(resolve, 5))
    if (!drive._mayAll) quiet++
    assert.deepEqual(JSON.parse(JSON.stringify(drive.listAgain())), JSON.parse(JSON.stringify(drive.list())), `after ${kind} (${i})`)
  }
  assert.ok(quiet > 20, `only one file's worth most of the time (${quiet})`)
  await drive.stop()
  fs.rmSync(dataDir, { recursive: true, force: true })
})
