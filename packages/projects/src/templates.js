// Ready-made projects for "New from a template": their lists and first tasks.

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
    name: 'Software project',
    description: 'Issues with keys, a backlog and a first sprint',
    build: (ydoc) => ydoc.transact(() => {
      setRoom(ydoc, 'sprints', true)
      const [todo, doing, review, done] = ['To do', 'In progress', 'In review', 'Done'].map((name) => addList(ydoc, name))
      // To do → In progress → In review → Done, and back when needed.
      setNextStates(ydoc, todo, [doing])
      setNextStates(ydoc, doing, [todo, review])
      setNextStates(ydoc, review, [doing, done])
      setNextStates(ydoc, done, [doing])
      const sprint = addSprint(ydoc)
      const epic = addCard(ydoc, todo, 'First release', { fields: { type: 'epic' } })
      const login = addCard(ydoc, todo, 'Sign in with a passkey', { fields: { type: 'story', priority: 'high', estimate: 5, epic, sprint } })
      const bug = addCard(ydoc, todo, 'Fix the crash on an empty profile', { fields: { type: 'bug', priority: 'highest', estimate: 2, epic, sprint } })
      addCard(ydoc, todo, 'Write the release notes', { fields: { estimate: 1, epic } })
      updateCard(ydoc, bug, { notes: 'Steps: open Settings with no name set.' })
      link(ydoc, login, bug, 'waits')
    })
  },
  {
    id: 'project.plan',
    name: 'Project plan',
    description: 'From ideas to done, with the first steps written down',
    build: (ydoc) => boardOf(ydoc, [
      ['Ideas', ['Things we might do later']],
      ['To do', [['Write a short brief', 'Why, what, and how we’ll know it worked'], 'Agree on a date', 'Share the plan']],
      ['Doing', []],
      ['Done', []]
    ])
  },
  {
    id: 'project.move',
    name: 'Moving house',
    description: 'Before, on the day and after',
    build: (ydoc) => boardOf(ydoc, [
      ['A month before', ['Book the van or movers', 'Give notice where needed', 'Sort what to keep, sell or give away']],
      ['The week before', ['Pack room by room', 'Change your address', 'Arrange meter readings']],
      ['Moving day', ['Keep a box of essentials', 'Check every room before leaving']],
      ['After', ['Register with local services', 'Unpack the kitchen first']]
    ])
  },
  {
    id: 'project.week',
    name: 'Week',
    description: 'One list per day',
    build: (ydoc) => boardOf(ydoc, ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Weekend'].map((d) => [d, []]))
  }
]
