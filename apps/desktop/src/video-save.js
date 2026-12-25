// A video being made, written to the disk as it comes (the window makes it,
// a piece at a time, so it's never whole in memory). It grows beside where
// it's going, under a hidden name, and takes its own name once it's done,
// so there's never half a video. Stopped, or the app closed: it's removed.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const cleanName = (name) => String(name || 'Video.mp4').replace(/[/\\:*?"<>|]+/g, '-').slice(0, 200)

export class VideoSaves {
  // free(dir, bytes): throws when there isn't room for that much there.
  constructor ({ free = () => {} } = {}) {
    this.free = free
    this.open = new Map()
  }

  // dir: where it grows. done(file, name): puts it where it goes, or uses it.
  begin ({ dir, name, bytes = 0, done }) {
    this.free(dir, bytes)
    const id = crypto.randomUUID()
    const file = path.join(dir, `.${id}.commonplace-${process.pid}.tmp`)
    this.open.set(id, { file, fd: fs.openSync(file, 'wx'), name: cleanName(name), done, checked: 0 })
    return id
  }

  write (id, at, data) {
    const v = this.open.get(id)
    if (!v || !Number.isSafeInteger(at) || at < 0) throw new Error($t('This video is no longer being saved.'))
    // (It may grow past what was guessed: look at the room again now and then.)
    if ((v.checked += data.length) > 64 * 1024 * 1024) { v.checked = 0; this.free(path.dirname(v.file), 0) }
    let from = 0
    while (from < data.length) from += fs.writeSync(v.fd, data, from, data.length - from, at + from)
  }

  async finish (id) {
    const v = this.open.get(id)
    if (!v) throw new Error($t('This video is no longer being saved.'))
    fs.fsyncSync(v.fd)
    const { size } = fs.fstatSync(v.fd)
    fs.closeSync(v.fd)
    v.fd = null
    try { return { size, ...await v.done(v.file, v.name) } } finally { this.cancel(id) }
  }

  cancel (id) {
    const v = this.open.get(id)
    if (!v) return
    this.open.delete(id)
    if (v.fd != null) fs.closeSync(v.fd)
    fs.rmSync(v.file, { force: true })
  }

  cancelAll () { for (const id of [...this.open.keys()]) this.cancel(id) }
}
