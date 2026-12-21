import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { parseMessage, splitMbox, quietHtml, attachmentOf, fromEmlx } from '@commonplace/mail/parse'
import { addMessages, readMessages, threads, setAccount, readAccount } from '@commonplace/mail/model'

const eml = (id, subject, extra = '', body = 'Hello there.') => Buffer.from([
  'From: Maya Lin <Maya@example.org>',
  'To: team@example.org',
  `Subject: ${subject}`,
  `Message-ID: <${id}@example.org>`,
  'Date: Mon, 21 Dec 2026 09:00:00 +0000',
  extra,
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=utf-8',
  '',
  body,
  ''
].filter((l) => l !== null).join('\r\n'))

test('a message is read: who, what, when', async () => {
  const m = await parseMessage(eml('a1', 'Seed swap'))
  assert.equal(m.subject, 'Seed swap')
  assert.deepEqual(m.from, [{ name: 'Maya Lin', address: 'maya@example.org' }])
  assert.equal(m.messageId, '<a1@example.org>')
  assert.equal(m.date, Date.UTC(2026, 11, 21, 9))
  assert.match(m.snippet, /Hello there/)
})

test('an .mbox is split into its messages, escaped From lines given back', () => {
  const box = Buffer.concat([
    Buffer.from('From maya@example.org Mon Dec 21 09:00:00 2026\n'), eml('a1', 'One', '', 'Line\n>From the garden'),
    Buffer.from('\nFrom sam@example.org Mon Dec 21 10:00:00 2026\n'), eml('a2', 'Two')
  ])
  const parts = splitMbox(box)
  assert.equal(parts.length, 2)
  assert.match(parts[0].toString(), /\nFrom the garden/)
  assert.match(parts[1].toString(), /Subject: Two/)
  assert.equal(splitMbox(eml('a3', 'Just one')).length, 1)
})

test('Apple Mail’s .emlx gives back the message inside', async () => {
  const msg = eml('e1', 'From Apple Mail')
  const file = Buffer.concat([Buffer.from(`${msg.length}        \n`), msg, Buffer.from('<?xml version="1.0"?><plist></plist>')])
  assert.equal((await parseMessage(fromEmlx(file))).subject, 'From Apple Mail')
})

test('HTML in mail is quietened: no scripts, handlers or javascript links', () => {
  const h = quietHtml('<p onclick="x()">Hi<script>alert(1)</script><a href="javascript:evil()">go</a><iframe src="x"></iframe><img src="a.png" onerror="y()"></p>')
  assert.doesNotMatch(h, /script|onclick|onerror|javascript|iframe/i)
  assert.match(h, /<p>Hi/)
})

test('replies gather into one conversation; others stay apart', async () => {
  const doc = new Y.Doc()
  const a = { ...(await parseMessage(eml('a1', 'Seed swap'))), id: '1' }
  const b = { ...(await parseMessage(eml('a2', 'Re: Seed swap', 'In-Reply-To: <a1@example.org>\r\nReferences: <a1@example.org>'))), id: '2' }
  const c = { ...(await parseMessage(eml('a3', 'Hello'))), id: '3' }
  const d = { ...(await parseMessage(eml('a4', 'Hello'))), id: '4' }
  addMessages(doc, [a, b, c, d, a])
  assert.equal(readMessages(doc).length, 4)
  const t = threads(readMessages(doc))
  assert.equal(t.length, 3)
  assert.equal(t.find((x) => x.subject === 'Seed swap').messages.length, 2)
})

test('an attachment comes back by its place', async () => {
  const raw = Buffer.from([
    'From: a@example.org', 'Subject: Plan', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="b"', '',
    '--b', 'Content-Type: text/plain', '', 'See attached.', '--b',
    'Content-Type: text/plain; name="plan.txt"', 'Content-Disposition: attachment; filename="plan.txt"', 'Content-Transfer-Encoding: base64', '',
    Buffer.from('Beds and paths').toString('base64'), '--b--', ''
  ].join('\r\n'))
  const m = await parseMessage(raw)
  assert.deepEqual(m.attachments.map((x) => x.name), ['plan.txt'])
  const att = await attachmentOf(raw, 0)
  assert.equal(att.content.toString(), 'Beds and paths')
})

test('the account settings are shared, never a password', () => {
  const doc = new Y.Doc()
  assert.equal(readAccount(doc), null)
  setAccount(doc, { host: 'imap.example.org', port: 993, user: 'team@example.org' })
  assert.equal(readAccount(doc).host, 'imap.example.org')
  assert.equal(JSON.stringify(doc.getMap('account').toJSON()).includes('pass'), false)
})
