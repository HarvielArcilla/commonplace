// Being on the network: which files are looked for and waited under, the
// settings (Settings → Network), and why somebody can't be reached.

import { checkNetwork, checkTopics } from '@commonplace/core'

export class Meeting {
  // What the settings show: the saved values, whether something passed in
  // at start (COMMONPLACE_BOOTSTRAP) overrides them, and what's connected.
  networkInfo () {
    const t = this.transport
    return {
      ...this.network.get(),
      overridden: this.networkOverridden,
      remembered: t?.remembered || 0,
      connections: t?.peerCount || 0,
      lan: this.lan ? true : false,
      // Files others have that no always-on computer keeps: with relaysOnly
      // on, they sync only on this network.
      withoutRelay: this.list().filter((f) => f.members?.length > 1 && !f.kept.length).length
    }
  }

  async setNetwork (patch) {
    const now = this.network.set(patch)
    await this.transport?.setRelaysOnly(now.relaysOnly)
    this._changed()
    return now
  }

  forgetNetworkNodes () { this.transport?.forgetNodes() }
  _shouldSync (entry) {
    if (entry.held) return false
    return entry.syncMode !== 'open' || this._open.has(entry.docId)
  }

  _applyActive (docId) {
    const entry = this.files.get(docId)
    if (!entry) return
    const active = this._shouldSync(entry)
    this.engine.setActive(docId, active)
    this._applyRelays(docId)
    if (active) this._syncTopics(docId)
    else this._leaveTopics(docId)
    this._changed()
  }

  _lonely (docId) {
    const status = this.engine.status(docId)
    return !status || (status.peers.length === 0 && status.devices.length === 0)
  }

  // With nobody at the usual place, someone may have been taken out while
  // this computer was away, and everyone moved: a few spaces at a time,
  // looks where the others would be waiting for me.
  _seek () {
    const lonely = [...this._joined.keys()].filter((id) => this.engine.seekTopics(id).length && this._lonely(id))
    this._lonelyFor = new Map(lonely.map((id) => [id, (this._lonelyFor?.get(id) || 0) + 1]))
    const due = [...this._lonelyFor].filter(([, n]) => n > 1).sort((a, b) => (this._soughtAt.get(a[0]) || 0) - (this._soughtAt.get(b[0]) || 0)).slice(0, 4)
    for (const [id] of due) {
      this._soughtAt.set(id, Date.now())
      for (const topic of this.engine.seekTopics(id)) this.transport.look(topic).catch(() => {})
    }
  }

  // Joins the network topics of a file I'm syncing, and leaves those it had
  // before.
  _syncTopics (docId) {
    const entry = this.files.get(docId)
    if (entry && this._shouldSync(entry)) this._joinTopics(docId)
  }

  _joinTopics (docId) {
    const doc = this.engine.getDoc(docId)
    if (!doc || doc.space) return // (a file in a space is found on the space's)
    const joined = this._joined.get(docId) || new Set()
    this._joined.set(docId, joined)
    for (const m of doc.members.list()) this.transport?.letBack(m.userId)
    const want = new Map([...this.engine.postTopics(docId).map((t) => [t.toString('hex'), false]), ...this.engine.topicsFor(docId).map((t) => [t.toString('hex'), true])])
    for (const hex of joined) {
      if (want.has(hex)) continue
      joined.delete(hex)
      this._topicToDoc.delete(hex)
      this.transport?.leave(Buffer.from(hex, 'hex')).catch(() => {})
    }
    for (const [hex, client] of want) {
      this._topicToDoc.set(hex, docId)
      if (joined.has(hex)) continue
      joined.add(hex)
      this.transport?.join(Buffer.from(hex, 'hex'), { client }).catch((err) => this.emit('error', err))
    }
  }

  async _leaveTopics (docId) {
    const joined = this._joined.get(docId)
    this._joined.delete(docId)
    if (!joined || !this.transport) return
    for (const hex of joined) await this.transport.leave(Buffer.from(hex, 'hex')).catch(() => {})
  }

  // ---- why aren't we connected? ----------------------------------------------------

  // docId: a file or shared folder, or null for this computer's network
  // alone. Resolves to {
  //   network: { state, answered, asked, ms }, relaysOnly, lan,
  //   file: null or { title, people: [{ name, online }], alwaysOn: [{ name, online, sending }], found, connected, reached, away, unreachable }
  // }
  async checkConnection (docId = null) {
    const dht = this.transport?.swarm.dht
    if (!dht) return null
    const { relaysOnly } = this.network.get()
    const network = await checkNetwork(dht)
    const entry = docId && this.files.get(docId)
    let file = null
    if (entry) {
      const d = this.describe(docId)
      const online = new Set(d.sync.peers.map((p) => p.userId))
      const me = this.identity.userId
      const topics = [...new Set([docId, ...this._spacesOf(docId)].flatMap((id) => [...(this._joined.get(id) || [])]))].map((hex) => Buffer.from(hex, 'hex'))
      // (Hiding this computer's address: nobody but relays is looked for.)
      const seen = network.answered && !relaysOnly && topics.length
        ? await checkTopics(dht, topics, { mine: this.transport.key, isConnected: (key) => this.transport.isConnected(key), mayMeet: (key) => this.transport.mayMeet(key) })
        : { found: 0, connected: 0, reached: 0, away: 0, unreachable: 0 }
      if (seen.reached) this.transport.refreshLonely() // (there, so met now rather than at the next look)
      file = {
        title: d.title,
        people: (d.members || []).filter((m) => m.userId !== me).map((m) => ({ name: m.name, online: online.has(m.userId) })),
        alwaysOn: d.kept.map((k) => ({ name: k.name, online: Boolean(k.online), sending: Boolean(k.sending) })),
        ...seen
      }
    }
    return { network, relaysOnly, lan: Boolean(this.lan), file }
  }
}
