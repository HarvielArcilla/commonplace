// Sealing and opening answers (main process only: it holds the identity).
// Who can read them is in @commonplace/core answers.js.

import { responseUpdate, sealForEditors, openAnswers } from '@commonplace/core'
import { readQuestions } from './model.js'

export { shareResponseKey } from '@commonplace/core'

// As a respondent: the update that adds my answers. answers: { questionId: value }.
// The question titles go along, so the answers still make sense if the form
// changes later.
export function answerUpdate (ydoc, identity, answers) {
  const questions = Object.fromEntries(readQuestions(ydoc).map((q) => [q.id, q.title]))
  return responseUpdate(identity.userId, { v: 1, box: sealForEditors(ydoc, { by: identity.userId, name: identity.name, at: Date.now(), questions, answers }) })
}

// As an editor: every answer I can open, oldest first.
export function readResponses (ydoc, identity) {
  return openAnswers(ydoc, identity)
    ?.map(({ id, by, body }) => ({ id, by, name: String(body.name || ''), at: Number(body.at) || 0, answers: body.answers || {}, questions: body.questions || {} }))
    .sort((a, b) => a.at - b.at) || null
}
