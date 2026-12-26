// Recovery: getting back in with a recovery key. The key opens either of two
// things, and both are kept up to date once it's made:
//
//   a file     your whole Drive (identity, folders and every file)
//   a safe     your identity and the list of your files, left sealed on your
//              always-on computers (core/safe.js). They have the files
//              already, so the key alone, and no file, is enough.
//
// Without it, losing your only computer means losing your identity: you can
// no longer manage files you own, and files nobody else had are gone. With
// it, a new computer becomes you again: it gets your files as they were at
// the last backup, and anything newer arrives from your collaborators and
// your always-on computers.
//
// The recovery key is made for you (25 characters, about 125 bits), not
// chosen, so it can't be guessed. For the file you need both, so it
// can live somewhere ordinary (a USB stick, a cloud folder) while the
// key lives on paper or in a password manager. Once made, the backup is kept
// up to date once a day while commonplace runs. The key that locks it is kept
// on this computer next to your identity, which already lives there, so this
// adds nothing an intruder on this computer couldn't take anyway.
//
// File format: "commonplace-backup 1\n" + JSON header line (scrypt salt and
// parameters, nothing else) + AES-256-GCM sealed, gzipped JSON of the Drive.

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { EventEmitter } from 'node:events'
import * as Y from 'yjs'
import { seal, open, FileStore, bundleForNewComputer, findSafe, isDocId, safeKeys, sealSafe } from '@commonplace/core'
import { installStaged } from './move.js'

const MAGIC = 'commonplace-backup 1\n'
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford base32: no I, L, O, U
const KDF = { N: 1 << 15, r: 8, p: 1 }
const DAY = 24 * 3600e3
const SETTINGS = 'backup.json'

// ---- the recovery key -----------------------------------------------------------

export function newRecoveryKey () {
  const bytes = crypto.randomBytes(25)
  const chars = [...bytes].map((b) => ALPHABET[b & 31]).join('')
  return chars.match(/.{5}/g).join('-')
}

// Forgiving about how it was typed: case, spaces, dashes, O for 0, I or L for 1.
export function normalizeRecoveryKey (text) {
  const clean = String(text || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  return clean.length === 25 && [...clean].every((c) => ALPHABET.includes(c)) ? clean : null
}

function deriveKey (recoveryKey, salt, kdf = KDF) {
  const clean = normalizeRecoveryKey(recoveryKey)
  if (!clean) throw new Error($t('A recovery key has 25 letters and numbers, such as ABCDE-12345-…'))
  return crypto.scryptSync(clean, salt, 32, { ...kdf, maxmem: 256 * kdf.N * kdf.r })
}

// ---- writing and reading -------------------------------------------------------

// payload: what Drive.exportForMove returns.
export function writeBackupFile (file, payload, { key, salt, kdf = KDF }) {
  const body = zlib.gzipSync(Buffer.from(JSON.stringify({ ...payload, createdAt: Date.now() })))
  const header = JSON.stringify({ salt: salt.toString('hex'), kdf })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, Buffer.concat([Buffer.from(MAGIC + header + '\n'), seal(key, body)]), { mode: 0o600 })
  fs.renameSync(tmp, file) // never leave a half-written backup in place of a good one
}

export function readBackupFile (file, recoveryKey) {
  const raw = fs.readFileSync(file)
  const nl = raw.indexOf(10, MAGIC.length)
  if (raw.subarray(0, MAGIC.length).toString() !== MAGIC || nl < 0) throw new Error($t('This isn’t a commonplace backup.'))
  const header = JSON.parse(raw.subarray(MAGIC.length, nl).toString())
  const kdf = { N: Number(header.kdf?.N), r: Number(header.kdf?.r), p: Number(header.kdf?.p) }
  if (!(kdf.N >= 1024 && kdf.N <= 1 << 20 && kdf.r >= 1 && kdf.r <= 32 && kdf.p >= 1 && kdf.p <= 16)) throw new Error($t('This backup is damaged.'))
  const salt = Buffer.from(header.salt, 'hex')
  const key = deriveKey(recoveryKey, salt, kdf)
  const plain = open(key, raw.subarray(nl + 1))
  if (!plain) throw new Error($t('This recovery key doesn’t match the backup. Check it and try again.'))
  const payload = JSON.parse(zlib.gunzipSync(plain).toString())
  if (!payload.identity?.userId || !payload.index || !Array.isArray(payload.docs)) throw new Error($t('This backup is incomplete.'))
  return { payload, lock: { key, salt } }
}

// Makes this computer's (empty) data folder into the Drive from a backup.
// With protection on, the recovery key also puts this computer in the list.
export async function restoreBackup ({ payload, dataDir, beforeInstall, recoveryKey = null }) {
  const staging = path.join(dataDir, `.restoring-${Date.now()}`)
  try {
    const store = new FileStore(path.join(staging, 'files'))
    let count = 0
    for (const doc of payload.docs) {
      if (!isDocId(doc.docId)) continue
      store.importDoc(doc.docId, doc.files)
      count++
    }
    const { bundle, device } = bundleForNewComputer(payload.identity, normalizeRecoveryKey(recoveryKey))
    await installStaged({ staging, dataDir, identity: bundle, index: payload.index, device, beforeInstall })
    if (!count) { const index = new Y.Doc(); Y.applyUpdate(index, Buffer.from(payload.index, 'base64')); count = [...index.getMap('files').values()].filter((e) => e.type && !['share', 'folder', 'org', 'chat', 'talk', 'notes'].includes(e.type) && !e.trashedAt).length }
    return { count, userId: payload.identity.userId, createdAt: payload.createdAt }
  } catch (err) {
    fs.rmSync(staging, { recursive: true, force: true })
    throw err
  }
}

// What an always-on computer holds for this recovery key, for restoreBackup;
// null if none was found. The files themselves come from it afterwards.
export async function findInSafe (recoveryKey, options) {
  const clean = normalizeRecoveryKey(recoveryKey)
  if (!clean) throw new Error($t('A recovery key has 25 letters and numbers, such as ABCDE-12345-…'))
  const found = await findSafe(clean, options)
  if (!found) return null
  const payload = JSON.parse(zlib.gunzipSync(found.bytes).toString())
  if (!payload.identity?.userId || !payload.index) throw new Error($t('This backup is incomplete.'))
  return { payload: { ...payload, docs: [], createdAt: found.at }, safe: safeKeys(clean) }
}

// ---- keeping one backup up to date --------------------------------------------

export class Backups extends EventEmitter {
  constructor ({ drive, dataDir }) {
    super()
    this.drive = drive
    this.file = path.join(dataDir, SETTINGS)
    this.settings = null
    try { this.settings = JSON.parse(drive.store.readBeside(this.file).toString('utf8')) } catch {}
    this.timer = setInterval(() => this.refreshIfDue(), 3600e3)
    this.timer.unref?.()
    setTimeout(() => this.refreshIfDue(), 60e3).unref?.()
    // (As soon as one's there, or added.)
    this._onRelay = () => this.leave().catch(() => {})
    drive.relays?.on('connected', this._onRelay)
  }

  // file: where it is and when it was written, or null. safes: my always-on
  // computers, and when each was last left a way back in.
  status () {
    const s = this.settings
    if (!s) return { on: false, safes: [] }
    return {
      on: true,
      path: s.path || null,
      lastAt: s.lastAt || null,
      error: s.error || null,
      safes: s.safe ? this.drive.alwaysOn().map((c) => ({ key: c.key, name: c.name, at: s.left?.[c.key] || null })) : []
    }
  }

  // Makes a recovery key, which is returned once and never stored: only what
  // comes from it is. It opens a backup in `file`, if one is given, and what's
  // left on my always-on computers, now and as they're added.
  create (file = null) {
    const recoveryKey = newRecoveryKey()
    const salt = crypto.randomBytes(16)
    const key = deriveKey(recoveryKey, salt)
    if (file) writeBackupFile(file, this.drive.exportForMove(), { key, salt })
    this._save({ path: file, userId: this.drive.identity.userId, salt: salt.toString('hex'), key: key.toString('hex'), lastAt: file ? Date.now() : null, error: null, safe: safeKeys(normalizeRecoveryKey(recoveryKey)), left: {} })
    this.leave()
    return { recoveryKey, path: file }
  }

  // Also keeps a file, opened by the same recovery key.
  addFile (file) {
    this._save({ ...this.settings, path: file, lastAt: 0, error: null })
    return this.refresh()
  }

  // Leaves the way back in on each of my always-on computers that's there
  // and hasn't had it today (again: whatever it had).
  async leave ({ again = false } = {}) {
    const s = this.settings
    if (!s?.safe || this.leaving || s.userId !== this.drive.identity.userId) return
    this.leaving = true
    try {
      for (const { key, online } of this.drive.alwaysOn()) {
        if (!online || (!again && Date.now() - (this.settings?.left?.[key] || 0) < DAY)) continue
        const { identity, index } = this.drive.exportForMove({ files: false })
        const blob = sealSafe(s.safe, zlib.gzipSync(Buffer.from(JSON.stringify({ identity, index }))))
        // (One that's too old to know how, or full, is tried again later.)
        try { await this.drive.askAlwaysOn(key, 'safe', { topic: s.safe.topic, box: s.safe.box, blob: blob.toString('base64') }) } catch { continue }
        if (this.settings?.safe?.box === s.safe.box) this._save({ ...this.settings, left: { ...this.settings.left, [key]: Date.now() } })
      }
    } finally { this.leaving = false }
  }

  // After restoring from a backup: keep that same file up to date, still
  // opened by the same recovery key.
  adopt (file, { key, salt }, recoveryKey) {
    this._save({ path: file, userId: this.drive.identity.userId, salt: salt.toString('hex'), key: key.toString('hex'), lastAt: 0, error: null, safe: safeKeys(normalizeRecoveryKey(recoveryKey)), left: {} })
  }

  // The same after getting back in with the key alone.
  adoptKey (recoveryKey) {
    const salt = crypto.randomBytes(16)
    this.adopt(null, { key: deriveKey(recoveryKey, salt), salt }, recoveryKey)
  }

  // Whether `recoveryKey` is the one this backup was made with.
  matches (recoveryKey) {
    const s = this.settings
    if (!s) return false
    try { return crypto.timingSafeEqual(deriveKey(recoveryKey, Buffer.from(s.salt, 'hex')), Buffer.from(s.key, 'hex')) } catch { return false }
  }

  // Writes the backup again now (same file, same recovery key).
  refresh () {
    const s = this.settings
    if (!s) return this.status()
    // Never write a different identity over someone's backup (say, after
    // this computer was signed out and started fresh).
    if (s.userId !== this.drive.identity.userId) { this.stop(); return this.status() }
    this.leave({ again: true })
    if (!s.path) return this.status()
    try {
      writeBackupFile(s.path, this.drive.exportForMove(), { key: Buffer.from(s.key, 'hex'), salt: Buffer.from(s.salt, 'hex') })
      this._save({ ...s, lastAt: Date.now(), error: null })
    } catch (err) {
      this._save({ ...s, error: $t('Couldn’t write the backup: {message}', { message: err.message }) })
    }
    return this.status()
  }

  refreshIfDue () {
    if (this.settings?.path && !(Date.now() - (this.settings.lastAt || 0) < DAY)) this.refresh()
    else this.leave()
  }

  // Stops keeping the backup. The file itself is left where it is; what's on
  // my always-on computers goes, from those that are there.
  stop () {
    const { safe, userId } = this.settings || {}
    if (safe && userId === this.drive.identity.userId) for (const { key, online } of this.drive.alwaysOn()) if (online) this.drive.askAlwaysOn(key, 'safe', {}).catch(() => {})
    this.settings = null
    fs.rmSync(this.file, { force: true })
    this.emit('changed', this.status())
  }

  destroy () { clearInterval(this.timer); this.drive.relays?.off('connected', this._onRelay) }

  _save (s) {
    this.settings = s
    this.drive.store.writeBeside(this.file, JSON.stringify(s))
    this.emit('changed', this.status())
  }
}
