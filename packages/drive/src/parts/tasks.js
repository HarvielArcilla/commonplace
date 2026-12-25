// Tasks as files (@commonplace/tasks/file): gathering a project's into one
// board, the inbox, moving one anywhere, and what people say on it.
//
// For each project that's looked at, its tasks are kept in a document of
// this computer's own (never synced), in the shape a board has: `cards`. The
// window edits that, the Drive writes each change into the task's file, and
// a change arriving in a file goes into the board. The files are what's
// kept and synced; a board can always be gathered again. It's filled from
// what's known of closed files (glance), so it opens none of them.
//
// Tasks outside any project are the inbox's (board null): they're mine, in
// no folder. In a folder that isn't a project they're files like any other.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { canEdit, canComment } from '@commonplace/core'
import { readThreads, addThread, reply, mentionsIn } from '@commonplace/core/threads'
import { readTask, writeTask } from '@commonplace/tasks/file'
import { keepCards, change, CARDS, ELSEWHERE } from '@commonplace/tasks/where'
import { initTasks, addCard, readCard, readLists, updateCard, allCards } from '@commonplace/tasks/model'
import { canMove, isFinished, issueKey, numberAll, readSprints } from '@commonplace/tasks/issues'
import { waitingFor } from '@commonplace/tasks/links'
import { VIEWS, readViews, setView } from '@commonplace/tasks/views'
import { work } from '@commonplace/tasks/work'
import { add as tellThat, readLog, tell, HOW } from '@commonplace/tasks/story'

const GATHERED = 'gathered' // where a change to a board's document came from: its files
const SOON_MS = 30
export const INBOX = null

export class Tasks {
  // project (or INBOX) -> its tasks' entries. Sorted out once per change to
  // what's where.
  _taskPlaces () {
    if (!this._places) {
      this._places = new Map()
      const near = new Map() // folder -> the project it's in
      const project = (folder) => {
        if (!folder) return null
        if (!near.has(folder)) { near.set(folder, null); near.set(folder, this.projectIn(folder)?.docId || project(this._above(folder))) }
        return near.get(folder)
      }
      for (const e of this.ofType('task')) {
        if (e.trashedAt || e.ended) continue
        // (One moved out of a shared folder stays with whoever had it open.)
        if (this.shared.isFolder(e.space) && !this.shared.items(e.space).has(e.docId)) continue
        const folder = this.shared.placeOf(e.docId)
        const p = project(folder)
        if (!p && folder) continue
        this._places.set(p, [...(this._places.get(p) || []), e])
      }
    }
    return this._places
  }

  // Where a task is: { project: its id, or null, loose: it's in a folder
  // that isn't a project's } (neither: my inbox).
  whereIsTask (id) {
    const project = this.projectAround(id)?.docId || null
    return { project, loose: !project && Boolean(this.shared.placeOf(id)) }
  }

  // ---- gathering ----------------------------------------------------------------------

  // (A second project file in one folder shows the tasks of the one that
  // counts there.)
  _gather (id) {
    const projectId = id && (this.projectIn(this.shared.placeOf(id))?.docId || id)
    this._gathered ||= new Map()
    let g = this._gathered.get(projectId)
    if (!g) {
      const cards = new Y.Doc()
      g = { cards, said: new Map(), stale: true, changed: new Set(), version: 0 }
      this._gathered.set(projectId, g)
      cards.getMap(CARDS).observeDeep((events, tr) => {
        g.version++
        if (tr.origin === GATHERED) return
        const ids = new Set(events.flatMap((e) => (e.path.length ? [e.path[0]] : [...e.keysChanged])))
        for (const id of ids) this._writeCard(projectId, g, id)
      })
      cards.getMap(ELSEWHERE).observe(() => { g.version++ })
      cards.on('update', (update, origin) => { this.emit('cards', projectId, update, origin) })
    }
    if (g.stale || g.changed.size || g.around) this._refill(projectId, g)
    return g
  }

  _refill (projectId, g) {
    const ids = g.stale ? null : g.changed
    const mine = this._taskPlaces().get(projectId) || []
    const here = new Set(mine.map((e) => e.docId))
    const cards = g.cards.getMap(CARDS)
    g.stale = false
    g.changed = new Set()
    g.cards.transact(() => {
      if (!ids) for (const id of [...cards.keys()]) if (!here.has(id)) { cards.delete(id); g.said.delete(id) }
      for (const id of ids || here) {
        const seen = here.has(id) && this.glance(id)
        if (!seen?.work) continue
        const task = seen.talk ? { ...seen.work, talk: seen.talk } : seen.work
        const said = JSON.stringify(task)
        if (g.said.get(id) === said) continue
        g.said.set(id, said)
        let c = cards.get(id)
        if (!c) cards.set(id, c = new Y.Map())
        for (const [k, v] of Object.entries(task)) if (JSON.stringify(c.get(k)) !== JSON.stringify(v)) c.set(k, v)
        for (const k of [...c.keys()]) if (!(k in task)) c.delete(k)
      }
      this._fillElsewhere(g, here)
    }, GATHERED)
  }

  // A task's file changed, or (no id) what's where did: the boards someone
  // is looking at hear of it soon, the others when they're next asked for.
  _tasksChanged (taskId = null) {
    if (!taskId) this._places = null
    this._linksChanged(taskId)
    const home = taskId && (this.projectAround(taskId)?.docId || INBOX)
    for (const [p, g] of this._gathered || []) if (!taskId) g.stale = true; else if (p === home) g.changed.add(taskId)
    this._gatherTimer ||= setTimeout(() => {
      this._gatherTimer = null
      if (this.stopped) return
      for (const [p, g] of [...(this._gathered || [])]) {
        if (p && this.files.get(p)?.type !== 'project') { this._gathered.delete(p); g.cards.destroy() } else if (g.stale || g.changed.size || g.around) this._refill(p, g)
      }
      this._tellWaiting()
    }, SOON_MS)
    this._gatherTimer.unref?.()
  }

  // A board's document, with its tasks where the task functions look for
  // them: a project, or the inbox.
  workOf (id) {
    if (id === INBOX) return keepCards(this._inboxBoard ||= (() => { const y = new Y.Doc(); initTasks(y); return y })(), this._gather(INBOX).cards)
    const ydoc = this.getDoc(id)?.ydoc
    if (!ydoc || this.files.get(id)?.type !== 'project') throw new Error($t('This is no longer in your Drive.'))
    return keepCards(ydoc, this._gather(id).cards)
  }

  // What there is to do in a project or the inbox, worked out again only
  // when something in it changed.
  _workIn (id) {
    const g = this._gather(id)
    const from = id ? this.glance(id) : null
    if (g.work?.version !== g.version || g.work.from !== from) g.work = { version: g.version, from, says: work(this.workOf(id)) }
    return g.work.says
  }

  // ---- writing -------------------------------------------------------------------------

  // (A project's file in no folder gets one with its first task.)
  _folderForTasks (projectId) { return this.shared.placeOf(projectId) || this.giveFolder(projectId) }

  // A card on a board changed here: so does its file. A new card is a new
  // file in the project's folder; a card that's gone is taken out of the
  // folder, into my trash (and back, if that's undone).
  _writeCard (projectId, g, id) {
    const c = g.cards.getMap(CARDS).get(id)
    g.said.delete(id)
    if (!c) {
      if (!this.files.has(id)) return
      if (this.shared.placeOf(id)) this.moveFile(id, null)
      this.trash(id)
      return
    }
    const card = c.toJSON()
    const folderId = projectId ? this._folderForTasks(projectId) : null
    const entry = this.files.get(id)
    if (!entry) {
      this.create('task', card.title || '', { docId: id, folderId, build: (ydoc) => { writeTask(ydoc, card) } }).catch((err) => this.emit('error', err))
      if (projectId) this.countEdit(projectId)
      return
    }
    if (entry.trashedAt) { this.untrash(id); if (folderId) this._place(id, folderId) }
    if (!canEdit(this.engine.access(id)?.role)) { g.changed.add(id); this._tasksChanged(id); return }
    if (this._writeTask(id, card, projectId && keepCards(this.getDoc(projectId).ydoc, g.cards))) {
      this._patch(id, { contributed: true, lastEditedAt: Date.now() })
      if (projectId) this.countEdit(projectId)
    }
  }

  // (Signed, so that others see who changed it, and with what changed in its
  // story. board: the project it's in, as workOf gives it.)
  _writeTask (id, card, board = null) {
    const doc = this.getDoc(id)
    tell(doc.ydoc, readTask(doc.ydoc), card, { by: this.identity.userId, board })
    doc.ydoc.transact(() => this._signLocalEdits(doc), 'local-meta')
    this.touchPerson(id)
    return writeTask(doc.ydoc, card)
  }

  // From the window: a change to a board's tasks.
  applyCards (projectId, update) {
    if (projectId && !canEdit(this.engine.access(projectId)?.role)) return
    Y.applyUpdate(this._gather(projectId).cards, update, 'renderer')
  }

  cardsState (projectId) { return Y.encodeStateAsUpdate(this._gather(projectId).cards) }

  // Writes something down without saying where it goes.
  jot (title, fields = {}) {
    const ydoc = this.workOf(INBOX)
    let id
    change(ydoc, () => {
      id = addCard(ydoc, null, String(title || '').trim().slice(0, 500))
      updateCard(ydoc, id, { assignee: this.identity.userId, ...fields })
    }, 'local')
    return id
  }

  // ---- moving ----------------------------------------------------------------------------

  // Moves a task into a project or the inbox, with the tasks in it (an
  // epic's too), their comments and everything else. It takes a number where it arrives and remembers the old one.
  // Returns the task's id. folderId: where in the project, if not at its top.
  moveTask (id, to = INBOX, { folderId = null } = {}) {
    if (this.files.get(id)?.type !== 'task') throw new Error($t('This task no longer exists.'))
    const target = to && this.files.get(to)
    if (to && target?.type !== 'project') throw new Error($t('Choose a project to move it to.'))
    if (to && !canEdit(this.engine.access(to)?.role)) throw new Error($t('You can only view that project, so you can’t add to it.'))
    const home = this.projectAround(id)?.docId || INBOX
    const loose = !home && Boolean(this.shared.placeOf(id)) // (in a folder that's no project)
    if (home === to && !loose) return id
    const board = this.workOf(home)
    if (home && !canEdit(this.engine.access(home)?.role)) throw new Error($t('You can only view the current project, so you can’t move tasks out of it.'))
    const all = loose ? [{ id, ...readTask(this.getDoc(id).ydoc) }] : allCards(board)
    const moving = [id]
    for (const x of moving) for (const c of all) if ((c.parent === x || c.epic === x) && !moving.includes(c.id)) moving.push(c.id)
    const listName = new Map(readLists(board).map((l) => [l.id, l.name.toLowerCase()]))
    const lists = to ? readLists(this.workOf(to)) : []
    const arrive = (c) => {
      const key = issueKey(board, c)
      return { list: lists.find((l) => l.name.toLowerCase() === listName.get(c.list))?.id || lists[0]?.id || null, num: null, sprint: null, epic: moving.includes(c.epic) ? c.epic : null, parent: moving.includes(c.parent) ? c.parent : null, ...(key ? { was: [...new Set([...(c.was || []), key])] } : {}) }
    }
    folderId ||= to && this._folderForTasks(to)
    const cards = moving.map((x) => all.find((c) => c.id === x))
    const [from, went] = [home, to].map((p) => (p ? this.files.get(p).title : null))
    for (const c of cards) {
      const doc = this.getDoc(c.id)
      const next = { ...c, ...arrive(c) }
      doc.ydoc.transact(() => this._signLocalEdits(doc), 'local-meta')
      this.touchPerson(c.id)
      writeTask(doc.ydoc, next)
      tellThat(doc.ydoc, [{ at: Date.now(), by: this.identity.userId, what: 'place', from, to: went }])
      this._place(c.id, folderId)
    }
    this._forgetProjects()
    if (to) { numberAll(this.workOf(to)); this.countEdit(to) }
    this._changed()
    return id
  }

  // ---- across projects ---------------------------------------------------------------------

  // Every task I have, wherever it is, with what a view across projects says
  // of each: { places: [{ id, title, edit, lists }], people, cards }.
  everything () {
    const people = { [this.identity.userId]: this.identity.name }
    const boards = [...this._boards(), { docId: INBOX, title: $t('Inbox'), edit: true }]
    const places = []
    const cards = boards.flatMap(({ docId, title, edit }) => {
      const ydoc = this.workOf(docId)
      const lists = readLists(ydoc)
      places.push({ id: docId, title, edit, lists: lists.length ? lists.map((l) => l.name) : [$t('To do')] })
      const sprints = new Map(readSprints(ydoc).map((s) => [s.id, s]))
      return allCards(ydoc).map(({ notes, ...c }) => {
        if (c.assignee && !people[c.assignee]) people[c.assignee] = docId ? this._nameIn(docId, c.assignee) : $t('Someone')
        const s = sprints.get(c.sprint)
        return { ...c, notes: notes ? String(notes).slice(0, 300) : '', place: docId, placeTitle: title, edit, key: issueKey(ydoc, c), finished: isFinished(ydoc, c), listName: lists.find((l) => l.id === c.list)?.name || lists[0]?.name || $t('To do'), sprintName: s && s.state !== 'closed' ? s.name : null, running: s?.state === 'active', waits: waitingFor(ydoc, c.id).length > 0 }
      })
    })
    return { places, people, cards }
  }

  // Changes a task from outside its board. listName: moves it to the list
  // of that name there.
  changeTask (board, id, { listName, ...patch }) {
    const ydoc = this.workOf(board)
    if (board && !canEdit(this.engine.access(board)?.role)) throw new Error($t('You can only view this task’s project.'))
    const c = readCard(ydoc, id)
    if (!c) throw new Error($t('This task no longer exists.'))
    if (listName !== undefined) {
      const list = readLists(ydoc).find((l) => l.name.toLowerCase() === String(listName).toLowerCase())
      if (!list) throw new Error($t('{hasBoard, select, true {{title}} other {Your inbox}} has no list named “{listName}”.', { title: board ? this.files.get(board).title : '', hasBoard: Boolean(board), listName }))
      if (!canMove(ydoc, c.list, list.id)) throw new Error($t('Tasks in this list can’t be moved directly to “{name}”.', { name: list.name }))
      patch.list = list.id
    }
    change(ydoc, () => updateCard(ydoc, id, patch), 'local')
  }

  // My own views, across projects (kept in my Drive's index).
  myViews () { return readViews(this.index.getMap(VIEWS)) }
  setMyView (view) { const id = setView(this.index.getMap(VIEWS), view); this._changed(); return id }
  dropMyView (id) { this.index.getMap(VIEWS).delete(id); this._changed() }

  // ---- what people say on it -------------------------------------------------------------

  // Everything that's been said on a task and done to it, oldest first:
  // [{ id, at, by, name, mine, text, how }] said, [{ at, by, name, mine,
  // what, from, to }] done.
  taskStory (id) {
    if (this.files.get(id)?.type !== 'task') return null
    const { ydoc } = this.getDoc(id)
    const who = (userId) => ({ by: userId, name: this._nameIn(id, userId), mine: userId === this.identity.userId })
    const person = (x) => (x ? (x === this.identity.userId ? 'you' : this._nameIn(id, x)) : null)
    return [
      ...readThreads(ydoc).flatMap((t) => t.messages.map((m) => ({ id: m.id, at: m.at, text: m.text, how: HOW[m.how] ? m.how : null, ...who(m.userId) }))),
      ...readLog(ydoc).map((x) => ({ at: x.at, what: x.what, from: x.what === 'assignee' ? person(x.from) : x.from, to: x.what === 'assignee' ? person(x.to) : x.to, ...who(x.by) }))
    ].sort((a, b) => a.at - b.at)
  }

  // how: with an update, how it's going (story.js), which shows on the task.
  sayOnTask (id, text, how = null) {
    if (this.files.get(id)?.type !== 'task') throw new Error($t('This task is no longer in your Drive.'))
    const role = this.engine.access(id)?.role
    if (!canEdit(role) && !canComment(role)) throw new Error($t('You can only view this task.'))
    if (how && (!HOW[how] || !canEdit(role))) throw new Error($t('Only people who can edit a task can post updates.'))
    const { ydoc } = this.getDoc(id)
    // (Written on a copy, so that a commenter's goes the way comments do.)
    const copy = new Y.Doc()
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(ydoc))
    const had = Y.encodeStateVector(copy)
    const people = this.engine.membersDetailed(id).map((m) => ({ userId: m.userId, name: this._nameIn(id, m.userId) }))
    const said = { userId: this.identity.userId, text, mentions: mentionsIn(text, people), how }
    const [thread] = readThreads(copy)
    if (thread) reply(copy, thread.id, said); else addThread(copy, { ...said, anchor: { kind: 'task' } })
    this.engine.applyLocalUpdate(id, Y.encodeStateAsUpdate(copy, had), 'local')
    copy.destroy()
    this.touchPerson(id)
    if (how) writeTask(ydoc, { ...readTask(ydoc), how: { is: how, at: Date.now(), by: this.identity.userId, text: String(text).slice(0, 300) } })
    this._tasksChanged(id)
  }
}

