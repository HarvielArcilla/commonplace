// Where people with a space look for each other. Everyone who has its
// current key meets under a topic made from that key. Once somebody's taken
// out, the key changes and the old topics are left, so they can't go on
// looking up who's online with it, and where.
//
// That leaves whoever was away when it changed: they know only the old
// topic, and not that it's old. So for each of them a few of the others
// ("posts") also wait under a topic only the two of them can work out (from
// their encryption keys, which the space's log has), until they've been
// seen with the new key; and whoever finds nobody at the usual place tries
// theirs. New people get the topic of the moment in their link.
//
// Mixed into the engine.

import crypto from 'node:crypto'
import { canManage } from '../members.js'

const POSTS = 3 // besides the owner and others who can hand out keys
const MANAGERS = 4
const MOST = 40 // people waited for in one space
const DEVICES = 8 // remembered for each person

const placeOf = (userId) => crypto.createHash('sha256').update(`post|${userId}`).digest('hex')

// Everyone in a ring, in an order nobody chooses: those who wait for a
// person are the next few after them, managers first. The same wherever
// it's worked out (or nearly, from a log that's behind), and each waits for
// as many as the next (proofs/Finding.lean). Returns posts(userId).
export function postRing (members) {
  const ring = members.filter((m) => m.enc).map((m) => ({ ...m, place: placeOf(m.userId) })).sort((a, b) => (a.place < b.place ? -1 : 1))
  const managers = ring.filter((m) => canManage(m.role))
  return (userId) => {
    const place = placeOf(userId)
    const first = after(managers, place, MANAGERS, (m) => m.userId !== userId)
    return [...first, ...after(ring, place, POSTS, (m) => m.userId !== userId && !first.includes(m))]
  }
}

// The next `n` that fit after a place in the ring, going round.
function after (ring, place, n, fits) {
  let [lo, hi] = [0, ring.length]
  while (lo < hi) { const mid = (lo + hi) >> 1; if (ring[mid].place <= place) lo = mid + 1; else hi = mid }
  const out = []
  for (let i = 0; i < ring.length && out.length < n; i++) { const m = ring[(lo + i) % ring.length]; if (fits(m)) out.push(m) }
  return out
}

export class Finding {
  // The topics to be found under: the current key's, and any since the last
  // change that kept links working.
  _topicsOf (doc) {
    const all = [...doc.epochs]
    // (What the link says, where the key has changed since the file began.)
    const told = typeof doc.invite?.at === 'string' && /^[\w-]{43}$/.test(doc.invite.at) ? [Buffer.from(doc.invite.at, 'base64url')] : null
    // (Joining; or my own Drive's index, which has no log, and only my
    // computers know.)
    if (!doc.members.exists) return told || all.map(([, k]) => k.topic)
    const from = doc.members.openEpoch
    const now = all.filter(([e]) => e >= from && e <= doc.logEpoch).map(([, k]) => k.topic)
    return now.length ? now : told || [] // (none: I know of a new key and haven't been given it)
  }

  // The topics two people can work out, and nobody else: from each of my
  // encryption keys, since they may know an older one.
  _between (doc, m) {
    return this.identity.sharedWith(m.enc).map((secret) => Buffer.from(crypto.hkdfSync('sha256', secret, Buffer.from(doc.docId, 'hex'), `commonplace/v1/away|${[this.identity.userId, m.userId].sort().join('|')}`, 32)))
  }

  // Where I wait for people who may not have the current key.
  postTopics (docId) {
    const doc = this.docs.get(docId)
    if (!doc || doc.space || !doc.members.exists || !doc.members.epoch || !doc.myAccess?.role) return []
    const { members } = doc
    const sig = `${members.head.hash}|${doc.metAt || 0}`
    if (doc.posting?.sig === sig) return doc.posting.topics
    const me = this.identity.userId
    const all = doc.members.detailed()
    const met = doc.state.met || {}
    const last = (m) => Math.max(-1, ...Object.values(met[m.userId] || {}))
    const posts = postRing(all)
    const away = all.filter((m) => m.userId !== me && m.enc && !members.hasEnded(m.userId) && !this._hasMet(doc, m.userId))
      .filter((m) => posts(m.userId).some((p) => p.userId === me))
      .sort((a, b) => last(b) - last(a) || (a.userId < b.userId ? -1 : 1)).slice(0, MOST)
    doc.posting = { sig, topics: away.flatMap((m) => this._between(doc, m)) }
    return doc.posting.topics
  }

  // Where to look for whoever's waiting for me, when nobody's at the usual place.
  seekTopics (docId) {
    const doc = this.docs.get(docId)
    if (!doc || doc.space || !doc.members.exists) return []
    const sig = doc.members.head.hash
    if (doc.seeking?.sig !== sig) doc.seeking = { sig, topics: postRing(doc.members.detailed())(this.identity.userId).flatMap((m) => this._between(doc, m)) }
    return doc.seeking.topics
  }

  // Someone's here with the current key, on this computer of theirs.
  _met (doc, link) {
    if (doc.space || !doc.members.exists || link.user.userId === this.identity.userId) return
    const met = (doc.state.met ||= {})
    const theirs = (met[link.user.userId] ||= {})
    const id = link.device?.id || ''
    if (theirs[id] === doc.contentEpoch) return
    delete theirs[id]
    theirs[id] = doc.contentEpoch
    for (const old of Object.keys(theirs).slice(0, -DEVICES)) delete theirs[old]
    doc.metAt = (doc.metAt || 0) + 1
    this._writeState(doc)
    this.emit('met', doc.docId)
  }

  _hasMet (doc, userId) {
    const theirs = Object.values(doc.state.met?.[userId] || {})
    return theirs.length > 0 && theirs.every((e) => e >= doc.members.openEpoch)
  }

  // A computer nobody here has anything to do with any more: its person has
  // been taken out of everything we both had. It's told so first (they get
  // the log), then let go of, and not met again.
  _partWith (conn) {
    if (conn.parting || conn.closed) return
    conn.parting = setTimeout(() => {
      conn.parting = null
      if (conn.closed) return
      let removed = null
      for (const doc of this.docs.values()) {
        const link = doc._links.get(conn)
        if (!link?.user) continue
        if (link.role || link.pending || link.gated || link.user.userId === this.identity.userId) return
        if (doc.members.removal(link.user.userId)) removed = link.user.userId
      }
      if (!removed) return
      this.emit('parted', conn.remoteId, removed)
      conn.destroy()
    }, this.partMs ?? 4000)
    conn.parting.unref?.()
  }
}
