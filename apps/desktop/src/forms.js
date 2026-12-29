// commonForms in the background process, which holds the keys: giving the
// response key to editors, sealing my answers, and opening answers.

import { $t } from '@commonplace/words'
import { canEdit } from '@commonplace/core'
import { shareResponseKey, answerUpdate, readResponses } from '@commonplace/forms/responses'
import { readQuestions } from '@commonplace/forms/model'
import { responsesCsv } from '@commonplace/forms/convert'
import { MOST_FILE, MOST_FILES } from '@commonplace/forms/fill'

export function formServices (drive, { withFile = null } = {}) {
  const isForm = (docId) => drive.describe(docId)?.kind === 'form'
  const handle = (docId) => {
    const doc = drive.getDoc(docId)
    if (!doc) throw new Error($t('This file is no longer in your Drive.'))
    return doc
  }

  // As an editor: make sure every editor can open the answers.
  function setup (docId) {
    if (!isForm(docId)) return
    const doc = handle(docId)
    const role = drive.engine.access(docId)?.role
    if (!canEdit(role)) return
    const editors = drive.engine.membersDetailed(docId)
      .filter((m) => canEdit(m.role) && m.enc)
      .map(({ userId, enc }) => ({ userId, enc }))
    shareResponseKey(doc.ydoc, drive.identity, editors, { isOwner: role === 'owner' })
  }

  return {
    setup,
    // Keep the key shared as people are made editors.
    // (A form in a space: when the space's people change.)
    watch () {
      drive.engine.on('members', (docId) => {
        for (const id of [docId, ...[...drive.files.values()].filter((e) => e.space === docId).map((e) => e.docId)]) { try { setup(id) } catch {} }
      })
    },
    // Files among the answers ([{ name, bytes }]) stay mine: they go in a
    // folder of my Drive, and the answer, which only the form's editors can
    // open, has a link that lets them see it.
    async submit (docId, answers) {
      const doc = handle(docId)
      const out = {}
      for (const [id, v] of Object.entries(answers || {})) {
        if (!Array.isArray(v) || !v.some((f) => f?.bytes)) { out[id] = v; continue }
        const name = $t('Sent with forms')
        const folderId = drive.listFolders().find((f) => f.name === name && !f.parentId)?.id || drive.createFolder(name)
        out[id] = []
        for (const f of v.slice(0, MOST_FILES)) {
          const bytes = Buffer.from(f.bytes)
          if (bytes.length > MOST_FILE) throw new Error($t('“{name}” is too large to attach.', { name: String(f.name) }))
          const file = await withFile(String(f.name || 'file'), bytes, (at) => drive.upload(at, { folderId }))
          out[id].push({ name: String(f.name || '').slice(0, 200), size: bytes.length, invite: drive.invite(file, 'viewer', { note: $t('Sent with a form') }) })
        }
      }
      drive.engine.respond(docId, answerUpdate(doc.ydoc, drive.identity, out))
    },
    responses (docId) {
      setup(docId)
      return readResponses(handle(docId).ydoc, drive.identity)
    },
    csv (docId) {
      const doc = handle(docId)
      const all = readResponses(doc.ydoc, drive.identity)
      if (!all) throw new Error($t('You can’t open this form’s responses on this computer yet.'))
      return responsesCsv(readQuestions(doc.ydoc), all)
    }
  }
}
