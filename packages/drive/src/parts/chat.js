// Chat in each shared folder (core/chat.js): everyone in the folder can
// read it and write in it, viewers too.
//
// A folder's chat is a hidden file in its space, made by the first person
// who opens it and can add files there. If two people make one at the same
// moment, both are read as one chat.

import { $t } from '@commonplace/words'
import { initChat, isChatDoc, readChat } from '@commonplace/core/chat'
import { canEdit } from '@commonplace/core'

export const chatApp = {
  type: 'chat',
  kind: 'chat',
  name: $t('Chat'),
  description: $t('The chat of a shared folder.'),
  hidden: true,
  schemaVersion: 1,
  exports: [],
  initContent (ydoc) { initChat(ydoc) },
  preview () { return '' },
  thumbnail () { return null },
  history: { roots: [] }
}

export class Chat {
  // The chat files of a shared folder that are here.
  _chatsOf (spaceId) {
    return [...this.files.values()]
      .filter((e) => e.type === 'chat' && e.space === spaceId && !e.trashedAt)
      .map((e) => this.engine.getDoc(e.docId))
      .filter((doc) => doc && isChatDoc(doc.ydoc))
  }

  // Whether this shared folder has a chat (or I could start one).
  chatInfo (spaceId) {
    if (!this.shared.isFolder(spaceId)) return null
    const role = this.engine.access(spaceId)?.role || null
    return { exists: this._chatsOf(spaceId).length > 0, canStart: canEdit(role), canWrite: Boolean(role) }
  }

  // The messages, oldest first: [{ id, userId, name, text, at, editedAt?, mine }].
  readChat (spaceId) {
    const me = this.identity.userId
    return this._chatsOf(spaceId).flatMap((doc) => readChat(doc.ydoc).map((m) => ({ ...m, chatId: doc.docId, mine: m.userId === me })))
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
  }

  async _chatFor (spaceId) {
    const [doc] = this._chatsOf(spaceId).sort((a, b) => (a.docId < b.docId ? -1 : 1))
    if (doc) return doc
    if (!this.shared.isFolder(spaceId)) throw new Error($t('Only shared folders have a chat.'))
    if (!canEdit(this.engine.access(spaceId)?.role)) throw new Error($t('No one has started this folder’s chat yet. Anyone who can add files to the folder can start it.'))
    const docId = await this.create('chat', $t('Chat'), { folderId: spaceId })
    return this.engine.getDoc(docId)
  }

  // Sends a message, or changes one of mine (replaces: its id; an empty
  // text deletes it).
  async sendChat (spaceId, text, { replaces = null } = {}) {
    const doc = replaces
      ? this._chatsOf(spaceId).find((d) => d.ydoc.getMap('chat').has(replaces))
      : await this._chatFor(spaceId)
    if (!doc) throw new Error($t('This message doesn’t exist.'))
    const id = this.engine.sendChat(doc.docId, { text, name: this.identity.name, replaces })
    this.emit('chat', spaceId)
    return id
  }

  _chatChanged (docId) {
    const entry = this.files.get(docId)
    if (entry?.type === 'chat' && entry.space) this.emit('chat', entry.space)
  }
}
