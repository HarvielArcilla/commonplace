// Files in my home server's ordinary folders (drive/far-folders.js), opened
// here. Each of its folders is one of this computer's (local-docs.js), only
// its files aren't here: one is brought into a folder of commonplace's when it's
// opened, and everything that opens a file on this computer opens that. The
// folder is emptied when commonplace closes.
// Video and sound aren't brought at all: they play from there.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import { formatBytes } from '@commonplace/drive'
import { asRoot } from '@commonplace/drive/far-folders'
import { playsEarly } from './viewable.js'

const MAX_OPEN_BYTES = 1024 ** 3

export class FarFiles {
  // folders: LocalFolders. dir: for what's opened.
  constructor ({ drive, folders, dir, send }) {
    Object.assign(this, { drive, folders, dir, send })
    this.coming = new Map() // where it goes -> its way here
    this.clear() // (left from last time, if it was cut short)
    this.update = () => { folders.setFar(drive.far.folders().map(asRoot(dir))); send('local:roots', folders.roots()) }
    drive.far.on('changed', this.update)
    drive.on('home', this.update)
  }

  clear () { fs.rmSync(this.dir, { recursive: true, force: true }) }

  of (rootId) { return this.folders.farOf(rootId)?.far || null }

  list (f, rel) { return this.drive.far.list(f.device, f.root, rel) }

  // What's needed of a file to open it: { st } for what plays from there,
  // else nothing, once it's here.
  async meet (rootId, rel) {
    const f = this.of(rootId)
    const st = await this.drive.far.stat(f.device, f.root, rel)
    if (st.dir) return { st }
    if (playsEarly(st.ext)) return { st }
    if (st.size > MAX_OPEN_BYTES) throw new Error($t('This file is {size}, which is too large to open from another computer. Save a copy, or add it to My Drive.', { size: formatBytes(st.size) }))
    await this._bring(f, rel, st, this.folders.resolve(rootId, rel).abs)
    return {}
  }

  _bring (f, rel, st, to) {
    const now = fs.statSync(to, { throwIfNoEntry: false })
    if (now?.size === st.size && Math.abs(now.mtimeMs - st.mtime) < 2) return
    if (!this.coming.has(to)) {
      const way = this._write(f, rel, st, to).finally(() => this.coming.delete(to))
      this.coming.set(to, way)
    }
    return this.coming.get(to)
  }

  async _write (f, rel, st, to) {
    this.drive.uploads.checkSpace(st.size)
    await fs.promises.mkdir(path.dirname(to), { recursive: true })
    const part = `${to}.${process.pid}.part`
    const out = await fs.promises.open(part, 'w')
    let [done, told] = [0, Date.now()]
    try {
      for await (const bytes of this.drive.far.read(f.device, f.root, rel, { mtime: st.mtime, size: st.size })) {
        await out.write(bytes)
        done += bytes.length
        if (Date.now() - told > 700) { told = Date.now(); this.send('far:progress', { name: path.posix.basename(rel), part: done / st.size }) }
      }
    } catch (err) { await out.close(); await fs.promises.rm(part, { force: true }); throw err } finally { this.send('far:progress', null) }
    await out.close()
    await fs.promises.utimes(part, st.mtime / 1000, st.mtime / 1000)
    await fs.promises.rename(part, to)
  }

  // A part of a file as it's played (file-stream.js, send).
  async range (rootId, rel) {
    const f = this.of(rootId)
    const st = await this.drive.far.stat(f.device, f.root, rel)
    return (start, end) => {
      const to = Math.min(end, st.size - 1)
      return { size: st.size, start, end: to, length: Math.max(0, to - start + 1), chunks: () => this.drive.far.read(f.device, f.root, rel, { mtime: st.mtime, size: st.size }, start, to) }
    }
  }

  async saveAs (rootId, rel, to) {
    const f = this.of(rootId)
    await this._write(f, rel, await this.drive.far.stat(f.device, f.root, rel), to)
  }

  copy (rootId, rel) { const f = this.of(rootId); return this.drive.far.copy(f.device, f.root, rel) }
}
