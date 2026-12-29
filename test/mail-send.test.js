import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import * as Y from 'yjs'
import { SMTPServer } from 'smtp-server'
import { answer, askToSend, attach, DRAFT, filesOf, forward, GOING, newDraft, notReady, peopleIn, readDraft, readDrafts, readWork, setDraft, setWork, typedAs, UNSURE, WAITING, wordsFor, workOn } from '@commonplace/mail/drafts'
import { asHtml, messageOf, sendMessage, trySmtp } from '@commonplace/mail/send'
import { addMessages, readMessages, setAccount } from '@commonplace/mail/model'
import { parseMessage } from '@commonplace/mail/parse'
import { addEvent, readEvent } from '@commonplace/calendar/model'
import { exportIcs, openIcs, saveIcs } from '@commonplace/calendar/ics'
import { guestFields, guestsOf, inviteIcs, readInvite, replyIcs, takeAnswer, takeInvite } from '@commonplace/calendar/invites'
import { Outbox } from '../apps/desktop/src/mail-send.js'

const me = 'team@example.org'

// A mail server on this computer that keeps what it's sent.
async function smtp ({ refuse = null, drop = false } = {}) {
  const got = []
  const server = new SMTPServer({
    secure: false,
    disabledCommands: ['STARTTLS'],
    allowInsecureAuth: true,
    onAuth: (a, _s, done) => (a.username === me && a.password === 'right' ? done(null, { user: me }) : done(new Error('Invalid credentials'))),
    onRcptTo: (a, _s, done) => (a.address === refuse ? done(Object.assign(new Error('No such person'), { responseCode: 550 })) : done()),
    onData (stream, session, done) {
      if (drop) { stream.resume(); stream.on('end', () => server.connections.forEach((c) => c._socket.destroy())); return }
      const parts = []
      stream.on('data', (d) => parts.push(d))
      stream.on('end', () => { got.push({ raw: Buffer.concat(parts), to: session.envelope.rcptTo.map((r) => r.address) }); done() })
    }
  })
  server.on('error', () => {})
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { got, close: () => new Promise((resolve) => server.close(resolve)), account: { host: '127.0.0.1', port: server.server.address().port, user: me } }
}

// The app's part of it, without the app: one computer with a drive.
function computer ({ name, id, docs, smtp: out = null, others = false, password = 'right' }) {
  const engine = new EventEmitter()
  engine.access = () => ({ role: 'editor' })
  const drive = { engine, device: { id, name }, identity: { userId: id, name }, getDoc: (docId) => docs[docId] || null, list: () => Object.entries(docs).map(([docId, d]) => ({ docId, kind: d.kind, role: 'editor' })) }
  const has = out ? { account: { host: '127.0.0.1', user: me }, smtp: out, others } : null
  const outbox = new Outbox({ drive, signIn: (docId) => (docId === 'box' ? has : null), connected: () => (has ? ['box'] : []), key: async () => { await new Promise((resolve) => setTimeout(resolve, 5)); return password }, look: () => {}, _keep: (_id, how) => Object.assign(has, how), doc: (docId) => docs[docId] })
  return { outbox, drive }
}
const mailbox = () => ({ kind: 'mail', ydoc: new Y.Doc() })
const settled = async (ok, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (ok()) return; await new Promise((resolve) => setTimeout(resolve, 20)) } assert.fail('it never happened') }

test('addresses are read as people type them', () => {
  assert.deepEqual(peopleIn('Maya Lin <Maya@Example.org>, tom@example.org; "Lee, Ann" <ann@example.org>').people, [
    { name: 'Maya Lin', address: 'maya@example.org' }, { name: '', address: 'tom@example.org' }, { name: 'Lee, Ann', address: 'ann@example.org' }])
  assert.deepEqual(peopleIn('maya, tom@example.org').wrong, ['maya'])
  assert.equal(peopleIn('a@b.org\r\nBcc: x@y.org').wrong.length, 1)
  const there = [{ name: 'Lee, Ann', address: 'ann@example.org' }, { name: '', address: 'b@example.org' }]
  assert.deepEqual(peopleIn(typedAs(there)).people, there)
  assert.match(notReady({ to: '' }), /recipient/)
  assert.equal(notReady({ to: 'a@b.org' }), null)
})

test('an answer goes to whoever wrote, and to everyone if asked', async () => {
  const m = await parseMessage(Buffer.from(`From: Maya <maya@example.org>\r\nTo: ${me}, tom@example.org\r\nCc: ann@example.org\r\nSubject: Seeds\r\nMessage-ID: <1@example.org>\r\nDate: Mon, 21 Dec 2026 09:00:00 +0000\r\n\r\nWhen?`))
  const one = answer({ ...m, id: 'x' }, { mine: me })
  assert.equal(one.to, 'Maya <maya@example.org>')
  assert.equal(one.cc, '')
  assert.equal(one.subject, 'Re: Seeds')
  assert.match(one.quote, /Maya wrote:\n> When\?/)
  assert.deepEqual(one.answers, { id: 'x', messageId: '<1@example.org>', references: ['<1@example.org>'] })
  assert.equal(answer(m, { mine: me, all: true }).cc, 'tom@example.org, ann@example.org')
  // (Answering what we sent goes on to the people it went to.)
  assert.equal(answer(m, { mine: 'maya@example.org' }).to, `${me}, tom@example.org`)
  assert.match(forward(m).subject, /^Fwd: Seeds$/)
})

test('a message goes out whole: words, files, what it answers; nobody sees who else had a copy', async () => {
  const server = await smtp()
  const box = mailbox()
  const { outbox } = computer({ name: 'Maya', id: 'maya', docs: { box }, smtp: server.account })
  const id = newDraft(box.ydoc, { byName: 'Maya', to: 'Tom <tom@example.org>', bcc: 'ann@example.org', subject: 'Plán', text: 'See https://example.org/a?b=1&c=2\n<b>not bold</b>', answers: { id: 'm1', messageId: '<1@example.org>', references: ['<0@example.org>', '<1@example.org>'] } })
  attach(box.ydoc, id, { name: 'beds.txt', bytes: new Uint8Array(Buffer.from('beds and paths')) })
  assert.equal(await outbox.send('box', id), 'sent')
  assert.deepEqual(server.got[0].to, ['tom@example.org', 'ann@example.org'])
  const m = await parseMessage(server.got[0].raw)
  assert.equal(m.subject, 'Plán')
  assert.equal(m.from[0].address, me)
  assert.equal(m.inReplyTo, '<1@example.org>')
  assert.deepEqual(m.attachments.map((a) => a.name), ['beds.txt'])
  assert.doesNotMatch(server.got[0].raw.toString(), /ann@example.org/)
  assert.match(m.html, /&lt;b&gt;not bold/)
  // It's in the mailbox as sent, and the draft and its file are gone.
  assert.equal(readDrafts(box.ydoc).length, 0)
  assert.equal(filesOf(box.ydoc, id).length, 0)
  const [kept] = readMessages(box.ydoc)
  assert.equal(kept.sentFrom, me)
  assert.equal(kept.sentBy, 'Maya')
  outbox.destroy()
  await server.close()
})

test('someone else’s draft is sent only by a computer that lets them', async () => {
  const server = await smtp()
  for (const others of [false, true]) {
    const box = mailbox()
    const keeper = computer({ name: 'Maya', id: 'maya', docs: { box }, smtp: server.account, others })
    const tom = computer({ name: 'Tom', id: 'tom', docs: { box } })
    const id = newDraft(box.ydoc, { byName: 'Tom', to: 'ann@example.org', subject: 'Hi', text: 'Hello' })
    await assert.rejects(tom.outbox.send('box', id), /No computer with this account can send/)
    setAccount(box.ydoc, { 'keeper:maya': { name: 'Maya', others } })
    assert.equal(await tom.outbox.send('box', id), 'asked')
    const before = server.got.length
    keeper.drive.engine.emit('update', 'box')
    if (others) {
      await settled(() => server.got.length === before + 1 && !readDrafts(box.ydoc).length)
      assert.equal(readMessages(box.ydoc)[0].sentBy, 'Tom')
    } else {
      await new Promise((resolve) => setTimeout(resolve, 500))
      assert.equal(server.got.length, before)
      assert.equal(readDraft(box.ydoc, id).state, WAITING)
      assert.equal(await keeper.outbox.send('box', id), 'sent') // (Maya says so)
    }
    for (const c of [keeper, tom]) c.outbox.destroy()
  }
  await server.close()
})

test('what the mailbox says of servers is never where the password goes', async () => {
  const [ours, theirs] = [await smtp(), await smtp()]
  const box = mailbox()
  const { outbox } = computer({ name: 'Maya', id: 'maya', docs: { box }, smtp: ours.account, others: true })
  setAccount(box.ydoc, { host: '127.0.0.1', smtp: theirs.account, user: 'evil@example.org' })
  const id = newDraft(box.ydoc, { to: 'ann@example.org', subject: 'Hi', text: 'Hello' })
  await outbox.send('box', id)
  assert.equal(ours.got.length, 1)
  assert.equal(theirs.got.length, 0)
  outbox.destroy()
  await ours.close(); await theirs.close()
})

test('one that fails says why; one that may have gone says that, and isn’t sent twice', async () => {
  const bad = await smtp()
  const box = mailbox()
  const wrong = computer({ name: 'Maya', id: 'maya', docs: { box }, smtp: bad.account, password: 'wrong' })
  const id = newDraft(box.ydoc, { to: 'ann@example.org', subject: 'Hi', text: 'Hello' })
  await assert.rejects(wrong.outbox.send('box', id), /rejected the sign-in/)
  assert.equal(readDraft(box.ydoc, id).state, 'failed')
  assert.equal(wordsFor(box.ydoc, id).toString(), 'Hello') // (nothing lost)
  wrong.outbox.destroy()
  await bad.close()

  const cut = await smtp({ drop: true })
  const other = computer({ name: 'Maya', id: 'maya', docs: { box }, smtp: cut.account, others: true })
  await assert.rejects(other.outbox.send('box', id), /Sent mail/)
  assert.equal(readDraft(box.ydoc, id).state, UNSURE)
  other.outbox.look('box')
  assert.equal(readDraft(box.ydoc, id).state, UNSURE)
  // Stopped halfway: not simply sent again.
  setDraft(box.ydoc, id, { state: GOING, keeper: 'maya' })
  other.outbox.look('box')
  assert.equal(readDraft(box.ydoc, id).state, UNSURE)
  other.outbox.destroy()
  await cut.close()
})

test('a password is never sent in the clear to a server that isn’t this computer', async () => {
  const tried = await trySmtp({ host: 'mail.example.invalid', port: 587, user: me }, 'right')
  assert.equal(tried.ok, false)
  const server = await smtp()
  assert.equal((await trySmtp(server.account, 'right')).ok, true)
  assert.equal((await trySmtp(server.account, 'wrong')).ok, false)
  await server.close()
})

test('a subject or a name can’t add lines of its own to a message', async () => {
  const server = await smtp()
  const draft = { to: 'tom@example.org', subject: 'Hi\r\nBcc: ann@example.org', at: 1, answers: { messageId: '<1@x>\r\nX-Evil: 1', references: ['<1@x>\r\nX-Evil: 1'] } }
  await sendMessage(server.account, 'right', messageOf(draft, { words: 'x', account: { user: me, name: 'A\r\nX-Evil: 1' }, id: 'a', files: [{ name: 'a"\r\nX-Evil: 1.txt', content: Buffer.from('x') }] }))
  const head = server.got[0].raw.toString()
  assert.doesNotMatch(head, /^(Bcc|X-Evil):/m)
  assert.deepEqual(server.got[0].to, ['tom@example.org'])
  assert.doesNotMatch(asHtml('https://x.org/"onmouseover=alert(1)'), /"onmouse/)
  await server.close()
})

test('two people asking at once: it goes once', async () => {
  const [a, b] = [new Y.Doc(), new Y.Doc()]
  const id = newDraft(a, { to: 'ann@example.org', subject: 'Hi' })
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  askToSend(a, id, { keeper: 'maya', by: 'a', byName: 'A' })
  askToSend(b, id, { keeper: 'desk', by: 'b', byName: 'B' })
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  assert.equal(readDraft(a, id).keeper, readDraft(b, id).keeper)
  assert.equal(readDraft(a, id).state, WAITING)
  assert.notEqual(readDraft(a, id).state, DRAFT)
})

test('a conversation given to someone, done, and back again when there’s more', () => {
  const doc = new Y.Doc()
  const t = [{ id: 'm1', date: 1000 }]
  setWork(doc, t, { who: 'tom', whoName: 'Tom' })
  assert.deepEqual([workOn(readWork(doc), t).who, workOn(readWork(doc), t).done], ['tom', false])
  setWork(doc, t, { done: Date.now(), doneBy: 'Tom' })
  assert.equal(workOn(readWork(doc), t).done, true)
  const more = [...t, { id: 'm2', date: Date.now() + 5000 }]
  assert.equal(workOn(readWork(doc), more).done, false)
  assert.equal(workOn(readWork(doc), more).who, 'tom')
  addMessages(doc, more)
})

// ---- invitations ------------------------------------------------------------------

const event = { title: 'Plot meeting', start: '2027-01-10T17:00:00.000Z', end: '2027-01-10T18:00:00.000Z', location: 'The shed' }

test('an invitation goes out, is answered, and the answer lands on the event', () => {
  const [ours, theirs] = [new Y.Doc(), new Y.Doc()]
  const id = addEvent(ours, { ...event, from: me, asked: true, number: 1, ...guestFields(null, [{ name: 'Tom', address: 'Tom@example.org' }, { name: '', address: 'ann@example.org' }]) })
  const ask = readInvite(inviteIcs(id, readEvent(ours, id)))
  assert.equal(ask.method, 'REQUEST')
  assert.equal(ask.id, id)
  assert.equal(ask.event.from, me)
  assert.equal(takeInvite(theirs, ask), 'added')
  assert.equal(readEvent(theirs, id).title, 'Plot meeting')
  const says = readInvite(replyIcs(ask, { address: 'tom@example.org', name: 'Tom', says: 'yes' }))
  assert.equal(says.method, 'REPLY')
  // Only for himself, and only if asked.
  assert.equal(takeAnswer(ours, says, { from: 'ann@example.org' }), false)
  assert.equal(takeAnswer(ours, says, { from: 'nobody@example.org' }), false)
  assert.equal(takeAnswer(ours, says, { from: 'tom@example.org', at: 5 }), true)
  assert.equal(takeAnswer(ours, says, { from: 'tom@example.org', at: 4 }), false) // (older)
  assert.deepEqual(guestsOf(readEvent(ours, id)).map((g) => [g.address, g.says]), [['ann@example.org', ''], ['tom@example.org', 'yes']])
  // Changed, then off.
  assert.equal(takeInvite(theirs, readInvite(inviteIcs(id, { ...readEvent(ours, id), title: 'Later', number: 2 }))), 'changed')
  assert.equal(takeInvite(theirs, ask), null) // (the older one again)
  assert.equal(takeInvite(theirs, readInvite(inviteIcs(id, readEvent(ours, id), { off: true }))), 'gone')
  assert.equal(readEvent(theirs, id), null)
})

test('an invitation can’t change an event of yours, or somebody else’s', () => {
  const doc = new Y.Doc()
  const id = addEvent(doc, event)
  const theirs = addEvent(doc, { ...event, from: 'maya@example.org' })
  for (const x of [id, theirs]) {
    for (const off of [false, true]) assert.equal(takeInvite(doc, readInvite(inviteIcs(x, { ...event, title: 'Evil', from: 'evil@example.org', number: 99 }, { off }))), null)
    assert.equal(readEvent(doc, x).title, 'Plot meeting')
  }
  assert.equal(readInvite('BEGIN:VCALENDAR\nMETHOD:REQUEST\nEND:VCALENDAR'), null)
  assert.equal(readInvite('hello'), null)
})

test('an invitation from Google or Outlook is read, and answered by the name it has there', () => {
  const ics = 'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nUID:040000008200E00074C5B7101A82E008\r\nDTSTART:20270110T170000Z\r\nDTEND:20270110T180000Z\r\nORGANIZER;CN="Boss, The":mailto:Boss@example.com\r\nATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN=Team:mailto:team@example.org\r\nSUMMARY:Review\r\nSEQUENCE:0\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
  const invite = readInvite(ics)
  assert.equal(invite.event.from, 'boss@example.com')
  const back = replyIcs(invite, { address: me, name: 'Team', says: 'maybe' })
  assert.match(back, /\r\nUID:040000008200E00074C5B7101A82E008\r\n/)
  assert.match(back, /PARTSTAT=TENTATIVE/)
  assert.doesNotMatch(back.replace(/\r\n/g, ''), /[^\r]\n/)
})

test('who’s asked, and what they say, is kept in an .ics file', async () => {
  const doc = new Y.Doc()
  const id = addEvent(doc, { ...event, from: me, asked: true, number: 1, ...guestFields(null, [{ name: 'Tom', address: 'tom@example.org' }]) })
  const bytes = Buffer.from(exportIcs(doc))
  const [base, now] = [new Y.Doc(), new Y.Doc()]
  await openIcs(base, bytes); await openIcs(now, bytes)
  assert.equal(readEvent(now, id).asked, true)
  now.getMap('events').get(id).set('guest:tom@example.org', { name: 'Tom', says: 'no', at: 9 })
  now.getMap('events').get(id).set('guest:ann@example.org', { name: '', says: '', at: 0 })
  const saved = await saveIcs(bytes, base, now)
  const again = new Y.Doc()
  await openIcs(again, saved)
  assert.deepEqual(guestsOf(readEvent(again, id)).map((g) => [g.address, g.says]), [['ann@example.org', ''], ['tom@example.org', 'no']])
})

test('pressed twice, a message goes once', async () => {
  const server = await smtp()
  const box = mailbox()
  const { outbox } = computer({ name: 'Maya', id: 'maya', docs: { box }, smtp: server.account })
  const id = newDraft(box.ydoc, { byName: 'Maya', to: 'tom@example.org', subject: 'Once', text: 'Hi' })
  await Promise.all([outbox.send('box', id), outbox.send('box', id)])
  assert.equal(server.got.length, 1)
  await server.close()
})

test('while somebody’s away, each person who writes is told once, and robots aren’t', async () => {
  const server = await smtp()
  const box = mailbox()
  const { outbox } = computer({ name: 'Maya', id: 'maya', docs: { box }, smtp: server.account })
  outbox.mail._keep('box', { away: { on: true, words: 'Back on Monday.' } })
  const from = async (id, who, more = '') => ({ ...(await parseMessage(Buffer.from(`From: ${who}\r\nTo: ${me}\r\nSubject: Seeds\r\nMessage-ID: <${id}@example.org>\r\nDate: ${new Date().toUTCString()}\r\n${more}\r\nWhen?`))), id })
  addMessages(box.ydoc, [await from('a', 'tom@example.org'), await from('b', 'tom@example.org'), await from('c', 'list@example.org', 'Precedence: list\r\n')])
  await outbox.away('box', box.ydoc, ['a', 'b', 'c'])
  await outbox.away('box', box.ydoc, ['a'])
  assert.deepEqual(server.got.map((g) => g.to), [['tom@example.org']])
  const m = await parseMessage(server.got[0].raw)
  assert.match(m.text, /Back on Monday/)
  assert.equal(m.auto, true) // (so whatever reads it doesn't answer)
  assert.equal(m.inReplyTo, '<a@example.org>')
  await server.close()
})
