// Signed chains: the shape every log of who-may-do-what shares (a file's
// membership). See docs/MODEL.md.
//
//   { seq, prev, doc, type, by, at, ...fields, sig }
//
// seq counts from 0, prev is the hash of the entry before, doc the
// document's ID, sig `by`'s signature over the rest (canonical JSON, with a
// prefix naming the kind of chain). Each kind says who may sign what
// (maySign) and what an entry does (apply); everything else is here:
// checking, appending, and merging copies.
//
// Copies merge by extension. If two entries were signed at the same seq (two
// computers at once), every peer keeps the same branch: the one signed, past
// where they part, by whoever had the best standing as they signed (for a
// membership log, had been an admin longest). So someone taken out can't undo
// it by signing another entry from before, wherever they start: the branch
// that took them out has better standing in it. The same signer on both (two
// of someone's computers): the first differing entry that hashes lower. All
// copies agree this way whatever order they meet in: proofs/Log.lean proves
// it of any logs there can be. (As they signed, and not where the branches
// part: someone demoted in between would count for more than they were, and
// three copies could each beat the next in a circle.) The entries a copy
// loses are left in `dropped` so their signer can make them again, unless
// something newer replaced them (engine/access.js). An entry signed by a
// computer since removed (devices.js) stands only if a good one follows it.

import crypto from 'node:crypto'
import { signatureStatus } from './devices.js'
import { canonical } from './canonical.js'

const unsigned = (entry) => { const { sig, ...rest } = entry; return rest }
export const hashOf = (entry) => crypto.createHash('sha256').update(canonical(entry)).digest('hex')

// An entry signed by a computer that's been removed since needs a good one
// somewhere after it.
const endsWell = (seen) => seen.at(-1)?.status !== 'revoked'
const best = (seen) => seen.reduce((x, e) => Math.min(x, e.standing), Infinity)

export class Chain {
  // kind: { prefix, empty(docId), maySign(state, entry, i), apply(state, entry, i),
  //   standing(state, userId): a number, lower for better }
  constructor (kind, docId, entries = []) {
    this.kind = kind
    this.docId = docId
    this.entries = []
    this.state = Chain.empty(kind, docId)
    this.dropped = []
    this.instead = [] // what took the place of `dropped`
    if (entries.length) this.merge(entries)
  }

  get exists () { return this.entries.length > 0 }
  get head () { return this.state.head }

  // What `state` becomes with these entries after it (it's changed); throws
  // at the first bad one. seen: a list to fill with, for each entry, its
  // signer's standing as they signed and what the signature is worth.
  static extend (kind, docId, state, entries, seen = []) {
    for (const entry of entries) {
      const i = state.head.seq + 1
      if (entry.seq !== i) throw new Error(`entry ${i}: wrong sequence number`)
      if ((entry.prev || null) !== state.head.hash) throw new Error(`entry ${i}: does not follow the previous entry`)
      if (entry.doc !== docId) throw new Error(`entry ${i}: belongs to another document`)
      if (!kind.maySign(state, entry, i)) throw new Error(`entry ${i}: not signed by someone who may`)
      const status = signatureStatus(entry.by, `${kind.prefix}|${canonical(unsigned(entry))}`, Buffer.from(String(entry.sig || ''), 'base64'))
      if (!status) throw new Error(`entry ${i}: bad signature`)
      seen.push({ standing: kind.standing(state, entry.by), status })
      kind.apply(state, entry, i)
      state.head = { seq: i, hash: hashOf(entry) }
    }
    return state
  }

  static empty (kind, docId) { return { ...kind.empty(docId), head: { seq: -1, hash: null } } }

  // The state a whole list of entries adds up to; throws if it isn't good.
  static replay (kind, docId, entries) {
    const seen = []
    const state = Chain.extend(kind, docId, Chain.empty(kind, docId), entries, seen)
    if (!endsWell(seen)) throw new Error(`entry ${state.head.seq}: signed by a removed computer`)
    return state
  }

  // Signs a body as this kind of chain. (Also for things that aren't
  // entries but are signed the same way, like invite links.)
  sign (identity, body) {
    return identity.sign(`${this.kind.prefix}|${canonical(body)}`).toString('base64')
  }

  verify (userId, body, sig) {
    return signatureStatus(userId, `${this.kind.prefix}|${canonical(body)}`, Buffer.from(String(sig || ''), 'base64')) === 'ok'
  }

  // Starts the chain with its first entry.
  // at: the time to record (a fixed one makes the same first entry on
  // every computer of the same identity, so they don't fork).
  start (identity, body, at = Date.now()) {
    const full = { ...body, seq: 0, prev: null, doc: this.docId, by: identity.userId, at }
    this.entries = [{ ...full, sig: this.sign(identity, full) }]
    this.state = Chain.replay(this.kind, this.docId, this.entries)
    return this.entries[0]
  }

  // Appends an entry; throws if this identity may not sign it.
  append (identity, body) {
    const full = { ...body, seq: this.entries.length, prev: this.state.head.hash, doc: this.docId, by: identity.userId, at: Date.now() }
    const entry = { ...full, sig: this.sign(identity, full) }
    // (The chain so far is checked already, so only this entry needs it: a
    // computer that's been removed can't sign, its own copy included.)
    if (!this.kind.maySign(this.state, entry, entry.seq)) throw new Error(`entry ${entry.seq}: not signed by someone who may`)
    if (!this.verify(entry.by, full, entry.sig)) throw new Error(`entry ${entry.seq}: signed by a removed computer`)
    const next = structuredClone(this.state)
    this.kind.apply(next, entry, entry.seq)
    next.head = { seq: entry.seq, hash: hashOf(entry) }
    this.entries.push(entry)
    this.state = next
    return entry
  }

  // Adopts another copy if it is valid and newer. True if anything changed.
  // Only what comes after the entries both have is checked: each entry names
  // the one before by its hash, so those are the very ones checked already
  // (proofs/Log.lean, `state_append`).
  merge (entries) {
    this.dropped = []
    this.instead = []
    if (!Array.isArray(entries) || !entries.length) return false
    const mine = this.entries
    try {
      const i = this._partsAt(entries)
      if (i === entries.length) return false // nothing new
      const theirs = entries.slice(i).map((e) => ({ ...e }))
      const base = () => (i === mine.length ? structuredClone(this.state) : Chain.extend(this.kind, this.docId, Chain.empty(this.kind, this.docId), mine.slice(0, i)))
      const seen = []
      const next = Chain.extend(this.kind, this.docId, base(), theirs, seen)
      if (!endsWell(seen)) return false
      if (i < mine.length) {
        const ours = []
        Chain.extend(this.kind, this.docId, base(), mine.slice(i), ours)
        const [a, b] = [best(ours), best(seen)]
        if (a === b ? hashOf(mine[i]) < hashOf(theirs[0]) : a < b) return false // a fork, and mine wins
        this.dropped = mine.slice(i)
        this.instead = theirs
      }
      this.entries = [...mine.slice(0, i), ...theirs]
      this.state = next
      return true
    } catch { return false }
  }

  // How many entries another copy starts with that are mine too.
  _partsAt (entries) {
    const mine = this.entries
    const n = Math.min(mine.length, entries.length)
    // Nearly always one goes on from the other: then the last they share
    // says it for all of them.
    if (n && hashOf(mine[n - 1]) === hashOf(entries[n - 1])) return n
    let i = 0
    while (i < n && hashOf(mine[i]) === hashOf(entries[i])) i++
    return i
  }

  // After learning that a computer was removed: drop what it signed at the
  // end of the chain that nobody built on. True if anything was dropped.
  revalidate () {
    try { this.state = Chain.replay(this.kind, this.docId, this.entries); return false } catch {}
    for (let n = this.entries.length - 1; n > 0; n--) {
      try {
        const state = Chain.replay(this.kind, this.docId, this.entries.slice(0, n))
        this.entries = this.entries.slice(0, n)
        this.state = state
        return true
      } catch {}
    }
    return false
  }

  // People whose signatures this chain carries, so their lists of
  // computers can travel with it.
  signers () {
    return [...new Set(this.entries.map((e) => e.by))]
  }
}
