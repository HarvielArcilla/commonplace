// Whether the home server on this computer runs with nobody signed in
// (home-alone.js), turned on and off. It takes two things: the system told to
// start it (at-boot.js), and a copy of the storage key it can read without
// the keychain. Without the second the first does nothing, so that one goes
// first when it's turned off, whatever the system says to the rest.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import { readSaved, writeSaved, writeWhole } from '@commonplace/core/whole'
import { install, uninstall, whyNot } from './at-boot.js'
import { KEY_FILE, readKey } from './home-alone.js'

export class StartsAlone {
  // dir: commonplace's folder. program(): how the system starts it, or null
  // when it can't (a clone). key(): the storage key. locked(): whether
  // there's a passphrase.
  constructor ({ dir, program, key, locked }) {
    Object.assign(this, { dir, program, key, locked })
    this.keyFile = path.join(dir, KEY_FILE)
    this.file = path.join(dir, 'alone.json')
  }

  get on () { return Boolean(readKey(this.dir)) }

  // stale: what the system was told to start isn't where commonplace is now.
  async state () {
    const program = this.program()
    return {
      on: this.on,
      stale: this.on && JSON.stringify(readSaved(this.file)?.program) !== JSON.stringify(program),
      why: program ? await whyNot() : $t('This needs an installed copy of commonplace.')
    }
  }

  async set (on) {
    if (!on) {
      fs.rmSync(this.keyFile, { force: true })
      fs.rmSync(this.file, { force: true })
      await uninstall().catch(() => {}) // (left there, it finds no key and ends)
      return
    }
    const { why } = await this.state()
    if (why) throw new Error(why)
    if (this.locked()) throw new Error($t('This isn’t available with a passphrase, since only you know it.'))
    const had = this.on
    const program = this.program()
    writeWhole(this.keyFile, this.key().toString('base64'), { mode: 0o600 })
    try { await install(program, { dir: this.dir }) } catch (err) { if (!had) fs.rmSync(this.keyFile, { force: true }); throw err }
    writeSaved(this.file, { program })
  }
}
