// Requests: asking a group for work, and handling what's asked
// (@commonplace/requests).
//
// A queue has people of its own, unlike most files, because who may ask is
// almost never who's in the project that does the work. An organization's
// admins give a group one (parts/orgs.js) and everyone in the organization
// can ask; outside an organization, it's shared like a form.
//
// Accepting a request makes a task in a project or task list of the group's.
// From then on the task says how the request stands, and the computers of
// the people who handle it pass that on, whichever is on.

import { canEdit, canRespond, shareResponseKey } from '@commonplace/core'
import { readQueue, setQueue, cleanRequest, setHandled, STATES } from '@commonplace/requests/model'
import { readRequests, sendUpdate, addReply, addOwn } from '@commonplace/requests/read'
import { readFields, cleanValue, setField, deleteField } from '@commonplace/tasks/fields'
import { readCard, readLists, addCard, updateCard } from '@commonplace/tasks/model'
import { isFinished, issueKey } from '@commonplace/tasks/issues'
import { change } from '@commonplace/tasks/where'
import { isDay } from '@commonplace/tasks/days'

const TEND_MS = 400
const NEWS_MS = 14 * 864e5 // older than this isn't news when it arrives

export class Requests {
  _watchRequests () {
    this._fresh = new Map() // queue -> how many requests there are to look at
    this.engine.on('members', (docId) => { if (this.files.get(docId)?.type === 'requests') this._requestsSoon() })
    this.engine.on('update', (docId, _u, origin) => { if (origin !== 'disk' && ['requests', 'project', 'tasks', 'task'].includes(this.files.get(docId)?.type)) this._requestsSoon() })
  }

  _requestsSoon () {
    if (this.stopped || !this.ofType('requests').length) return
    this._requestsTimer ||= setTimeout(() => {
      this._requestsTimer = null
      for (const e of this.ofType('requests')) { try { if (!this.stopped && !e.trashedAt) this._tendQueue(e.docId) } catch (err) { this.emit('error', err) } }
    }, TEND_MS)
    this._requestsTimer.unref?.()
  }

  _queue (id) {
    const doc = this.files.get(id)?.type === 'requests' && this.engine.getDoc(id)
    if (!doc) throw new Error('That queue isn’t in your Drive any more.')
    return doc
  }

  _handles (id) { return canEdit(this.engine.access(id)?.role) }

  // Only the group may do something.
  _queueToRun (id) {
    const doc = this._queue(id)
    if (!this._handles(id)) throw new Error('Only the group that handles these requests can do that.')
    return doc.ydoc
  }

  async createQueue (title, { goesTo = null, about = '' } = {}) {
    const id = await this.create('requests', String(title || '').trim() || 'Requests')
    setQueue(this.engine.getDoc(id).ydoc, { goesTo, about })
    this._tendQueue(id)
    return id
  }

  // Everyone who handles it can read it, tasks' progress is passed on, and
  // news is told.
  _tendQueue (id) {
    const { ydoc } = this._queue(id)
    const role = this.engine.access(id)?.role
    if (canEdit(role)) {
      const editors = this.engine.membersDetailed(id).filter((m) => canEdit(m.role) && m.enc).map(({ userId, enc }) => ({ userId, enc }))
      shareResponseKey(ydoc, this.identity, editors, { isOwner: role === 'owner' })
      const all = readRequests(ydoc, this.identity)
      const fresh = all.filter((r) => r.state === 'new').length
      if (this._fresh.get(id) !== fresh) { this._fresh.set(id, fresh); this._changed() }
      for (const r of all) {
        if (!r.task || !['accepted', 'doing', 'done'].includes(r.state)) continue
        const state = this._stateOfTask(r.task)
        if (state && state !== r.state) ydoc.transact(() => setHandled(ydoc, r.id, { state, who: r.who, task: r.task, at: Date.now(), by: this.identity.userId }), 'local')
      }
    }
    this._requestNews(id, ydoc)
  }

  // A request's task, wherever it's been moved since: [its board, the card].
  _findTask ({ doc, card }) {
    const at = this.files.get(card)?.type === 'task' && !this.files.get(card).trashedAt ? this.projectAround(card)?.docId || null : doc
    const ydoc = at === null || this.files.has(at) ? this.workOf(at) : null
    return [ydoc, ydoc && readCard(ydoc, card), at]
  }

  _stateOfTask ({ doc, card }) {
    const [ydoc, c] = this._findTask({ doc, card })
    if (!c) return null // (not here, or deleted: it stays as it was)
    if (isFinished(ydoc, c)) return 'done'
    return c.list === readLists(ydoc)[0]?.id ? 'accepted' : 'doing'
  }

  _requestNews (id, ydoc) {
    const me = this.identity.userId
    const since = Math.max(Date.now() - NEWS_MS, (this.files.get(id).addedAt || 0) - 60e3)
    const news = []
    const tell = (key, x) => { if (x.at > since && x.by !== me) news.push({ id: `${id}:${key}`, docId: id, ...x }) }
    const handles = this._handles(id)
    for (const r of readRequests(ydoc, this.identity)) {
      if (handles && !r.mine) {
        tell(r.id, { kind: 'request', by: r.by, byName: r.name, text: r.title, at: r.at })
        for (const m of r.messages) if (!m.team) tell(m.id, { kind: 'requestReply', by: m.by, byName: m.name, text: m.text.slice(0, 280), at: m.at })
      }
      if (!r.mine) continue
      for (const m of r.messages) if (m.team) tell(m.id, { kind: 'requestReply', by: m.by, byName: m.name, text: m.text.slice(0, 280), at: m.at })
      if (r.handledBy && r.state !== 'new' && r.state !== 'withdrawn') tell(`${r.id}:${r.state}`, { kind: 'requestState', by: r.handledBy, byName: this._nameIn(id, r.handledBy), about: STATES[r.state].name, text: r.title, at: r.handledAt })
    }
    this.activity.once(news)
  }

  // Where a project takes requests, if I'm among those who handle them:
  // { id, fresh }.
  queueOf (projectId) {
    for (const e of this.ofType('requests')) if (!e.trashedAt && this._handles(e.docId) && readQueue(this._queue(e.docId).ydoc).goesTo === projectId) return { id: e.docId, fresh: this._fresh.get(e.docId) || 0 }
    return null
  }

  // Every queue I have, and what I may see in it: { docId, title, org, about,
  // open, goesTo, kinds, fields, handles, asks, ready, requests }.
  queues (only = null) {
    return this.ofType('requests').filter((e) => !e.trashedAt && (!only || e.docId === only)).map((e) => {
      const { ydoc } = this._queue(e.docId)
      const role = this.engine.access(e.docId)?.role
      const handles = canEdit(role)
      return {
        docId: e.docId,
        title: e.title || 'Requests',
        org: this._orgSummary(e.docId),
        ...readQueue(ydoc),
        fields: readFields(ydoc),
        handles,
        asks: handles || canRespond(role),
        team: this.engine.membersDetailed(e.docId).filter((m) => canEdit(m.role)).map((m) => ({ userId: m.userId, name: m.userId === this.identity.userId ? this.identity.name : this._nameIn(e.docId, m.userId) })),
        requests: readRequests(ydoc, this.identity).map(({ enc, ...r }) => ({ ...r, whoName: r.who ? this._nameIn(e.docId, r.who) : null, task: r.task && this._taskOf(r.task) }))
      }
    }).sort((a, b) => a.title.localeCompare(b.title))
  }

  // The task a request became, if I have it.
  _taskOf (task) {
    const [ydoc, c, at] = this._findTask(task)
    return c ? { ...task, doc: at, key: issueKey(ydoc, c), title: c.title, where: at ? this.files.get(at).title : 'your inbox' } : { ...task, away: true }
  }

  // ---- asking ---------------------------------------------------------------------

  _send (id, body) {
    const { ydoc } = this._queue(id)
    const update = sendUpdate(ydoc, this.identity, body)
    if (this._handles(id)) addOwn(ydoc, update)
    else this.engine.respond(id, update)
    this._requestsSoon()
    this._changed()
  }

  ask (id, request) {
    const { ydoc } = this._queue(id)
    if (!readQueue(ydoc).open) throw new Error('This group isn’t taking requests at the moment.')
    this._send(id, cleanRequest(ydoc, readFields(ydoc), cleanValue, { ...request, need: isDay(request.need) ? request.need : null }))
  }

  _request (id, requestId) {
    const r = readRequests(this._queue(id).ydoc, this.identity).find((x) => x.id === requestId)
    if (!r) throw new Error('That request isn’t here.')
    return r
  }

  // A message on a request, from whoever asked or from the group.
  // needsAnswer (the group): nothing more happens until they've answered.
  sayOn (id, requestId, text, { needsAnswer = false } = {}) {
    if (!String(text || '').trim()) return
    const r = this._request(id, requestId)
    if (r.mine && !needsAnswer) return this._send(id, { what: 'message', on: requestId, text: String(text).trim().slice(0, 20000) })
    const ydoc = this._queueToRun(id)
    ydoc.transact(() => addReply(ydoc, this.identity, r, text), 'local')
    if (needsAnswer) this.handleRequest(id, requestId, { state: 'waiting' })
  }

  takeBack (id, requestId) {
    if (!this._request(id, requestId).mine) throw new Error('Only whoever asked can take it back.')
    this._send(id, { what: 'withdraw', on: requestId })
  }

  // ---- handling ----------------------------------------------------------------------

  handleRequest (id, requestId, patch) {
    const ydoc = this._queueToRun(id)
    const r = this._request(id, requestId)
    if (patch.state && !STATES[patch.state]) throw new Error('Unknown state.')
    ydoc.transact(() => setHandled(ydoc, requestId, { state: patch.state || r.state, who: 'who' in patch ? patch.who : r.who, task: 'task' in patch ? patch.task : r.task, at: Date.now(), by: this.identity.userId }), 'local')
  }

  // Takes a request on: it becomes a task in a project (or task list), with
  // what was asked in its notes. Returns the task's { doc, card }.
  acceptRequest (id, requestId, { into, title = null, assignee = null }) {
    this._queueToRun(id)
    const r = this._request(id, requestId)
    if (r.task && this._stateOfTask(r.task)) throw new Error('This one is a task already.')
    if (r.state === 'withdrawn') throw new Error(`${r.name} took this back.`)
    if (!['project', 'tasks'].includes(this.files.get(into)?.type)) throw new Error('Choose the project it goes in.')
    if (!canEdit(this.engine.access(into)?.role)) throw new Error('You can only view that project, so you can’t add to it.')
    const ydoc = this.workOf(into)
    const notes = [r.details, ...r.answers.map((a) => `${a.name}: ${a.value === true ? 'Yes' : a.value}`), `Asked for by ${r.name}, in ${this.files.get(id).title}`].filter(Boolean).join('\n\n')
    let card
    change(ydoc, () => {
      card = addCard(ydoc, readLists(ydoc)[0]?.id, title?.trim() || r.title)
      updateCard(ydoc, card, { notes, due: r.need, assignee, asked: { queue: id, request: requestId, name: r.name } })
    }, 'local')
    const queue = this._queue(id).ydoc
    if (!readQueue(queue).goesTo) setQueue(queue, { goesTo: into })
    this.handleRequest(id, requestId, { state: 'accepted', who: assignee || this.identity.userId, task: { doc: into, card } })
    this.countEdit(into)
    return { doc: into, card }
  }

  // What the queue is for, what it asks, and where its work goes.
  setUpQueue (id, { fields, ...patch }) {
    const ydoc = this._queueToRun(id)
    ydoc.transact(() => {
      setQueue(ydoc, patch)
      if (!fields) return
      const kept = fields.map((f) => setField(ydoc, f))
      for (const f of readFields(ydoc)) if (!kept.includes(f.id)) deleteField(ydoc, f.id)
    }, 'local')
    this._changed()
  }
}
