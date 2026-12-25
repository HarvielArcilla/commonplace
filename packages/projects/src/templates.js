// Ready-made projects for "New from a template": their lists and first tasks.

import { $t } from '@commonplace/words'
import { addList, addCard, updateCard } from '@commonplace/tasks/model'
import { addSprint, setNextStates } from '@commonplace/tasks/issues'
import { link } from '@commonplace/tasks/links'
import { setRoom } from './model.js'

function boardOf (ydoc, lists) {
  ydoc.transact(() => {
    for (const [name, cards] of lists) {
      const id = addList(ydoc, name)
      for (const c of cards) {
        const [title, notes] = [].concat(c)
        const cardId = addCard(ydoc, id, title)
        if (notes) updateCard(ydoc, cardId, { notes })
      }
    }
  })
}

export const projectTemplates = [
  {
    id: 'project.software',
    name: $t('Software project'),
    description: $t('Numbered issues, a backlog and a first sprint'),
    build: (ydoc) => ydoc.transact(() => {
      setRoom(ydoc, 'sprints', true)
      const [todo, doing, review, done] = [$t('To do'), $t('In progress'), $t('In review'), $t('Done')].map((name) => addList(ydoc, name))
      // To do → In progress → In review → Done, and back when needed.
      setNextStates(ydoc, todo, [doing])
      setNextStates(ydoc, doing, [todo, review])
      setNextStates(ydoc, review, [doing, done])
      setNextStates(ydoc, done, [doing])
      const sprint = addSprint(ydoc)
      const epic = addCard(ydoc, todo, $t('First release'), { fields: { type: 'epic' } })
      const login = addCard(ydoc, todo, $t('Sign in with a passkey'), { fields: { type: 'story', priority: 'high', estimate: 5, epic, sprint } })
      const bug = addCard(ydoc, todo, $t('Fix the crash on an empty profile'), { fields: { type: 'bug', priority: 'highest', estimate: 2, epic, sprint } })
      addCard(ydoc, todo, $t('Write the release notes'), { fields: { estimate: 1, epic } })
      updateCard(ydoc, bug, { notes: $t('Steps: open Settings with no name set.') })
      link(ydoc, login, bug, 'waits')
    })
  },
  {
    id: 'project.plan',
    name: $t('Project plan'),
    description: $t('Stages from idea to completion, with starter tasks'),
    build: (ydoc) => boardOf(ydoc, [
      [$t('Ideas'), [$t('Future ideas')]],
      [$t('To do'), [[$t('Write a short brief'), $t('Purpose, scope and success criteria')], $t('Set a target date'), $t('Share the plan')]],
      [$t('Doing'), []],
      [$t('Done'), []]
    ])
  },
  {
    id: 'project.move',
    name: $t('Moving house'),
    description: $t('Checklists for before, during and after a move'),
    build: (ydoc) => boardOf(ydoc, [
      [$t('A month before'), [$t('Book the van or movers'), $t('Give notice where needed'), $t('Decide what to keep, sell or donate')]],
      [$t('The week before'), [$t('Pack room by room'), $t('Change your address'), $t('Arrange meter readings')]],
      [$t('Moving day'), [$t('Pack a box of essentials'), $t('Check every room before leaving')]],
      [$t('After'), [$t('Register with local services'), $t('Unpack the kitchen first')]]
    ])
  },
  {
    id: 'project.week',
    name: $t('Week'),
    description: $t('One list for each day'),
    build: (ydoc) => boardOf(ydoc, [$t('Monday'), $t('Tuesday'), $t('Wednesday'), $t('Thursday'), $t('Friday'), $t('Weekend')].map((d) => [d, []]))
  }
]
