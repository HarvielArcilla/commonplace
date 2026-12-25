// One person's computer, in a process of its own, for the load tests. Two
// in one process would share its one thread, and the network's too: each
// would be slowed by the other's work, and lines between them can stay
// silent for good. Started by together() below; does what it's asked.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import inspector from 'node:inspector'
import { fork } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import DHT from 'hyperdht'
import createTestnet from 'hyperdht/testnet.js'
import * as Y from 'yjs'
import { Drive } from '@commonplace/drive'
import { docsApp, CONTENT_FIELD } from '@commonplace/docs'

const me = fileURLToPath(import.meta.url)
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const PAGE = 'Some words that a real document would have in it. '.repeat(60)

// A network of its own (eight nodes: with three, a computer that was busy
// can't tell how it's reached), and start(name) -> a person: an object
// whose do(what, ...args) asks for one of the things below.
export async function together () {
  const net = await createTestnet(8)
  const dirs = {}
  const running = new Set()
  const start = (name) => {
    dirs[name] ??= fs.mkdtempSync(path.join(os.tmpdir(), 'cp-bench-'))
    const child = fork(me, [name, dirs[name], JSON.stringify(net.bootstrap)])
    running.add(child)
    child.once('exit', () => running.delete(child))
    let n = 0
    return {
      do: (what, ...args) => new Promise((resolve, reject) => {
        const id = ++n
        const on = (m) => { if (m.id !== id) return; child.off('message', on); m.error ? reject(new Error(m.error)) : resolve(m.value) }
        child.on('message', on)
        child.send({ id, what, args })
      })
    }
  }
  const end = async () => {
    for (const c of running) c.kill()
    await net.destroy()
    for (const d of Object.values(dirs)) fs.rmSync(d, { recursive: true, force: true })
  }
  return { start, end }
}

if (process.argv[1] === me) {
  const [,, name, dataDir, bootstrap] = process.argv
  const drive = new Drive({ dataDir, apps: [docsApp], lan: false, swarm: { dht: new DHT({ bootstrap: JSON.parse(bootstrap), host: '127.0.0.1' }) } })
  drive.on('error', () => {})
  drive.setProfile({ name })
  const from = Date.now()
  await drive.start()
  const openMs = Date.now() - from
  const cpu = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1000 }

  // Milliseconds until something's true, or null after max.
  const until = async (fn, max = 170000) => {
    const start = Date.now()
    while (!fn()) { if (Date.now() - start > max) return null; await sleep(20) }
    return Date.now() - start
  }
  let session = null
  const post = (m) => new Promise((resolve, reject) => session.post(m, (err, r) => (err ? reject(err) : resolve(r))))

  const can = {
    ready: () => openMs,
    make: async (n) => {
      const folder = await drive.createSharedFolder('Big')
      const ids = []
      for (let i = 0; i < n; i++) {
        ids.push(await drive.create('docs', `File ${i}`, {
          folderId: folder,
          build: (y) => { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText(PAGE + i)]); y.getXmlFragment(CONTENT_FIELD).insert(0, [p]) }
        }))
        if (i % 50 === 49) await sleep(1)
      }
      return { folder, first: ids[0], last: ids.at(-1) }
    },
    invite: (folder) => drive.invite(folder, 'editor'),
    // Joins and takes everything: ms until the first word from the other,
    // the whole list, and the contents of all of it.
    take: async (link, n) => {
      const start = Date.now()
      const at = () => Date.now() - start
      await drive.join(link)
      const folder = () => [...drive.files.values()].find((e) => e.type === 'folder')
      if (await until(() => drive.files.size > 1) === null) return null
      const met = at()
      if (await until(() => drive.files.size > n) === null) return { met }
      const listed = at()
      drive.keepSyncingFolder(folder().docId) // (as someone would: a flood waits for a yes)
      const all = await until(() => { let k = 0; for (const e of drive.files.values()) if (e.type === 'docs' && !e.held) k++; return k >= n })
      return { met, listed, all: all === null ? null : at() }
    },
    rename: (id, title) => drive.rename(id, title),
    title: (id, title) => until(() => drive.files.get(id)?.title === title, 60000),
    // Everyone in one document at once: gets it, writes in it as someone
    // typing does (a letter each `every` ms, anywhere), and says what it holds.
    join: async (link, id) => { await drive.join(link); return until(() => drive.getDoc(id)?.ydoc.getXmlFragment(CONTENT_FIELD).length > 0) },
    write: async (id, letters, every) => {
      const text = () => drive.getDoc(id).ydoc.getXmlFragment(CONTENT_FIELD).get(0).get(0)
      let late = 0
      const start = Date.now()
      for (let i = 0; i < letters; i++) {
        const t = text()
        t.insert(Math.floor(Math.random() * t.length), name[0])
        await sleep(Math.max(0, start + (i + 1) * every - Date.now()))
        late = Math.max(late, Date.now() - start - (i + 1) * every)
      }
      return late
    },
    // One large file: made and put in a folder, then fetched by someone else.
    upload: async (mb) => {
      drive.policy.set({ maxFileBytes: 1e10, autoBytes: 1e10, keepFreeBytes: 1e8 })
      const folder = await drive.createSharedFolder('Film')
      const file = path.join(dataDir, 'big.mov')
      const out = fs.openSync(file, 'w')
      for (let i = 0; i < mb; i++) fs.writeSync(out, randomBytes(1e6))
      fs.closeSync(out)
      const start = Date.now()
      const id = await drive.uploads.upload(file, { folderId: folder })
      const took = Date.now() - start
      fs.rmSync(file)
      return { folder, id, took }
    },
    fetch: async (link, id) => {
      drive.policy.set({ maxFileBytes: 1e10, autoBytes: 1e10, keepFreeBytes: 1e8, personDailyBytes: 1e12, dailyBytes: 1e12 })
      await drive.join(link)
      if (await until(() => drive.uploads.status(id).name) === null) return null
      drive.uploads.approve(id)
      const start = Date.now()
      return await until(() => drive.engine.chunks.pending(id) === 0 && drive.uploads.status(id).ready) === null ? null : Date.now() - start
    },
    // Asked for a piece in the middle, as a video that's skipped through is.
    skip: (id) => {
      const n = 20
      const { size } = drive.uploads.range(id, 0, 1)
      const start = performance.now()
      for (let i = 0; i < n; i++) { const r = drive.uploads.range(id, size / n * i, size / n * i + 1e5); for (const x of r.chunks()) if (!x.length) return null }
      return +((performance.now() - start) / n).toFixed(1)
    },
    says: (id) => { const t = drive.getDoc(id).ydoc.getXmlFragment(CONTENT_FIELD).toString(); return { length: t.length, hash: createHash('sha256').update(t).digest('hex').slice(0, 12) } },
    listMs: () => { const t = performance.now(); drive.list(); return performance.now() - t },
    memoryMB: () => Math.round(process.memoryUsage().rss / 1e6),
    cpuMs: cpu,
    // How busy it is with nothing to do, in percent of one core.
    idle: async (ms) => { const before = cpu(); await sleep(ms); return +((cpu() - before) / ms * 100).toFixed(1) },
    profile: async () => { session = new inspector.Session(); session.connect(); await post('Profiler.enable'); await post('Profiler.start') },
    profiled: async (file) => { fs.writeFileSync(file, JSON.stringify((await post('Profiler.stop')).profile)) },
    stop: () => drive.stop()
  }
  process.on('message', async ({ id, what, args }) => {
    try { process.send({ id, value: await can[what](...args) ?? null }) } catch (err) { process.send({ id, error: err.stack }) }
    if (what === 'stop') process.exit(0)
  })
}
