// AI tools: they see only what they're given, change only what they may, and
// everything they change can be put back.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Drive } from '@commonplace/drive'
import { docsApps } from '@commonplace/docs'
import { codeApp } from '@commonplace/code'
import { sheetsApp } from '@commonplace/sheets'
import { tablesApp } from '@commonplace/tables'
import { taskApp } from '@commonplace/tasks'
import { projectsApp } from '@commonplace/projects'
import { readThreads } from '@commonplace/core/threads'
import { AiAccess } from '../apps/desktop/src/ai/access.js'
import { AiServer } from '../apps/desktop/src/ai/server.js'
import { linkServices } from '../apps/desktop/src/links.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-ai-'))
const type = (drive, docId, md) => drive.appsByType.get('markdown').disk.write(drive.getDoc(docId).ydoc, md)

async function setUp (t) {
  const dataDir = tmp()
  const drive = new Drive({ dataDir, apps: [...docsApps, codeApp, sheetsApp, tablesApp, taskApp, projectsApp], transport: false, lan: false })
  drive.setProfile({ name: 'Ada' })
  await drive.start()
  t.after(() => drive.stop())
  const open = { drive }
  const links = linkServices(drive)
  const access = new AiAccess({ dataDir, drive: () => open.drive, setTaskDone: (...a) => links.setTaskDone(...a) })
  const { id, key } = access.add('Claude')
  const use = async (name, args) => access.use(id, name, args)
  const ok = async (name, args) => { const r = await use(name, args); assert.ok(!r.wrong, r.text); return r.text }
  const no = async (name, args, why) => { const r = await use(name, args); assert.ok(r.wrong, `it should refuse: ${r.text}`); assert.match(r.text, why) }
  return { dataDir, drive, access, id, key, ok, no, open }
}

test('it sees only what it’s given, and changes only what it may', async (t) => {
  const { drive, access, id, ok, no, open } = await setUp(t)
  const team = drive.createFolder('Team')
  const inside = drive.createFolder('Plans', team)
  const plan = await drive.create('markdown', 'Plan', { folderId: inside })
  type(drive, plan, '# Plan\n\nLaunch on Monday.\n\nThe secret word is heron.')
  const diary = await drive.create('markdown', 'Diary')
  type(drive, diary, 'A private heron.')

  assert.match(await ok('list_files'), /haven’t been given any/)
  await no('read_file', { file: plan }, /no such file/)
  access.give(id, { folderId: team }, 'read')
  const list = await ok('list_files')
  assert.match(list, /Plan {2}id/)
  assert.doesNotMatch(list, /Diary/)
  assert.match(await ok('search', { query: 'heron' }), /secret word/)
  assert.doesNotMatch(await ok('search', { query: 'heron' }), /private/)
  await no('read_file', { file: diary }, /no such file/)
  await no('edit_file', { file: plan, edits: [{ find: 'Monday', replace: 'Friday' }] }, /not change it/)
  await no('create_file', { folder: team, title: 'x', kind: 'document', text: 'x' }, /can’t add/)

  access.give(id, { folderId: team }, 'change')
  await no('edit_file', { file: plan, edits: [{ find: 'Tuesday', replace: 'x' }] }, /isn’t in the file/)
  await no('edit_file', { file: plan, edits: [{ find: 'n', replace: 'x' }] }, /more than once/)
  await ok('edit_file', { file: plan, edits: [{ find: 'Monday', replace: 'Friday' }] })
  assert.match(await ok('read_file', { file: plan }), /Launch on Friday/)
  await no('edit_file', { file: plan, text: 'All new', revision: 'old' }, /changed since/)

  // Written down, and put back.
  const [entry] = access.list()[0].log
  assert.deepEqual([entry.title, entry.says], ['Plan', '1 edit'])
  access.putBack(entry.id)
  assert.match(await ok('read_file', { file: plan }), /Launch on Monday/)

  const made = /id (\w+)/.exec(await ok('create_file', { folder: inside, title: 'main.py', kind: 'code', text: 'print(1)\nprint(2)\n' }))[1]
  await ok('edit_file', { file: made, edits: [{ find: 'print(1)', replace: 'print(10)' }] })
  assert.match(await ok('read_file', { file: made }), /print\(10\)\nprint\(2\)/)
  await ok('comment', { file: plan, text: 'Is Monday right?' })
  assert.match(readThreads(drive.getDoc(plan).ydoc)[0].messages[0].text, /written by Claude/)

  // Taken back, paused, trashed or locked: nothing.
  drive.trash(made)
  await no('read_file', { file: made }, /no such file/)
  access.pause(id, true)
  await no('list_files', {}, /paused/)
  access.pause(id, false)
  open.drive = null
  await no('list_files', {}, /locked/)
  open.drive = drive
  access.give(id, { folderId: team }, null)
  assert.match(await ok('list_files'), /haven’t been given any/)
  assert.doesNotMatch(fs.readFileSync(path.join(drive.dataDir, 'ai.json'), 'utf8'), /"key":"[^"]{20,40}"/, 'only the key’s hash is kept')
})

test('spreadsheets, tables and projects', async (t) => {
  const { drive, access, id, ok, no } = await setUp(t)
  access.give(id, { all: true }, 'change')
  const sheet = await drive.create('sheet', 'Costs')
  await ok('set_cells', { file: sheet, cells: { A1: 'Tent', B1: 40, A2: 'Lights', B2: '2.5', B3: '=SUM(B1:B2)', AB120: 'far' } })
  assert.match(await ok('read_file', { file: sheet }), /3: ,=SUM\(B1:B2\)/)
  assert.match(await ok('read_file', { file: sheet, values: true }), /3: ,42\.5/)
  assert.match(await ok('set_cells', { file: sheet, cells: { C1: '=1/0' } }), /C1 comes to #DIV\/0!/)
  await no('set_cells', { file: sheet, cells: { Total: 1 } }, /isn’t a cell/)

  const table = await drive.templates.create('table.customers', {})
  assert.match(await ok('read_file', { file: table }), /Stage \[One of a list: Talking \| Offer sent/)
  assert.match(await ok('change_records', { file: table, table: 'Companies', add: [{ Company: 'Tidemill' }] }), /added 1/)
  const added = await ok('change_records', { file: table, table: 'Deals', add: [{ Deal: 'Posters', Company: 'Tidemill', Stage: 'won', Worth: 480, Expected: '2027-01-20' }] })
  const rec = /New ids: (\w+)/.exec(added)[1]
  assert.match(await ok('query_table', { file: table, table: 'Deals', find: 'poster' }), /"Company":"Tidemill","Stage":"Won","Worth":"480","Expected":"2027-01-20"/)
  await no('change_records', { file: table, table: 'Deals', update: [{ id: rec, values: { Stage: 'Perhaps' } }] }, /doesn’t fit “Stage”.*Talking/)
  await no('change_records', { file: table, table: 'Deals', delete: [rec, 'nope'] }, /Nothing was changed/)
  await ok('change_records', { file: table, table: 'Deals', update: [{ id: rec, values: { Worth: 500 } }] })
  assert.match(await ok('query_table', { file: table, table: 'Deals', find: 'poster' }), /"Worth":"500"/)

  const project = await drive.createProject('Launch', null)
  const task = /New ids: (\w+)/.exec(await ok('change_tasks', { file: project, add: [{ title: 'Book the hall', due: '2027-02-01' }] }))[1]
  await ok('change_tasks', { file: project, update: [{ id: task, done: true, notes: 'Paid.' }] })
  assert.match(await ok('read_file', { file: project }), /\[x\] .*Book the hall \(id \w+, due 2027-02-01[^\n]*\n {2}Paid\./)
  await no('change_tasks', { file: project, add: [{ title: 'x', due: 'Friday' }] }, /isn’t a date/)
})

// The AI's own app starts the bridge and speaks MCP to it.
function mcp (dir, key, at) {
  const p = spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), '../apps/desktop/src/ai-bridge.cjs'), at, key], { stdio: ['pipe', 'pipe', 'inherit'] })
  const waiting = new Map()
  const told = []
  let rest = ''
  p.stdout.on('data', (b) => { rest += b; for (let i; (i = rest.indexOf('\n')) >= 0;) { const m = JSON.parse(rest.slice(0, i)); rest = rest.slice(i + 1); if (m.id != null) waiting.get(m.id)?.(m); else told.push(m.method) } })
  let n = 0
  return { p, told, ask: (method, params) => new Promise((resolve) => { const id = ++n; waiting.set(id, resolve); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`) }) }
}

test('through the bridge, whether or not commonplace is open', async (t) => {
  const { dataDir, drive, access, id, key } = await setUp(t)
  await drive.create('markdown', 'Plan')
  access.give(id, { all: true }, 'read')
  const server = new AiServer({ access, dataDir, version: '1.2.3' })
  t.after(() => server.keep(false))

  const early = mcp(dataDir, key, server.at)
  t.after(() => early.p.kill())
  assert.match((await early.ask('initialize', { protocolVersion: '2025-06-18' })).result.instructions, /isn’t open/)
  assert.equal((await early.ask('tools/call', { name: 'list_files', arguments: {} })).result.isError, true)

  await server.keep(true)
  if (process.platform !== 'win32') assert.equal(fs.statSync(server.at).mode & 0o077, 0)
  assert.match((await early.ask('tools/call', { name: 'list_files', arguments: {} })).result.content[0].text, /markdown {2}Plan/)
  assert.deepEqual(early.told, ['notifications/tools/list_changed'])
  assert.equal(access.list()[0].connected, true)

  const c = mcp(dataDir, key, server.at)
  t.after(() => c.p.kill())
  const hello = (await c.ask('initialize', { protocolVersion: '2025-06-18' })).result
  assert.deepEqual([hello.protocolVersion, hello.serverInfo.version], ['2025-06-18', '1.2.3'])
  const { tools } = (await c.ask('tools/list')).result
  assert.ok(tools.length >= 10 && tools.every((x) => x.description && x.inputSchema.type === 'object' && x.annotations))
  assert.equal((await c.ask('resources/list')).error.code, -32601)

  const wrong = mcp(dataDir, 'not-it', server.at)
  t.after(() => wrong.p.kill())
  assert.match((await wrong.ask('tools/call', { name: 'list_files' })).result.content[0].text, /key doesn’t work/)
  access.remove(id)
  assert.match((await c.ask('tools/call', { name: 'list_files' })).error.message, /closed before/)
})
