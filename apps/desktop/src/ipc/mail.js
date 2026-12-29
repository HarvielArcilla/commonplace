// commonMail: connecting a mailbox here, fetching, sending, archives and
// attachments (mail.js); calendars online; and signing in with Microsoft or Google
// (web-sign-in.js).

import { $t } from '@commonplace/words'
import { app, dialog } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { safeFileName } from '@commonplace/drive'

export function registerMail (handle, main) {
  const box = () => main.mail.outbox
  handle('mail:status', (_e, docId) => main.mail.status(docId))
  handle('mail:connect', (_e, docId, details) => main.mail.connect(docId, details || {}))
  handle('mail:connectWeb', (_e, docId, provider, how) => main.mail.connectWeb(docId, String(provider), how || {}))
  handle('mail:forget', (_e, docId) => main.mail.forget(docId))
  handle('mail:sync', (_e, docId, how) => main.mail.sync(docId, { older: Boolean(how?.older) }))
  handle('mail:others', (_e, docId, on) => main.mail.letOthers(docId, on))
  handle('mail:acts', (_e, docId, on) => main.mail.letAct(docId, on))
  handle('mail:away', (_e, docId, away) => main.mail.setAway(docId, away))
  handle('mail:signature', (_e, docId, words) => main.mail.sign(docId, words))
  handle('mail:send', (_e, docId, draftId) => box().send(docId, String(draftId)))
  handle('mail:mailboxes', () => box().mailboxes())
  handle('mail:invite', (_e, calendarId, eventId, mailboxId, how) => box().invite(calendarId, String(eventId), mailboxId, { off: Boolean(how?.off) }))
  handle('mail:answer', (_e, docId, messageId, says, calendarId) => box().answer(docId, String(messageId), says, calendarId))
  handle('mail:archive', (_e, docId) => main.mail.readArchive(docId))
  handle('mail:attachment', async (_e, docId, messageId, index) => {
    const a = await main.mail.attachment(docId, String(messageId), Number(index))
    if (!a) throw new Error($t('The attachment couldn’t be found.'))
    const { canceled, filePath } = await dialog.showSaveDialog(main.win, { title: $t('Save attachment'), defaultPath: path.join(app.getPath('downloads'), safeFileName(a.name)) })
    if (canceled || !filePath) return null
    await fs.writeFile(filePath, a.content)
    return path.basename(filePath)
  })
  // commonCalendar, kept in step with one online (calendars.js).
  handle('calendar:status', (_e, docId) => main.calendars.status(docId))
  handle('calendar:find', (_e, how) => main.calendars.find(how || {}))
  handle('calendar:follow', (_e, docId, what) => main.calendars.follow(docId, { url: String(what?.url || ''), link: Boolean(what?.link) }))
  handle('calendar:sync', (_e, docId) => main.calendars.sync(docId))
  handle('calendar:leave', (_e, docId) => main.calendars.leave(docId))
  handle('calendar:busy', (_e, docId, from) => main.calendars.showBusy(docId, from))
  handle('calendar:free', (_e, docIds, how) => main.calendars.free(docIds, how || {}))
  handle('signin:ways', () => main.webSignIn.ways())
  handle('signin:app', (_e, provider, ids) => main.webSignIn.setApp(String(provider), ids || {}))
  handle('signin:stop', () => main.webSignIn.stop())
}
