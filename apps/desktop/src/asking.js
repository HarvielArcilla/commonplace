// A thread that answers one question at a time. It starts with the first and
// ends a while after the last; one that takes too long, or too much memory,
// is given up on (null).

import { Worker } from 'node:worker_threads'

const REST = 60000

export function asking (file, { limit, memory }) {
  let worker = null
  let rest = null
  let turn = Promise.resolve()
  let id = 0
  const end = () => { clearTimeout(rest); worker?.terminate(); worker = null }

  const ask = (question) => {
    clearTimeout(rest)
    worker ||= new Worker(new URL(file, import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: memory }, stderr: true, stdout: true })
    const w = worker
    w.unref()
    const n = ++id
    return new Promise((resolve) => {
      const done = (answer, failed = false) => { clearTimeout(late); w.off('message', on); w.off('error', bad); if (failed) end(); else { rest = setTimeout(end, REST); rest.unref?.() } resolve(answer) }
      const on = (m) => { if (m.id === n) done(m) }
      const bad = () => done(null, true)
      const late = setTimeout(bad, limit)
      w.on('message', on)
      w.once('error', bad)
      w.postMessage({ ...question, id: n })
    })
  }
  return (question) => {
    const mine = turn.then(() => ask(question))
    turn = mine.catch(() => {})
    return mine
  }
}
