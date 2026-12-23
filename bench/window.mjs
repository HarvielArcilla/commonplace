// How the app's window copes, measured in a running copy of it. Start it
// with a port to look in through, and with a Drive that has many files:
//
//   npm run dev -- --remote-debugging-port=9222
//   node bench/window.mjs 9222 "document.querySelector('.nav-item').click()"
//
// Runs that in the window, then says how long the longest pause was over
// the next few seconds, how much of the time it was busy, and with what.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { busiest } from './busiest.mjs'

const [port = '9222', action = '0', ms = '4000'] = process.argv.slice(2)
const pages = await (await fetch(`http://localhost:${port}/json`)).json()
const socket = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl)
await new Promise((resolve) => socket.addEventListener('open', resolve))
let n = 0
const ask = (method, params = {}) => new Promise((resolve) => {
  const id = ++n
  socket.addEventListener('message', function on (e) { const m = JSON.parse(e.data); if (m.id === id) { socket.removeEventListener('message', on); resolve(m.result || m) } })
  socket.send(JSON.stringify({ id, method, params }))
})
const watch = `(async () => {
  let worst = 0; let busy = 0; let last = performance.now(); const start = last
  setTimeout(() => { ${action} }, 0)
  while (performance.now() - start < ${Number(ms)}) {
    await new Promise((r) => setTimeout(r, 0))
    const now = performance.now(); worst = Math.max(worst, now - last); if (now - last > 50) busy += now - last; last = now
  }
  return 'Longest pause ' + Math.round(worst) + ' ms, busy ' + Math.round(busy / ${Number(ms)} * 100) + '% of the time'
})()`
await ask('Profiler.enable')
await ask('Profiler.start')
const { result } = await ask('Runtime.evaluate', { expression: watch, awaitPromise: true, returnByValue: true })
const file = path.join(os.tmpdir(), 'window.cpuprofile')
fs.writeFileSync(file, JSON.stringify((await ask('Profiler.stop')).profile))
console.log(result?.value, `\n${busiest(file)}`)
socket.close()
