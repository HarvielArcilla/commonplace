// Changes that anyone can pass on. Someone who can only read a file is
// sent its changes signed by an editor, keeps them as they came, and hands
// them to whoever hasn't got them: another reader, or an editor who was
// away. Whoever takes one checks the signature and that its signer may
// (still) edit, so a reader can carry changes but not make or alter any.
//
// Between editors nothing needs this: each takes the other's word.
//
// A record is one signed change: { by, sig } and a Yjs update. A reader's
// records are in the file's signed.log, and what they add up to (not what
// the reader has in all) is what it tells others it has, so an editor
// always fills any gap. When they've grown to much more than the file, the
// reader asks an editor for one record of everything and keeps only that.
//
// In a chat, everyone writes, and everyone passes on what everyone wrote the
// same way: a record there may also be new messages of its signer's own.
//
// Mixed into SyncEngine.

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import * as Y from 'yjs'
import { MSG } from '../protocol.js'
import { seal } from '../crypto.js'
import { canEdit } from '../members.js'
import { verifySignature } from '../identity.js'
import { docFrom, hasOpsBeyond } from '../conflicts.js'
import { PEOPLE } from '../container.js'
import { isHex64 } from '../ids.js'
import { isChatDoc, isChatUpdate } from '../chat.js'

const LOG = 'signed.log'
const TOGETHER_MS = 200 // typing is signed this often, not per key
const PASS_ON_MS = 1500 // what a reader just got, it offers to a few others after this long
const PASS_ON_TO = 4 // (each of them does the same, so it reaches everyone)
const SPARE_BYTES = 256 * 1024 // a log may be this much longer than twice the file

const proof = (docId, update) => `commonplace/signed/v1|${docId}|${crypto.createHash('sha256').update(update).digest('hex')}`

const block = (bytes) => { const len = Buffer.alloc(4); len.writeUInt32BE(bytes.length); return Buffer.concat([len, bytes]) }
const encode = ({ by, sig, update }) => Buffer.concat([block(Buffer.from(JSON.stringify({ by, sig }))), Buffer.from(update)])
function decode (bytes) {
  const n = bytes.readUInt32BE(0)
  const { by, sig } = JSON.parse(bytes.subarray(4, 4 + n).toString('utf8'))
  const update = bytes.subarray(4 + n)
  return { by, sig, update, bytes, ...Y.parseUpdateMeta(update) } // (from, to: what it spans, per editing session)
}
const decodeAll = (bytes) => {
  const out = []
  for (let at = 0; at + 4 <= bytes.length;) {
    const end = at + 4 + bytes.readUInt32BE(at)
    if (end > bytes.length) throw new Error('cut short')
    out.push(decode(bytes.subarray(at + 4, end)))
    at = end
  }
  return out
}

// What records add up to: a state vector (a Map). One that starts beyond
// what's there so far adds nothing until the gap is filled.
function total (records, sv = new Map()) {
  for (const { from, to } of records) for (const [id, end] of to) if ((from.get(id) || 0) <= (sv.get(id) || 0) && end > (sv.get(id) || 0)) sv.set(id, end)
  return sv
}

export class Signed {
  // ---- an editor, to readers ---------------------------------------------------

  _record (doc, update) {
    return encode({ by: this.identity.userId, sig: this.identity.sign(proof(doc.docId, update)).toString('base64'), update })
  }

  // Signs what changed, now and then every TOGETHER_MS while it goes on.
  _signSoon (doc, update) {
    if (![...doc.links.values()].some((l) => l.contentEpoch != null && !canEdit(l.role))) return
    doc.toSign = [...(doc.toSign || []), update]
    if (doc._signTimer) return
    this._signNow(doc)
    doc._signTimer = setTimeout(() => { doc._signTimer = null; this._signNow(doc) }, TOGETHER_MS)
  }

  _signNow (doc) {
    if (!doc.toSign?.length || this.docs.get(doc.docId) !== doc || !canEdit(doc.myAccess?.role)) { doc.toSign = null; return }
    const record = this._record(doc, Y.mergeUpdates(doc.toSign))
    doc.toSign = null
    this._sendRecords(doc, [...doc.links].filter(([, l]) => !canEdit(l.role)).map(([conn]) => conn), [record])
  }

  _sendRecords (doc, conns, records) {
    const epoch = doc.contentEpoch
    const to = conns.filter((conn) => doc.links.get(conn)?.contentEpoch === epoch)
    if (!to.length || !records.length || epoch == null) return
    const sealed = seal(doc.keyFor(epoch), Buffer.concat(records.map(block)))
    for (const conn of to) conn.send(MSG.SIGNED, doc.docId, epoch, sealed)
  }

  // A reader asks for one record of everything.
  _onWhole (doc, conn) {
    if (canEdit(doc.myAccess?.role)) this._sendRecords(doc, [conn], [this._record(doc, Y.encodeStateAsUpdate(doc.ydoc))])
  }

  // ---- a chat ----------------------------------------------------------------------

  // A message of mine, where I can't edit: signed, kept, and sent to
  // everyone here; whoever comes later gets it from any of us.
  _signOwn (doc, update) {
    const bytes = this._record(doc, update)
    this._keep(doc, [decode(bytes)])
    doc._digest = null
    this._sendRecords(doc, [...doc.links.keys()], [bytes])
    this.emit('outbox', doc.docId, update)
  }

  _ownRecords (doc) {
    return [...this.store.records(doc.docId, LOG)].map(decode).filter((r) => r.by === this.identity.userId).map((r) => r.update)
  }

  // Whether a record is its signer's to make.
  _mayMake (doc, role, r) { return canEdit(role) || Boolean(role && isChatDoc(doc.ydoc) && isChatUpdate(r.update, r.by)) }

  // ---- a reader ------------------------------------------------------------------

  _signedLog (doc) {
    if (!doc.signed) {
      let records = []
      try { records = [...this.store.records(doc.docId, LOG)].map(decode) } catch { records = [] }
      doc.signed = { sv: total(records), first: records[0]?.bytes.length || 0, size: records.reduce((n, r) => n + r.bytes.length, 0) }
    }
    return doc.signed
  }

  // What I tell others I have. As a reader: what I can also prove.
  _stateVector (doc) {
    return canEdit(doc.myAccess?.role) ? Y.encodeStateVector(doc.ydoc) : Y.encodeStateVector(this._signedLog(doc).sv)
  }

  // Whether I have something here that no record of mine covers (it came
  // through a relay, or from before I was a reader).
  _unproven (doc) {
    return !canEdit(doc.myAccess?.role) && hasOpsBeyond(Y.decodeStateVector(Y.encodeStateVector(doc.ydoc)), this._signedLog(doc).sv)
  }

  // Whether a record alone says all that mine do.
  _isWhole (doc, { from, to }) {
    return [...from.values()].every((clock) => clock === 0) && !hasOpsBeyond(this._signedLog(doc).sv, to)
  }

  _keep (doc, records) {
    const log = this._signedLog(doc)
    for (const r of records) {
      if (this._isWhole(doc, r)) {
        this.store.writeRecords(doc.docId, LOG, [r.bytes])
        Object.assign(log, { first: r.bytes.length, size: r.bytes.length })
        doc.askedWhole = false
      } else {
        this.store.append(doc.docId, r.bytes, LOG)
        log.size += r.bytes.length
      }
      total([r], log.sv)
    }
    if (log.size <= 2 * log.first + SPARE_BYTES || doc.askedWhole) return
    const editor = [...doc.links].find(([, l]) => l.contentEpoch != null && canEdit(l.role))
    if (!editor) return
    doc.askedWhole = true
    editor[0].send(MSG.WHOLE, doc.docId, doc.contentEpoch, seal(doc.keyFor(doc.contentEpoch), Buffer.alloc(0)))
  }

  // Hands someone the records they lack, by what they said they have. (Also
  // those that delete something: what they have doesn't tell about that.)
  _passOn (doc, conn, link) {
    const theirs = Y.decodeStateVector(link.sv)
    const all = [...this.store.records(doc.docId, LOG)].map(decode)
    const some = all.filter((r) => hasOpsBeyond(r.to, theirs) || Y.decodeUpdate(r.update).ds.clients.size)
    if (!some.length) return
    this._sendUsers(doc, conn, doc.contentEpoch, [...new Set(some.map((r) => r.by))])
    this._sendRecords(doc, [conn], some.map((r) => r.bytes))
  }

  _passOnSoon (doc, records, from) {
    doc.toPassOn = [...(doc.toPassOn || []), ...records]
    doc.passedFrom = (doc.passedFrom || new Set()).add(from)
    doc._passTimer ??= setTimeout(() => {
      const { toPassOn, passedFrom } = doc
      doc._passTimer = doc.toPassOn = doc.passedFrom = null
      if (this.docs.get(doc.docId) !== doc) return
      const others = [...doc.links.keys()].filter((conn) => !passedFrom.has(conn))
      const some = others.map((conn) => [Math.random(), conn]).sort(([a], [b]) => a - b).slice(0, PASS_ON_TO).map(([, conn]) => conn)
      for (const conn of some) this._sendUsers(doc, conn, doc.contentEpoch, [...new Set(toPassOn.map((r) => r.by))])
      this._sendRecords(doc, some, toPassOn.map((r) => r.bytes))
    }, PASS_ON_MS)
  }

  // ---- taking them -----------------------------------------------------------------

  // Whoever hands them over, it's the signer who must be allowed to edit.
  _onSigned (doc, conn, link, plain) {
    let records
    try { records = decodeAll(plain) } catch { return }
    records = records.filter((r) => typeof r.by === 'string' && isHex64(r.by) && !this.isBlocked(r.by) &&
      this._mayMake(doc, r.by === link.user.userId ? link.role : this._accessOf(doc, r.by, null)?.role, r) &&
      verifySignature(r.by, proof(doc.docId, r.update), Buffer.from(String(r.sig || ''), 'base64'), { fresh: true }))
    if (!records.length) return
    const editor = canEdit(doc.myAccess?.role)
    // I edited too while apart from whoever made these.
    const apart = {}
    if (editor) this._prepareMergeCheck(doc, apart, Y.encodeStateVector(new Map(records.flatMap((r) => [...r.to]))))
    let changed = false
    const onUpdate = () => { changed = true }
    doc.ydoc.on('update', onUpdate)
    const fresh = []
    for (const r of records) {
      changed = false
      try { Y.applyUpdate(doc.ydoc, r.update, conn) } catch { continue }
      if (changed || (!editor && (hasOpsBeyond(r.to, this._signedLog(doc).sv) || (doc.askedWhole && this._isWhole(doc, r))))) fresh.push(r)
    }
    doc._ydoc.off('update', onUpdate)
    if (!fresh.length) return
    if (editor) {
      if (apart.mergeCheck) this._diverged(doc, apart.mergeCheck, this._personIn(doc, records[0].by, link), records.map((r) => r.update))
    } else {
      this._keep(doc, fresh)
      doc._digest = null
      this._passOnSoon(doc, fresh, conn)
    }
    this._scheduleAck(conn, doc)
  }

  _personIn (doc, userId, link) {
    if (link.user.userId === userId) return link.user
    const person = doc.ydoc.getMap(PEOPLE).get(userId)
    return { userId, name: String(person?.name || $t('Someone')).slice(0, 40), color: '#777777' }
  }

  // Both of us changed the file while apart: let the app look for edits to
  // the same paragraph.
  _diverged (doc, check, peer, updates) {
    this.emit('diverged', { docId: doc.docId, peer, base: check.base, mine: check.mine, theirs: Y.encodeStateAsUpdate(docFrom(check.base, ...updates)) })
  }
}
