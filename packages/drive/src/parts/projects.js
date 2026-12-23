// The Drive's side of projects (@commonplace/projects): what a file is part
// of, how a project's going, and everything there is to do across task
// boards.
//
// A project never gives access. For each thing it links, what's shown is
// what I have; for something I don't have, only who linked it. And whoever
// can share something is told which of the project's people can't open it.

import { canEdit, sealTo, parseInvite, deriveDocKeys } from '@commonplace/core'
import { link, unlink, GIVEN } from '@commonplace/projects/model'
import { bySoonest } from '@commonplace/tasks/work'

export class Projects {
  // docId -> the projects of mine that link it. Worked out once per change,
  // since it's asked for each file shown.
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

  projectsOf (docId) { return this._linkedIn().get(docId) || [] }

  _projectToChange (projectId) {
    if (this.files.get(projectId)?.type !== 'project') throw new Error('That project is no longer in your Drive.')
    if (!canEdit(this.engine.access(projectId)?.role)) throw new Error('You can only view this project, so you can’t change what’s in it.')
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
    if (!['viewer', 'commenter', 'editor'].includes(role)) throw new Error('Unknown role.')
    const project = this.project(projectId)
    const people = new Map(this.engine.membersDetailed(this.shared.accessId(projectId)).map((m) => [m.userId, m]))
    const not = []
    let given = 0
    for (const l of project.links) {
      if (!ids.includes(l.id) || !l.here || !l.manage) continue
      for (const { userId, name } of l.cannot) {
        const enc = people.get(userId)?.enc
        try {
          if (!enc) throw new Error(`${name} hasn’t been let into the project yet.`)
          const invite = this.invite(l.id, role, { once: true, expiresIn: 30 * 864e5, note: `${name}, through ${this.files.get(projectId).title}` })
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
    if (!invite) throw new Error('That isn’t there for you any more. Ask for it again.')
    // (An invite says itself which file it's for.)
    if (parseInvite(invite)?.token?.f !== id && deriveDocKeys(parseInvite(invite)?.secret || Buffer.alloc(32)).docId !== id) throw new Error('That invite is for something else, so it wasn’t used.')
    return this.join(invite)
  }

  // Boards, with what's to do on them: [{ docId, title, work, projects }].
  _boards () {
    return this.ofType('tasks').filter((e) => !e.trashedAt).map((e) => ({ docId: e.docId, title: e.title || 'Untitled tasks', work: this.glance(e.docId).work, edit: canEdit(this.engine.access(e.docId)?.role) })).filter((b) => b.work)
  }

  _taskOn (b, t) { return { ...t, board: b.docId, boardTitle: b.title, edit: b.edit, assigneeName: t.assignee ? (t.assignee === this.identity.userId ? 'You' : this._nameIn(b.docId, t.assignee)) : null } }

  // How a project's going: { goal, status, due, doneAt, links, tasks }.
  project (projectId) {
    const entry = this.files.get(projectId)
    const plan = entry?.type === 'project' && this.glance(projectId).work
    if (!plan) return null
    const { linked, ...rest } = plan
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
    const boards = this._boards().filter((b) => linked.some((l) => l.id === b.docId))
    const sum = (k) => boards.reduce((n, b) => n + b.work[k], 0)
    return {
      ...rest,
      links,
      tasks: {
        total: sum('total'),
        done: sum('done'),
        boards: boards.map((b) => ({ docId: b.docId, title: b.title, total: b.work.total, done: b.work.done, sprint: b.work.sprint, edit: b.edit })),
        open: boards.flatMap((b) => b.work.open.map((t) => this._taskOn(b, t))).sort(bySoonest),
        finished: boards.flatMap((b) => b.work.finished.map((t) => this._taskOn(b, t))).sort((a, b) => b.at - a.at)
      }
    }
  }

  // Everything that's mine to do, on every board, and what I finished lately.
  myWork () {
    const mine = (list) => (b) => b.work[list].filter((t) => t.assignee === this.identity.userId).map((t) => ({ ...this._taskOn(b, t), projects: this.projectsOf(b.docId) }))
    const boards = this._boards()
    return {
      boards: boards.length,
      open: boards.flatMap(mine('open')).sort(bySoonest),
      finished: boards.flatMap(mine('finished')).sort((a, b) => b.at - a.at)
    }
  }
}
