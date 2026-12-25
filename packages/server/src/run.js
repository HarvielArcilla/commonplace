// commonplace as an always-on computer with no window: `commonplace --server`
// in an installed copy, or `npm run server` in a clone. It says what it's
// doing in words, shows a code to set it up with, and runs until it's
// stopped. With --install it goes on by itself, and starts again whenever
// the computer does (Linux, with systemd).

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline/promises'
import DHT from 'hyperdht'
import { NetworkSettings } from '@commonplace/drive'
import { AlwaysOn, LIMIT_GB } from './index.js'
import { APPS } from './apps.js'
import { update } from './update.js'

const help = (name, home) => `Keeps commonplace files for people who aren’t online at the same time.

  ${name} [options]

  --relay         only ever keep sealed copies, which this computer can’t read
  --name <name>   what people see it called (this computer’s name)
  --limit <GB>    the most it keeps in sealed copies (${LIMIT_GB.default})
  --dir <folder>  where it keeps everything (~/.commonplace-server)
  --code          show a code for one more person to set it up with
  --install       run from now on, and whenever this computer starts (Linux)
  --uninstall     stop doing that (what it keeps stays)${home ? '\n  --update        install the latest version and continue' : ''}
  --version       which version this is
`

// For a private network: a group's own bootstrap node, as for the app.
export function privateNetwork (env = process.env) {
  const list = (env.COMMONPLACE_BOOTSTRAP || '').split(',').map((s) => s.trim()).filter(Boolean)
  const bootstrap = list.map((hp) => { const [host, port] = hp.split(':'); return { host, port: Number(port) } })
  return !list.length ? null : env.COMMONPLACE_DHT_HOST ? () => ({ dht: new DHT({ bootstrap, host: env.COMMONPLACE_DHT_HOST }) }) : () => ({ bootstrap })
}

// As root it's a service of the computer's, otherwise of whoever installs it.
const NAME = 'commonplace-server'
const asRoot = () => process.getuid?.() === 0
const serviceFile = () => (asRoot() ? `/etc/systemd/system/${NAME}.service` : path.join(os.homedir(), `.config/systemd/user/${NAME}.service`))
const systemd = (...args) => spawnSync('systemctl', [...(asRoot() ? [] : ['--user']), ...args], { encoding: 'utf8' })
const ctl = (...args) => { const r = systemd(...args); if (r.error || r.status) throw new Error(`systemd couldn’t do it: ${(r.stderr || r.error?.message || '').trim()}`) }
const quote = (s) => `"${String(s).replace(/(["\\$%])/g, (c) => (c === '%' ? '%%' : `\\${c}`))}"`

// command: how to start this again ([program, ...arguments], and env).
function install ({ command, env, args }) {
  if (process.platform !== 'linux') throw new Error('--install is for Linux. On a Mac or Windows, open commonplace instead and turn on Settings → Always-on computers → Keep files for others.')
  if (!fs.existsSync('/run/systemd/system')) throw new Error('--install needs systemd, which this computer doesn’t have. Have it start this at boot some other way.')
  const file = serviceFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, [
    '[Unit]', 'Description=commonplace, keeping files', 'Wants=network-online.target', 'After=network-online.target', '',
    '[Service]', `ExecStart=${[...command, ...args].map(quote).join(' ')}`, ...Object.entries({ HOME: os.homedir(), ...env }).map(([k, v]) => `Environment=${quote(`${k}=${v}`)}`), 'Restart=always', 'RestartSec=5', '',
    '[Install]', `WantedBy=${asRoot() ? 'multi-user' : 'default'}.target`, ''].join('\n'))
  ctl('daemon-reload')
  ctl('enable', NAME)
  ctl('restart', NAME) // (starts it, or starts it again the new way)
  console.log('It’s running, and starts whenever this computer does.')
  if (!asRoot()) {
    // (So it goes on with nobody signed in.)
    const linger = spawnSync('loginctl', ['enable-linger'], { encoding: 'utf8' })
    if (linger.error || linger.status) console.log('It stops when you sign out. To change that: sudo loginctl enable-linger $USER')
  }
  console.log(`See the code to set it up with: journalctl ${asRoot() ? '' : '--user '}-u ${NAME} -n 30`)
}

function uninstall () {
  systemd('disable', '--now', NAME)
  fs.rmSync(serviceFile(), { force: true })
  systemd('daemon-reload')
  console.log('It won’t run by itself any more. What it kept is still here.')
}

// home: the folder it came in, when it's the program on its own.
export async function run (argv, { version = null, name = 'commonplace --server', home = null, command = [process.execPath, process.argv[1]], env = {} } = {}) {
  const has = (name) => argv.includes(`--${name}`)
  const opt = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback }
  if (has('help') || argv.includes('-h')) { console.log(help(name, home)); return }
  if (has('version')) { console.log(version || 'unknown'); return }
  if (has('update') && home) {
    const got = await update({ version, home })
    if (got && fs.existsSync(serviceFile())) { ctl('restart', NAME); console.log('It’s running the new version now.') }
    return
  }
  if (has('install')) return install({ command, env, args: argv.filter((a) => !['--install', '--code'].includes(a)) })
  if (has('uninstall')) return uninstall()

  const dir = path.resolve(opt('dir', process.env.COMMONPLACE_SERVER_DIR || path.join(os.homedir(), '.commonplace-server')))
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const free = lockDir(dir)
  const network = new NetworkSettings(dir)
  const log = (line) => console.log(process.stdout.isTTY ? line : `[${new Date().toISOString()}] ${line}`)
  const box = new AlwaysOn({ dir, name: opt('name', os.hostname().replace(/\.(local|lan|home)$/i, '')), reads: !has('relay'), limitGB: Number(opt('limit', LIMIT_GB.default)), swarm: privateNetwork() || (() => { const { bootstrap } = network.swarmOptions(); return bootstrap ? { bootstrap } : {} }), apps: APPS, version, log })
  await box.start()
  // (What's asked for here wins over what it was told before.)
  await box.set({ ...(opt('name') ? { name: opt('name') } : {}), ...(opt('limit') ? { limitGB: Number(opt('limit')) } : {}), ...(has('relay') && box.reads ? { reads: false } : {}) })

  console.log(`\n${box.name} is keeping files for commonplace, in ${dir}.`)
  console.log(box.reads ? 'It can keep sealed copies, or full copies where someone chooses that.' : 'It only keeps sealed copies, which it can’t read.')
  const people = box.saved.people.map((p) => p.name)
  if (people.length) console.log(`Set up by ${people.join(', ')}.`)

  // At a terminal, whoever's here says whether the words match. With nobody
  // here, whoever is setting it up is asked, on their computer.
  const allow = !process.stdin.isTTY ? undefined : async ({ name }, words) => {
    const ask = readline.createInterface({ input: process.stdin, output: process.stdout })
    const said = await ask.question(`\n${name} wants to use this computer. Do they see the same words?\n\n    ${words.join('   ')}\n\nYes or no? `)
    ask.close()
    return /^\s*y/i.test(said)
  }
  let shown = null
  const show = () => {
    shown = box.showCode({ allow })
    console.log(`\nTo set it up, open commonplace on your own computer, go to Settings → Always-on computers → Add a computer, and type this code there:\n\n    ${shown}\n\nIt works once, for an hour.\n`)
  }
  if (!people.length || has('code')) show()
  // (Nobody set it up in time: another code, so it needn't be started again.)
  box.on('changed', () => { if (shown && !box.code && !box.saved.people.length && !box.stopped) { shown = null; setImmediate(show) } })

  const stop = async () => { await box.stop(); free(); process.exit(0) }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  return box
}

// One at a time in a folder: two would spoil each other's files.
function lockDir (dir) {
  const file = path.join(dir, 'running')
  const pid = Number(fs.existsSync(file) && fs.readFileSync(file, 'utf8'))
  let alive = false
  if (pid && pid !== process.pid) try { process.kill(pid, 0); alive = true } catch (err) { alive = err.code === 'EPERM' }
  if (alive) throw new Error(`commonplace is already running (process ${pid}). To show another code, stop it and start it again with --code.`)
  fs.writeFileSync(file, String(process.pid))
  return () => fs.rmSync(file, { force: true })
}
