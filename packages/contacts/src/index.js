// commonContacts app descriptor: an address book you share like any file,
// .vcf in and out; what mail, invites and task assignees draw on.

import { initContacts, preview, CONTACTS } from './model.js'

export const contactsApp = {
  type: 'contacts',
  kind: 'contacts',
  name: 'Address book',
  description: 'People and how to reach them, shared with whoever you choose. Mail, invites and task boards use it.',
  schemaVersion: 1,
  exports: ['vcf'],
  initContent (ydoc) { initContacts(ydoc) },
  preview,
  history: { roots: [{ name: CONTACTS, type: 'map' }] }
}

export default contactsApp
