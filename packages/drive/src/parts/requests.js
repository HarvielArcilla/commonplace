// Requests: asking a group for work, and handling what's asked
// (@commonplace/requests).
//
// A queue has people of its own, unlike most files, because who may ask is
// almost never who's in the project that does the work. An organization's
// admins give a group one (parts/orgs.js) and everyone in the organization
// can ask; outside an organization, it's shared like a form.
//
// Accepting a request makes a task in a project of the group's.
// From then on the task says how the request stands, and the computers of
// the people who handle it pass that on, whichever is on.
//
// Where requests come from and go to can be set, and needn't be: files put
// in a folder (intake), each taken on by itself (auto) into a project or a
// folder (goesTo), or passed on to another queue. Whoever passes one on asks
// there in their own name for whoever asked first, and their computer
// carries the answers back; so neither group sees the other's queue.

import { $t } from '@commonplace/words'
import { canEdit, canRespond, shareResponseKey, KEY_GRANTS, PUBLIC_KEY } from '@commonplace/core'
import * as Y from 'yjs'
import { readQueue, setQueue, cleanRequest, setHandled, isOver, REPLIES, STATES } from '@commonplace/requests/model'
import { readRequests, sendUpdate, addReply, addOwn } from '@commonplace/requests/read'
import { readFields, cleanValue, setField, deleteField } from '@commonplace/tasks/fields'
import { readCard, readLists, addCard, updateCard } from '@commonplace/tasks/model'
import { readTask, writeTask } from '@commonplace/tasks/file'
import { idFrom, newTaskId } from '@commonplace/tasks/where'
import { isFinished, issueKey } from '@commonplace/tasks/issues'
import { change } from '@commonplace/tasks/where'
import { isDay } from '@commonplace/tasks/days'

const TEND_MS = 400
const NOT_ASKED = new Set(['folder', 'chat', 'notes', 'task', 'project', 'requests']) // (in a queue's folder)
const answersReady = (ydoc) => ydoc.getMap(KEY_GRANTS).has(PUBLIC_KEY)
const NEWS_MS = 14 * 864e5 // older than this isn't news when it arrives

export class Requests {
  _watchRequests () {
    this._fresh = new Map() // queue -> how many requests there are to look at
    this.engine.on('members', (docId) => { if (this.files.get(docId)?.type === 'requests') this._requestsSoon() })
    this.engine.on('update', (docId, _u, origin) => { if (origin !== 'disk' && ['requests', 'project', 'task', 'folder'].includes(this.files.get(docId)?.type)) this._requestsSoon() })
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
    if (!doc) throw new Error($t('This queue is no longer in your Drive.'))
    return doc
  }

  _handles (id) { return canEdit(this.engine.access(id)?.role) }

  // Only the group may do something.
  _queueToRun (id) {
    const doc = this._queue(id)
    if (!this._handles(id)) throw new Error($t('Only the group that handles these requests can do this.'))
    return doc.ydoc
  }

  async createQueue (title, { goesTo = null, about = '' } = {}) {
    const id = await this.create('requests', String(title || '').trim() || $t('Requests'))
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
      this._takeByItself(id, all)
      for (const r of all) if (r.passed) this._carryBack(id, r)
      for (const r of all) {
        if (r.passed || !r.task || !['accepted', 'doing', 'done'].includes(r.state)) continue
        const state = this._stateOfTask(r.task)
        if (state && state !== r.state) this._setHandled(ydoc, r, { state })
      }
    }
    this._takeIn(id)
    this._requestNews(id, ydoc)
  }

  _setHandled (ydoc, r, patch) {
    ydoc.transact(() => setHandled(ydoc, r.id, { state: r.state, who: r.who, task: r.task, passed: r.passed, ...patch, at: Date.now(), by: this.identity.userId }), 'local')
  }

  // Of the people handling this who are on now, whether I'm the one whose
  // computer does what must be done once.
  _firstToHandle (id) {
    return this._handles(id) && (this.engine.status(id)?.peers || []).filter((p) => canEdit(p.role)).every((p) => p.userId >= this.identity.userId)
  }

  // A queue that takes on each request by itself. (The task's id is made
  // from the request's, so two computers doing it at once make one.)
  _takeByItself (id, all) {
    const q = readQueue(this._queue(id).ydoc)
    if (!q.auto || !q.goesTo || !this._canHold(q.goesTo) || !this._firstToHandle(id)) return
    for (const r of all) if (r.state === 'new' && !r.answered && !r.task && !r.passed) this.acceptRequest(id, r.id, { into: q.goesTo, by: null })
  }

  // Files put in the queue's folder since it was chosen: each is a request
  // from whoever put it there, if they have the queue; if not, whoever
  // handles it asks for them.
  _takeIn (id) {
    const { ydoc } = this._queue(id)
    const q = readQueue(ydoc)
    if (!q.open || !q.intake || !this.shared.isFolder(q.intake) || !answersReady(ydoc)) return
    const had = new Set(readRequests(ydoc, this.identity).map((r) => r.file).filter(Boolean))
    const here = new Set(this.engine.membersDetailed(id).map((m) => m.userId))
    const me = this.identity.userId
    for (const [file, it] of this.shared.items(q.intake)) {
      if (!it.type || NOT_ASKED.has(it.type) || it.at < q.intakeSince || had.has(file)) continue
      if (it.by !== me && (here.has(it.by) || !this._firstToHandle(id))) continue
      this._send(id, { what: 'request', title: this.files.get(file)?.title || it.title || $t('A file'), kind: null, details: '', need: null, answers: [], file, ...(it.by === me ? {} : { for: it.byName || $t('Someone') }) })
    }
  }

  // Passes a request on to another queue I may ask in.
  passOn (id, requestId, to) {
    this._queueToRun(id)
    const r = this._request(id, requestId)
    if (to === id) throw new Error($t('This request is already in that queue.'))
    if (r.state === 'withdrawn' || r.passed) throw new Error(r.passed ? $t('This request has already been forwarded.') : $t('{name} withdrew this request.', { name: r.name }))
    const there = readQueue(this._queue(to).ydoc)
    if (!there.open) throw new Error($t('That group isn’t accepting requests right now.'))
    const said = r.messages.map((m) => `${m.name}: ${m.text}`)
    const sent = this._send(to, { what: 'request', title: r.title, kind: null, details: [r.details, ...said].filter(Boolean).join('\n\n'), need: r.need, answers: r.answers, file: r.file, for: r.name })
    this._setHandled(this._queue(id).ydoc, r, { state: 'passed', passed: { queue: to, id: sent, title: this.files.get(to).title } })
  }

  // One I passed on: what the other group says comes back here, and what's
  // said here goes there.
  _carryBack (id, r) {
    if (this.files.get(r.passed.queue)?.type !== 'requests') return
    const there = () => readRequests(this._queue(r.passed.queue).ydoc, this.identity).find((x) => x.id === r.passed.id && x.mine)
    let x = there()
    if (!x) return
    const { ydoc } = this._queue(id)
    const told = new Set(x.messages.map((m) => m.src).filter(Boolean))
    const since = x.at
    for (const m of r.messages) if (!m.team && m.at > since && !told.has(m.id)) this._send(r.passed.queue, { what: 'message', on: x.id, text: m.text, src: m.id })
    if (r.state === 'withdrawn' && !isOver(x.state)) this._send(r.passed.queue, { what: 'withdraw', on: x.id })
    x = there()
    const replies = ydoc.getMap(REPLIES)
    for (const m of x.messages) {
      const key = idFrom(m.id).slice(0, 16)
      if (m.team && !replies.has(key)) ydoc.transact(() => addReply(ydoc, this.identity, r, m.text, { id: key, by: m.by, name: m.name, at: m.at }), 'local')
    }
    const state = x.state === 'new' ? 'passed' : x.state
    if (r.state !== 'withdrawn' && state !== r.state) this._setHandled(ydoc, r, { state })
  }

  // A request's task, wherever it's been moved since: [its board, the card].
  // (In a folder that isn't a project it's on no board: null, the card.)
  _findTask ({ doc, card }) {
    const isFile = this.files.get(card)?.type === 'task' && !this.files.get(card).trashedAt
    if (isFile && !this.projectAround(card) && this.shared.placeOf(card)) return [null, { id: card, ...readTask(this.getDoc(card).ydoc) }, this.shared.placeOf(card)]
    const at = isFile ? this.projectAround(card)?.docId || null : doc
    const ydoc = at === null || this.files.has(at) ? this.workOf(at) : null
    return [ydoc, ydoc && readCard(ydoc, card), at]
  }

  _stateOfTask ({ doc, card }) {
    const [ydoc, c] = this._findTask({ doc, card })
    if (!c) return null // (not here, or deleted: it stays as it was)
    if (!ydoc) return c.done ? 'done' : 'accepted'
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
        title: e.title || $t('Requests'),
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
    return c ? { ...task, doc: at, file: this.files.has(c.id), key: ydoc && issueKey(ydoc, c), title: c.title, where: at ? this.files.get(at)?.title || this.folders.get(at)?.name : $t('your inbox') } : { ...task, away: true }
  }

  // ---- asking ---------------------------------------------------------------------

  // Returns the id it has there.
  _send (id, body) {
    const { ydoc } = this._queue(id)
    const update = sendUpdate(ydoc, this.identity, body)
    if (this._handles(id)) addOwn(ydoc, update)
    else this.engine.respond(id, update)
    this._requestsSoon()
    this._changed()
    return [...Y.decodeUpdate(update).structs][0].parentSub
  }

  ask (id, request) {
    const { ydoc } = this._queue(id)
    if (!readQueue(ydoc).open) throw new Error($t('This group isn’t accepting requests right now.'))
    this._send(id, cleanRequest(ydoc, readFields(ydoc), cleanValue, { ...request, need: isDay(request.need) ? request.need : null }))
  }

  _request (id, requestId) {
    const r = readRequests(this._queue(id).ydoc, this.identity).find((x) => x.id === requestId)
    if (!r) throw new Error($t('This request doesn’t exist.'))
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
    if (!this._request(id, requestId).mine) throw new Error($t('Only the requester can withdraw it.'))
    this._send(id, { what: 'withdraw', on: requestId })
  }

  // ---- handling ----------------------------------------------------------------------

  handleRequest (id, requestId, patch) {
    const ydoc = this._queueToRun(id)
    const r = this._request(id, requestId)
    if (patch.state && !STATES[patch.state]) throw new Error($t('Unknown status.'))
    this._setHandled(ydoc, r, patch)
  }

  // Somewhere a request can go: a project or a shared folder I
  // can add to.
  _canHold (into) { return ['project', 'folder'].includes(this.files.get(into)?.type) && canEdit(this.engine.access(into)?.role) }

  // Takes a request on: it becomes a task in a project or a
  // folder, with what was asked in its notes. by: who's looking after it, if
  // the task isn't anyone's yet. Returns the task's { doc, card }.
  acceptRequest (id, requestId, { into, title = null, assignee = null, by = this.identity.userId }) {
    this._queueToRun(id)
    const r = this._request(id, requestId)
    if (r.task && this._stateOfTask(r.task)) throw new Error($t('This request is already a task.'))
    if (r.state === 'withdrawn') throw new Error($t('{name} withdrew this request.', { name: r.name }))
    if (r.passed) throw new Error($t('This request was forwarded to another group.'))
    into = this.projectIn(into)?.docId || into
    if (!this._canHold(into)) throw new Error(this.files.has(into) ? $t('You can only view that project, so you can’t add to it.') : $t('Choose a project or folder.'))
    const notes = [r.details, ...r.answers.map((a) => $t('{name}: {isValue, select, true {Yes} other {{value}}}', { name: a.name, value: !(a.value === true) ? a.value : '', isValue: a.value === true })), $t('Requested by {name}, in {title}', { name: r.name, title: this.files.get(id).title })].filter(Boolean).join('\n\n')
    const first = idFrom(requestId)
    const card = this.files.has(first) ? newTaskId() : first
    const task = { notes, due: r.need, assignee, asked: { queue: id, request: requestId, name: r.name }, ...(r.file ? { [`ref:${r.file}`]: { by: this.identity.userId, at: Date.now() } } : {}) }
    const name = title?.trim() || r.title
    if (this.shared.isFolder(into)) this.create('task', name, { docId: card, folderId: into, build: (y) => { writeTask(y, { title: name, ...task, done: false, created: Date.now() }) } }).catch((err) => this.emit('error', err))
    else {
      const ydoc = this.workOf(into)
      change(ydoc, () => { addCard(ydoc, readLists(ydoc)[0]?.id, name, { id: card }); updateCard(ydoc, card, task) }, 'local')
    }
    const queue = this._queue(id).ydoc
    if (!readQueue(queue).goesTo) setQueue(queue, { goesTo: into })
    this.handleRequest(id, requestId, { state: 'accepted', who: assignee || by, task: { doc: into, card } })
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
