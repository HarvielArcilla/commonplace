// commonMail app descriptor: a mailbox you connect (IMAP and SMTP), read and
// answer together. Mail archives (.eml, .mbox) open as files, read-only; see
// the desktop app's file view.

import { $t } from '@commonplace/words'
import { initMail, preview, readMessages, MESSAGES, ACCOUNT } from './model.js'

export const mailApp = {
  type: 'mail',
  kind: 'mail',
  name: $t('Mailbox'),
  description: $t('An email account you connect, read and answered with the people you share it with. Your password stays on your computer.'),
  schemaVersion: 1,
  exports: [],
  initContent (ydoc) { initMail(ydoc) },
  preview,
  words: (ydoc) => readMessages(ydoc).slice(0, 2000).map((m) => [m.subject, m.from?.[0]?.name || m.from?.[0]?.address, m.text].filter(Boolean).join('  ').replace(/\s+/g, ' ').slice(0, 2000)).join('\n'),
  history: { roots: [{ name: MESSAGES, type: 'map' }, { name: ACCOUNT, type: 'map' }] }
}

export default mailApp
