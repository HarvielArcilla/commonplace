// A shared folder with a great many files: that it all arrives, and that
// afterwards only what changed is sent, asked about or read. It counts
// work, not seconds, so it says the same on a slow computer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { docsApp } from '@commonplace/docs'
import { FileStore as Store } from '../packages/core/src/store.js'

const FILES = 600
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-many-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, what, ms = 60000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (fn()) return; await sleep(50) }
  throw new Error(`timed out waiting for ${what}`)
}

test('hundreds of files arrive, and then one change costs one change', async (t) => {
  // (Three nodes, as in other tests, are too few to tell a computer how it's
  // reached after it was busy; the real network has thousands.)
  const testnet = await createTestnet(8)
  const running = new Set()
  const open = async (name, dataDir) => {
    const d = new Drive({ dataDir, apps: [docsApp], lan: false, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 } })
    d.setProfile({ name })
    await d.start()
    running.add(d)
    return d
  }
  const close = async (d) => { running.delete(d); await d.stop() }
  t.after(async () => { for (const d of running) await d.stop(); await testnet.destroy() })

  const maya = await open('Maya', tmp())
  const home = tmp()
  let tom = await open('Tom', home)
  const folder = await maya.createSharedFolder('Big')
  const ids = []
  for (let i = 0; i < FILES; i++) ids.push(await maya.create('docs', `File ${i}`, { folderId: folder }))
  assert.ok(maya.engine.loaded.size <= 801, 'what isn’t in use leaves memory')

  // The first time: all of it, without measuring the disk over and over.
  let measured = 0
  const { sizeOf } = Store.prototype
  Store.prototype.sizeOf = function (id) { measured++; return sizeOf.call(this, id) }
  t.after(() => { Store.prototype.sizeOf = sizeOf })
  await tom.join(maya.invite(folder, 'editor'))
  await until(() => tom.files.size === FILES + 1, 'the list of files')
  tom.keepSyncingFolder(folder)
  await until(() => ids.every((id) => tom.files.get(id).type === 'docs'), 'every file')
  await sleep(2500) // (the guard looks a moment after)
  assert.ok(measured < FILES * 6, `measured files on disk ${measured} times for ${FILES}`)
  const news = tom.activity.list()
  assert.equal(news.length, 1, 'one piece of news, not hundreds')
  assert.equal(news[0].count, FILES)

  // Back after a change was made without him.
  await close(tom)
  maya.rename(ids[7], 'While you were out')
  let read = 0
  const { load } = Store.prototype
  Store.prototype.load = function (id, ydoc) { if (ids.includes(id)) read++; return load.call(this, id, ydoc) }
  t.after(() => { Store.prototype.load = load })
  tom = await open('Tom', home)
  await until(() => tom.files.get(ids[7])?.title === 'While you were out', 'the change')
  await sleep(1000)
  assert.ok(read < 20, `opened ${read} files for one change`)
})
