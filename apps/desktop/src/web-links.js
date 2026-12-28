// Showing files through browser links (@commonplace/weblink, and which there
// are: drive/parts/web-links.js): makes the page that's shown, and takes
// what comes back.
//
// A browser is given a page to look at, made here from what the file shows:
// never the file, its keys, its history, or who else has it. It's sealed
// with the link's own key before it goes anywhere, so it can also be left
// with an always-on computer (web-links-away.js), which can't read it.

import { $t } from '@commonplace/words'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { PIECE, newStream, openBack, pageKey, postAddress, sealHead, sealPiece } from '@commonplace/weblink'
import { LinkHost, refusal } from '@commonplace/weblink/host'
import { addThread, readThreads, reply } from '@commonplace/core/threads'
import { answersIn, questionsOut, readForm } from '@commonplace/forms/model'
import { addAnswer } from '@commonplace/forms/responses'

export const MOST_PAGE = 80 * 1024 * 1024 // bytes; a video can be larger (MOST_MEDIA)
export const MOST_MEDIA = 500 * 1024 * 1024
const MOST_ANSWERS = 20000 // through browser links to one form
const MORE = 4 + 1 + 16 // bytes: a piece's length, whether it's the last, and its seal
const SETTLES = 1500 // after a change, before it's shown

// 'asking' ({ session, title, name }): somebody waits for my yes. 'over'
// (session). 'changed'.
export class WebLinkPages extends EventEmitter {
  // draw(docId, tell): what the window makes of a file (renderer/
  //   reading-view.js): { html }, or { media: { mime, seconds, size, sound,
  //   flows, version }, pieces(): its bytes, in pieces of any size }.
  constructor ({ drive, draw, setUpForm = () => {}, makeHost = (o) => new LinkHost(o) }) {
    super()
    Object.assign(this, { drive, draw, setUpForm })
    this.made = new Map() // file -> { change, stamp, at, head, size, pieces() }: the page as it was last made
    this.making = new Map() // file -> { change, done, tells }
    this.host = makeHost({
      links: () => drive.webLinksOn({ here: true }),
      stampOf: (l) => { const m = this.made.get(l.file); return m?.change === this.change(l.file) ? m.stamp : '' },
      page: (l, tell) => this.page(l, tell),
      back: (l, sealed, who) => this.back(l, sealed, who),
      talk: (l) => this.talk(l),
      used: (id) => drive.webLinkUsed(id),
      stun: () => drive.network.get().stun
    })
    this.host.on('changed', () => this.emit('changed'))
    this.host.on('over', (session) => this.emit('over', session))
    this.host.on('asking', ({ session, link, name }) => this.emit('asking', { session, name, talks: Boolean(drive.webLink(link)?.talk), title: drive.files.get(drive.webLink(link)?.file)?.title || '' }))
    this.host.on('trouble', (err) => { if (!['off', 'over', 'closed'].includes(err.message)) console.error('browser link:', err.message) })
    this.unwatch = drive.watchWebLinks(() => this.host.reconcile())
    this.onChanged = () => this._look()
    drive.on('changed', this.onChanged)
    this.host.reconcile()
  }

  get online () { return this.host.online }
  looking (file) { return this.host.looking(this.drive.webLinksOn().filter((l) => l.file === file).map((l) => l.id)) }
  pause (on) { this.left?.pause(on); return this.host.pause(on) }
  decide (session, yes) { this.host.decide(session, yes) }
  close () { this.left?.close(); clearTimeout(this.soon); this.unwatch(); this.drive.off('changed', this.onChanged); this.host.close() }

  _look () {
    clearTimeout(this.soon)
    this.soon = setTimeout(() => this.host.look(), SETTLES)
    this.soon.unref?.()
  }

  // What tells whether a file may look different from last time.
  change (file) { const f = this.drive.describe(file); return `${f?.lastChangeAt || 0}|${f?.title || ''}|${f?.upload?.at || 0}|${this.drive.identity.name}` }

  // ---- what's shown -----------------------------------------------------------------

  // The page of a file as it is now: { stamp, at, head, size, pieces() }. Made once
  // for everyone, and again only when the file has changed.
  async pageOf (file, tell = () => {}) {
    const change = this.change(file)
    const had = this.made.get(file)
    if (had?.change === change) return had
    let m = this.making.get(file)
    if (m?.change !== change) {
      m = { change, tells: new Set() }
      m.done = this._make(file, (part) => { for (const t of m.tells) t(part) }).finally(() => { if (this.making.get(file) === m) this.making.delete(file) })
      m.done.catch(() => {})
      this.making.set(file, m)
    }
    m.tells.add(tell)
    try {
      const { head, size, pieces } = await m.done
      const stamp = createHash('sha256').update(JSON.stringify(head)).digest('base64url')
      // (The same as before, for all that something changed: a comment, say.)
      const page = had?.stamp === stamp ? { ...had, change } : { change, stamp, at: Date.now(), head, size, pieces }
      this.made.set(file, page)
      if (this.made.size > 8) this.made.delete(this.made.keys().next().value)
      return page
    } finally { m.tells.delete(tell) }
  }

  async _make (file, tell) {
    const f = this.drive.describe(file)
    const title = f.title || $t('Untitled')
    const by = this.drive.identity.name
    if (f.kind === 'form') {
      this.setUpForm(file)
      const { ydoc } = this.drive.getDoc(file)
      const form = readForm(ydoc)
      return { head: { kind: 'form', title, by, description: String(form.description).slice(0, 5000), confirmation: String(form.confirmation).slice(0, 2000), accepting: form.accepting && Boolean(form.responseKey), questions: questionsOut(ydoc) }, size: 0, pieces: () => [] }
    }
    const { html, media, pieces } = await this.draw(file, tell)
    if ((media ? media.size : Buffer.byteLength(html)) > (media ? MOST_MEDIA : MOST_PAGE)) throw new Error($t('This file is too large to show in a browser.'))
    if (media) return { head: { kind: 'media', title, by, ...media }, size: media.size, pieces }
    const bytes = Buffer.from(html)
    return { head: { kind: 'page', title, by, hash: createHash('sha256').update(bytes).digest('base64url') }, size: bytes.length, pieces: () => [bytes] }
  }

  // The page for one link, sealed: { stamp, at, head, pieces() }, with how
  // many bytes that is (each piece after its length), and whether anything
  // can be sent back through it.
  async page (l, tell) {
    const p = await this.pageOf(l.file, tell)
    const key = await pageKey(l.secret, l.part || '')
    const stream = newStream()
    return { stamp: p.stamp, at: p.at, size: p.size + Math.max(1, Math.ceil(p.size / PIECE)) * MORE, takes: Boolean(p.head.accepting || l.talk), head: await sealHead(key, { ...p.head, at: p.at, stream, post: await postAddress(l.post), talk: Boolean(l.talk) }), pieces: () => sealed(key, stream, p.pieces()) }
  }

  // ---- what comes back ----------------------------------------------------------------

  // An answer to a form, or a comment, from a browser (sealed for me).
  // who: { id, name } (its name's what they gave, and I've agreed to, where
  // I'm asked). at: when it was sent, if it waited on an always-on computer.
  async back (l, sealedNote, { id, name = '' }, { at = null } = {}) {
    const note = await openBack(l.secret, l.post, sealedNote)
    // (What it's called is in there too: someone passing it on can't send it
    // again as something else.)
    if (!note || note.id !== id) throw refusal('trouble')
    const doc = this.drive.getDoc(l.file)
    if (note.k === 'answer' && this.drive.files.get(l.file)?.type === 'form') {
      const form = readForm(doc.ydoc)
      // (One that waited was sent while the form was open.)
      if ((!form.accepting && !at) || !form.responseKey) throw refusal('closed')
      if (doc.ydoc.getMap('responses').size >= MOST_ANSWERS) throw refusal('slow')
      const answers = answersIn(questionsOut(doc.ydoc), note.answers)
      if (!answers) throw refusal('missing')
      addAnswer(doc.ydoc, this.drive.identity, { id: `${l.id} ${id}`, name: l.name || $t('Browser link'), at: at || Date.now(), answers })
      this.drive.changedFor(l.file)
      return {}
    }
    if (note.k === 'comment' && l.talk) {
      const text = typeof note.text === 'string' ? note.text.trim() : ''
      if (!text) throw refusal('missing')
      const said = { userId: this.drive.identity.userId, guest: name || $t('Someone'), text }
      const threads = readThreads(doc.ydoc).filter((t) => t.via === l.id)
      // (Its own name for it, made into one that can't be anything else's.)
      const messageId = createHash('sha256').update(`${l.id} ${id}`).digest('hex').slice(0, 24)
      if (threads.some((t) => t.messages.some((m) => m.id === messageId))) return {}
      if (note.thread) {
        if (!threads.some((t) => t.id === note.thread && !t.resolved)) throw refusal('missing')
        reply(doc.ydoc, note.thread, { ...said, id: messageId })
      } else addThread(doc.ydoc, { ...said, messageId, anchor: { kind: 'file' }, via: l.id })
      this.drive.changedFor(l.file)
      return {}
    }
    throw refusal('trouble')
  }

  // The comments made through a link, and what was said back:
  // { stamp, sealed }.
  async talk (l) {
    if (!l.talk) return null
    const { ydoc } = this.drive.getDoc(l.file)
    const names = Object.fromEntries((this.drive.describe(l.file)?.members || []).map((m) => [m.userId, m.name]))
    const nameOf = (m) => m.guest || (m.userId === this.drive.identity.userId ? this.drive.identity.name : names[m.userId] || $t('Someone'))
    const threads = readThreads(ydoc).filter((t) => t.via === l.id).slice(-100).map((t) => ({ id: t.id, resolved: t.resolved, messages: t.messages.slice(-100).map((m) => ({ name: nameOf(m), at: m.at, text: String(m.text || '') })) }))
    return { stamp: createHash('sha256').update(JSON.stringify(threads)).digest('base64url'), sealed: await sealHead(await pageKey(l.secret, l.part || ''), { threads }) }
  }
}

// Bytes in pieces of any size, as pieces of the size they're sent in, sealed.
async function * sealed (key, stream, from) {
  let [rest, n] = [Buffer.alloc(0), 0]
  for await (const bytes of from) {
    rest = rest.length ? Buffer.concat([rest, bytes]) : Buffer.from(bytes)
    while (rest.length > PIECE) { yield await sealPiece(key, stream, n++, rest.subarray(0, PIECE), false); rest = rest.subarray(PIECE) }
  }
  yield await sealPiece(key, stream, n, rest, true)
}
