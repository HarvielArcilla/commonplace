// Always-on computers, for the app (Settings → Always-on computers): this
// computer as one (the same thing `commonplace --server` runs, inside the
// app), and the ones it's paired with (drive/parts/always-on.js).
// What keeps commonplace running meanwhile is in stays-on.js.

import { $t } from '@commonplace/words'
import { randomBytes } from 'node:crypto'
import { AlwaysOn, LIMIT_GB, cleanGB } from '@commonplace/server'

export class HereAlwaysOn {
  // read(), write(patch): the app's settings. drive(): the open Drive.
  // ask(question): asks whoever's here whether two screens show the same
  // words (WordsAsker).
  constructor ({ dir, read, write, swarm, apps, version, storageKey, drive, ask, changed }) {
    Object.assign(this, { dir, read, write, swarm, apps, version, storageKey, drive, ask, changed })
    this.box = null
  }

  get on () { return Boolean(this.box) }

  settings () {
    const s = this.read().alwaysOn || {}
    return { on: Boolean(s.on), reads: Boolean(s.reads), limitGB: cleanGB(s.limitGB) }
  }

  // As it was left.
  async resume () { if (this.settings().on) await this._start() }

  async set (patch) {
    const next = { ...this.settings() }
    for (const k of ['on', 'reads']) if (k in patch) next[k] = Boolean(patch[k])
    if ('limitGB' in patch) next.limitGB = cleanGB(patch.limitGB)
    // (Refused while someone has full copies here, so before it's kept.)
    if (this.box && ('reads' in patch || 'limitGB' in patch || 'name' in patch)) await this.box.set({ reads: next.reads, limitGB: next.limitGB, ...(patch.name ? { name: patch.name } : {}) })
    this.write({ alwaysOn: next })
    if (next.on && !this.box) await this._start()
    if (!next.on && this.box) await this.stop({ leaving: true })
    this.changed()
    return this.state()
  }

  async _start () {
    const { reads, limitGB } = this.settings()
    const box = new AlwaysOn({ dir: this.dir, name: this.drive()?.device.name, reads, limitGB, swarm: this.swarm, apps: this.apps, version: this.version, storageKey: this.storageKey(), shows: () => !this.drive()?.network.get().relaysOnly, log: (line) => console.log('[always-on]', line) })
    await box.start()
    await box.set({ reads, limitGB })
    box.on('changed', () => this.changed())
    this.box = box
    this.meetDrive()
  }

  // The Drive open here uses it too, in memory, and looks after it.
  meetDrive () {
    const drive = this.drive()
    if (!this.box || !drive) return
    drive.useLocalRelay(this.box.relay)
    if (!drive.mineMap.has(this.box.relay.key)) drive.addAlwaysOn(this.box.addPerson({ name: drive.identity.name, userId: drive.identity.userId }).given)
  }

  // leaving: it was turned off, not just quit: nothing of mine counts on it.
  async stop ({ leaving = false } = {}) {
    const box = this.box
    this.box = null
    if (!box) return
    if (leaving) await this.drive()?.removeAlwaysOn(box.relay.key)
    this.drive()?.useLocalRelay(null)
    await box.stop()
  }

  showCode () {
    if (!this.box) throw new Error($t('Turn on “Keep files for others” first.'))
    const { box } = this
    box.showCode({
      allow: async (who, words) => {
        const asked = this.ask({ about: 'here', name: who.name, words })
        const gone = () => { if (!box.code?.met) asked.over() }
        box.on('changed', gone)
        try { return await asked.answer } finally { box.off('changed', gone) }
      }
    })
    return this.state()
  }

  hideCode () { this.box?.hideCode(); return this.state() }

  forgetPerson (id) { this.box?.forgetPerson(String(id)); return this.state() }

  state () {
    const { on, reads, limitGB } = this.settings()
    const { box } = this
    return {
      on: on && Boolean(box),
      reads,
      limitGB,
      limits: LIMIT_GB,
      ...(box ? { ...box.status(), people: box.others(this.drive()?.identity.userId), key: box.relay.key, code: box.code ? { code: box.code.code, expiresAt: box.code.expiresAt, met: Boolean(box.code.met) } : null } : {})
    }
  }
}

// Asking whoever's at this computer whether two screens show the same three
// words. The window draws the question (renderer/always-on-view.js).
export class WordsAsker {
  constructor ({ send, show }) {
    this.send = send
    this.show = show
    this.open = new Map() // id -> { question, done }
  }

  // Returns { answer: a promise of true or false, over() }.
  ask (question) {
    const id = randomBytes(6).toString('hex')
    let done
    const answer = new Promise((resolve) => { done = resolve })
    const end = (yes) => { if (this.open.delete(id)) { this.send('words:over', id); done(yes) } }
    this.open.set(id, { question, end })
    this.show()
    this.send('words:ask', { id, ...question })
    return { answer, over: () => end(false) }
  }

  answer (id, yes) { this.open.get(String(id))?.end(Boolean(yes)) }

  // (A window opened, or reloaded, while something was being asked.)
  waiting () { return [...this.open].map(([id, { question }]) => ({ id, ...question })) }
}
