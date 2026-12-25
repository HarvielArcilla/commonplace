// A queue of requests (part of commonProjects): what commonDrive needs to
// create and list one. Who has it: the group that handles it can edit it,
// everyone who may ask is a respondent (parts/requests.js in the Drive).

import { $t } from '@commonplace/words'
import { initQueue, readQueue, QUEUE, KINDS, HANDLED } from './model.js'
import { FIELDS } from '@commonplace/tasks/fields'
import { RESPONSES } from '@commonplace/core'

export const requestsApp = {
  type: 'requests',
  kind: 'requests',
  name: $t('Request queue'),
  description: $t('Receive requests from other people. Each person sees only their own.'),
  schemaVersion: 1,
  exports: [],
  initContent: initQueue,
  preview (ydoc) {
    const n = [...ydoc.getMap(HANDLED).values()].filter((h) => ['done', 'declined'].includes(h?.state)).length
    const about = readQueue(ydoc).about.replace(/\s+/g, ' ')
    return about || (ydoc.getMap(RESPONSES).size ? `${n} answered` : $t('No requests yet'))
  },
  // (What people sent isn't part of a version: restoring never loses it.)
  history: { roots: [QUEUE, KINDS, FIELDS].map((name) => ({ name, type: 'map' })) }
}

export default requestsApp
