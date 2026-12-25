// Pages written from what's in other files: a meeting's notes, a project's
// update, and what's jotted down.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Drive } from '@commonplace/drive'
import { docsApps } from '@commonplace/docs'
import { calendarApp } from '@commonplace/calendar'
import { addEvent } from '@commonplace/calendar/model'
import { taskApp } from '@commonplace/tasks'
import { addCard, readLists, updateCard } from '@commonplace/tasks/model'
import { change } from '@commonplace/tasks/where'
import { projectsApp } from '@commonplace/projects'
import { setPlan } from '@commonplace/projects/model'
import { dayOf } from '@commonplace/tasks/days'
import { writtenPages } from '../apps/desktop/src/written-pages.js'

async function setUp (t) {
  const drive = new Drive({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cp-pages-')), apps: [...docsApps, calendarApp, taskApp, projectsApp], transport: false, lan: false })
  drive.setProfile({ name: 'Ada' })
  await drive.start()
  t.after(() => drive.stop())
  const text = (id) => drive.appsByType.get('markdown').disk.read(drive.getDoc(id).ydoc)
  return { drive, pages: writtenPages(drive), text }
}
const on = (n) => dayOf(new Date(Date.now() + n * 864e5))

test('a meeting has one page of notes each time, linked to the last', async (t) => {
  const { drive, pages, text } = await setUp(t)
  const cal = await drive.create('calendar', 'Team')
  const id = addEvent(drive.getDoc(cal).ydoc, { title: 'Planning *big*', start: '2027-04-05T09:00:00.000Z', end: '2027-04-05T10:00:00.000Z', repeat: 'weekly', location: 'Room 2', notes: 'Budget\n- Hiring' })
  const first = await pages.meeting(cal, id, '2027-04-05')
  assert.match(text(first), /Where:\*\* Room 2/)
  assert.match(text(first), /## Agenda\n\n- Budget\n- Hiring\n/)
  assert.match(text(first), /- \[ \]/)
  assert.equal(await pages.meeting(cal, id, '2027-04-05'), first, 'the same page, opened again')
  const next = await pages.meeting(cal, id, '2027-04-12')
  assert.notEqual(next, first)
  assert.match(text(next), /Last time:\*\* .*Planning/)
  // (Thrown away: another is made.)
  drive.trash(first)
  assert.notEqual(await pages.meeting(cal, id, '2027-04-05'), first)
  // One that happens once keeps its page when it's moved to another day.
  const once = addEvent(drive.getDoc(cal).ydoc, { title: 'Interview', start: '2027-04-06T09:00:00Z', end: '2027-04-06T10:00:00Z' })
  assert.equal(await pages.meeting(cal, once, '2027-04-06'), await pages.meeting(cal, once, '2027-04-08'))
  await assert.rejects(pages.meeting(cal, 'gone', '2027-04-05'), /not found|no longer|doesn’t exist|isn’t there|deleted/)
})

test('a project’s update says what’s done, late and next, and counts from the last one', async (t) => {
  const { drive, pages, text } = await setUp(t)
  const project = await drive.createProject('Launch')
  setPlan(drive.getDoc(project).ydoc, { goal: 'Out by spring' })
  const board = drive.workOf(project)
  const list = readLists(board)[0].id
  change(board, () => {
    const add = (title, fields) => updateCard(board, addCard(board, list, title), fields)
    add('Print [proofs]', { done: true })
    add('Book the hall', { due: on(-3) })
    add('Send invitations', { due: on(2) })
    add('Someday', {})
  }, 'local')
  const one = text(await pages.projectUpdate(project))
  assert.match(one, /Out by spring/)
  assert.match(one, /1 of 4 tasks completed\. In the last week: 1 completed, 1 overdue\./)
  assert.match(one, /## Completed\n\n- .*Print/)
  assert.match(one, /## Overdue or blocked\n\n- .*Book the hall: due/)
  assert.match(one, /## Next\n\n- .*Send invitations: due/)
  assert.doesNotMatch(one, /Someday/)
  assert.match(text(await pages.projectUpdate(project)), /Since the last update: 0 completed/)
})

test('what’s jotted down goes under today, in one page, in order', async (t) => {
  const { drive, pages, text } = await setUp(t)
  const id = await pages.jot('First thought')
  assert.equal(await pages.jot('  Second\nline '), id)
  assert.equal(await pages.jot('   '), null)
  const s = text(id)
  assert.equal(s.match(/^## /gm).length, 1)
  assert.ok(s.indexOf('First thought') < s.indexOf('Second'))
  assert.equal(drive.list().filter((f) => f.title === 'Quick notes').length, 1)
})
