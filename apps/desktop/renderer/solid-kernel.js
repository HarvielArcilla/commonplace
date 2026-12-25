// The window's side of commonSolids' own thread (solid-worker.js).

import { $t } from '@commonplace/words'
import { cp } from './state.js'

const LONG = 120000 // a step that takes longer than this is given up on

export function openKernel ({ onSlow = () => {} } = {}) {
  let worker = null
  let ready = null
  let n = 0
  const waiting = new Map()
  const files = new Map() // what it's been given, to give again if it starts over

  const begin = () => {
    worker = new Worker('dist/cad/solid-worker.js', { type: 'module' })
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data.n)
      if (!w) return
      waiting.delete(data.n)
      clearTimeout(w.timer)
      clearTimeout(w.slow)
      if (data.broken) again($t('The geometry engine ran into an error and was restarted.'))
      data.error ? w.reject(new Error(data.error)) : w.resolve(data.got)
    }
    worker.onerror = () => again($t('The geometry engine ran into an error and was restarted.'))
    ready = cp.cadReader('make').then((wasm) => send('start', { wasm })).then(() => Promise.all([...files].map(([id, bytes]) => send('file', { id, bytes }))))
    ready.catch(() => {})
  }
  // A clean start: after it breaks, or has been at one thing for minutes.
  const again = (why) => {
    worker?.terminate()
    const left = [...waiting.values()]
    waiting.clear()
    for (const w of left) { clearTimeout(w.timer); clearTimeout(w.slow); w.reject(new Error(why)) }
    begin()
  }
  const send = (ask, more = {}) => new Promise((resolve, reject) => {
    const id = ++n
    waiting.set(id, { resolve, reject, timer: setTimeout(() => again($t('This took too long, so it was stopped.')), LONG), slow: setTimeout(() => onSlow(true), 400) })
    worker.postMessage({ n: id, ask, ...more })
  }).finally(() => { if (!waiting.size) onSlow(false) })
  begin()

  return {
    ask: async (ask, more) => { await ready; return send(ask, more) },
    async give (id, bytes) { files.set(id, bytes); await ready; return send('file', { id, bytes }) },
    has: (id) => files.has(id),
    forget: (id) => files.delete(id),
    stop: () => again($t('Stopped.')),
    close () { worker?.terminate(); for (const w of waiting.values()) { clearTimeout(w.timer); clearTimeout(w.slow) } waiting.clear() }
  }
}
