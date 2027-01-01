// Where commonplace starts. `commonplace --server` keeps files with no
// window (packages/server/src/run.js), and `commonplace --home` is the home
// server with nobody signed in (home-alone.js): Electron's own Node runs
// them, so they need no screen. Anything else is the app.

import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WINDOWLESS = { '--server': 'server.bundle.js', '--home': 'home.bundle.js' }
const AGAIN = 75 // (home-alone.js)
const at = process.argv.findIndex((a) => Object.hasOwn(WINDOWLESS, a))
if (at >= 0) {
  const args = [path.join(path.dirname(fileURLToPath(import.meta.url)), WINDOWLESS[process.argv[at]]), ...process.argv.slice(at + 1)]
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  // It takes this process's place, so nothing idle stays behind in memory.
  // (Windows can't do that, and an AppImage's files are there only as long as
  // the process it started: those wait here instead.)
  if (process.platform !== 'win32' && !process.env.APPIMAGE) process.execve(process.execPath, [process.execPath, ...args], env)
  let child = null
  const go = () => {
    child = spawn(process.execPath, args, { stdio: 'inherit', env })
    child.on('exit', (code) => (code === AGAIN ? go() : process.exit(code ?? 0)))
  }
  go()
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
  await new Promise(() => {}) // (the app never starts)
}
// (The language first: much of what's said is kept in constants.)
await import('./language.bundle.js')
await import('./main.bundle.js')
