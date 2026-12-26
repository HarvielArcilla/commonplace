// What respondents and commenters send: only their own answers or
// comments, kept in an outbox until someone who can edit takes them.
// Mixed into SyncEngine.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { MSG } from '../protocol.js'
import { seal } from '../crypto.js'
import { canEdit, canRespond } from '../members.js'
import { isResponseUpdate } from '../respond.js'
import { isChatDoc, addChatEntry, chatMessage } from '../chat.js'

export class Outbox {
  // As a respondent: adds one answer (an update from responseUpdate) and
  // sends it to everyone connected who can edit. It also waits in an
  // outbox and goes again to each editor I connect to, since there may be
  // nobody to take it right now.
  respond (docId, update) {
    const doc = this.docs.get(docId)
    if (!doc) throw new Error('Unknown document')
    if (!canRespond(doc.myAccess?.role)) throw new Error($t('Only respondents can answer this way.'))
    if (!isResponseUpdate(update, this.identity.userId)) throw new Error($t('This isn’t a valid response.'))
    Y.applyUpdate(doc.ydoc, update, 'response')
    this._sendOwn(doc, update)
  }

  // Adds a message of mine to a chat ({ text, name, replaces?, file? }; see
  // chat.js) and returns its id.
  sendChat (docId, message) { return this.addToChat(docId, chatMessage(this.identity.userId, message)) }

  // Any entry of mine. Whoever can edit sends it like any edit; anyone else
  // signs it, and everyone who has it passes it on (signed.js).
  addToChat (docId, value) {
    const doc = this.docs.get(docId)
    if (!doc) throw new Error('Unknown document')
    if (!doc.myAccess?.role || !isChatDoc(doc.ydoc)) throw new Error($t('You’re not a member of this chat.'))
    const editor = canEdit(doc.myAccess.role)
    const { id, update } = addChatEntry(doc.ydoc, this.identity.userId, value, editor ? 'local' : 'chat')
    if (!editor && update) this._signOwn(doc, update)
    return id
  }

  // A respondent's answer or a commenter's comment: kept in the outbox, sent
  // now to everyone connected who can edit, and again to each editor I meet
  // (and to relays). A commenter's changes are merged into one update, since
  // they can touch the same threads again and again.
  _sendOwn (doc, update, { merge = false } = {}) {
    let box = this.store.readJSON(doc.docId, 'outbox') || []
    if (merge) box = [Buffer.from(Y.mergeUpdates([...box.map((b) => Buffer.from(b, 'base64')), update])).toString('base64')]
    else box.push(Buffer.from(update).toString('base64'))
    this.store.writeJSON(doc.docId, 'outbox', box)
    for (const [conn, link] of doc.links) {
      if (link.contentEpoch === doc.contentEpoch && canEdit(link.role)) conn.send(MSG.UPDATE, doc.docId, doc.contentEpoch, seal(doc.keyFor(doc.contentEpoch), update))
    }
    this.emit('outbox', doc.docId, update)
  }

  // (In a chat: my own messages, each as I signed it.)
  outbox (docId) {
    const doc = this.docs.get(docId)
    if (doc && this.store.has(docId) && isChatDoc(doc.ydoc)) return this._ownRecords(doc)
    return (this.store.readJSON(docId, 'outbox') || []).map((b64) => Buffer.from(b64, 'base64'))
  }
}
