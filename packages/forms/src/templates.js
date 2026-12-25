// Ready-made forms for "New from a template".

import { $t } from '@commonplace/words'
import { addQuestion, updateQuestion, FORM } from './model.js'

function formOf (ydoc, { description, confirmation, questions }) {
  ydoc.transact(() => {
    const form = ydoc.getMap(FORM)
    form.set('description', description)
    form.set('accepting', true)
    form.set('confirmation', confirmation)
    for (const { type, title, ...rest } of questions) updateQuestion(ydoc, addQuestion(ydoc, { type, title }), rest)
  })
}

export const formTemplates = [
  {
    id: 'form.rsvp',
    name: $t('Event sign-up'),
    description: $t('Attendance, guests and special requirements'),
    build: (ydoc) => formOf(ydoc, {
      description: $t('Let us know if you can make it.'),
      confirmation: $t('Thanks, see you there.'),
      questions: [
        { type: 'short', title: $t('Your name'), required: true },
        { type: 'choice', title: $t('Can you come?'), options: [$t('Yes'), $t('No'), $t('Maybe')], required: true },
        { type: 'dropdown', title: $t('How many people are you bringing?'), options: [$t('Just me'), $t('1 more'), $t('2 more'), $t('3 or more')] },
        { type: 'long', title: $t('Anything we should know?') }
      ]
    })
  },
  {
    id: 'form.feedback',
    name: $t('Feedback'),
    description: $t('A rating and two open questions'),
    build: (ydoc) => formOf(ydoc, {
      description: $t('Your feedback helps us improve.'),
      confirmation: $t('Thank you for the feedback.'),
      questions: [
        { type: 'scale', title: $t('How was it overall?'), low: 1, high: 5, lowLabel: $t('Not good'), highLabel: $t('Great'), required: true },
        { type: 'long', title: $t('What worked well?') },
        { type: 'long', title: $t('What could be better?') }
      ]
    })
  }
]
