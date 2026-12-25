// commonContacts app descriptor: an address book you share like any file,
// .vcf in and out; what mail, invites and task assignees draw on.

import { $t } from '@commonplace/words'
import { initContacts, preview, words, CONTACTS } from './model.js'

export const contactsApp = {
  type: 'contacts',
  kind: 'contacts',
  name: $t('Address book'),
  description: $t('Contacts you can share. commonMail, invitations and projects use them.'),
  schemaVersion: 1,
  exports: ['vcf'],
  initContent (ydoc) { initContacts(ydoc) },
  preview,
  words,
  history: { roots: [{ name: CONTACTS, type: 'map' }] }
}

export default contactsApp
