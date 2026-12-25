// Every date that matters to a project, in one place: when it's due, its
// milestones, its sprints, its tasks, and the events in the calendars kept
// in its folder. Nothing is copied: each is read from where it is, and
// moving one to another day changes it there. For a project's Calendar and
// for your own calendars.

import { $t } from '@commonplace/words'
import { canEdit } from '@commonplace/core'
import { occurrences, addEvent, updateEvent, deleteEvent, readEvent, moveEvent, dayKey, fromDayKey, addDays } from '@commonplace/calendar/model'
import { allCards, readCard, updateCard } from '@commonplace/tasks/model'
import { isFinished, issueKey, readSprints, updateSprint } from '@commonplace/tasks/issues'
import { change } from '@commonplace/tasks/where'
import { daysBetween, addDays as dayAfter, isDay } from '@commonplace/tasks/days'
import { setPlan } from '@commonplace/projects/model'
import { INBOX } from './tasks.js'

const MOST = 3000
const EVENT = ['title', 'allDay', 'start', 'end', 'location', 'notes', 'color', 'repeat', 'rule', 'until', 'reminder']

export class Dates {
  // What's on the days from one to another ('YYYY-MM-DD', both included), in
  // one project or everywhere: [{ kind: 'due' | 'milestone' | 'sprint' |
  // 'task' | 'event', id, day, title, place, placeTitle, edit, done }], the
  // place being the project, or null for my inbox. A sprint has an `edge`
  // ('start' or 'end'); an event, its calendar (`in`), `at` (its time, or
  // null for all day) and `color`.
  dates (from, to, { project = null } = {}) {
    if (!isDay(from) || !isDay(to)) throw new Error($t('This isn’t a valid date.'))
    const out = []
    const boards = [...this._boards(), ...(project ? [] : [{ docId: INBOX, title: $t('Inbox'), edit: true }])].filter((b) => !project || b.docId === project)
    for (const { docId: place, title: placeTitle, edit } of boards) {
      const add = (day, item) => { if (day && day >= from && day <= to) out.push({ day, place, placeTitle, edit, done: false, ...item }) }
      const ydoc = this.workOf(place)
      const plan = place && this.glance(place).work
      if (plan) add(plan.due, { kind: 'due', id: place, title: $t('{placeTitle} is due', { placeTitle }), done: plan.status === 'done' })
      if (plan?.rooms.sprints) for (const s of readSprints(ydoc)) if (s.state !== 'closed') for (const edge of ['start', 'end']) add(s[edge], { kind: 'sprint', id: s.id, edge, title: `${s.name} ${edge}s` })
      for (const c of allCards(ydoc)) {
        if (!c.due) continue
        const key = issueKey(ydoc, c)
        add(c.due, { kind: c.type === 'milestone' ? 'milestone' : 'task', id: c.id, title: `${key && c.type !== 'milestone' ? `${key} ` : ''}${c.title || $t('Untitled task')}`, assignee: c.assignee || null, done: isFinished(ydoc, c) })
      }
    }
    const names = new Map(boards.map((b) => [b.docId, b.title]))
    const [first, last] = [fromDayKey(from), addDays(fromDayKey(to), 1)]
    for (const [id, place] of this._projectCalendars(project)) {
      const edit = canEdit(this.engine.access(id)?.role)
      for (const o of occurrences(this.getDoc(id).ydoc, first, last)) {
        for (let d = o.start < first ? first : new Date(o.start.getFullYear(), o.start.getMonth(), o.start.getDate()); d < last && (d < o.end || dayKey(d) === dayKey(o.start)); d = addDays(d, 1)) {
          out.push({ kind: 'event', id: o.id, in: id, day: dayKey(d), title: o.event.title || $t('Untitled event'), at: o.event.allDay || dayKey(o.start) !== dayKey(d) ? null : o.start.toISOString(), color: o.event.color || null, location: o.event.location || null, repeats: o.event.repeat !== 'none' && Boolean(o.event.repeat), place, placeTitle: names.get(place), edit, done: false })
        }
      }
    }
    const order = { due: 0, milestone: 1, sprint: 2, event: 3, task: 4 }
    return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || order[a.kind] - order[b.kind] || (a.at || '').localeCompare(b.at || '') || a.title.localeCompare(b.title)).slice(0, MOST)
  }

  // The calendars in projects' folders: [[calendar, project]].
  _projectCalendars (only = null) {
    return this.ofType('calendar').filter((e) => !e.trashedAt).map((e) => [e.docId, this.projectAround(e.docId)?.docId]).filter(([, p]) => p && (!only || p === only))
  }

  // Moves something dates() gave to another day, where it's kept.
  moveDate ({ kind, id, place = INBOX, edge = null, in: calendar = null, day }, to) {
    if (!isDay(to) || !isDay(day)) throw new Error($t('This isn’t a valid date.'))
    if (kind === 'event') {
      const ydoc = this._calendarToChange(calendar)
      ydoc.transact(() => moveEvent(ydoc, id, daysBetween(day, to)), 'local')
      return
    }
    if (kind === 'due') { const ydoc = this._projectToChange(id); setPlan(ydoc, { due: to }); this.countEdit(id); return }
    if (place) this._projectToChange(place)
    const ydoc = this.workOf(place)
    if (kind === 'sprint') {
      const s = readSprints(ydoc).find((x) => x.id === id)
      if (!s) throw new Error($t('This sprint no longer exists.'))
      // (Its other end stays, unless that would put its end before its start.)
      const other = edge === 'start' ? 'end' : 'start'
      const wrong = s[other] && (edge === 'start' ? to > s.end : to < s.start)
      updateSprint(ydoc, id, { [edge]: to, ...(wrong ? { [other]: dayAfter(s[other], daysBetween(day, to)) } : {}) })
    } else {
      const c = readCard(ydoc, id)
      if (!c) throw new Error($t('This task no longer exists.'))
      // (One that starts later than that starts earlier too.)
      change(ydoc, () => updateCard(ydoc, id, { due: to, ...(c.start && c.start > to ? { start: dayAfter(c.start, daysBetween(day, to)) } : {}) }), 'local')
    }
    if (place) this.countEdit(place)
  }

  _calendarToChange (id) {
    if (this.files.get(id)?.type !== 'calendar') throw new Error($t('This calendar is no longer in your Drive.'))
    if (!canEdit(this.engine.access(id)?.role)) throw new Error($t('You can only view this calendar.'))
    return this.getDoc(id).ydoc
  }

  // An event in a project: in a calendar in its folder, which is made with
  // the first one.
  async addProjectEvent (projectId, fields) {
    this._projectToChange(projectId)
    const id = this._projectCalendars(projectId).map(([c]) => c).find((c) => canEdit(this.engine.access(c)?.role)) || await this.create('calendar', `${this.files.get(projectId).title || $t('Project')} calendar`, { folderId: this._folderForTasks(projectId) })
    this.setEvent(id, null, fields)
    return id
  }

  event (calendar, id) { return this.files.get(calendar)?.type === 'calendar' ? readEvent(this.getDoc(calendar).ydoc, id) : null }

  // fields: null deletes it.
  setEvent (calendar, id, fields) {
    const ydoc = this._calendarToChange(calendar)
    const clean = fields && Object.fromEntries(Object.entries(fields).filter(([k]) => EVENT.includes(k)))
    ydoc.transact(() => { if (!fields) deleteEvent(ydoc, id); else if (id) updateEvent(ydoc, id, clean); else addEvent(ydoc, clean) }, 'local')
  }
}
