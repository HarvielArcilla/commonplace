// The Drive's side of projects (@commonplace/projects): which folder is
// which project, what a file is part of, how a project's going, what's
// changed in it, and everything there is to do across projects.
//
// The folder a project's file is in is the project, as with Git: what's in
// it is in the project, down to a folder that's a project itself. If two
// people make a folder a project at once there are two files; the older
// counts, and the other can be merged into it. A project's file outside any
// folder just links things.
//
// A project never gives access: its folder does, like any folder. For each
// thing it links from elsewhere, what's shown is what I have; for something
// I don't have, only who linked it. And whoever can share something is told
// which of the project's people can't open it.

import { $t } from '@commonplace/words'
import { canEdit, sealTo, parseInvite, deriveDocKeys } from '@commonplace/core'
import * as Y from 'yjs'
import { link, unlink, bringIn, copyWork, initProject, setRoom, GIVEN } from '@commonplace/projects/model'
import { initTasks, readCard, readLists } from '@commonplace/tasks/model'
import { isFinished, issueKey, numberAll } from '@commonplace/tasks/issues'
import { bySoonest } from '@commonplace/tasks/work'

const NAME_MS = 700
const LOOK_MS = 30 * 60e3
const MOST_CHANGES = 100
const NOT_FILES = new Set(['folder', 'share', 'chat', 'talk', 'notes', 'org', 'task'])

export class Projects {
  // ---- which folder is which project ---------------------------------------------

  // folderId -> the project files in it, the one that counts first. Worked
  // out once per change, since it's asked for each file shown.
  _projectFiles () {
    if (!this._inFolders) {
      this._inFolders = new Map()
      for (const e of this.ofType('project')) {
        const folder = this.shared.placeOf(e.docId)
        // (One taken out of a shared folder stays with whoever had it open.)
        if (e.trashedAt || !folder || (this.shared.isFolder(e.space) && !this.shared.items(e.space).has(e.docId))) continue
        this._inFolders.set(folder, [...(this._inFolders.get(folder) || []), e])
      }
      const since = (e) => this.glance(e.docId).work?.since || Infinity
      for (const files of this._inFolders.values()) files.sort((a, b) => since(a) - since(b) || (a.docId < b.docId ? -1 : 1))
    }
    return this._inFolders
  }

  // The project a folder is, or null.
  projectIn (folderId) { return this._projectFiles().get(folderId)?.[0] || null }

  // The folder a project is, or null (it's in none, or another counts there).
  folderOfProject (projectId) {
    const folder = this.shared.placeOf(projectId)
    return folder && this.projectIn(folder)?.docId === projectId ? folder : null
  }

  _above (id) { return this.shared.isFolder(id) || this.files.has(id) ? this.shared.placeOf(id) : this.folders.get(id)?.parentId || null }

  // The project something is in: the nearest folder above it that's one.
  projectAround (id) {
    let at = this._above(id)
    if (at && at === this.folderOfProject(id)) at = this._above(at)
    for (const seen = new Set(); at && !seen.has(at); at = this._above(at)) {
      seen.add(at)
      const p = this.projectIn(at)
      if (p && p.docId !== id) return p
    }
    return null
  }

  // docId -> the projects of mine that link it.
  _linkedIn () {
    if (!this._projectsOf) {
      this._projectsOf = new Map()
      for (const e of this.ofType('project')) {
        if (e.trashedAt) continue
        for (const { id } of this.glance(e.docId).work?.linked || []) this._projectsOf.set(id, [...(this._projectsOf.get(id) || []), { id: e.docId, title: e.title }])
      }
    }
    return this._projectsOf
  }

  // What something is part of: the project it's in, then those linking it
  // ({ id, title, linked }).
  projectsOf (docId) {
    const around = this.projectAround(docId)
    return [...(around ? [{ id: around.docId, title: around.title, linked: false }] : []), ...(this._linkedIn().get(docId) || []).filter((p) => p.id !== around?.docId).map((p) => ({ ...p, linked: true }))]
  }

  _forgetProjects () { this._projectsOf = null; this._inFolders = null; this._tasksChanged() }

  // A new project: a folder, with the project's file in it. In a shared
  // folder it's one too, with the same people.
  // fill(ydoc): puts its lists and first tasks in, instead of the usual lists.
  async createProject (name, parentId = null, options = {}) {
    const title = String(name || '').trim() || $t('Untitled project')
    const folderId = parentId && this.shared.isFolder(parentId) ? await this.createSharedFolder(title, parentId) : this.createFolder(title, parentId)
    return this.makeProject(folderId, options)
  }

  // Makes a folder a project. Returns the project's id.
  async makeProject (folderId, { fill = null } = {}) {
    const name = this.shared.isFolder(folderId) ? this.files.get(folderId).title : this.folders.get(folderId)?.name
    if (!name) throw new Error($t('This folder is no longer in your Drive.'))
    if (this.projectIn(folderId)) throw new Error($t('This folder is already a project.'))
    const id = await this.create('project', name, { folderId, build: fill && ((ydoc) => initProject(ydoc, name, { lists: false })) })
    if (fill) {
      const from = new Y.Doc()
      fill(from)
      copyWork(this.workOf(id), from)
      if (!readLists(from).length) initTasks(this.workOf(id))
      numberAll(this.workOf(id))
      from.destroy()
    }
    return id
  }

  // It's an ordinary folder again: the project's file, with its goal, lists
  // and sprints, goes to my trash. What's in the folder stays, tasks too.
  stopProject (folderId) {
    for (const { docId } of [...(this._projectFiles().get(folderId) || [])]) {
      this._projectToChange(docId)
      this.moveFile(docId, null)
      this.trash(docId)
    }
    this._changed()
  }

  // A project's file that's in no folder gets one, beside where it was.
  giveFolder (projectId) {
    if (this.shared.placeOf(projectId)) throw new Error($t('This project already has a folder.'))
    this._projectToChange(projectId)
    const folderId = this.createFolder(this.files.get(projectId).title || $t('Untitled project'))
    this.moveFile(projectId, folderId)
    return folderId
  }

  // Everything another project's file here has to do comes into this one, and its file goes to the trash. Returns how many tasks came.
  mergeWork (projectId, fromId) {
    const ydoc = this._projectToChange(projectId)
    const from = this.files.get(fromId)
    if (from?.type !== 'project' || fromId === projectId) throw new Error($t('Only a project can be merged into a project.'))
    if (!canEdit(this.engine.access(fromId)?.role)) throw new Error($t('You can only view that project, so you can’t move its contents.'))
    this.workOf(projectId)
    const n = bringIn(ydoc, this.workOf(fromId))
    ydoc.transact(() => unlink(ydoc, fromId), 'local')
    if (this.shared.isFolder(from.space)) this.moveFile(fromId, null)
    this.trash(fromId)
    this.countEdit(projectId)
    return n
  }

  // A project and its folder have one name, whichever is renamed.
  _nameFolderSoon (projectId) {
    clearTimeout(this._naming?.get(projectId))
    this._naming ||= new Map()
    const timer = setTimeout(() => {
      this._naming.delete(projectId)
      const folder = !this.stopped && this.folderOfProject(projectId)
      const title = this.files.get(projectId)?.title
      if (folder && title && title !== (this.folders.get(folder)?.name || this.files.get(folder)?.title)) this.renameFolder(folder, title)
    }, NAME_MS)
    timer.unref?.()
    this._naming.set(projectId, timer)
  }

  // ---- what it links from elsewhere -------------------------------------------------

  _projectToChange (projectId) {
    if (this.files.get(projectId)?.type !== 'project') throw new Error($t('This project is no longer in your Drive.'))
    if (!canEdit(this.engine.access(projectId)?.role)) throw new Error($t('You can only view this project, so you can’t change its contents.'))
    return this.getDoc(projectId).ydoc
  }

  linkToProject (projectId, ids) {
    const ydoc = this._projectToChange(projectId)
    const mine = ids.filter((id) => id !== projectId && this.files.has(id))
    ydoc.transact(() => link(ydoc, mine, this.identity.userId), 'local')
    this.touchPerson(projectId) // (its people see who linked what)
    this.countEdit(projectId)
  }

  unlinkFromProject (projectId, id) {
    const ydoc = this._projectToChange(projectId)
    ydoc.transact(() => unlink(ydoc, id), 'local')
    this.countEdit(projectId)
  }

  // Gives the project's people things it links that they can't open and I may
  // share: an invite for one person each, sealed to them, which they take
  // when they like (takeGiven). Returns { given, not: [{ title, why }] }.
  giveLinked (projectId, ids, role = 'viewer') {
    const ydoc = this._projectToChange(projectId)
    if (!['viewer', 'commenter', 'editor'].includes(role)) throw new Error($t('Unknown role.'))
    const project = this.project(projectId)
    const people = new Map(this.engine.membersDetailed(this.shared.accessId(projectId)).map((m) => [m.userId, m]))
    const not = []
    let given = 0
    for (const l of project.links) {
      if (!ids.includes(l.id) || !l.here || !l.manage) continue
      for (const { userId, name } of l.cannot) {
        const enc = people.get(userId)?.enc
        try {
          if (!enc) throw new Error($t('{name} doesn’t have access to the project yet.', { name }))
          const invite = this.invite(l.id, role, { once: true, expiresIn: 30 * 864e5, note: $t('{name}, through {title}', { name, title: this.files.get(projectId).title }) })
          ydoc.transact(() => ydoc.getMap(GIVEN).set(`${l.id}/${userId}`, sealTo(enc, Buffer.from(invite))), 'local')
          given++
        } catch (err) { not.push({ title: l.title, why: err.message }); break }
      }
    }
    return { given, not }
  }

  // Takes something I was given in a project into my Drive.
  async takeGiven (projectId, id) {
    const sealed = this.getDoc(projectId)?.ydoc.getMap(GIVEN).get(`${id}/${this.identity.userId}`)
    const invite = typeof sealed === 'string' && this.identity.openSealed(sealed)?.toString()
    if (!invite) throw new Error($t('This is no longer available to you. Ask for it again.'))
    // (An invite says itself which file it's for.)
    if (parseInvite(invite)?.token?.f !== id && deriveDocKeys(parseInvite(invite)?.secret || Buffer.alloc(32)).docId !== id) throw new Error($t('This invite is for a different file, so it wasn’t used.'))
    return this.join(invite)
  }

  // ---- what there is to do -----------------------------------------------------------

  // Projects, with what's to do in them.
  _boards () {
    return this.ofType('project').filter((e) => !e.trashedAt)
      .map((e) => ({ docId: e.docId, title: e.title || $t('Untitled project'), work: this._workIn(e.docId), edit: canEdit(this.engine.access(e.docId)?.role) }))
  }

  _taskOn (b, t) { return { ...t, board: b.docId, boardTitle: b.title, edit: b.edit, assigneeName: t.assignee ? (t.assignee === this.identity.userId ? $t('You') : this._nameIn(b.docId, t.assignee)) : null } }

  // The files in a project's folder, but not those of a project inside it.
  _filesIn (projectId) {
    const folder = this.folderOfProject(projectId)
    if (!folder) return []
    const whose = new Map() // folder -> the project around what's in it
    const around = (f) => {
      if (!f) return null
      if (!whose.has(f)) { whose.set(f, null); whose.set(f, this.projectIn(f)?.docId || around(this._above(f))) }
      return whose.get(f)
    }
    return [...this.files.values()].filter((e) => !e.trashedAt && e.docId !== projectId && !NOT_FILES.has(e.type) && around(this.shared.placeOf(e.docId)) === projectId)
  }

  // Everything about a project: its goal and status, its folder, what it's
  // in and what's in it, its links, and its tasks.
  project (projectId) {
    const entry = this.files.get(projectId)
    const plan = entry?.type === 'project' && this.glance(projectId).work
    if (!plan) return null
    const { linked, ...rest } = plan
    const own = this._workIn(projectId)
    const me = this.identity.userId
    const given = this.getDoc(projectId).ydoc.getMap(GIVEN)
    const team = (this.describe(projectId)?.members || []).filter((m) => m.userId !== me && !m.pending)
    const links = linked.map(({ id, by, at }) => {
      const here = this.files.get(id)
      if (!here) return { id, by, byName: by ? this._nameIn(projectId, by) : null, at, here: false, given: given.has(`${id}/${me}`) }
      const has = new Set(this.engine.membersDetailed(id).map((m) => m.userId))
      const access = this.engine.access(id) || {}
      return { id, by, byName: by ? this._nameIn(projectId, by) : null, at, here: true, type: here.type, title: here.title, trashed: Boolean(here.trashedAt), cannot: team.filter((m) => !has.has(m.userId)).map((m) => ({ userId: m.userId, name: m.name, given: given.has(`${id}/${m.userId}`) })), manage: Boolean(access.manage) }
    })
    const folderId = this.folderOfProject(projectId)
    const files = this._filesIn(projectId)
    const inside = files.filter((e) => e.type !== 'project').sort((a, b) => Math.max(b.lastChangedAt || 0, b.lastEditedAt || 0, b.addedAt || 0) - Math.max(a.lastChangedAt || 0, a.lastEditedAt || 0, a.addedAt || 0))
    const board = { docId: projectId, title: entry.title, edit: canEdit(this.engine.access(projectId)?.role) }
    return {
      ...rest,
      folder: folderId ? { id: folderId, shared: this.shared.isFolder(folderId) } : null,
      // Another project's file in this folder: this one's twin.
      twins: folderId ? this._projectFiles().get(folderId).slice(1).map((e) => ({ docId: e.docId, title: e.title })) : [],
      around: (() => { const p = this.projectAround(projectId); return p ? { docId: p.docId, title: p.title } : null })(),
      projects: this.ofType('project').filter((e) => !e.trashedAt && e.docId !== projectId && this.projectAround(e.docId)?.docId === projectId && this.folderOfProject(e.docId)).map((e) => { const plan = this.glance(e.docId).work; const w = this._workIn(e.docId); return { docId: e.docId, title: e.title, status: plan?.status, due: plan?.due, total: w.total, done: w.done } }),
      files: { count: inside.length, latest: inside.slice(0, 6).map((e) => e.docId) },
      links,
      tasks: {
        total: own.total,
        done: own.done,
        edit: board.edit,
        sprints: rest.rooms.sprints ? own.sprints : [],
        epics: own.epics,
        milestones: own.milestones,
        open: own.open.map((t) => this._taskOn(board, t))
      }
    }
  }

  // Shows one of its rooms, or hides it, for everyone in the project.
  setRoom (projectId, room, on) {
    const ydoc = this._projectToChange(projectId)
    ydoc.transact(() => setRoom(ydoc, room, on), 'local')
    this._changed()
  }

  // Opens a project's home: when I last looked before now (null the first
  // time). Going back to it within the half hour is the same look. Kept in
  // my Drive's index, so it's the same on all my computers.
  look (projectId, now = Date.now()) {
    const map = this.index.getMap('looked')
    const { at = null, before = null } = map.get(projectId) || {}
    const since = at && now - at < LOOK_MS ? before : at
    if (this.files.get(projectId)?.type === 'project') map.set(projectId, { at: now, before: since })
    return since
  }

  // What other people have done in a project since then, newest first:
  // [{ docId, type, title, key, what: 'new' | 'done' | 'changed', by, at }].
  changedSince (projectId, since) {
    if (!since) return []
    const board = this.workOf(projectId)
    const lists = new Set(this._gather(projectId).cards.getMap('cards').keys())
    const out = []
    for (const e of [...this._filesIn(projectId), ...[...lists].map((id) => this.files.get(id)).filter(Boolean)]) {
      const { at, by, mine } = this._lastChange(e)
      const c = e.type === 'task' ? readCard(board, e.docId) : null
      const mineToo = e.owner?.userId === this.identity.userId
      const isNew = !mineToo && (c ? c.created : e.addedAt) > since
      if (!isNew && !(at > since && at >= mine)) continue
      out.push({ docId: e.docId, type: e.type, title: e.title || $t('Untitled'), key: c && issueKey(board, c), what: c && isFinished(board, c) && c.finishedAt > since ? 'done' : isNew ? 'new' : 'changed', by: (at > since && by) || (isNew && e.owner?.name) || null, at: Math.max(at, isNew ? (c ? c.created : e.addedAt) : 0) })
    }
    return out.sort((a, b) => b.at - a.at).slice(0, MOST_CHANGES)
  }

  // Everything that's mine to do, everywhere, and what I finished lately;
  // and my inbox: tasks in no project.
  myWork () {
    const mine = (list) => (b) => b.work[list].filter((t) => t.assignee === this.identity.userId).map((t) => ({ ...this._taskOn(b, t), projects: this.projectsOf(b.docId) }))
    const boards = this._boards()
    const inbox = this._workIn(null)
    const loose = (t) => ({ ...t, board: null, boardTitle: null, edit: true, projects: [], assigneeName: null })
    return {
      boards: boards.length,
      inbox: { open: inbox.open.map(loose), finished: inbox.finished.map(loose) },
      open: boards.flatMap(mine('open')).sort(bySoonest),
      finished: boards.flatMap(mine('finished')).sort((a, b) => b.at - a.at)
    }
  }
}
