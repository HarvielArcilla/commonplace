// My home server: one of my own computers that stays on and keeps everything
// in my Drive, so my others can let go of what they aren't using, and so my
// files can be reached, and people let in, while the others are off.
//
// It's me, not somebody else: it has my identity and my Drive like any
// computer of mine, so it already sends what's asked of it and takes edits.
// Being the home server only means that
//
//   - it takes every file one of my computers has (HAVE), whatever its size.
//     Limits are for what other people send;
//   - it never lets go of anything to save space (room.js);
//   - my other computers count on it: one of them moves its copy of a file
//     off once this one has read all of its own (whether.js).
//
// It's said in my index, by the computer itself (devices: home), so it takes
// nothing to turn on, and nothing to turn off: every file stays where it is.
// Somebody else's computer, or a rented one, is a relay (always-on.js).
//
// On the network it keeps one address (homeKeys), so that my others can go
// straight to it, also when they meet nobody else (relaysOnly, network.js).

import { $t } from '@commonplace/words'
import { addressFrom, isHex64, readSaved, writeSaved } from '@commonplace/core'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { formatBytes } from '../files.js'

export const HAVE = 'have' // in my index, of a file: the version one of my computers has, all of it

// The address of a computer that's the home server, or null on any other.
// (Those have a new one each time commonplace starts.)
const addressFile = (dataDir) => path.join(dataDir, 'home.json')
export function homeKeys (dataDir) {
  const s = readSaved(addressFile(dataDir))
  return isHex64(String(s?.seed)) ? addressFrom(Buffer.from(s.seed, 'hex')) : null
}

export class HomeServer {
  _watchHome () {
    let was = ''
    this.devicesMap.observe(() => {
      this._homes = null
      const now = JSON.stringify([this.isHome, this.homes().map((h) => [h.id, h.peers]), this._computers().length > 1])
      if (now === was || this.stopped) return
      was = now
      queueMicrotask(() => { if (!this.stopped) { this._meetHomes(); this.uploads.decideAll(); this.uploads.room.tidy().catch((err) => this.emit('error', err)); this.emit('home') } })
    })
  }

  // (Under the name of my index: a line to each, kept.)
  _meetHomes () { if (this.transport) this._meet(this.indexId, this.homes().flatMap((h) => h.peers)) }

  _computers () { return [...this.devicesMap].filter(([, d]) => d && !d.unlinked && this._computerStatus(d) !== 'removed') }

  get isHome () { return Boolean(this.devicesMap.get(this.device.id)?.home) }

  // The others of mine that are: [{ id, name, online, full, lastSeenAt, peers }].
  // (Asked for every file in a list: worked out once a turn.)
  homes () {
    if (!this._homes) { this._homes = this._findHomes(); queueMicrotask(() => { this._homes = null }) }
    return this._homes
  }

  _findHomes () {
    if (this.isHome) return []
    const online = new Set((this.engine.status(this.indexId)?.devices || []).map((d) => d.id))
    return this._computers().filter(([id, d]) => d.home && id !== this.device.id)
      .map(([id, d]) => ({ id, name: this._calledOf(d), online: online.has(id), full: Boolean(d.home.full), lastSeenAt: d.lastSeenAt || null, peers: (Array.isArray(d.home.peers) ? d.home.peers : []).filter((p) => isHex64(String(p))).slice(0, 2) }))
  }

  // Makes this computer the home server (in place of another, if there was
  // one), or stops. Nothing is deleted anywhere either way.
  setHomeServer (on) {
    if (Boolean(on) === this.isHome) return
    if (on && !homeKeys(this.dataDir)) writeSaved(addressFile(this.dataDir), { seed: crypto.randomBytes(32).toString('hex') }, { mode: 0o600 })
    if (!on) fs.rmSync(addressFile(this.dataDir), { force: true })
    this.index.transact(() => {
      if (on) for (const { id } of this.homes()) this.devicesMap.set(id, { ...this.devicesMap.get(id), home: null })
      this.devicesMap.set(this.device.id, { ...this.devicesMap.get(this.device.id), home: on ? { since: Date.now(), full: false, peers: this._addresses() } : null })
    }, 'local')
  }

  // Where this computer is now, and will be once it's started again.
  _addresses () { return this.transport ? [...new Set([this.transport.key, homeKeys(this.dataDir)?.publicKey.toString('hex')])].filter(Boolean) : [] }

  // Files it should have and hasn't yet: { files, bytes, full, problem }.
  homeStatus () {
    const missing = [...this.files.values()].filter((e) => e.type === 'file' && e[HAVE] && !this.uploads.status(e.docId).ready)
    const bytes = missing.reduce((n, e) => n + (this.uploads.status(e.docId).size || 0), 0)
    const free = this.uploads.freeBytes()
    const full = missing.some((e) => this.uploads.status(e.docId).hold === 'space')
    return { on: this.isHome, since: this.devicesMap.get(this.device.id)?.home?.since || null, missing: missing.length, bytes, free, full, counting: this._computers().filter(([id, d]) => id !== this.device.id && d.away).map(([id, d]) => ({ id, name: this._calledOf(d), files: d.away })) }
  }

  // What my other computers are told of this one: that it's full, or how
  // many files it has only through the home server.
  _sayHome () {
    const d = this.devicesMap.get(this.device.id)
    if (!d || d.unlinked) return
    const home = d.home ? { ...d.home, full: this.homeStatus().full, peers: this._addresses() } : null
    const away = this.isHome ? 0 : Object.keys(this.uploads.state.moved).filter((id) => this.files.has(id) && this.devicesMap.has(this.uploads.state.moved[id].to)).length
    if (JSON.stringify([home, away]) !== JSON.stringify([d.home || null, d.away || 0])) this.devicesMap.set(this.device.id, { ...d, home, away })
  }

  // One of my computers has all of this version: said once, by whichever
  // is first. (Only my computers write in my index, so nobody else can have
  // the home server take something.)
  _haveAll (docId, version) {
    if (this._computers().length > 1 && this.files.get(docId)?.[HAVE] !== version) this._patch(docId, { [HAVE]: version })
  }

  // Before a computer is taken off my list: what may be only on it, which is
  // whatever one of mine has, isn't here, and isn't on a home server that
  // stays or on a relay. Its copy goes with it, so that has to be here first.
  onlyOn (id) {
    if (this.homes().some((h) => h.id !== id && !h.full)) return []
    return [...this.files.values()].filter((e) => e.type === 'file' && e[HAVE] && !this.uploads.status(e.docId).ready && !this.mineMap.has(this.uploads.state.moved[e.docId]?.to)).map((e) => e.docId)
  }

  mustNotLoseWith (id) {
    const ids = this.onlyOn(id)
    if (!ids.length) return
    const bytes = ids.reduce((n, x) => n + (this.uploads.status(x).size || 0), 0)
    throw Object.assign(new Error($t('{name} may have the only copy of {n, plural, one {# file} other {# files}} ({bytes}). Download {n, plural, one {it} other {them}} to this computer first.', { name: this._calledOf(this.devicesMap.get(id)), n: ids.length, bytes: formatBytes(bytes) })), { code: 'AWAY', ids })
  }
}
