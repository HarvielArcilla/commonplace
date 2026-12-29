// Sealing and opening answers (main process only: it holds the identity).
// Who can read them is in @commonplace/core answers.js.

import { createHash } from 'node:crypto'
import { RESPONSES, responseUpdate, sealForEditors, openAnswers } from '@commonplace/core'
import { readQuestions } from './model.js'

export { shareResponseKey } from '@commonplace/core'

// Answers, sealed. The question titles go along, so they still make sense if
// the form changes later.
const sealed = (ydoc, { userId, name, at = Date.now() }, answers) => ({ v: 1, box: sealForEditors(ydoc, { by: userId, name, at, questions: Object.fromEntries(readQuestions(ydoc).filter((q) => q.type !== 'page').map((q) => [q.id, q.title])), answers }) })

// As a respondent: the update that adds my answers. answers: { questionId: value }.
export const answerUpdate = (ydoc, identity, answers) => responseUpdate(identity.userId, sealed(ydoc, identity, answers))

// As an editor: adds what someone answered through a browser link of mine
// (name: what to call them), under my name. id: theirs for it, so that it's
// added once, whichever of my computers has it first.
export function addAnswer (ydoc, identity, { id, name, at, answers }) {
  const key = `${identity.userId}.${createHash('sha256').update(String(id)).digest('hex').slice(0, 16)}`
  const map = ydoc.getMap(RESPONSES)
  if (!map.has(key)) ydoc.transact(() => map.set(key, sealed(ydoc, { userId: identity.userId, name, at }, answers)), 'local')
}

// As an editor: every answer I can open, oldest first.
export function readResponses (ydoc, identity) {
  return openAnswers(ydoc, identity)
    ?.map(({ id, by, body }) => ({ id, by, name: String(body.name || ''), at: Number(body.at) || 0, answers: body.answers || {}, questions: body.questions || {} }))
    .sort((a, b) => a.at - b.at) || null
}
