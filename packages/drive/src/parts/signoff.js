// Sign-off across the Drive: asking people to approve a file or say they've
// read it, answering, and who's still to (@commonplace/core/signoff).

import { $t } from '@commonplace/words'
import { createHash, randomBytes } from 'node:crypto'
import * as Y from 'yjs'
import { canEdit, canComment } from '@commonplace/core'
import { addAsk, endAsk, setAnswer, signoffProof, stateOf, SIGNOFF } from '@commonplace/core/signoff'

const NEWS_MS = 14 * 864e5
const TELL_MS = 400
const mayAnswer = (role) => canEdit(role) || canComment(role)

export class Signoffs {
  _watchSignoffs () {
    const due = new Set()
    this.engine.on('update', (docId, _u, origin) => {
      if (origin === 'disk' || this.stopped || !this.files.has(docId)) return
      due.add(docId)
      this._signoffTimer ||= setTimeout(() => {
        this._signoffTimer = null
        for (const id of due) { try { if (!this.stopped) this._signoffNews(id) } catch (err) { this.emit('error', err) } }
        due.clear()
      }, TELL_MS)
      this._signoffTimer.unref?.()
    })
  }

  // Who an ask is for: those named, or everyone who can answer but whoever asked.
  _askedOf (docId, ask) {
    const members = this.engine.membersDetailed(docId)
    return ask.people || members.filter((m) => m.userId !== ask.by && mayAnswer(m.role)).map((m) => m.userId)
  }

  // For a file as the window lists it: what waits for me, and how its newest
  // ask of each kind stands. (undefined when nobody has asked anything.)
  signoffSummary (docId) {
    const asks = this.glance(docId).signoff
    if (!asks?.length) return undefined
    const me = this.identity.userId
    const mine = []
    const latest = {}
    for (const a of asks) {
      if (a.ended) continue
      const people = this._askedOf(docId, a)
      latest[a.kind] ||= { state: stateOf(a, people), done: people.filter((p) => a.answers.some((x) => x.userId === p && x.yes)).length, of: people.length }
      if (people.includes(me) && !a.answers.some((x) => x.userId === me) && mayAnswer(this.engine.access(docId)?.role)) mine.push({ id: a.id, kind: a.kind, by: a.by, byName: this._nameIn(docId, a.by), at: a.at, due: a.due, note: a.note })
    }
    return { mine, ...latest }
  }

  // All of it, for the panel beside a file.
  signoff (docId) {
    const { ydoc } = this._signoffDoc(docId)
    const asks = this.glance(docId).signoff || []
    const look = asks.length ? this._lookOf(docId, ydoc) : null
    const me = this.identity.userId
    const role = this.engine.access(docId)?.role
    return {
      canAsk: canEdit(role),
      canAnswer: mayAnswer(role),
      asks: asks.map((a) => {
        const people = this._askedOf(docId, a)
        const known = new Set(people)
        return {
          id: a.id,
          kind: a.kind,
          at: a.at,
          due: a.due,
          note: a.note,
          ended: a.ended,
          everyone: !a.people,
          by: { userId: a.by, name: this._nameIn(docId, a.by) },
          state: stateOf(a, people),
          mine: known.has(me),
          people: [...people, ...a.answers.map((x) => x.userId).filter((u) => !known.has(u))].map((userId) => {
            const x = a.answers.find((y) => y.userId === userId)
            return { userId, me: userId === me, name: userId === me ? this.identity.name : this._nameIn(docId, userId), can: mayAnswer(this.engine.access(docId, userId)?.role ?? this.engine.membersDetailed(docId).find((m) => m.userId === userId)?.role), answer: x ? { yes: x.yes, at: x.at, note: x.note, since: Boolean(x.look && look && x.look !== look) } : null }
          })
        }
      })
    }
  }

  askSignoff (docId, { kind, people = null, due = null, note = '' } = {}) {
    const { ydoc } = this._signoffDoc(docId)
    if (!canEdit(this.engine.access(docId)?.role)) throw new Error($t('Only people who can edit a file can request responses.'))
    const members = new Map(this.engine.membersDetailed(docId).map((m) => [m.userId, m.role]))
    if (people && !people.length) throw new Error($t('Select at least one person.'))
    if (people?.some((p) => !mayAnswer(members.get(p)))) throw new Error($t('Someone you selected can only view this file, so they can’t respond. Give them comment access in Share first.'))
    const id = randomBytes(6).toString('hex')
    addAsk(ydoc, { id, kind, people, due, note, by: this.identity.userId })
    this._changed()
    return id
  }

  // Asks the same people again, as it is now; the old ask is put away.
  askAgain (docId, askId) {
    const ask = this.glance(docId).signoff?.find((a) => a.id === askId)
    if (!ask) throw new Error($t('This request was canceled.'))
    this.endSignoff(docId, askId)
    return this.askSignoff(docId, { kind: ask.kind, people: ask.people, note: ask.note })
  }

  endSignoff (docId, askId) {
    const { ydoc } = this._signoffDoc(docId)
    if (!canEdit(this.engine.access(docId)?.role)) throw new Error($t('Only people who can edit a file can cancel a request.'))
    endAsk(ydoc, askId)
    this._changed()
  }

  answerSignoff (docId, askId, { yes, note = '' } = {}) {
    const { ydoc } = this._signoffDoc(docId)
    if (!mayAnswer(this.engine.access(docId)?.role)) throw new Error($t('You can only view this file, so you can’t respond.'))
    if (!ydoc.getMap(SIGNOFF).has(`ask:${askId}`)) throw new Error($t('This request was canceled.'))
    const answer = { yes: Boolean(yes), at: Date.now(), note: String(note || '').trim().slice(0, 1000), look: this._lookOf(docId, ydoc) }
    // (Someone who can only comment sends just their own change: sync.js.)
    const copy = new Y.Doc()
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(ydoc))
    setAnswer(copy, askId, this.identity.userId, { ...answer, sig: Buffer.from(this.identity.sign(signoffProof(docId, askId, answer))).toString('base64') })
    this.engine.applyLocalUpdate(docId, Y.encodeStateAsUpdate(copy, Y.encodeStateVector(ydoc)), 'local-meta')
    copy.destroy()
    this._changed()
  }

  // Everything waiting for me: [{ docId, title, kind, by, due, note... }],
  // soonest due first, then oldest.
  waitingForMe () {
    const out = []
    for (const e of this.files.values()) {
      if (e.trashedAt || !this.glance(e.docId).signoff?.length) continue
      for (const a of this.signoffSummary(e.docId).mine) out.push({ docId: e.docId, title: e.title || $t('Untitled'), fileKind: this.appsByType.get(e.type)?.kind || 'file', ...a })
    }
    return out.sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || a.at - b.at)
  }

  _signoffDoc (docId) {
    const doc = this.files.has(docId) && this.engine.getDoc(docId)
    if (!doc) throw new Error($t('This file is no longer in your Drive.'))
    return doc
  }

  // What's in a file, as a hash: the same words and numbers, the same hash.
  _lookOf (docId, ydoc) {
    const app = this.appsByType.get(this.files.get(docId)?.type)
    const hash = createHash('sha256')
    if (app?.type === 'file') return hash.update((this.uploads._current(docId)?.chunks || []).join('')).digest('hex').slice(0, 32)
    if (!app?.units) return ''
    for (const [k, u] of [...app.units(ydoc)].sort(([a], [b]) => (a < b ? -1 : 1))) hash.update(`${k}\n${u.sig}\n`)
    return hash.digest('hex').slice(0, 32)
  }

  _signoffNews (docId) {
    const asks = this.glance(docId).signoff
    if (!asks?.length) return
    const me = this.identity.userId
    const since = Math.max(Date.now() - NEWS_MS, (this.files.get(docId)?.addedAt || 0) - 60e3)
    const news = []
    const tell = (id, x) => { if (x.at > since && x.by !== me) news.push({ id: `${docId}:signoff:${id}`, docId, byName: this._nameIn(docId, x.by), ...x }) }
    for (const a of asks) {
      if (!a.ended && this._askedOf(docId, a).includes(me)) tell(a.id, { kind: a.kind === 'approve' ? 'askApprove' : 'askRead', by: a.by, text: a.note, at: a.at })
      if (a.by === me && a.kind === 'approve') for (const x of a.answers) tell(`${a.id}:${x.userId}:${x.at}`, { kind: x.yes ? 'approved' : 'notYet', by: x.userId, text: x.note, at: x.at })
    }
    if (news.length) this.activity.once(news)
  }
}
