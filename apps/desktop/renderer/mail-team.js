// Working through a shared mailbox together: who has a conversation, whether
// it's done, what the team says about it where nobody outside sees, and
// invitations to answer.

import { SAYS, readInvite } from '@commonplace/calendar/invites'
import { addNote, dropNote, readNotes, setWork } from '@commonplace/mail/drafts'
import { ago, cleanError, dialog, el, selectField, toast } from './ui.js'
import { members } from './task-common.js'
import { atMenu } from './at-menu.js'
import { cp, state } from './state.js'

const initials = (name) => String(name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

// The row under a conversation's title.
export function workBar (v, t) {
  const w = t.work
  const people = members(v)
  const give = (id) => setWork(v.ydoc, t.messages, { who: id || null, whoName: people.find((p) => p.userId === id)?.name || null })
  return el('div', { class: 'mail-work' },
    el('label', { class: 'mail-give' }, 'With', el('select', { 'aria-label': 'Who has this conversation', disabled: !v.writable || null, onchange: (e) => give(e.target.value) },
      el('option', { value: '' }, 'nobody yet'),
      ...people.map((p) => el('option', { value: p.userId, selected: p.userId === w.who || null }, p.userId === state.me.userId ? `${p.name} (you)` : p.name)),
      w.who && !people.some((p) => p.userId === w.who) ? el('option', { value: w.who, selected: true }, w.whoName || 'Someone') : null)),
    v.writable ? el('button', { type: 'button', class: `btn btn-small${w.done ? '' : ' btn-quiet'}`, 'aria-pressed': String(w.done), onclick: () => setWork(v.ydoc, t.messages, { done: w.done ? null : Date.now(), doneBy: w.done ? null : state.me.name }) }, w.done ? 'Done' : 'Mark as done') : null,
    w.done && w.doneBy ? el('span', { class: 'mail-note' }, `by ${w.doneBy}`) : null)
}

// In the list: whose it is, and done.
export const workMark = (t) => (t.work.done ? el('span', { class: 'chip', title: 'Done' }, 'Done') : t.work.who ? el('span', { class: 'chip who', title: `With ${t.work.whoName || 'someone'}` }, initials(t.work.whoName)) : null)

// What the team says about it.
export function teamNotes (v, t) {
  const ids = new Set(t.messages.map((m) => m.id))
  const notes = readNotes(v.ydoc).filter((n) => ids.has(n.on))
  const box = el('textarea', { rows: '1', 'aria-label': 'A note to the team', placeholder: 'A note only the team sees' })
  box.value = v.noting.get(t.id) || ''
  const keep = () => {
    if (!box.value.trim()) return
    v.noting.delete(t.id)
    addNote(v.ydoc, { on: t.messages[0].id, by: state.me.userId, name: state.me.name, text: box.value.trim() })
  }
  box.addEventListener('input', () => { v.noting.set(t.id, box.value); box.style.height = 'auto'; box.style.height = `${box.scrollHeight + 2}px` })
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); keep() } })
  atMenu(box, { people: () => members(v) })
  if (!notes.length && !v.writable) return null
  return el('section', { class: 'mail-notes', 'aria-label': 'Team notes' },
    el('h2', {}, 'Between us'),
    ...notes.map((n) => el('div', { class: 'mail-team-note' }, el('p', { class: 'mail-note' }, el('b', {}, n.name || 'Someone'), ` ${ago(n.at)}`,
      n.by === state.me.userId && v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => dropNote(v.ydoc, n.id) }, 'Delete') : null), el('p', {}, n.text))),
    v.writable ? el('div', { class: 'mail-note-box' }, box, el('button', { type: 'button', class: 'btn btn-small', onclick: keep }, 'Add')) : null)
}

// ---- an invitation in a message -----------------------------------------------------

const whenOf = (e) => (e.allDay ? new Date(`${e.start}T12:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : `${new Date(e.start).toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${e.end ? ` – ${new Date(e.end).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : ''}`)

export function inviteCard (v, m) {
  const invite = m.sentFrom ? null : readInvite(m.ics)
  if (!invite) return null
  const e = invite.event
  if (invite.method === 'REPLY') {
    const from = m.from?.[0]?.address
    const says = e[`guest:${from}`]?.says
    return says ? el('div', { class: 'mail-invite' }, el('p', {}, el('b', {}, m.from[0].name || from), `: ${SAYS[says].toLowerCase()} to “${e.title}”.`)) : null
  }
  const off = invite.method === 'CANCEL'
  const answer = async (says) => {
    try {
      const calendar = says === 'no' ? null : await whichCalendar(off ? 'Take it out of' : 'Put it in')
      if (says !== 'no' && !calendar) return
      const res = await cp.mailAnswer(v.o.docId, m.id, says, calendar)
      const told = res.sent?.error ? ` ${e.from} hasn’t been told: ${res.sent.error}` : res.sent === 'asked' ? ' Your answer goes from the computer that has the account.' : ''
      toast(off ? 'Taken out of your calendar.' : `${{ yes: 'You’re going.', maybe: 'Put down as a maybe.', no: 'Declined.' }[says]}${told}`, null, { timeout: told ? 8000 : 3500 })
    } catch (err) { toast(cleanError(err)) }
  }
  const button = (says) => el('button', { type: 'button', class: `btn btn-small${m.said === says ? ' btn-primary' : ''}`, 'aria-pressed': String(m.said === says), onclick: () => answer(says) }, SAYS[says])
  return el('div', { class: 'mail-invite' },
    el('p', { class: 'mail-invite-title' }, off ? `Off: ${e.title}` : e.title),
    el('p', {}, whenOf(e)),
    e.location ? el('p', {}, e.location) : null,
    v.writable ? el('div', { class: 'mail-invite-says' }, ...(off ? [el('button', { type: 'button', class: 'btn btn-small', onclick: () => answer('yes') }, 'Take it out of my calendar')] : ['yes', 'maybe', 'no'].map(button)), m.saidBy && !off ? el('span', { class: 'mail-note' }, `answered by ${m.saidBy}`) : null) : null)
}

// The calendar to use: the only one, or the one picked. Made if there's none.
async function whichCalendar (label) {
  const all = state.files.filter((f) => f.kind === 'calendar' && !f.trashedAt && ['owner', 'manager', 'editor'].includes(f.role))
  if (!all.length) { return cp.createFile('calendar', 'Calendar', null) }
  if (all.length === 1) return all[0].docId
  const res = await dialog({ title: 'Which calendar?', confirm: 'Choose', fields: [selectField({ label, name: 'calendar', options: all.map((f) => ({ value: f.docId, label: f.title || 'Calendar' })), value: all[0].docId })] })
  return res?.action === 'confirm' ? res.data.calendar : null
}
