import test from 'node:test'
import assert from 'node:assert/strict'
import { stepsOf } from '@commonplace/tasks/parts'
import * as Y from 'yjs'
import { initTasks, readLists, allCards } from '@commonplace/tasks/model'
import { readSprints } from '@commonplace/tasks/issues'
import { isJiraCsv, importJiraCsv, isTrelloJson, importTrelloJson } from '@commonplace/tasks/import'

test('a Jira export comes in with statuses, types, points, sprints and epics', () => {
  const csv = [
    'Summary,Issue key,Issue Type,Status,Priority,Assignee,Sprint,Custom field (Story Points),Parent,Description,Labels,Labels',
    'Launch the site,WEB-1,Epic,In Progress,High,,,,,The big one,,',
    'Write the home page,WEB-2,Story,In Review,Medium,Ana Ruiz,WEB Sprint 3,5,WEB-1,"Copy, then pictures",web,copy',
    'Fix the menu,WEB-3,Bug,Done,Blocker,,WEB Sprint 3,1,WEB-1,,,',
    'Plan the party,WEB-4,Task,To Do,Low,,,,,,,'
  ].join('\n')
  assert.ok(isJiraCsv(csv))
  assert.ok(!isJiraCsv('Bed,Crop\n1,Tomatoes\n'))
  const doc = new Y.Doc()
  initTasks(doc)
  assert.equal(importJiraCsv(doc, csv).added, 4)
  assert.deepEqual(readLists(doc).map((l) => l.name), ['To do', 'Doing', 'In Progress', 'In Review', 'Done'])
  const cards = allCards(doc)
  const epic = cards.find((c) => c.title === 'Launch the site')
  const home = cards.find((c) => c.title === 'Write the home page')
  assert.equal(epic.type, 'epic')
  assert.equal(home.type, 'story')
  assert.equal(home.estimate, 5)
  assert.equal(home.epic, epic.id)
  assert.match(home.notes, /Assigned in Jira to Ana Ruiz/)
  assert.deepEqual(home.labels, ['web', 'copy'])
  assert.equal(cards.find((c) => c.title === 'Fix the menu').priority, 'highest')
  assert.equal(cards.find((c) => c.title === 'Fix the menu').done, true)
  assert.deepEqual(readSprints(doc).map((s) => s.name), ['WEB Sprint 3'])
})

test('a Trello board comes in with its lists, cards and checklists', () => {
  const board = {
    name: 'Garden',
    lists: [{ id: 'l1', name: 'Ideas', pos: 1 }, { id: 'l2', name: 'Doing', pos: 2 }, { id: 'l3', name: 'Old', pos: 3, closed: true }],
    members: [{ id: 'm1', fullName: 'Sam Lee' }],
    checklists: [{ id: 'k1', name: 'Steps', checkItems: [{ name: 'Dig', state: 'complete', pos: 1 }, { name: 'Plant', state: 'incomplete', pos: 2 }] }],
    cards: [
      { name: 'Herb bed', idList: 'l1', pos: 1, desc: 'By the door', idMembers: ['m1'], idChecklists: ['k1'], labels: [{ name: 'spring' }], due: '2027-03-01T12:00:00.000Z' },
      { name: 'Compost', idList: 'l2', pos: 1, dueComplete: true },
      { name: 'Archived', idList: 'l1', pos: 2, closed: true }
    ]
  }
  assert.ok(isTrelloJson(board))
  const doc = new Y.Doc()
  initTasks(doc)
  assert.equal(importTrelloJson(doc, board).added, 2)
  assert.deepEqual(readLists(doc).map((l) => l.name), ['Ideas', 'Doing'])
  const herb = allCards(doc).find((c) => c.title === 'Herb bed')
  assert.equal(herb.due, '2027-03-01')
  assert.deepEqual(stepsOf(herb).map((x) => [x.text, x.done]), [['Dig', true], ['Plant', false]])
  assert.deepEqual(herb.labels, ['spring'])
  assert.match(herb.notes, /Sam Lee/)
})
