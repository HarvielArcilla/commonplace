// Asks words-worker.js for the words in an uploaded file, one at a time. The
// thread starts with the first and ends a minute after the last; one that
// takes too long, or too much memory, is given up on.

import { Worker } from 'node:worker_threads'

const TIME_LIMIT = 20000
const REST = 60000

let worker = null
let rest = null
let turn = Promise.resolve()
let id = 0

const end = () => { clearTimeout(rest); worker?.terminate(); worker = null }

export function wordsOf (bytes, name) {
  const mine = turn.then(() => ask(bytes, name))
  turn = mine.catch(() => {})
  return mine
}

function ask (bytes, name) {
  clearTimeout(rest)
  worker ||= new Worker(new URL('./words-worker.bundle.js', import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 1024 }, stderr: true, stdout: true })
  const w = worker
  w.unref()
  const n = ++id
  return new Promise((resolve) => {
    const done = (text, failed = false) => { clearTimeout(late); w.off('message', on); w.off('error', bad); if (failed) end(); else { rest = setTimeout(end, REST); rest.unref?.() } resolve(text) }
    const on = (m) => { if (m.id === n) done(m.text) }
    const bad = () => done('', true)
    const late = setTimeout(bad, TIME_LIMIT)
    w.on('message', on)
    w.once('error', bad)
    w.postMessage({ id: n, bytes, name })
  })
}
