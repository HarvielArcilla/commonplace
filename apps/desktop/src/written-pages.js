// Pages written for people from what's already in their files: notes for a
// meeting, how a project is going, and what's jotted down in passing. Each
// is an ordinary page, theirs to change, written as Markdown.

import { canEdit } from '@commonplace/core'
import { readEvent, updateEvent } from '@commonplace/calendar/model'
import { readProject } from '@commonplace/projects/model'
import { work } from '@commonplace/tasks/work'
import { dayOf } from '@commonplace/tasks/days'

const DAY = 864e5
const JOTTINGS = 'Jottings'
const SAID = 'What was said'

const words = (s) => String(s || '').replace(/\s+/g, ' ').trim()
// (Nothing in a title is taken for formatting.)
const plain = (s) => words(s).replace(/([\\`*_[\]<>#|~])/g, '\\$1')
const long = (d) => d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const short = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(iso.slice(0, 4) === dayOf().slice(0, 4) ? {} : { year: 'numeric' }) })
const clock = (d) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const list = (rows, none) => (rows.length ? rows.map((r) => `- ${r}`).join('\n') : `*${none}*`)
const joined = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

export function writtenPages (drive) {
  const there = (docId) => { const f = docId && drive.files.has(docId) && drive.describe(docId); return f && !f.trashedAt ? f : null }
  const link = (title) => `[[${title}]]`
  const pageOf = (title) => drive.list().find((f) => f.kind === 'markdown' && !f.trashedAt && f.title === title)?.docId || null
  const write = (docId, text) => drive.appsByType.get('markdown').disk.write(drive.getDoc(docId).ydoc, text, { resolvePage: pageOf })
  const read = (docId) => drive.appsByType.get('markdown').disk.read(drive.getDoc(docId).ydoc)
  async function page (title, text, folderId) {
    const docId = await drive.create('markdown', title, { folderId })
    write(docId, text)
    drive.changedFor(docId)
    return docId
  }

  return {
    // The page for one meeting: made the first time, opened after that. One
    // that repeats has a page each time, linked to the last.
    async meeting (calendarId, eventId, day) {
      const calendar = there(calendarId)
      const ydoc = calendar && drive.getDoc(calendarId)?.ydoc
      const e = ydoc && readEvent(ydoc, eventId)
      if (!e) throw new Error('That event isn’t there any more.')
      const pages = Object.fromEntries(Object.entries(e).filter(([k]) => k.startsWith('page:')).map(([k, id]) => [k.slice(5), id]))
      // (Moved to another day, one that happens once keeps its page.)
      const made = there(pages[day]) ? pages[day] : e.repeat === 'none' ? Object.values(pages).find(there) : null
      if (made) return made
      if (!canEdit(calendar.role)) throw new Error('Nobody has made notes for this yet, and you can only view this calendar.')
      const title = `${words(e.title) || 'Meeting'}, ${short(day)}`
      const start = new Date(e.start)
      const when = e.allDay ? long(new Date(`${day}T12:00:00`)) : `${long(new Date(`${day}T12:00:00`))}, ${clock(start)}${e.end ? ` to ${clock(new Date(e.end))}` : ''}`
      const people = (calendar.members || []).filter((m) => m.role !== 'respondent').map((m) => m.name).filter(Boolean)
      const before = Object.keys(pages).filter((d) => d < day && there(pages[d])).sort().at(-1)
      const docId = await page(title, [
        ...['---', 'kind: meeting', `date: ${day}`, '---', ''],
        `**When:** ${when}`,
        ...(e.location ? ['', `**Where:** ${plain(e.location)}`] : []),
        ...(people.length > 1 && people.length <= 12 ? ['', `**Who:** ${plain(joined(people))}`] : []),
        ...(before ? ['', `**Last time:** ${link(there(pages[before]).title)}`] : []),
        '', '## To talk about', '', words(e.notes) ? String(e.notes).split('\n').filter((l) => l.trim()).map((l) => `- ${plain(l.replace(/^\s*[-*•]\s*/, ''))}`).join('\n') : '',
        '', '## Notes', '', '## Decided', '', '## To do', '', '- [ ] What, who and by when', ''
      ].join('\n'), calendar.folderId || null)
      updateEvent(ydoc, eventId, { [`page:${day}`]: docId })
      drive.changedFor(calendarId)
      return docId
    },

    // How a project is going, from its tasks: what was finished since its
    // last update, what's late or stuck, and what's next.
    async projectUpdate (projectId) {
      const project = there(projectId)
      if (project?.kind !== 'project') throw new Error('That project isn’t there any more.')
      const now = Date.now()
      const today = dayOf(new Date(now))
      const last = drive.list().filter((f) => f.kind === 'markdown' && !f.trashedAt && f.title.startsWith(`${project.title}: `) && f.projects?.some((p) => p.id === projectId)).sort((a, b) => b.addedAt - a.addedAt)[0]
      const since = Math.max(last?.addedAt || 0, now - 31 * DAY) || now - 7 * DAY
      const from = last ? since : now - 7 * DAY
      const w = work(drive.workOf(projectId), now)
      const about = readProject(drive.getDoc(projectId).ydoc)
      const names = new Map((project.members || []).map((m) => [m.userId, m.name]))
      const say = (c, more = '') => `${c.key ? `${c.key} ` : ''}${plain(c.title)}${names.get(c.assignee) ? `, ${plain(names.get(c.assignee))}` : ''}${more}`
      const finished = w.finished.filter((c) => c.at > from)
      const late = w.open.filter((c) => c.due && c.due < today)
      const week = dayOf(new Date(now + 7 * DAY))
      // (Waiting only matters once it's nearly due: until then it's just the order.)
      const stuck = w.open.filter((c) => c.waits && c.due && c.due >= today && c.due <= week)
      const next = w.open.filter((c) => c.due && c.due >= today && c.due <= week && !stuck.includes(c))
      const some = (all, most = 12) => [...all.slice(0, most), ...(all.length > most ? [`and ${all.length - most} more`] : [])]
      const count = (n, one, many) => `${n} ${n === 1 ? one : many}`
      const state = w.total
        ? `${w.done} of ${count(w.total, 'task is', 'tasks are')} done. Since ${last ? 'the last update' : 'a week ago'}: ${finished.length ? `${count(finished.length, 'was', 'were')} finished` : 'nothing was finished'}${late.length ? `, and ${count(late.length, 'is', 'are')} late` : ', and nothing’s late'}.`
        : 'There are no tasks in it yet.'
      return page(`${project.title}: ${short(today)}`, [
        ...['---', 'kind: update', `date: ${today}`, '---', ''],
        ...(about?.goal ? [`*${plain(about.goal)}*`, ''] : []),
        state,
        '', '## Finished', '', list(some(finished.map((c) => say(c))), 'Nothing since then.'),
        '', '## Late or stuck', '', list(some([...late.map((c) => say(c, `: due ${short(c.due)}`)), ...stuck.map((c) => say(c, `: due ${short(c.due)}, and still waiting for something else`))]), 'Nothing.'),
        '', '## Next', '', list(some([...w.milestones.filter((m) => m.due >= today).slice(0, 3).map((m) => `**${plain(m.title)}**, ${short(m.due)}`), ...next.map((c) => say(c, `: due ${short(c.due)}`))]), 'Nothing’s due in the next week.'),
        ...(w.epics.length ? ['', '## The bigger pieces', '', list(w.epics.slice(0, 12).map((e) => `${plain(e.title)}: ${e.done} of ${e.total} done${e.due ? `, due ${short(e.due)}` : ''}`))] : []),
        '', '## What I need from you', ''
      ].join('\n'), project.folderId || null)
    },

    // What's said in a call or a recording, as it's written down: room for
    // people's own notes, then who said what, when.
    said ({ title, folderId, people = [], call = false }) {
      const now = new Date()
      const name = call ? `${words(title) || 'Call'}, ${now.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${clock(now)}` : `${words(title) || 'Recording'}: what’s said`
      return page(name, [
        ...(call ? ['---', 'kind: meeting', `date: ${dayOf(now)}`, '---', '', `**When:** ${long(now)}, ${clock(now)}`] : [`**From:** ${plain(title)}`]),
        ...(people.length ? ['', `**Who:** ${plain(joined(people))}`] : []),
        ...(call ? ['', '## Notes', '', '## To do', '', '- [ ] What, who and by when'] : []),
        '', `## ${SAID}`, ''
      ].join('\n'), there(folderId) || !folderId ? folderId : null)
    },

    // lines: [{ who, at (seconds in), text }]
    saidMore (docId, lines) {
      const f = there(docId)
      if (f?.kind !== 'markdown' || !canEdit(f.role)) throw new Error('The page it was being written on isn’t there any more.')
      const time = (s) => `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, '0')}:${String(Math.floor(s) % 60).padStart(2, '0')}`
      const more = (Array.isArray(lines) ? lines : []).slice(0, 500).filter((l) => words(l?.text)).map((l) => `${l.who ? `**${plain(l.who).slice(0, 80)}** ` : ''}*${time(Math.max(0, Number(l.at) || 0))}* ${plain(l.text).slice(0, 5000)}`)
      if (!more.length) return
      const was = read(docId)
      // (After what's under its heading, wherever people have moved it.)
      const at = was.indexOf(`## ${SAID}`)
      const next = at >= 0 ? was.indexOf('\n## ', at + 4) : -1
      write(docId, next < 0 ? `${was.trimEnd()}\n\n${more.join('\n\n')}\n` : `${was.slice(0, next).trimEnd()}\n\n${more.join('\n\n')}\n${was.slice(next)}`)
      drive.changedFor(docId)
    },

    // A thought, put under today's date at the top of one page for them all.
    async jot (text) {
      const body = String(text || '').trim()
      if (!body) return null
      const heading = `## ${long(new Date())}`
      const mine = drive.list().find((f) => f.kind === 'markdown' && !f.trashedAt && f.title === JOTTINGS && f.role === 'owner' && !f.folderId)
      if (!mine) return page(JOTTINGS, `${heading}\n\n${body}\n`, null)
      const was = read(mine.docId)
      const at = was.indexOf(heading)
      // (Today's already there: after what's under it, so a day reads downwards.)
      const next = at >= 0 ? was.indexOf('\n## ', at + heading.length) : -1
      write(mine.docId, at < 0 ? `${heading}\n\n${body}\n\n${was}` : next < 0 ? `${was.trimEnd()}\n\n${body}\n` : `${was.slice(0, next).trimEnd()}\n\n${body}\n${was.slice(next)}`)
      drive.changedFor(mine.docId)
      return mine.docId
    }
  }
}
