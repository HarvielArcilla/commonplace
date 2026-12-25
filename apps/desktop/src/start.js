// Where commonplace starts. `commonplace --server` keeps files with no
// window (packages/server/src/run.js): Electron's own Node runs it, so it
// needs no screen. Anything else is the app.

import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const at = process.argv.indexOf('--server')
if (at >= 0) {
  const args = [path.join(path.dirname(fileURLToPath(import.meta.url)), 'server.bundle.js'), ...process.argv.slice(at + 1)]
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  // It takes this process's place, so nothing idle stays behind in memory.
  // (Windows can't do that, and an AppImage's files are there only as long as
  // the process it started: those wait here instead.)
  if (process.platform !== 'win32' && !process.env.APPIMAGE) process.execve(process.execPath, [process.execPath, ...args], env)
  const child = spawn(process.execPath, args, { stdio: 'inherit', env })
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
  child.on('exit', (code) => process.exit(code ?? 0))
  await new Promise(() => {}) // (the app never starts)
}
// (The language first: much of what's said is kept in constants.)
await import('./language.bundle.js')
await import('./main.bundle.js')
