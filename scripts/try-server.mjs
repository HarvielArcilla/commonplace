// Tries the always-on computer's program on its own, as packed by
// build-server.mjs for this kind of computer: set up by its code, keeping a
// file in full, and still knowing it after it's started again.
//
//   node scripts/try-server.mjs

import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { docsApp } from '@commonplace/docs'

const release = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../apps/desktop/release')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-server-'))
execFileSync('tar', ['xzf', path.join(release, `commonplace-server-linux-${process.arch}.tar.gz`), '-C', tmp])

const testnet = await createTestnet(3)
const { host, port } = testnet.bootstrap[0]
const env = { PATH: process.env.PATH, HOME: tmp, COMMONPLACE_BOOTSTRAP: `${host}:${port}`, COMMONPLACE_DHT_HOST: '127.0.0.1' }

let server = null
function start () {
  const child = spawn(path.join(tmp, 'commonplace-server/commonplace-server'), ['--name', 'Shed'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  server = { child, said: '', gone: new Promise((resolve) => child.on('exit', resolve)) }
  for (const out of [child.stdout, child.stderr]) out.on('data', (d) => { server.said += d })
}
async function until (fn, what) {
  for (let i = 0; i < 300; i++) { const got = await fn(); if (got) return got; await new Promise((resolve) => setTimeout(resolve, 100)) }
  throw new Error(`${what}\n${server.said}`)
}

const net = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) })
const maya = new Drive({ dataDir: path.join(tmp, 'maya'), apps: [docsApp], swarm: { ...net(), refreshMs: 500 }, lan: false })
maya.on('error', () => {})
maya.setProfile({ name: 'Maya' })
await maya.start()
try {
  start()
  const code = await until(() => /[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}/.exec(server.said)?.[0], 'It showed no code')
  const key = await maya.pairAlwaysOn(code, { swarm: net, lan: false, confirm: async () => true })
  console.log('✓ set up by its code')
  const id = await maya.createSharedFolder('Kept')
  await maya.create('docs', 'Notice', { folderId: id })
  await maya.setKept(id, key, 'full')
  const kept = () => maya.keptBy(id).find((k) => k.key === key)
  await until(() => kept()?.how === 'full' && !kept().still, 'It didn’t take a full copy')
  console.log('✓ keeps a folder in full')
  server.child.kill('SIGTERM')
  await server.gone
  await until(() => !maya.alwaysOn()[0].online, 'Nobody noticed it had gone')
  start()
  await until(() => maya.alwaysOn()[0].online, 'It didn’t come back')
  if (!server.said.includes('Set up by Maya')) throw new Error(`It forgot who set it up\n${server.said}`)
  console.log('✓ carries on after it’s started again')
} finally { server.child.kill('SIGKILL') }
process.exit(0)
