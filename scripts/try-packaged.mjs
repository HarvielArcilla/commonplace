// Tries the packaged app (apps/desktop/release, after `npm run dist`): that
// it starts, that a file opens in it, and that it runs with no window as an
// always-on computer and as a home server. Run from source, all of these can work while a file is
// missing from the package.
//
//   node scripts/try-packaged.mjs

import { execSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { install, uninstall } from '../apps/desktop/src/at-boot.js'

const release = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../apps/desktop/release')
const PORT = 9377
const TRIES = 120
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function packaged () {
  const at = { darwin: [new RegExp(`^mac${process.arch === 'arm64' ? '-arm64' : ''}$`), 'commonplace.app/Contents/MacOS/commonplace'], win32: [/^win-unpacked$/, 'commonplace.exe'], linux: [/^linux-unpacked$/, 'commonplace'] }[process.platform]
  const dir = fs.readdirSync(release).find((name) => at[0].test(name))
  if (!dir) throw new Error(`There’s no packaged app for this computer in ${release}.`)
  return path.join(release, dir, at[1])
}

const program = packaged()
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-packaged-'))
// (Nothing outside this computer is asked for anything.)
const env = { ...process.env, COMMONPLACE_BOOTSTRAP: '127.0.0.1:1', COMMONPLACE_DHT_HOST: '127.0.0.1', COMMONPLACE_NO_UPDATE_CHECK: '1', COMMONPLACE_PROFILE: 'try-packaged', COMMONPLACE_FILES_ROOT: path.join(tmp, 'files') }
delete env.ELECTRON_RUN_AS_NODE
const flags = process.platform === 'linux' ? ['--no-sandbox'] : [] // (CI machines don't let it have one)

function start (args) {
  const child = spawn(program, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  const run = { child, said: '' }
  for (const out of [child.stdout, child.stderr]) out.on('data', (d) => { run.said += d })
  return run
}

async function until (fn, what, run) {
  let why = ''
  for (let i = 0; i < TRIES; i++) {
    try {
      const got = await fn()
      if (got) return got
    } catch (err) { why = `\n${err.message}` }
    await sleep(500)
  }
  throw new Error(`${what}.${why}\n${run.said.slice(-3000)}`)
}

async function page () {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
  const ws = new WebSocket(list.find((p) => p.type === 'page' && p.title === 'commonplace').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  let last = 0
  const waiting = new Map()
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result); waiting.delete(m.id) }
  return (expression) => new Promise((resolve, reject) => {
    waiting.set(++last, (r) => (r?.exceptionDetails ? reject(new Error(r.exceptionDetails.exception?.description)) : resolve(r?.result?.value)))
    ws.send(JSON.stringify({ id: last, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
  })
}

const app = start([...flags, `--user-data-dir=${path.join(tmp, 'data')}`, `--remote-debugging-port=${PORT}`])
try {
  const ask = await until(page, 'The app’s window never came', app)
  const types = ['markdown', 'sheet']
  const made = {}
  for (const type of types) made[type] = await until(() => ask(`commonplace.createFile('${type}', 'Try ${type}', null)`), `A new ${type} couldn’t be made`, app)
  // (On screen: the window has caught up, and is listening.)
  await until(() => ask(`${JSON.stringify(types)}.every((type) => document.body.textContent.includes('Try ' + type))`), 'The new files aren’t in the Drive', app)
  for (const type of types) {
    await ask(`window.dispatchEvent(new CustomEvent('commonplace:open', { detail: { docId: '${made[type]}' } }))`)
    try {
      await until(() => ask('!!document.querySelector(\'.tab-frame:not(.off)\')?.contentDocument?.querySelector(\'.ProseMirror, .sheet-tabs\')'), `A ${type} didn’t open`, app)
    } catch (err) {
      console.log(await ask(`JSON.stringify({ says: [...document.querySelectorAll('[role=status], [role=alert], dialog[open]')].map((e) => e.textContent.slice(0, 300)), frames: [...document.querySelectorAll('.tab-frame')].map((f) => ({ is: f.className, at: (() => { try { return f.contentWindow.location.href } catch (e) { return e.message } })(), has: f.contentDocument?.body?.innerText?.slice(0, 300) })) }, null, 1)`))
      throw err
    }
    console.log(`✓ a ${type} opens`)
  }

  // What's worked out in threads and WebAssembly of its own: each is files
  // beside the app's, which is what goes missing.
  const templates = await ask('commonplace.listTemplates()')
  const solid = await ask(`commonplace.createFromTemplate(${JSON.stringify(templates.find((t) => t.type === 'solid').id)}, null)`)
  await ask(`window.dispatchEvent(new CustomEvent('commonplace:open', { detail: { docId: '${solid}' } }))`)
  await until(() => ask('/\\d bod(y|ies)/.test(document.querySelector(\'.tab-frame:not(.off)\')?.contentDocument?.body.innerText || \'\')'), 'A 3D model wasn’t worked out', app)
  console.log('✓ a 3D model is worked out')
  const picture = path.join(tmp, 'sign.png')
  fs.writeFileSync(picture, Buffer.from(await ask(`(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 240; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 240); g.fillStyle = '#000'; g.font = '64px serif'; g.fillText('The lighthouse opens', 60, 100); g.fillText('on Sunday mornings', 60, 190); return c.toDataURL('image/png').split(',')[1] })()`), 'base64'))
  await ask(`commonplace.addFiles(${JSON.stringify([picture])}, null)`)
  const added = await until(() => ask('commonplace.listFiles().then((s) => (s.files || s).find((f) => f.title === "sign.png")?.docId)'), 'The picture wasn’t added', app)
  const read = await until(() => ask(`commonplace.wordsShown(${JSON.stringify(added)})`), 'The words in a picture weren’t read', app)
  if (!/lighthouse/i.test(read)) throw new Error(`The words in a picture were read as: ${read}`)
  console.log('✓ the words in a picture are read')
} finally { app.child.kill() }

const server = start([...flags, '--server', '--name', 'Try', '--dir', path.join(tmp, 'box')])
try {
  await until(async () => /[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}/.test(server.said), 'It showed no code as an always-on computer', server)
  console.log('✓ it runs as an always-on computer, and shows a code')
} finally { server.child.kill() }

// The home server with nobody signed in: given a key, it opens a Drive, sees
// that it isn't anyone's home server, and ends. On GitHub's computers, which
// are thrown away, the system itself is told to start it too.
const alone = (name) => { const dir = path.join(tmp, name); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'alone.key'), randomBytes(32).toString('base64')); return dir }
const opened = (dir) => fs.existsSync(path.join(dir, 'identity.json'))
const first = alone('alone')
const home = start([...flags, '--home', first, path.join(tmp, 'kept')])
let ended = null
home.child.on('exit', (code) => { ended = code })
await until(async () => ended === 0 && opened(first), 'It didn’t run as a home server with no one signed in', home)
console.log('✓ it runs as a home server with no one signed in')
if (process.env.GITHUB_ACTIONS) {
  const dir = alone('at-boot')
  const root = async (command) => execSync(process.platform === 'win32' ? command : `sudo sh -c '${command.replace(/'/g, '\'\\\'\'')}'`, { stdio: 'inherit' })
  if (process.platform === 'linux') { execSync('sudo loginctl enable-linger "$USER"', { stdio: 'inherit' }); process.env.XDG_RUNTIME_DIR ||= `/run/user/${process.getuid()}`; await sleep(3000) }
  await install([program, ...flags, '--home', dir, path.join(tmp, 'kept-too')], { dir: tmp, root })
  await until(async () => opened(dir), 'The system didn’t start it', home)
  await uninstall({ root })
  console.log('✓ the system starts it')
}
process.exit(0)
