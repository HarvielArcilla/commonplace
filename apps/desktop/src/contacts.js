// Your address books, read together: who someone is by their email address
// (for mail), whom to send an invite to, and which people on commonplace
// your contacts are (for task assignees). Done in the background process
// because it reaches into every address book you have. Nothing here is
// shared: each book keeps its own people.

import { $t } from '@commonplace/words'
import { canEdit } from '@commonplace/core'
import { allContacts, addContact, findByEmail, readContact } from '@commonplace/contacts/model'

const MAX_LISTED = 5000

export function contactServices (drive) {
  const books = ({ editable = false } = {}) => drive.list()
    .filter((f) => f.kind === 'contacts' && drive.getDoc(f.docId) && (!editable || canEdit(f.role)))
    .sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0))

  return {
    // The people you share files and folders with: who a contact can be.
    people () {
      const me = drive.identity?.userId
      const out = new Map()
      for (const f of drive.list()) {
        for (const m of [f.owner, ...(f.members || [])]) {
          // (A real name over the placeholder a file shows before it knows one.)
          if (m?.userId && m.userId !== me && m.name && (!out.has(m.userId) || out.get(m.userId) === $t('Someone'))) out.set(m.userId, m.name)
        }
      }
      return [...out.entries()].map(([userId, name]) => ({ userId, name })).sort((a, b) => a.name.localeCompare(b.name))
    },

    // Everyone, from every book, for pickers: one entry per contact.
    all () {
      const out = []
      for (const f of books()) {
        for (const c of allContacts(drive.getDoc(f.docId).ydoc)) {
          out.push({ docId: f.docId, book: f.title || $t('Contacts'), id: c.id, name: c.name || '', emails: (c.emails || []).map((e) => e.value), phones: (c.phones || []).map((p) => p.value), org: c.org || '', person: c.person || null })
          if (out.length >= MAX_LISTED) return out
        }
      }
      return out
    },

    // Someone added to a book you can edit (the one named, or your first),
    // or to a new "Contacts" in My Drive if you have none.
    async add (fields, docId = null) {
      let book = docId ? books({ editable: true }).find((f) => f.docId === docId) : books({ editable: true })[0]
      if (docId && !book) throw new Error($t('You can only view this address book, so you can’t add contacts to it.'))
      if (!book) {
        const made = await drive.create('contacts', $t('Contacts'))
        book = drive.describe(made)
      }
      const ydoc = drive.getDoc(book.docId).ydoc
      const email = fields?.emails?.[0]?.value || fields?.emails?.[0]
      const same = email ? findByEmail(ydoc, email) : null
      if (same) return { docId: book.docId, id: same.id, existed: true }
      const id = addContact(ydoc, fields || {})
      return { docId: book.docId, id, book: book.title, contact: readContact(ydoc, id), existed: false }
    }
  }
}
