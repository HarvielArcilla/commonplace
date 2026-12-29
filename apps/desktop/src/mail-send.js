// What goes out of a shared mailbox, from this computer: what's written here
// and sent, and what others ask this one to send because it has the account
// (drafts.js in packages/mail says how a draft gets from one to the other).

import { $t, locale } from '@commonplace/words'
import { randomUUID } from 'node:crypto'
import { addMessages, messagesMap } from '@commonplace/mail/model'
import { askToSend, dropDraft, FAILED, filesOf, GOING, MOST_A_DAY, newDraft, notReady, readDraft, readDrafts, SENT, setDraft, UNSURE, WAITING, wordsFor } from '@commonplace/mail/drafts'
import { sendMessage, keepSent, messageOf } from '@commonplace/mail/send'
import { explain } from '@commonplace/mail/imap'
import { AGAIN_AFTER, whoToTell } from '@commonplace/mail/filing'
import { parseMessage } from '@commonplace/mail/parse'
import { readEvent, updateEvent } from '@commonplace/calendar/model'
import { ANSWERS, guestsOf, inviteIcs, readInvite, replyIcs, takeAnswer, takeInvite } from '@commonplace/calendar/invites'
import { canEdit } from '@commonplace/core'

const DAY = 864e5

export class Outbox {
  constructor (mail) {
    this.mail = mail
    this.drive = mail.drive
    this.going = new Set() // the drafts on their way, now
    this.asked = [] // when others' were sent
    this.heard = (docId) => {
      if (!this.mail.signIn(docId) || this.soon) return
      this.soon = setTimeout(() => { this.soon = null; for (const id of this.mail.connected()) { this.look(id); this.mail.look(id) } }, 300)
      this.soon.unref?.()
    }
    this.drive.engine.on('update', this.heard)
  }

  destroy () { clearTimeout(this.soon); this.drive.engine.off('update', this.heard) }

  get me () { return { by: this.drive.identity.userId, byName: this.drive.identity.name || $t('Someone') } }

  // Somebody here pressed Send. Sent from here if this computer has the
  // account; if not, asked of one that does. -> 'sent' or 'asked'.
  async send (docId, draftId) {
    const doc = this.mail.doc(docId, true)
    const d = readDraft(doc.ydoc, draftId)
    if (!d || d.state === SENT || this.going.has(draftId)) return null
    const why = notReady(d)
    if (why) throw new Error(why)
    if (this.mail.signIn(docId)?.smtp) { await this._go(docId, doc, d); return 'sent' }
    const keepers = keepersOf(doc.ydoc)
    if (!keepers.length) throw new Error($t('No computer with this account can send mail yet. Connect the account here, or ask the person who connected it to set up sending.'))
    askToSend(doc.ydoc, draftId, { keeper: (keepers.find((k) => k.others) || keepers[0]).id, ...this.me })
    return 'asked'
  }

  // What others have asked for, if this computer lets them; and what was on
  // its way when this computer stopped.
  look (docId) {
    const has = this.mail.signIn(docId)
    const doc = has?.smtp && this.drive.getDoc(docId)
    if (!doc) return
    for (const d of readDrafts(doc.ydoc)) {
      if (d.keeper !== this.drive.device.id || this.going.has(d.id)) continue
      if (d.state === GOING) setDraft(doc.ydoc, d.id, { state: UNSURE, error: $t('commonplace closed while sending this message. Check the account’s Sent mail before sending it again.') })
      if (d.state !== WAITING || !has.others) continue
      const why = notReady(d) || (this._tooMany() ? $t('This computer has reached its daily limit for sending on behalf of others.') : null)
      if (why) { setDraft(doc.ydoc, d.id, { state: FAILED, error: why }); continue }
      this.asked.push(Date.now())
      this._go(docId, doc, d).catch(() => {})
    }
  }

  _tooMany () { this.asked = this.asked.filter((t) => t > Date.now() - DAY); return this.asked.length >= MOST_A_DAY }

  async _go (docId, doc, d) {
    const has = this.mail.signIn(docId)
    this.going.add(d.id) // (first of all, and at once: whoever asks again finds it going)
    const fail = (state, error) => { setDraft(doc.ydoc, d.id, { state, error }); throw new Error(error) }
    try {
      const key = await this.mail.key(docId)
      if (!key) throw new Error($t('This computer’s keychain didn’t return the password. Connect the account again.'))
      setDraft(doc.ydoc, d.id, { state: GOING, keeper: this.drive.device.id, error: null })
      const files = filesOf(doc.ydoc, d.id).map((f) => ({ name: f.name, content: Buffer.from(f.bytes) }))
      const message = messageOf(d, { words: wordsFor(doc.ydoc, d.id)?.toString() || '', account: { ...has.account, name: has.name, signature: has.signature }, files, id: randomUUID() })
      let sent
      try { sent = await sendMessage(has.smtp, key, message) } catch (err) {
        return fail(err.unsure ? UNSURE : FAILED, err.unsure ? $t('The connection was lost while sending. Check the account’s Sent mail before sending it again.') : explain(err))
      }
      const m = await parseMessage(sent.raw)
      doc.ydoc.transact(() => {
        addMessages(doc.ydoc, [{ ...m, id: `out-${d.id}`, seen: true, folder: '', sentFrom: has.account.user, sentBy: d.askedName || d.byName || this.me.byName }])
        dropDraft(doc.ydoc, d.id)
      }, 'local')
      keepSent(has.account, key, sent.raw).catch(() => {})
      if (sent.refused.length) return { refused: sent.refused }
    } finally { this.going.delete(d.id) }
  }

  // Tells whoever wrote that nobody's there now, if that's turned on: once in
  // a while each (filing.js says who).
  async away (docId, ydoc, fresh) {
    for (const id of fresh) {
      const has = this.mail.signIn(docId)
      if (!has?.away?.on || !has.away.words.trim() || !has.smtp || this._tooMany()) return
      const m = messagesMap(ydoc).get(id)
      const to = whoToTell(m, { mine: has.account.user, away: has.away, told: has.told })
      if (!to) continue
      // (Said before it's sent: once too few is better than twice.)
      const told = Object.fromEntries(Object.entries(has.told || {}).filter(([, at]) => at > Date.now() - AGAIN_AFTER))
      this.mail._keep(docId, { told: { ...told, [to]: Date.now() } })
      this.asked.push(Date.now())
      const key = await this.mail.key(docId).catch(() => null)
      if (!key) return
      const draft = { to, at: Date.now(), auto: true, subject: has.away.subject || $t('Automatic reply: {subject}', { subject: m.subject || '' }).trim(), answers: { messageId: m.messageId, references: [m.messageId].filter(Boolean) } }
      await sendMessage(has.smtp, key, messageOf(draft, { words: has.away.words, account: { ...has.account, name: has.name }, id: randomUUID() })).catch(() => {})
    }
  }

  // ---- invitations -------------------------------------------------------------------

  // The mailboxes mail can go out of, from here or by asking.
  mailboxes () {
    return this.drive.list().filter((f) => f.kind === 'mail' && !f.trashedAt && canEdit(f.role)).flatMap((f) => {
      const ydoc = this.drive.getDoc(f.docId)?.ydoc
      const here = this.mail.signIn(f.docId)?.smtp
      return ydoc && (here || keepersOf(ydoc).length) ? [{ docId: f.docId, address: ydoc.getMap('account').get('user') || '', here: Boolean(here) }] : []
    }).sort((a, b) => b.here - a.here)
  }

  // Asks an event's guests (or tells them it changed, or is off), from one
  // of your mailboxes.
  async invite (calendarId, eventId, mailboxId, { off = false } = {}) {
    const box = this.mail.doc(mailboxId, true)
    const calendar = this._calendar(calendarId)
    const e = readEvent(calendar, eventId)
    const guests = guestsOf(e)
    if (!guests.length) return null
    const from = box.ydoc.getMap('account').get('user')
    if (e.from && (!e.asked || e.from !== from)) throw new Error($t('Only the organizer, {from}, can do this.', { from: e.from }))
    const again = Boolean(e.asked)
    const now = { ...e, from, fromName: this.me.byName, number: (e.number || 0) + 1 }
    updateEvent(calendar, eventId, { from, asked: true, number: now.number })
    const words = $t('{hasOff, select, true {This event was canceled} other {{hasAgain, select, true {This event was updated} other {{byName} invited you}}}}: {title}\n{sayWhen}{hasLocation, select, true {\n{location}} other {}}{hasNotes, select, true {\n\n{notes}} other {}}', { byName: !(off) && !(again) ? this.me.byName : '', hasAgain: Boolean(again), hasOff: Boolean(off), title: e.title || $t('Untitled event'), sayWhen: sayWhen(e), location: e.location ? e.location : '', hasLocation: Boolean(e.location), notes: (e.notes && !off) ? e.notes : '', hasNotes: Boolean(e.notes && !off) })
    const id = newDraft(box.ydoc, { ...this.me, to: guests.map((g) => g.address).join(', '), subject: $t('{hasOff, select, true {Off} other {{hasAgain, select, true {Changed} other {Invitation}}}}: {title}', { hasAgain: Boolean(again), hasOff: Boolean(off), title: e.title || $t('Untitled event') }), text: words, ics: inviteIcs(eventId, now, { off }), method: off ? 'CANCEL' : 'REQUEST' })
    return this.send(mailboxId, id)
  }

  // An invitation that came in a mailbox, answered: into a calendar of
  // yours, and back to whoever asked. says: 'yes', 'maybe' or 'no'.
  async answer (mailboxId, messageId, says, calendarId) {
    const box = this.mail.doc(mailboxId, true)
    const m = messagesMap(box.ydoc).get(messageId)
    const invite = readInvite(m?.ics)
    if (!invite || invite.method === 'REPLY' || !Object.hasOwn(ANSWERS, says)) throw new Error($t('This invitation couldn’t be read.'))
    let took = null
    if (calendarId && says !== 'no') {
      took = takeInvite(this._calendar(calendarId), invite)
      if (!took) throw new Error($t('That calendar has a newer version of this event, or a different event with the same ID.'))
    }
    if (invite.method === 'CANCEL' || !invite.event.from) return { took }
    const address = box.ydoc.getMap('account').get('user')
    const id = newDraft(box.ydoc, { ...this.me, to: invite.event.from, subject: `${ANSWERS[says]}: ${invite.title}`, text: `${this.me.byName}: ${ANSWERS[says].toLowerCase()}.`, ics: replyIcs(invite, { address, name: this.me.byName, says }), method: 'REPLY', answers: { id: messageId, messageId: m.messageId, references: [m.messageId].filter(Boolean) } })
    messagesMap(box.ydoc).set(messageId, { ...m, said: says, saidBy: this.me.byName })
    return { took, sent: await this.send(mailboxId, id).catch((err) => ({ error: err.message })) }
  }

  // What new mail says about events of ours: answers, put on them.
  answers (ydoc, fresh = []) {
    const said = fresh.map((id) => messagesMap(ydoc).get(id)).filter((m) => m?.ics && !m.sentFrom).map((m) => ({ m, invite: readInvite(m.ics) })).filter((x) => x.invite?.method === 'REPLY')
    if (!said.length) return
    for (const f of this.drive.list()) {
      if (f.kind !== 'calendar' || f.trashedAt || !canEdit(f.role)) continue
      const calendar = this.drive.getDoc(f.docId)?.ydoc
      if (calendar) for (const { m, invite } of said) takeAnswer(calendar, invite, { from: m.from?.[0]?.address, at: m.date || Date.now() })
    }
  }

  _calendar (docId) {
    const doc = this.drive.getDoc(docId)
    if (!doc || !canEdit(this.drive.engine.access(docId)?.role)) throw new Error($t('You don’t have permission to edit this calendar.'))
    return doc.ydoc
  }
}

export const keepersOf = (ydoc) => [...ydoc.getMap('account').entries()].filter(([k, v]) => k.startsWith('keeper:') && v?.name).map(([k, v]) => ({ id: k.slice(7), name: String(v.name), others: Boolean(v.others) }))
const sayWhen = (e) => (e.allDay ? new Date(`${e.start}T12:00`).toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : new Date(e.start).toLocaleString(locale(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }))
