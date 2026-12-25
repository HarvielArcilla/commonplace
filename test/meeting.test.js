// Two computers meeting by a code (core/meeting.js): what it lets through,
// and what someone who has the code but isn't meant to can't do.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { newMeetingCode, readMeetingCode, offerMeeting, joinMeeting } from '@commonplace/core'

const soon = (p, ms = 20000, what = 'it') => Promise.race([p, new Promise((resolve, reject) => setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), ms).unref())])
async function net (t) {
  const testnet = await createTestnet(3)
  t.after(() => testnet.destroy())
  return () => ({ swarm: () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) }), lan: false })
}

test('a code reads the same however it’s typed', () => {
  for (let i = 0; i < 200; i++) {
    const code = newMeetingCode()
    assert.match(code, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/)
    assert.equal(readMeetingCode(` ${code.toLowerCase().replace(/-/g, ' ')} `), code)
    assert.equal(readMeetingCode(code.replace(/0/g, 'o').replace(/1/g, 'l')), code)
  }
  for (const bad of ['', 'KX7M', 'KX7M-2QPD-9RTU', 'KX7M-2QPD-9RTNA', null]) assert.equal(readMeetingCode(bad), null)
})

test('both get the same words, what the other says of itself, and a line', async (t) => {
  const on = await net(t)
  const code = newMeetingCode()
  const shown = []
  const [a, b] = await soon(Promise.all([
    offerMeeting({ code, ...on(), mine: { name: 'office-pi' }, onMeet: async (them, words) => { shown.push(['pi', them.name, words.join(' ')]); return true } }),
    joinMeeting({ code, ...on(), mine: { name: 'Maya' }, onMeet: async (them, words) => { shown.push(['maya', them.name, words.join(' ')]); return true } })
  ]))
  assert.deepEqual(new Set(shown.map((s) => s[1])), new Set(['Maya', 'office-pi']))
  assert.equal(shown[0][2], shown[1][2], 'the same three words')
  const got = new Promise((resolve) => b.onMessage(resolve))
  a.send({ hello: 'x'.repeat(300000) })
  assert.equal((await soon(got)).hello.length, 300000)
  // The code is spent.
  await assert.rejects(soon(joinMeeting({ code, ...on(), onMeet: async () => true })), /already used/)
  await Promise.all([a.close(), b.close()])
})

test('nothing goes through when either person says no', async (t) => {
  const on = await net(t)
  const code = newMeetingCode()
  const sides = await soon(Promise.allSettled([
    offerMeeting({ code, ...on(), onMeet: async () => true }),
    joinMeeting({ code, ...on(), onMeet: async () => false })
  ]))
  assert.deepEqual(sides.map((s) => s.status), ['rejected', 'rejected'])
})

test('someone in the middle with the code gets different words on each side', async (t) => {
  const on = await net(t)
  const code = newMeetingCode()
  // Mallory has read the code. The real computer isn't where Maya looks
  // (Mallory answers first), and Mallory goes to the real one himself.
  const elsewhere = await net(t)
  const words = {}
  const real = offerMeeting({ code, ...elsewhere(), mine: { name: 'office-pi' }, onMeet: async (them, w) => { words.pi = w.join(' '); return false } })
  const maya = joinMeeting({ code, ...on(), mine: { name: 'Maya' }, onMeet: async (them, w) => { words.maya = w.join(' '); return false } })
  const toMaya = offerMeeting({ code, ...on(), mine: { name: 'office-pi' } })
  const toPi = joinMeeting({ code, ...elsewhere(), mine: { name: 'Maya' } })
  await soon(Promise.allSettled([real, maya, toMaya, toPi]))
  assert.ok(words.pi && words.maya)
  assert.notEqual(words.pi, words.maya)
})

test('a wrong code finds nobody, and an old one stops', async (t) => {
  const on = await net(t)
  const shown = offerMeeting({ code: newMeetingCode(), ...on(), expiresIn: 2500, onMeet: async () => true })
  await assert.rejects(joinMeeting({ code: newMeetingCode(), ...on(), expiresIn: 2000 }), /No computer showing this code was found\./)
  await assert.rejects(shown, /expired/)
  await assert.rejects(joinMeeting({ code: 'nope', ...on() }), /This isn’t a valid code\. A code/)
})
