// Where commonplace starts. `commonplace --server` keeps files with no
// window (packages/server/src/run.js): Electron's own Node runs it, so it
// needs no screen. Anything else is the app.

import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const at = process.argv.indexOf('--server')
if (at >= 0) {
  const program = path.join(path.dirname(fileURLToPath(import.meta.url)), 'server.bundle.js')
  const child = spawn(process.execPath, [program, ...process.argv.slice(at + 1)], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
  child.on('exit', (code) => process.exit(code ?? 0))
  await new Promise(() => {}) // (the app never starts)
}
await import('./main.bundle.js')
