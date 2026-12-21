// commonMail app descriptor: a mailbox you connect (IMAP) and read
// together. Mail archives (.eml, .mbox) open as files, read-only; see the
// desktop app's file view.

import { initMail, preview, MESSAGES, ACCOUNT } from './model.js'

export const mailApp = {
  type: 'mail',
  kind: 'mail',
  name: 'Mailbox',
  description: 'An email account you connect, read together by everyone it’s shared with. Your password stays on your computer.',
  schemaVersion: 1,
  exports: [],
  initContent (ydoc) { initMail(ydoc) },
  preview,
  history: { roots: [{ name: MESSAGES, type: 'map' }, { name: ACCOUNT, type: 'map' }] }
}

export default mailApp
