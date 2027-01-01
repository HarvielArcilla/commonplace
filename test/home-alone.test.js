// The home server with nobody signed in (apps/desktop/src/home-alone.js):
// a program of its own on the same Drive, never at the same time as the app
// (turn.js), and what each system is told to start it with (at-boot.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { newMeetingCode } from '@commonplace/core'
import { Drive, sendDrive, receiveDrive } from '@commonplace/drive'
import { APPS } from '@commonplace/server/apps'
import { Turn, addressFor } from '../apps/desktop/src/turn.js'
import { KEY_FILE, AGAIN } from '../apps/desktop/src/home-alone.js'
import { plist, task, unit } from '../apps/desktop/src/at-boot.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-alone-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, what, ms = 30000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(50) }
  throw new Error(`timed out waiting for ${what}`)
}

test('one at a time: the other waits, or is asked to let go, and a socket left behind is no one', async () => {
  const dir = tmp()
  const alone = new Turn(dir)
  await alone.take()
  const closed = []
  alone.onAsked(async () => { await sleep(100); closed.push('drive') })

  // One that only waits isn't let in.
  const waits = new Turn(dir)
  let has = false
  const waited = waits.take().then(() => { has = true })
  await sleep(200)
  assert.deepEqual([has, closed], [false, []])

  // One that asks gets it once everything's closed. (Both want it then: whoever asks goes on asking.)
  waits.onAsked(async () => {})
  const app = new Turn(dir)
  await app.take({ ask: true })
  assert.deepEqual(closed, ['drive'])
  await app.release()
  if (!has) await waited
  await waits.release()

  // Left by a program that was ended.
  if (process.platform !== 'win32') {
    const child = spawn(process.execPath, ['-e', `require('net').createServer().listen(${JSON.stringify(addressFor(dir))}, () => process.kill(process.pid, 'SIGKILL'))`])
    await new Promise((resolve) => child.on('exit', resolve))
    assert.ok(fs.existsSync(addressFor(dir)))
  }
  const next = new Turn(dir)
  await next.take()
  await next.release()
  assert.ok(Buffer.byteLength(addressFor(path.join(dir, 'x'.repeat(200)))) < 104 || process.platform === 'win32')
})

test('my files can be reached with nobody signed in, and the app takes over and hands back', async (t) => {
  const testnet = await createTestnet(3)
  const net = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) })
  const open = async (deviceName, dataDir, storageKey, name) => {
    const d = new Drive({ dataDir, storageKey, apps: APPS, swarm: { ...net(), refreshMs: 500 }, lan: false, deviceName })
    d.on('error', () => {})
    if (name) d.setProfile({ name })
    await d.start()
    return d
  }
  const laptop = await open('Laptop', tmp(), null, 'Alice')
  const dir = tmp()
  const code = newMeetingCode()
  await Promise.all([sendDrive({ code, drive: laptop, swarm: net, lan: false, confirm: async () => true }), receiveDrive({ code, dataDir: dir, isEmpty: () => true, swarm: net, lan: false, confirm: async () => true })])
  const key = crypto.randomBytes(32)
  let app = await open('Studio', dir, key)
  app.setHomeServer(true)
  await until(() => laptop.homes()[0]?.online, 'the home server')

  const children = []
  let ended = null
  const start = () => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('../apps/desktop/src/home.js', import.meta.url)), dir, path.join(dir, 'kept')], { env: { ...process.env, COMMONPLACE_BOOTSTRAP: testnet.bootstrap.map((b) => `${b.host}:${b.port}`).join(','), COMMONPLACE_DHT_HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] })
    child.said = ''
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { child.said += d })
    child.on('exit', (c) => { ended = c })
    children.push(child)
    return child
  }
  t.after(async () => { for (const c of children) c.kill('SIGKILL'); await app?.stop().catch(() => {}); await laptop.stop(); await testnet.destroy() })

  // Without the key it was given, it has nothing to do.
  start()
  await until(() => ended === 0, 'it to end')

  // With the app open, it waits.
  const turn = new Turn(dir)
  await turn.take({ ask: true })
  fs.writeFileSync(path.join(dir, KEY_FILE), key.toString('base64'))
  ended = null
  start()
  await sleep(1500)
  await app.stop()
  app = null
  await until(() => !laptop.homes()[0].online, 'the app to close')
  await turn.release()
  await until(() => laptop.homes()[0].online, 'the home server to go on without it')
  assert.equal(ended, null)

  // It takes what the laptop adds.
  const file = path.join(tmp(), 'photo.bin')
  fs.writeFileSync(file, crypto.randomBytes(700000))
  const id = await laptop.upload(file)
  await until(() => fs.existsSync(path.join(dir, 'kept', 'My Drive', 'photo.bin')), 'the photo to be there as a file')

  // Someone signs in and opens the app: it lets go, and is to be started again.
  const again = new Turn(dir)
  await again.take({ ask: true })
  await until(() => ended === AGAIN, 'it to let go')
  app = await open('Studio', dir, key)
  assert.ok(app.uploads.status(id).ready)
  await again.release()
})

test('each system is told to start it as it is, whatever is in its path', () => {
  const program = ['/opt/it’s "here" 100% $HOME\\x/commonplace', '--home', '/home/a b/c&d', '/home/a b/']
  assert.match(unit(program), /^ExecStart="\/opt\/it’s \\"here\\" 100%% \$\$HOME\\\\x\/commonplace" "--home" "\/home\/a b\/c&d" "\/home\/a b\/"$/m)
  const p = plist(program, 'o\'brien', '/Users/o\'brien')
  assert.match(p, /<string>\/home\/a b\/c&#38;d<\/string>/)
  assert.match(p, /<string>o&#39;brien<\/string>/)
  const w = task(['C:\\Program Files\\c&p\\commonplace.exe', '--home', 'C:\\Users\\a b\\', 'say "hi"'], 'PC\\ann')
  assert.match(w, /<Command>C:\\Program Files\\c&#38;p\\commonplace\.exe<\/Command>/)
  assert.ok(w.includes('<Arguments>&#34;--home&#34; &#34;C:\\Users\\a b\\\\&#34; &#34;say \\&#34;hi\\&#34;&#34;</Arguments>'), w)
})
