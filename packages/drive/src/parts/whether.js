// Whether another computer has all of a file, asked of it just now: before
// a copy here goes. It's asked of a server in a folder, and of my own home
// server.
//
// Two ways to ask. For showing, what's written down is enough. Before
// anything is deleted (sure), the other computer reads every piece of the
// file from its disk and checks that it is what it should be, so a disk that
// has gone bad doesn't say yes (proofs/Room.lean, `hasAll`).

import crypto from 'node:crypto'

const HAS_MS = 15e3 // without a word from it, it isn't counted on
const READING_MS = 5e3 // how often it says it's still reading
const HAS_AT_ONCE = 300 // files
const READ_AT_ONCE = 4 // files being read through for others at one time

export class Whether {
  _watchWhether () {
    this._asking = new Map() // question -> { of, more(), end(ids) }
    this._reading = 0
    this.engine.on('signal', (space, from, data) => { if (data?.has || data?.hasAll || data?.reading) this._heardHas(space, from, data).catch((err) => this.emit('error', err)) })
  }

  // Of these uploaded files, which k has all of, as they are on this
  // computer: a relay by its pieces' names, a server as anyone in the folder
  // would ask another, the home server in my Drive.
  async hasNow (k, docIds, { sure = false } = {}) {
    if (k.how === 'sealed' || k.still) {
      const out = new Set()
      for (const id of docIds) if (await this.relays?.checkAll(id, k.key).catch(() => false)) out.add(id)
      return out
    }
    const spaces = new Map()
    for (const id of docIds) {
      const v = this.uploads._current(id)
      // (Changes still on their way: it may not know of this version.)
      if (!v || (k.how === 'full' && this.engine.status(id)?.pending)) continue
      const space = k.how === 'home' ? this.indexId : this.files.get(id).space || id
      if (!spaces.has(space)) spaces.set(space, [])
      spaces.get(space).push([id, v.id])
    }
    const to = k.how === 'home' ? { userId: this.identity.userId, deviceId: k.key } : { userId: k.server }
    const each = sure ? 1 : HAS_AT_ONCE
    const out = new Set()
    for (const [space, all] of spaces) for (let i = 0; i < all.length; i += each) for (const id of await this._askHas(space, to, all.slice(i, i + each), sure)) out.add(id)
    return out
  }

  _askHas (space, to, files, sure) {
    return new Promise((resolve) => {
      const n = crypto.randomBytes(8).toString('hex')
      const end = (ids) => { clearTimeout(timer); this._asking.delete(n); resolve(ids) }
      const wait = () => { const t = setTimeout(() => end([]), HAS_MS); t.unref?.(); return t }
      let timer = wait()
      this._asking.set(n, { of: to, more: () => { clearTimeout(timer); timer = wait() }, end: (ids) => end(files.map(([id]) => id).filter((id) => ids.includes(id))) })
      if (!this.engine.signal(space, { has: files, n, sure }, to)) end([])
    })
  }

  // (from is who the line was proved to be to: core/sync.js.)
  async _heardHas (space, from, { has, hasAll, reading, n, sure }) {
    if (hasAll || reading) {
      const asked = this._asking.get(n)
      if (asked?.of.userId !== from.userId || (asked.of.deviceId && asked.of.deviceId !== from.deviceId)) return
      if (reading) asked.more()
      else if (Array.isArray(hasAll)) asked.end(hasAll)
      return
    }
    const home = space === this.indexId && from.userId === this.identity.userId
    if (!Array.isArray(has) || !(home ? this.isHome : this._keptFor(space).some((k) => k.server === this.identity.userId))) return
    const answer = (data) => this.engine.signal(space, { ...data, n: String(n).slice(0, 32) }, { userId: from.userId, deviceId: from.deviceId })
    let mine = has.slice(0, sure ? 1 : HAS_AT_ONCE).filter((x) => Array.isArray(x)).filter(([id, version]) => {
      const e = this.files.get(id)
      return e?.type === 'file' && (home || (e.space || id) === space) && this.uploads._current(id)?.id === version && this.uploads.status(id).ready
    })
    if (sure && mine.length) {
      if (this._reading >= READ_AT_ONCE) return
      this._reading++
      const still = setInterval(() => answer({ reading: true }), READING_MS)
      try { if (!await this.uploads.whole(mine[0][0])) mine = [] } finally { this._reading--; clearInterval(still) }
    }
    if (!this.stopped) answer({ hasAll: mine.map(([id]) => id) })
  }
}
