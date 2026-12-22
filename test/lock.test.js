// The passphrase (apps/desktop/src/lock.js), and pages to read anywhere
// (reading-page.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Lock } from '../apps/desktop/src/lock.js'
import { readingPage, sheetTables, picturePages, OPENER } from '../apps/desktop/src/reading-page.js'

test('a passphrase: only it opens the key, and changing it keeps the key', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-lock-'))
  const key = crypto.randomBytes(32)
  const lock = new Lock(dir)
  assert.equal(lock.on, false)
  await assert.rejects(lock.set('short', key), /at least 8/)
  assert.equal(lock.on, false)
  await lock.set('four quiet garden words', key)
  assert.ok(lock.on)
  const kept = fs.readFileSync(path.join(dir, 'lock.json'), 'utf8')
  assert.ok(!kept.includes(key.toString('base64')) && !kept.includes(key.toString('hex')))
  assert.equal(await lock.unlock('four quiet garden word'), null)
  assert.ok((await new Lock(dir).unlock('four quiet garden words')).equals(key))
  lock.setIdleMinutes(5)
  lock.setIdleMinutes(7) // (not one of the choices)
  assert.equal(lock.idleMinutes, 5)
  await lock.set('another set of words', key, { idleMinutes: 5 })
  assert.equal(await lock.unlock('four quiet garden words'), null)
  assert.ok((await lock.unlock('another set of words')).equals(key))
  assert.equal(lock.idleMinutes, 5)
  lock.remove()
  assert.equal(lock.on, false)
})

// Runs the page's own opener against its own payload, as a browser would.
async function openIt (page, password) {
  const payload = /<script type="application\/json" id="payload">(.*?)<\/script>/s.exec(page)[1]
  const read = new Function('document', 'crypto', `${OPENER.split('function show')[0]}; return read`)({ getElementById: () => ({ textContent: payload }) }, crypto.webcrypto)
  return read(password)
}

test('a page to read anywhere: opens with its password, and gives nothing away without', async () => {
  const content = { title: 'Lease <1>', by: 'Maya', html: '<p>The rent is 900.</p>' }
  const page = readingPage(content, { password: 'lavender fields' })
  for (const secret of ['Lease', 'Maya', 'rent']) assert.ok(!page.includes(secret) && !page.includes(Buffer.from(secret).toString('base64').slice(0, 5)), secret)
  assert.match(await openIt(page, 'lavender fields'), /<h1>Lease &lt;1&gt;<\/h1>.*The rent is 900/s)
  await assert.rejects(openIt(page, 'lavender'))
  assert.throws(() => readingPage(content, { password: 'short' }), /at least 8/)
  const open = readingPage(content)
  assert.match(await openIt(open, ''), /The rent is 900/)
  // The only script allowed is the opener, by its hash.
  const hash = /script-src 'sha256-([^']+)'/.exec(page)[1]
  const last = [...page.matchAll(/<script>(.*?)<\/script>/gs)].at(-1)[1]
  assert.equal(crypto.createHash('sha256').update(last).digest('base64'), hash)
  assert.ok(!/https?:/.test(page.replace(/<script type.*?<\/script>/s, '')), 'asks the network for nothing')
})

test('tables and pictures for a page: nothing in them is markup', () => {
  const html = sheetTables([{ name: 'A', rows: [['<img src=x onerror=1>', '1,200.50']] }, { name: 'B&C', rows: [['x']] }])
  assert.ok(!html.includes('<img'))
  assert.match(html, /<td class="n">1,200\.50<\/td>/)
  assert.match(html, /B&amp;C/)
  assert.equal(picturePages([{ src: 'https://example.com/a.png' }, { src: 'data:image/svg+xml;base64,AAAA' }, { src: 'data:image/png;base64,AA" onerror="x' }]), '')
})
