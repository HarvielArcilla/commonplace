// commonMail against a real mail server on this computer: what's done here is
// done there, and the other way round.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import hoodiecrow from 'hoodiecrow-imap'
import { addMessages, markSeen, messagesMap, readAccount, readMessages, setAccount } from '@commonplace/mail/model'
import { client, listen, syncMailbox } from '@commonplace/mail/imap'
import { AGAIN_AFTER, applyRules, file, filedNow, inFolder, placing, setRule, whoToTell } from '@commonplace/mail/filing'
import { readWork, setWork, workOn } from '@commonplace/mail/drafts'
import { parseMessage } from '@commonplace/mail/parse'

const me = 'team@example.org'
const eml = (id, { from = 'Maya <maya@example.org>', subject = id, body = 'Hello.', more = [] } = {}) => [`From: ${from}`, `To: ${me}`, `Subject: ${subject}`, `Message-ID: <${id}@example.org>`, `Date: ${new Date(Date.now() - 36e5).toUTCString()}`, ...more, '', body].join('\r\n')

async function server (t, inbox = []) {
  const now = new Date().toISOString()
  const s = hoodiecrow({
    plugins: ['ID', 'STARTTLS', 'SASL-IR', 'AUTH-PLAIN', 'XOAUTH2', 'NAMESPACE', 'IDLE', 'SPECIAL-USE', 'UIDPLUS', 'MOVE', 'UNSELECT'],
    users: { [me]: { password: 'right', xoauth2: { accessToken: 'a-token', sessionTimeout: 36e5 } } },
    storage: {
      INBOX: { messages: inbox.map((raw) => ({ raw, internaldate: new Date(now), flags: [] })) },
      '': { separator: '/', folders: { Sent: { 'special-use': '\\Sent' }, Archive: { 'special-use': '\\Archive' }, Trash: { 'special-use': '\\Trash' }, Garden: {} } }
    }
  })
  await new Promise((resolve, reject) => { s.server ? s.server.on('error', reject) : null; s.listen(0, resolve) })
  t.after(() => new Promise((resolve) => s.close ? s.close(resolve) : resolve()))
  const account = { host: '127.0.0.1', port: s.server.address().port, secure: false, user: me, folder: 'INBOX' }
  const see = async (path) => { const c = client(account, 'right'); await c.connect(); await c.mailboxOpen(path); const out = []; if (c.mailbox.exists) for await (const m of c.fetch('1:*', { uid: true, flags: true, envelope: true })) out.push({ uid: m.uid, subject: m.envelope.subject, seen: m.flags.has('\\Seen') }); await c.logout(); return out }
  const phone = async (fn) => { const c = client(account, 'right'); await c.connect(); await c.mailboxOpen('INBOX'); await fn(c); await c.logout() }
  return { account, see, phone, s }
}
const box = (account) => { const ydoc = new Y.Doc(); setAccount(ydoc, account); return ydoc }
const by = (ydoc, subject) => readMessages(ydoc).find((m) => m.subject === subject)

test('read, archived and deleted here is so in the account, and only if that’s allowed', async (t) => {
  const { account, see } = await server(t, [eml('One'), eml('Two'), eml('Three'), eml('Four')])
  const ydoc = box(account)
  const res = await syncMailbox(ydoc, account, 'right')
  assert.equal(res.error, undefined)
  assert.equal(res.added, 4)
  assert.equal(res.first, true)
  markSeen(ydoc, [by(ydoc, 'One')])
  file(ydoc, [by(ydoc, 'Two')], 'archive', { byName: 'Tom' })
  file(ydoc, [by(ydoc, 'Three')], 'trash')
  file(ydoc, [by(ydoc, 'Four')], inFolder('Garden'))
  assert.equal(placing(ydoc)(by(ydoc, 'Two')), 'archive')
  // Only reading: the server is as it was.
  await syncMailbox(ydoc, account, 'right')
  assert.equal((await see('INBOX')).length, 4)
  assert.equal((await see('INBOX'))[0].seen, false)
  assert.equal(placing(ydoc)(by(ydoc, 'Two')), 'archive')
  // Allowed.
  assert.equal((await syncMailbox(ydoc, account, 'right', { acts: true })).error, undefined)
  assert.deepEqual((await see('INBOX')).map((m) => [m.subject, m.seen]), [['One', true]])
  assert.deepEqual((await see('Archive')).map((m) => m.subject), ['Two'])
  assert.deepEqual((await see('Trash')).map((m) => m.subject), ['Three'])
  assert.deepEqual((await see('Garden')).map((m) => m.subject), ['Four'])
  assert.equal(filedNow(ydoc).size, 0)
  const at = placing(ydoc)
  assert.deepEqual(['One', 'Two', 'Three', 'Four'].map((s) => at(by(ydoc, s))), ['inbox', 'archive', 'trash', 'in:Garden'])
  // And back again: the same message, not another.
  file(ydoc, [by(ydoc, 'Two')], 'inbox')
  await syncMailbox(ydoc, account, 'right', { acts: true })
  assert.equal(readMessages(ydoc).length, 4)
  assert.equal(placing(ydoc)(by(ydoc, 'Two')), 'inbox')
  assert.deepEqual((await see('INBOX')).map((m) => m.subject).sort(), ['One', 'Two'])
})

test('what’s read or put away on a phone shows here', async (t) => {
  const { account, phone } = await server(t, [eml('One'), eml('Two')])
  const ydoc = box(account)
  await syncMailbox(ydoc, account, 'right')
  await phone(async (c) => { await c.messageFlagsAdd(by(ydoc, 'One').uid, ['\\Seen'], { uid: true }); await c.messageMove(by(ydoc, 'Two').uid, 'Garden', { uid: true }) })
  await syncMailbox(ydoc, account, 'right')
  assert.equal(by(ydoc, 'One').seen, true)
  assert.equal(placing(ydoc)(by(ydoc, 'Two')), 'away')
  // Following that folder finds it there, once.
  setAccount(ydoc, { follow: ['Garden', 'No such folder'] })
  assert.equal((await syncMailbox(ydoc, account, 'right')).error, undefined)
  assert.equal(readMessages(ydoc).length, 2)
  assert.equal(placing(ydoc)(by(ydoc, 'Two')), 'in:Garden')
})

test('a message can’t take the place of another by using its name', async (t) => {
  const file = (words) => ['MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="b"', '', '--b', 'Content-Type: text/plain', '', words, '--b', 'Content-Type: text/plain; name="pay.txt"', 'Content-Disposition: attachment; filename="pay.txt"', '', words, '--b--', '']
  const { account, phone } = await server(t, [eml('Invoice', { more: file('to the bank') })])
  const ydoc = box(account)
  await syncMailbox(ydoc, account, 'right')
  const was = by(ydoc, 'Invoice')
  await phone((c) => c.append('INBOX', eml('Invoice', { from: 'Eve <eve@example.net>', more: file('to me, Eve!') })))
  await syncMailbox(ydoc, account, 'right')
  assert.equal(messagesMap(ydoc).get(was.id).uid, was.uid)
  assert.equal(readMessages(ydoc).length, 2)
})

test('signing in with a token, not a password', async (t) => {
  const { account } = await server(t, [eml('One')])
  assert.equal((await syncMailbox(box(account), account, { token: 'a-token' })).added, 1)
  assert.match((await syncMailbox(box(account), account, { token: 'wrong' })).error, /rejected/)
})

test('new mail is heard as it arrives', async (t) => {
  const { account, phone } = await server(t, [eml('One')])
  let heard = 0
  const stop = listen(account, async () => 'right', () => heard++)
  t.after(stop)
  await new Promise((resolve) => setTimeout(resolve, 600))
  await phone((c) => c.append('INBOX', eml('Two')))
  for (let i = 0; i < 100 && !heard; i++) await new Promise((resolve) => setTimeout(resolve, 50))
  assert.ok(heard)
})

test('rules: assigned, put in a folder, read and done', () => {
  const ydoc = box({ host: 'x', user: me })
  addMessages(ydoc, [{ id: 'a', subject: 'Invoice 12', from: [{ name: '', address: 'bills@shop.org' }], to: [], cc: [], text: '', date: 5, seen: false, folder: 'INBOX' }, { id: 'b', subject: 'Hello', from: [{ name: '', address: 'maya@example.org' }], to: [], cc: [], text: 'invoice', date: 5, seen: false, folder: 'INBOX' }])
  setRule(ydoc, { name: 'Bills', ifs: [{ field: 'subject', has: 'invoice' }, { field: 'from', has: '@shop.org' }], who: 'tom', whoName: 'Tom', to: inFolder('Garden'), seen: true })
  // (Nonsense from somebody else's copy is left out.)
  ydoc.getMap('mail.rules').set('x', { ifs: 'all of it' }); ydoc.getMap('mail.rules').set('y', { ifs: [{ field: 'constructor', has: 'a' }], to: 'trash' }); ydoc.getMap('mail.rules').set('z', { ifs: [], to: 'trash' })
  assert.equal(applyRules(ydoc, ['a', 'b', 'gone']), 1)
  assert.equal(workOn(readWork(ydoc), [{ ...by(ydoc, 'Invoice 12') }]).who, 'tom')
  assert.equal(placing(ydoc)(by(ydoc, 'Invoice 12')), 'in:Garden')
  assert.equal(by(ydoc, 'Invoice 12').seen, true)
  assert.equal(placing(ydoc)(by(ydoc, 'Hello')), 'inbox')
})

test('put off until later, a conversation is back then, or when somebody answers', () => {
  const ydoc = box({ host: 'x', user: me })
  const m = { id: 'a', date: 1000, from: [], to: [], cc: [] }
  addMessages(ydoc, [m])
  setWork(ydoc, [m], { later: Date.now() + 5000 })
  assert.ok(workOn(readWork(ydoc), [m]).later)
  assert.equal(workOn(readWork(ydoc), [m], Date.now() + 6000).later, null)
  assert.equal(workOn(readWork(ydoc), [m, { id: 'b', date: Date.now() + 10 }]).later, null)
})

test('an automatic reply goes to people, once in a while, and never to a robot', async () => {
  const away = { on: true }
  const now = Date.now()
  const from = async (o) => parseMessage(Buffer.from(eml('x', o)))
  const maya = await from({})
  assert.equal(whoToTell(maya, { mine: me, away }), 'maya@example.org')
  assert.equal(whoToTell(maya, { mine: me, away: { on: false } }), null)
  assert.equal(whoToTell(maya, { mine: me, away, told: { 'maya@example.org': now - 5 } }), null)
  assert.equal(whoToTell(maya, { mine: me, away, told: { 'maya@example.org': now - AGAIN_AFTER - 5 } }), 'maya@example.org')
  assert.equal(whoToTell(maya, { mine: me, away: { on: true, from: '2999-01-01' } }), null)
  assert.equal(whoToTell(maya, { mine: me, away: { on: true, to: '2020-01-01' } }), null)
  assert.equal(whoToTell(maya, { mine: 'else@example.org', away }), null) // (it was to a list we're on)
  for (const more of [['Auto-Submitted: auto-replied'], ['Precedence: bulk'], ['List-Id: <garden.example.org>'], ['List-Unsubscribe: <mailto:x@example.org>']]) assert.equal(whoToTell(await from({ more }), { mine: me, away }), null, more[0])
  assert.equal(whoToTell(await from({ from: 'no-reply@example.org' }), { mine: me, away }), null)
  assert.equal(whoToTell(await from({ from: me }), { mine: me, away }), null)
  assert.equal(readAccount(box({ host: 'x', user: me })).user, me)
})
