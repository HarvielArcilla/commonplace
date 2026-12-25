// The SQLite databases open in the window, each in a thread of its own
// (db-worker.js): asked for a page of rows, or to change one. A file on
// this computer is opened where it is; one from the Drive or an archive as
// a copy, to look at.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Worker } from 'node:worker_threads'

const KEEP_UP_TO = 100 * 1024 * 1024 // (as earlier versions are, in local-folders.js)

export class Databases {
  constructor () { this.open_ = new Map(); this.last = 0 }

  // { path } where it is, or { bytes } of a copy. keep(bytes): given what it
  // was, once, before the first change.
  async open ({ path: file = null, bytes = null, write = false, keep = null }) {
    const id = `db${++this.last}`
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'commonplace-db-'))
    if (bytes) { file = path.join(dir, 'copy.db'); fs.writeFileSync(file, bytes, { mode: 0o600 }) }
    const before = keep && fs.statSync(file).size <= KEEP_UP_TO ? path.join(dir, 'before.db') : null
    const worker = new Worker(new URL(import.meta.url.endsWith('.bundle.js') ? './db-worker.bundle.js' : './db-worker.js', import.meta.url), { workerData: { file, write, keepTo: before } })
    const d = { worker, dir, waiting: new Map(), last: 0, over: null }
    const lost = (message) => {
      if (d.over) return
      d.over = message
      for (const w of d.waiting.values()) w.reject(new Error(message))
      d.waiting.clear()
      this.open_.delete(id)
      fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }, () => {})
    }
    worker.on('message', ({ id: n, result, error, kept }) => {
      if (kept) { try { keep(fs.readFileSync(before)); fs.rmSync(before, { force: true }) } catch (err) { console.error('[commonplace]', err) } return }
      const w = d.waiting.get(n)
      d.waiting.delete(n)
      if (error) w?.reject(new Error(error)); else w?.resolve(result)
    })
    worker.on('error', (err) => lost(err.message || $t('This database couldn’t be read. It may be damaged.')))
    worker.on('exit', () => lost($t('This database was closed.')))
    this.open_.set(id, d)
    return { id, tables: await this.ask(id, 'tables') }
  }

  ask (id, what, args) {
    const d = this.open_.get(id)
    if (!d) return Promise.reject(new Error($t('This database was closed. Open it again.')))
    return new Promise((resolve, reject) => {
      const n = ++d.last
      d.waiting.set(n, { resolve, reject })
      d.worker.postMessage({ id: n, what, args })
    })
  }

  async close (id) {
    const d = this.open_.get(id)
    if (!d) return
    // (A long question is left to its end, out of the way.)
    const closing = this.ask(id, 'close').catch(() => {})
    this.open_.delete(id)
    await closing
    await d.worker.terminate()
  }

  destroy () { return Promise.all([...this.open_.keys()].map((id) => this.close(id))) }
}
