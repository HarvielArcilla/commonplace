// A passphrase for commonplace on this computer. Everything commonplace
// keeps here (files, and the identity) is encrypted with one storage key.
// That key is usually in the system's keychain, open to whoever is signed in
// to the computer. With a passphrase it's only in lock.json, sealed under
// it, so without the passphrase nothing here can be read by anyone.
//
// There's no other way in: a forgotten passphrase means restoring from a
// backup, with the recovery key.

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { seal, open, writeSaved } from '@commonplace/core'

const KDF = { N: 1 << 17, r: 8, p: 1, maxmem: 1 << 28 }
export const MIN_PASSPHRASE = 8
export const IDLE_MINUTES = [0, 1, 5, 15, 30, 60]

const derive = (passphrase, salt) => new Promise((resolve, reject) => crypto.scrypt(String(passphrase).normalize('NFKC'), Buffer.concat([Buffer.from('commonplace/v1/lock|'), salt]), 32, KDF, (err, key) => (err ? reject(err) : resolve(key))))

export class Lock {
  constructor (dir) {
    this.file = path.join(dir, 'lock.json')
    this.misses = 0
  }

  _read () { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')) } catch (err) { if (err.code === 'ENOENT') return null; throw err } }
  _write (data) {
    writeSaved(this.file, data, { mode: 0o600 })
  }

  get on () { return fs.existsSync(this.file) }
  get idleMinutes () { const n = this._read()?.idleMinutes; return IDLE_MINUTES.includes(n) ? n : 15 }
  setIdleMinutes (n) { const d = this._read(); if (d && IDLE_MINUTES.includes(n)) this._write({ ...d, idleMinutes: n }) }

  // The storage key, or null when that isn't the passphrase. (After a few
  // misses in a row each try waits a little longer.)
  async unlock (passphrase) {
    const d = this._read()
    if (!d) throw new Error($t('No passphrase is set on this computer.'))
    if (this.misses >= 5) await new Promise((resolve) => setTimeout(resolve, Math.min(30, 2 ** (this.misses - 5)) * 1000))
    const key = open(await derive(passphrase, Buffer.from(d.salt, 'base64')), Buffer.from(d.box, 'base64'))
    this.misses = key ? 0 : this.misses + 1
    return key
  }

  // Seals the key under a passphrase, and checks it opens again before
  // anyone lets go of the key's other copy.
  async set (passphrase, key, { idleMinutes = 15 } = {}) {
    if (String(passphrase || '').length < MIN_PASSPHRASE) throw new Error($t('Use at least {MINPASSPHRASE} characters.', { MINPASSPHRASE: MIN_PASSPHRASE }))
    const salt = crypto.randomBytes(16)
    this._write({ version: 1, salt: salt.toString('base64'), box: seal(await derive(passphrase, salt), key).toString('base64'), idleMinutes })
    this.misses = 0
    if (!(await this.unlock(passphrase))?.equals(key)) throw new Error($t('The passphrase couldn’t be set.'))
  }

  remove () { fs.rmSync(this.file, { force: true }) }
}
