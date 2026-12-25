// An always-on computer: any computer running this, from the app (Settings →
// Always-on computers) or with no window (commonplace --server). It keeps
// files for the people it's been paired with, two ways, folder by folder:
//
//   sealed   as a relay (relay.js): encrypted copies it can't read
//   full     as a member of the folder, with an identity and a Drive of its
//            own: it can read what it keeps, and lets people in and hands out
//            keys while whoever owns the folder is away
//
// Full copies are only possible where it was turned on (reads).
//
// Setting one up is a meeting by code (core/meeting.js): it shows a code,
// the code is typed in someone's app, both show the same three words, and
// the app is given the relay's address, this computer's identity, and a
// token to ask things of it with. Everyone who has paired with it looks
// after it. Nothing of anyone's is on it before that, so a stolen code gives
// away nothing; and the app gives it nothing until the words were found to
// match.
//
// On disk: always-on.json (its name, limits and who looks after it, their
// tokens hashed), relay/ and drive/.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { deriveDocKeys, newMeetingCode, offerMeeting, readSaved, writeSaved } from '@commonplace/core'
import { Drive } from '@commonplace/drive'
import { RelayServer, loadKeyPair } from './relay.js'

const GB = 1024 ** 3
export const LIMIT_GB = { default: 50, min: 1, max: 100000 }
const CODE_MS = 3600e3
export const cleanGB = (n) => Math.min(LIMIT_GB.max, Math.max(LIMIT_GB.min, Math.round(Number(n) || LIMIT_GB.default)))
const cleanName = (s, or) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40) || or
const hash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex')

// Everything in the folders it's given arrives by itself, whatever its size
// and however many at once: it's there to keep them. (Free space on its disk
// is kept to all the same.)
const KEEPS_ALL = {
  autoBytes: 4 * GB,
  maxFileBytes: 4 * GB,
  askRisky: false,
  personDailyBytes: 1024 * GB,
  dailyBytes: 1024 * GB,
  folderFilesPerDay: 100000,
  docGuardBytes: 100 * GB,
  ownDocGuardBytes: 100 * GB,
  othersDocsBytes: 10 * 1024 * GB
}

export class AlwaysOn extends EventEmitter {
  // swarm(): options for a network connection (it uses a few). apps: the
  // file types a full copy understands. storageKey: what its Drive's disk is
  // sealed with (a file beside it, without one).
  constructor ({ dir, name = 'Always-on computer', reads = false, limitGB = LIMIT_GB.default, swarm = () => ({}), lan = true, apps = [], version = null, storageKey = null, policy = {}, log = () => {} }) {
    super()
    this.dir = dir
    this.swarm = swarm
    this.lan = lan
    this.apps = apps
    this.version = version
    this.storageKey = storageKey
    this.policy = { ...KEEPS_ALL, ...policy }
    this.log = log
    this.file = path.join(dir, 'always-on.json')
    this.saved = { name: cleanName(name, 'Always-on computer'), reads: Boolean(reads), limitGB: cleanGB(limitGB), people: [], keeps: {} }
    Object.assign(this.saved, readSaved(this.file, {}))
    this.code = null // { code, expiresAt, met: { name, words } | null } while one's shown
    this.drive = null
  }

  get name () { return this.saved.name }
  get reads () { return this.saved.reads }

  async start () {
    fs.mkdirSync(this.dir, { recursive: true })
    this.startedAt = Date.now()
    this.relay = new RelayServer({ dir: path.join(this.dir, 'relay'), quotaBytes: this.saved.limitGB * GB, swarm: this.swarm(), answer: (token, op, args) => this._answer(token, op, args) })
    this.relay.on('connection', () => this.emit('changed'))
    await this.relay.start()
    for (const p of this.saved.people) if (p.safe) this.relay.waitUnder(p.safe.topic)
    if (this.saved.reads) await this._startDrive()
    this._save()
    return this
  }

  async stop () {
    this.stopped = true
    this.hideCode()
    await Promise.all([this.relay?.stop(), this.drive?.stop()])
    this.drive = null
  }

  // Changes its name, its limit, or whether it may keep full copies.
  async set ({ name, limitGB, reads } = {}) {
    if (name !== undefined) this.saved.name = cleanName(name, this.saved.name)
    if (limitGB !== undefined) { this.saved.limitGB = cleanGB(limitGB); this.relay.quotaBytes = this.saved.limitGB * GB }
    if (reads !== undefined && Boolean(reads) !== this.saved.reads) {
      if (!reads && Object.keys(this.saved.keeps).length) throw new Error('This computer is a server for people. They need to change that first.')
      this.saved.reads = Boolean(reads)
      if (reads) await this._startDrive()
      else { const d = this.drive; this.drive = null; await d?.stop() }
    }
    if (this.drive && this.drive.identity.name !== this.name) this.drive.setProfile({ name: this.name })
    this._save()
  }

  _save () {
    writeSaved(this.file, this.saved, { mode: 0o600 })
    this.emit('changed')
  }

  // ---- being paired -----------------------------------------------------------

  // Shows a new code, for one person, for an hour. allow({ name }, words)
  // asks whoever is at this computer, if anyone is.
  showCode ({ allow = async () => true } = {}) {
    this.hideCode()
    const stop = new AbortController()
    const shown = this.code = { code: newMeetingCode(), expiresAt: Date.now() + CODE_MS, met: null, stop }
    const told = (met) => { shown.met = met; if (this.code === shown) this.emit('changed') }
    offerMeeting({
      code: shown.code,
      swarm: this.swarm,
      lan: this.lan,
      signal: stop.signal,
      expiresIn: CODE_MS,
      mine: { kind: 'always-on', name: this.name, reads: this.reads },
      onStatus: (s) => { if (s.phase === 'gone') told(null) },
      onMeet: async (them, words) => {
        const who = { name: cleanName(them.name, 'Someone'), words }
        told(who)
        this.log(`${who.name} is setting this computer up. The same words show there: ${words.join(' ')}`)
        return allow(who, words)
      }
    }).then(async (link) => {
      const person = this._pair(link.them, link.send)
      // (Only once it has arrived: a line lost before then would leave
      // someone looking after this computer who can't.)
      const got = await Promise.race([new Promise((resolve) => link.onMessage((m) => resolve(m.t === 'got'))), link.closed.then(() => false)])
      if (!got) this.forgetPerson(person.id)
      else this.log(`Paired with ${person.name}.`)
      await link.close()
    }).catch((err) => { if (!stop.signal.aborted) this.log(err.message) })
      .finally(() => { if (this.code === shown) { this.code = null; this.emit('changed') } })
    this.emit('changed')
    return shown.code
  }

  hideCode () {
    const shown = this.code
    this.code = null
    shown?.stop.abort()
    if (shown) this.emit('changed')
  }

  _pair (them, send) {
    const { person, given } = this.addPerson(them)
    send({ t: 'yours', ...given })
    return person
  }

  // Someone who looks after it from now on, and what their app needs to.
  addPerson ({ name, userId } = {}) {
    const token = crypto.randomBytes(32).toString('base64url')
    const person = { id: crypto.randomBytes(6).toString('hex'), name: cleanName(name, 'Someone'), userId: /^[0-9a-f]{64}$/.test(userId) ? userId : null, token: hash(token), at: Date.now() }
    this.saved.people.push(person)
    this._save()
    return { person, given: { key: this.relay.key, token, ...this._self() } }
  }

  forgetPerson (id) {
    const gone = this.saved.people.find((p) => p.id === id)
    if (gone?.safe) this._safe(gone, {})
    this.saved.people = this.saved.people.filter((p) => p.id !== id)
    this._save()
  }

  // Who else looks after it, for the person whose computer it is.
  others (userId) { return this.saved.people.filter((p) => p.userId !== userId).map((p) => ({ id: p.id, name: p.name, at: p.at })) }

  // What this computer is, to those who look after it.
  _self () {
    return {
      name: this.name,
      reads: this.reads,
      server: this.drive ? { userId: this.drive.identity.userId, enc: this.drive.identity.encPublic, peer: this.drive.transport?.swarm.keyPair.publicKey.toString('hex') || null } : null
    }
  }

  // ---- what they ask of it -------------------------------------------------------

  async _answer (token, op, args) {
    const person = this.saved.people.find((p) => crypto.timingSafeEqual(Buffer.from(p.token), Buffer.from(hash(token))))
    if (!person) throw new Error('This computer no longer recognizes you. Pair with it again.')
    if (op === 'status') return this.status(person)
    if (op === 'set') { await this.set({ name: args.name, limitGB: args.limitGB }); return this.status(person) }
    if (op === 'code') { const code = this.code && !this.code.met ? this.code.code : this.showCode(); return { code, expiresAt: this.code.expiresAt } }
    if (op === 'keep') return this._keep(person, args)
    if (op === 'has') return { has: this._has(String(args.id), String(args.version)) }
    if (op === 'safe') return this._safe(person, args)
    if (op === 'drop') return this._drop(String(args.id))
    if (op === 'forget') { this.forgetPerson(args.id === undefined ? person.id : String(args.id)); return {} }
    throw new Error('This computer doesn’t support this action. It may need an update.')
  }

  // Someone's way back in (core/safe.js), in place of the one they left
  // before; or, with none, that one goes. It can't be opened here.
  _safe (person, { topic, box, blob }) {
    const was = person.safe
    const next = blob ? { topic: String(topic), box: String(box) } : null
    if (next) {
      if (!/^[0-9a-f]{64}$/.test(next.topic)) throw new Error('bad topic')
      this.relay.hold(next.box, Buffer.from(String(blob), 'base64'))
    }
    if (was && was.box !== next?.box) this.relay.hold(was.box, null)
    if (was?.topic !== next?.topic) {
      if (was) this.relay.waitUnder(was.topic, false)
      if (next) this.relay.waitUnder(next.topic)
    }
    if (next) person.safe = next; else delete person.safe
    this._save()
    return {}
  }

  status (person = null) {
    const { usedBytes, quotaBytes, full, boxes, connections } = this.relay.stats()
    return {
      ...this._self(),
      version: this.version,
      startedAt: this.startedAt,
      usedBytes,
      quotaBytes,
      full,
      boxes,
      connections,
      freeBytes: Number.isFinite(this.relay.free()) ? this.relay.free() : null,
      people: this.saved.people.map((p) => ({ id: p.id, name: p.name, at: p.at, me: p === person })),
      keeps: Object.keys(this.saved.keeps).map((id) => this._kept(id))
    }
  }

  // ---- full copies ------------------------------------------------------------

  async _startDrive () {
    const dir = path.join(this.dir, 'drive')
    fs.mkdirSync(dir, { recursive: true })
    // (The same address every time, so those who meet nobody but always-on
    // computers find it.)
    this.drive = new Drive({ dataDir: dir, apps: this.apps, swarm: { keyPair: loadKeyPair(dir), ...this.swarm() }, lan: this.lan, deviceName: this.name, policy: this.policy, appVersion: this.version, storageKey: this.storageKey })
    this.drive.on('error', (err) => this.log(`error: ${err.message}`))
    // Taken out of a folder: its copy goes.
    this.drive.on('access-ended', (id) => { if (this.saved.keeps[id]) this._drop(id).catch((err) => this.log(`error: ${err.message}`)) })
    if (this.drive.identity.name !== this.name) this.drive.setProfile({ name: this.name })
    this.drive.useLocalRelay(this.relay)
    await this.drive.start()
  }

  // Starts keeping a folder (or a file shared on its own) in full. Whoever
  // asks has made this computer a member of it already; its secret says
  // where to find it.
  _keep (person, { secret, title }) {
    if (!this.drive) throw new Error('This computer can only be a relay. You can allow it to be a server in its settings.')
    const raw = Buffer.from(String(secret || ''), 'base64')
    if (raw.length !== 32) throw new Error('This folder doesn’t exist.')
    const { docId } = deriveDocKeys(raw)
    this.drive.joinSpace(raw, { title: String(title || 'Shared folder').slice(0, 120) })
    if (!this.saved.keeps[docId]) { this.saved.keeps[docId] = { by: person.id, at: Date.now() }; this._save(); this.log(`Keeping one more folder, for ${person.name}.`) }
    return this._kept(docId)
  }

  // Whether all of an uploaded file is here, in this version.
  _has (id, version) {
    const v = this.drive?.files.get(id)?.type === 'file' && this.drive.uploads._current(id)
    return Boolean(v) && v.id === version && this.drive.uploads.status(id).ready
  }

  // Stops keeping it, and deletes what was kept.
  async _drop (id) {
    if (!this.saved.keeps[id]) return {}
    delete this.saved.keeps[id]
    this._save()
    const inIt = this._in(id)
    if (this.drive.files.has(id)) await this.drive.remove(id, { dismiss: false })
    for (const e of inIt) if (this.drive.files.has(e.docId)) await this.drive.remove(e.docId, { dismiss: false })
    this.log('Stopped keeping a folder, and deleted its copy.')
    return {}
  }

  // Everything in a space it keeps, folders inside it and what's in them
  // too; an organization's folders are in it.
  _in (id) {
    const { files, shared } = this.drive
    const tops = [id, ...[...files.values()].filter((e) => e.org === id).map((e) => e.docId)]
    return [...files.values()].filter((e) => e.docId !== id && tops.some((t) => t === e.docId || shared.within(t, e.docId)))
  }

  // How far along it is with one: whether it's in, how many files, how many
  // of them have still to arrive, and whether its own relay has it all too
  // (when it's to go back to that).
  _kept (id) {
    const d = this.drive
    if (!d) return { id, in: false, files: 0, waiting: 0, sealed: false }
    const inIt = this._in(id).filter((e) => e.type !== 'folder')
    const here = (e) => e.type && (e.type !== 'file' || d.uploads.status(e.docId).ready)
    return { id, in: Boolean(d.engine.access(id)?.role), files: inIt.filter((e) => e.type !== 'chat').length, waiting: inIt.filter((e) => !here(e)).length, sealed: [id, ...inIt.map((e) => e.docId)].every((x) => d.sealedOn(x, this.relay.key)) }
  }
}
