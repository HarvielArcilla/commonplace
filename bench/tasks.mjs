// A project with a lot of tasks, each a file of its own ('files'), beside
// a task list with as many inside it ('inside'). See docs/PERFORMANCE.md.
//
//   node bench/tasks.mjs [1000 5000] [files inside]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import DHT from 'hyperdht'
import createTestnet from 'hyperdht/testnet.js'
import { Drive } from '@commonplace/drive'
import { projectsApp } from '@commonplace/projects'
import { tasksApp, taskApp } from '@commonplace/tasks'
import { writeTask } from '@commonplace/tasks/file'
import { change, cardMap } from '@commonplace/tasks/where'
import { addCard, updateCard, readLists } from '@commonplace/tasks/model'

const me = fileURLToPath(import.meta.url)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const NOTES = 'What to do, and why it matters to whoever asked for it. '.repeat(6)
const fieldsOf = (i) => ({ title: `Task number ${i}`, notes: NOTES + i, list: ['todo', 'doing', 'done'][i % 3], pos: i, done: i % 3 === 2, due: `2027-0${1 + i % 9}-1${i % 9}`, assignee: null, priority: ['high', 'low', null][i % 3], estimate: i % 5, labels: ['web', 'press'].slice(0, i % 3), created: Date.now(), num: i + 1 })

if (process.argv[2] === '--person') {
  const [,,, name, dataDir, bootstrap] = process.argv
  const drive = new Drive({ dataDir, apps: [projectsApp, tasksApp, taskApp], lan: false, swarm: { dht: new DHT({ bootstrap: JSON.parse(bootstrap), host: '127.0.0.1' }) } })
  drive.on('error', () => {})
  drive.setProfile({ name })
  const from = Date.now()
  await drive.start()
  const openMs = Date.now() - from
  const until = async (fn, max = 280000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > max) return null; await sleep(20) } return Date.now() - t }
  const tasks = () => drive.ofType('task').filter((e) => !e.held)
  const board = () => (drive.ofType('project')[0] || drive.ofType('tasks')[0])?.docId
  const total = () => { const id = board(); return id ? drive._boards().find((b) => b.docId === id)?.work.total || 0 : 0 }
  const cards = () => [...cardMap(drive.workOf(board())).entries()]
  const du = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? du(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0)
  const timed = async (fn) => { const t = performance.now(); await fn(); return +(performance.now() - t).toFixed(1) }
  const can = {
    ready: () => openMs,
    make: async (way, n) => {
      const folder = await drive.createSharedFolder('Launch')
      const p = way === 'files' ? await drive.makeProject(folder) : await drive.create('tasks', 'List', { folderId: folder })
      const list = readLists(drive.workOf(p))[0].id
      const ms = await timed(async () => {
        if (way === 'inside') {
          const ydoc = drive.workOf(p)
          ydoc.transact(() => { for (let i = 0; i < n; i++) { const { list: _l, title, ...f } = fieldsOf(i); addCard(ydoc, list, title, { fields: f }) } }, 'local')
        } else for (let i = 0; i < n; i++) { await drive.create('task', `Task number ${i}`, { folderId: folder, build: (y) => { writeTask(y, { ...fieldsOf(i), list }) } }); if (i % 50 === 49) await sleep(1) }
      })
      return { folder, ms: Math.round(ms) }
    },
    invite: (folder) => drive.invite(folder, 'editor'),
    take: async (way, link, n) => {
      const t = Date.now()
      await drive.join(link)
      if (await until(() => drive.files.size > 1) === null) return null
      const met = Date.now() - t
      const of = async () => { if (await until(() => drive.files.size > (way === 'files' ? n : 1)) !== null) drive.keepSyncingFolder(drive.ofType('folder')[0].docId) }
      await of()
      if (await until(() => (way === 'files' ? tasks().length : 1) >= (way === 'files' ? n : 1) && total() >= n) === null) return null
      return Date.now() - t - met
    },
    // Gathering the board and working out what's to do, from closed files.
    board: () => timed(() => total()),
    // One task changed on a board that's open, and what's to do after it.
    one: () => timed(() => { const [id] = cards()[0]; updateCard(drive.workOf(board()), id, { title: `Changed ${Date.now()}` }); total() }),
    listMs: () => timed(() => { drive.list() }),
    listKB: () => Math.round(JSON.stringify(drive.list()).length / 1024),
    // Fifty tasks changed at once, as at the end of a sprint.
    fifty: (way, mark) => timed(() => { const y = drive.workOf(board()); const ids = cards().slice(0, 50).map(([id]) => id); change(y, () => { for (const id of ids) updateCard(y, id, { sprint: mark }) }, 'local') }),
    seeFifty: (way, mark) => until(() => board() && cards().filter(([, c]) => c.get('sprint') === mark).length >= 50, 60000),
    memoryMB: () => Math.round(process.memoryUsage().rss / 1e6),
    diskMB: () => +(du(dataDir) / 1e6).toFixed(1),
    stop: () => drive.stop()
  }
  process.on('message', async ({ id, what, args }) => {
    try { process.send({ id, value: await can[what](...args) ?? null }) } catch (err) { process.send({ id, error: err.stack }) }
    if (what === 'stop') process.exit(0)
  })
} else {
  const args = process.argv.slice(2)
  const sizes = args.filter((a) => /^\d+$/.test(a)).map(Number)
  const ways = args.filter((a) => ['files', 'inside'].includes(a))
  const rows = []
  for (const n of sizes.length ? sizes : [1000, 5000]) {
    for (const way of ways.length ? ways : ['files', 'inside']) {
      const net = await createTestnet(8)
      const dirs = {}
      const start = (name) => {
        dirs[name] ??= fs.mkdtempSync(path.join(os.tmpdir(), 'cp-bench-'))
        const child = fork(me, ['--person', name, dirs[name], JSON.stringify(net.bootstrap)])
        let k = 0
        return { kill: () => child.kill(), do: (what, ...a) => new Promise((resolve, reject) => { const id = ++k; const on = (m) => { if (m.id !== id) return; child.off('message', on); m.error ? reject(new Error(m.error)) : resolve(m.value) }; child.on('message', on); child.send({ id, what, args: a }) }) }
      }
      let maya = start('Maya')
      const made = await maya.do('make', way, n)
      await maya.do('stop')
      maya = start('Maya')
      let tom = start('Tom')
      const r = { n, way, makeMs: made.ms, openMs: await maya.do('ready') }
      await tom.do('ready')
      r.boardMs = await maya.do('board', way)
      await maya.do('one')
      r.oneMs = await maya.do('one')
      await sleep(4000)
      r.copyMs = await tom.do('take', way, await maya.do('invite', made.folder), n)
      await sleep(3000)
      const live = tom.do('seeFifty', way, 's1')
      r.fiftyMs = await maya.do('fifty', way, 's1')
      r.fiftySeenMs = await live
      r.listMs = await tom.do('listMs'); r.listKB = await tom.do('listKB'); r.memoryMB = await tom.do('memoryMB'); r.diskMB = await tom.do('diskMB')
      await tom.do('stop')
      await maya.do('fifty', way, 's2')
      await sleep(1000)
      const back = Date.now()
      tom = start('Tom')
      r.awayMs = await tom.do('seeFifty', way, 's2') === null ? null : Date.now() - back
      rows.push(r)
      console.log(JSON.stringify(r))
      maya.kill(); tom.kill()
      await net.destroy()
    }
  }
  console.table(rows)
  process.exit(0)
}
