// How tasks in different places relate (@commonplace/tasks/links). A link is
// on one of the two tasks; this finds the other wherever it is, shows a
// board what's known of those outside it, and moves dates along.

import { $t } from '@commonplace/words'
import { canEdit } from '@commonplace/core'
import { readTask } from '@commonplace/tasks/file'
import { ELSEWHERE, change } from '@commonplace/tasks/where'
import { allCards, readCard, updateCard } from '@commonplace/tasks/model'
import { isFinished, issueKey } from '@commonplace/tasks/issues'
import { clashesAfter, comesBefore, link, linkKey, linksOn, movedDates, needs, pushedBy, IN_A_CIRCLE } from '@commonplace/tasks/links'
import { INBOX } from './tasks.js'

const MOST_FOUND = 12

export class TaskLinks {
  // Every link there is: { of: task -> its own, to: task -> [those linking
  // to it] }. Worked out once, then kept up as tasks change.
  _linked () {
    if (!this._links) {
      this._links = { of: new Map(), to: new Map() }
      for (const e of this.ofType('task')) if (!e.trashedAt && !e.ended) this._noteLinks(e.docId)
    }
    return this._links
  }

  // Returns the tasks it links to, or did.
  _noteLinks (id) {
    const { of, to } = this._links
    const had = of.get(id) || []
    const e = this.files.get(id)
    const now = e && !e.trashedAt && !e.ended ? linksOn(this.glance(id).work) : []
    for (const l of had) to.set(l.to, (to.get(l.to) || []).filter((x) => x !== id))
    for (const l of now) to.set(l.to, [...(to.get(l.to) || []), id])
    if (now.length) of.set(id, now); else of.delete(id)
    return [...had, ...now].map((l) => l.to)
  }

  _boardOf (id) { return this.projectAround(id)?.docId || INBOX }

  // A task changed, or (null) what's where did: the boards showing one it
  // relates to hear of it, and so do those who can't see it (_tellWaiting).
  _linksChanged (id) {
    if (!id) { this._links = null; return }
    if (!this._links) return
    for (const x of new Set([...this._noteLinks(id), ...(this._links.to.get(id) || [])])) {
      const g = this._gathered?.get(this._boardOf(x))
      if (g) g.around = true
    }
  }

  // What a board shows of a task that isn't on it.
  _taskElsewhere (id) {
    const e = this.files.get(id)
    if (!e) return null
    if (e.trashedAt || e.ended || e.type !== 'task') return { gone: true }
    const c = this.glance(id).work
    if (!c) return null
    const place = this._boardOf(id)
    const ydoc = place ? this.getDoc(place).ydoc : this.workOf(INBOX)
    return {
      title: String(c.title || '').slice(0, 300),
      key: issueKey(ydoc, c),
      type: c.type || 'task',
      place,
      placeTitle: place ? this.files.get(place).title : $t('Inbox'),
      edit: canEdit(this.engine.access(id)?.role),
      finished: isFinished(ydoc, c),
      start: c.start || null,
      due: c.due || null,
      assignee: c.assignee || null,
      links: Object.fromEntries(linksOn(c).map(({ to, ...l }) => [to, l]))
    }
  }

  // Fills in, beside a board's tasks, those elsewhere they relate to. (In
  // the transaction that gathers the board: tasks.js, _refill.)
  _fillElsewhere (g, here) {
    const { of } = this._linked()
    const wanted = new Set()
    for (const [id, links] of of) for (const l of links) if (here.has(id) !== here.has(l.to)) wanted.add(here.has(id) ? l.to : id)
    const map = g.cards.getMap(ELSEWHERE)
    for (const id of [...map.keys()]) if (!wanted.has(id)) map.delete(id)
    for (const id of wanted) {
      const says = this._taskElsewhere(id)
      if (!says) map.delete(id); else if (JSON.stringify(map.get(id)) !== JSON.stringify(says)) map.set(id, says)
    }
    g.around = false
  }

  // The same for one task on its own: { id: what's known of it }.
  tasksAround (id) {
    const { of, to } = this._linked()
    return Object.fromEntries([...new Set([...(of.get(id) || []).map((l) => l.to), ...(to.get(id) || [])])].map((x) => [x, this._taskElsewhere(x)]).filter(([, x]) => x))
  }

  // Whoever has a task waiting for one in a project they haven't got can't
  // see when it's done, so the link says. Only the person who made the link
  // writes that, so that everyone who could doesn't.
  _tellWaiting () {
    for (const [id, links] of this._linked().of) {
      for (const l of links) {
        if (l.type !== 'waits' || l.by !== this.identity.userId || this._boardOf(id) === this._boardOf(l.to)) continue
        const other = this._taskElsewhere(l.to)
        const done = Boolean(other?.gone || other?.finished)
        if (!other || done === Boolean(l.done) || !canEdit(this.engine.access(id)?.role)) continue
        const { to, ...kept } = l
        this._changeAnyTask(id, { [linkKey(to)]: { ...kept, done } })
      }
    }
  }

  // Changes a task wherever it is.
  _changeAnyTask (id, patch) {
    if (this.files.get(id)?.type !== 'task') throw new Error($t('This task no longer exists.'))
    if (!canEdit(this.engine.access(id)?.role)) throw new Error($t('You can only view this task.'))
    const ydoc = this.workOf(this._boardOf(id))
    if (readCard(ydoc, id)) { change(ydoc, () => updateCard(ydoc, id, patch), 'local'); return }
    // (In a folder that's no project.)
    const card = { ...readTask(this.getDoc(id).ydoc), ...patch }
    for (const k of Object.keys(card)) if (card[k] === undefined) delete card[k]
    this._writeTask(id, card)
  }

  // ---- linking -----------------------------------------------------------------------------

  // Why one can't wait for another, or null.
  whyNotWait (id, on) {
    if (id === on) return $t('A task can’t depend on itself.')
    const all = this.ofType('task').filter((e) => !e.trashedAt && !e.ended).map((e) => ({ ...this.glance(e.docId).work, id: e.docId }))
    return comesBefore(needs(all), id, on) ? IN_A_CIRCLE : null
  }

  linkTasks (id, to, type) {
    if (this.files.get(to)?.type !== 'task') throw new Error($t('This task no longer exists.'))
    const why = type === 'waits' && this.whyNotWait(id, to)
    if (why) throw new Error(why)
    const ydoc = this.workOf(this._boardOf(id))
    if (!canEdit(this.engine.access(id)?.role)) throw new Error($t('You can only view the dependent task, so you can’t change it.'))
    if (readCard(ydoc, id)) link(ydoc, id, to, type, { by: this.identity.userId })
    else this._changeAnyTask(id, { [linkKey(to)]: { type, by: this.identity.userId, at: Date.now() } })
  }

  unlinkTasks (id, to) { this._changeAnyTask(id, { [linkKey(to)]: undefined }) }

  // Tasks anywhere by a key or some words: [{ id, title, key, place,
  // placeTitle, finished, edit }], those in `near` first.
  findTasks (text, { near = INBOX, not = [] } = {}) {
    const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean)
    const skip = new Set(not)
    const found = []
    const places = [near, INBOX, ...this._boards().map((b) => b.docId)].filter((x, i, all) => all.indexOf(x) === i && (x === INBOX || this.files.get(x)?.type === 'project'))
    for (const place of places) {
      const ydoc = this.workOf(place)
      for (const c of allCards(ydoc)) {
        if (skip.has(c.id) || c.type === 'epic') continue
        const key = issueKey(ydoc, c)
        const says = `${key || ''} ${c.title || ''}`.toLowerCase()
        if (!words.every((w) => says.includes(w))) continue
        found.push({ id: c.id, title: c.title || '', key, type: c.type || 'task', place, placeTitle: place ? this.files.get(place).title : $t('Inbox'), finished: isFinished(ydoc, c), edit: canEdit(this.engine.access(c.id)?.role), exact: Boolean(key) && key.toLowerCase() === words[0], at: c.created || 0 })
      }
      if (words.length === 0 && found.length >= MOST_FOUND) break
    }
    return found.sort((a, b) => b.exact - a.exact || (b.place === near) - (a.place === near) || a.finished - b.finished || b.at - a.at).slice(0, MOST_FOUND)
  }

  // ---- moving what's after ---------------------------------------------------------------------

  // A task is due later than what waits for it starts: moves those, and
  // what's after them, just far enough. Returns { moved: [{ id, start, due }]
  // as they were, stuck: how many I can't change }.
  moveAfter (id) {
    const { to } = this._linked()
    const seen = new Map()
    const task = (x) => { if (!seen.has(x)) { const t = this._taskElsewhere(x); seen.set(x, t && !t.gone ? t : null) } return seen.get(x) }
    const after = (x) => (to.get(x) || []).filter((y) => (this._links.of.get(y) || []).some((l) => l.to === x && l.type === 'waits'))
    const moves = [...pushedBy(id, { task, after })]
    const can = moves.filter(([x]) => task(x).edit)
    for (const [x, days] of can) this._changeAnyTask(x, movedDates(task(x), days))
    return { moved: can.map(([x]) => ({ id: x, start: task(x).start, due: task(x).due })), stuck: moves.length - can.length }
  }

  // The names of the tasks that start before this one is due, for a view
  // that hasn't its board (a calendar).
  clashesOf (id) { return clashesAfter(this.workOf(this._boardOf(id)), id).map((t) => t.title || $t('Untitled task')) }

  // Puts dates back as they were.
  putDates (list) { for (const { id, start, due } of list) this._changeAnyTask(id, { start: start || null, due: due || null }) }
}
