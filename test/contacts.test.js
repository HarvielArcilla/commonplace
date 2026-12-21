import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { addContact, updateContact, allContacts, findByEmail, mergeContacts, displayName, deleteContacts } from '@commonplace/contacts/model'
import { parseVcf, toVcf } from '@commonplace/contacts/vcard'

const APPLE = [
  'BEGIN:VCARD', 'VERSION:3.0', 'N:Ruiz;Ana;;;', 'FN:Ana Ruiz', 'ORG:Garden Club;Plots;',
  'item1.EMAIL;type=INTERNET;type=pref:ana@garden.club', 'EMAIL;TYPE=WORK:ana@work.example',
  'TEL;TYPE=CELL,VOICE:+1 555 0100', 'BDAY:1990-04-12', 'NOTE:Likes beans\\, and peas.\\nWaters on Saturdays.',
  'ADR;TYPE=HOME:;;12 Elm St;Seattle;WA;98101;USA', 'PHOTO;ENCODING=b;TYPE=JPEG:AAAA', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=C3=96de;Ben;;;', 'TEL;HOME:555 0101', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:4.0', 'FN:Chidi Okafor With A Long Name That Goes On', 'EMAIL:chidi@example.org', 'BDAY:--0704', 'END:VCARD',
  'BEGIN:VCARD', 'VERSION:3.0', 'END:VCARD'
].join('\r\n')

test('vCard in: 2.1, 3.0 and 4.0', () => {
  const cards = parseVcf(APPLE)
  assert.equal(cards.length, 3)
  const [ana, ben, chidi] = cards
  assert.equal(ana.name, 'Ana Ruiz')
  assert.deepEqual(ana.emails, [{ label: '', value: 'ana@garden.club' }, { label: 'work', value: 'ana@work.example' }])
  assert.deepEqual(ana.phones, [{ label: 'mobile', value: '+1 555 0100' }])
  assert.equal(ana.org, 'Garden Club, Plots')
  assert.equal(ana.birthday, '1990-04-12')
  assert.equal(ana.notes, 'Likes beans, and peas.\nWaters on Saturdays.')
  assert.equal(ana.address, '12 Elm St\nSeattle WA 98101\nUSA')
  assert.equal(ben.name, 'Ben Öde')
  assert.deepEqual(ben.phones, [{ label: 'home', value: '555 0101' }])
  assert.equal(chidi.birthday, '--07-04')
})

test('vCard out, and back in', () => {
  const cards = parseVcf(APPLE)
  const out = toVcf(cards)
  assert.match(out, /^BEGIN:VCARD\r\nVERSION:3\.0\r\nFN:Ana Ruiz\r\nN:Ruiz;Ana;;;\r\n/)
  assert.match(out, /NOTE:Likes beans\\, and peas\.\\nWaters on Saturdays\./)
  assert.ok(out.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75))
  const again = parseVcf(out)
  assert.deepEqual(again.map((c) => [c.name, c.emails, c.phones, c.birthday || '']), cards.map((c) => [c.name, c.emails, c.phones, c.birthday || '']))
})

test('Address book: add, find by email, merge without doubles', () => {
  const ydoc = new Y.Doc()
  const id = addContact(ydoc, { name: 'Ana', emails: ['Ana@Garden.club'], bogus: 'x' })
  updateContact(ydoc, id, { org: 'Garden Club', person: { userId: 'u1', name: 'Ana R' } })
  assert.equal(findByEmail(ydoc, 'ana@garden.CLUB').id, id)
  const [added, updated] = mergeContacts(ydoc, parseVcf(APPLE))
  assert.equal(added, 2)
  assert.equal(updated, 1)
  const all = allContacts(ydoc)
  assert.deepEqual(all.map(displayName), ['Ana', 'Ben Öde', 'Chidi Okafor With A Long Name That Goes On'])
  const ana = all[0]
  assert.equal(ana.org, 'Garden Club') // (kept)
  assert.equal(ana.emails.length, 2) // (the work address added)
  assert.equal(ana.person.userId, 'u1')
  assert.equal(ana.bogus, undefined)
  deleteContacts(ydoc, [ana.id])
  assert.equal(allContacts(ydoc).length, 2)
})
