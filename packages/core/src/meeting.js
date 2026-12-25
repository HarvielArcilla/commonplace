// Two computers meeting by a short code, to trust each other with something:
// setting up an always-on computer, or handing my Drive to another computer
// of mine. One shows a code (offerMeeting), it's typed on the other
// (joinMeeting), and both show the same three words.
//
// What the code is for, and what it isn't:
//
//   - It's how they find each other: 60 random bits, stretched (scrypt) into
//     the topic they look for each other under and the key their first
//     messages are sealed with. It works for one meeting, for an hour.
//   - It isn't enough to take anything. Someone who read the code on its way
//     could answer first, or sit in the middle; either way the three words
//     differ, or show up on a screen that isn't there. Nothing that matters
//     is sent until the people at both ends have said the words match
//     (onMeet), and then only under a key made in this meeting (X25519) that
//     someone in the middle doesn't have.
//   - The words can't be aimed at. Whoever joins commits to what they'll say
//     before seeing the other's part, so someone in the middle gets one
//     blind try in sixteen million, with a person looking.
//
//   joins                               offers
//   { t: 'hello', commit }         ->
//                                  <-   { t: 'meet', part }
//   { t: 'show', part }            ->
//        words = hash(commit, both parts); both people are asked
//   sealed { t: 'yes' }           <->   sealed { t: 'yes' }
//   sealed messages, either way, until one closes it
//
// part: JSON { eph, nonce, mine }, mine being what each says of itself.

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import Hyperswarm from 'hyperswarm'
import { seal, open } from './crypto.js'
import { newEncryptionKeyPair, x25519PrivateFromRaw, x25519PublicFromRaw } from './seal.js'
import { LanTransport } from './lan.js'
import { dropIfSilent } from './silent.js'

const HOUR = 3600e3
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // no I, L, O or U: they read as others
const LENGTH = 12
const MAX_FRAME = 256 * 1024 * 1024
const MAX_OPENING = 64 * 1024 // before the people have agreed
const LOOK_AGAIN_MS = 4000

const WORDS = `
  abacus acorn agate alder almond amber anchor anvil apple apron arbor arrow aspen atlas attic autumn badger
  bagel baker banjo barley barn basil basin basket beacon bean beaver bell berry birch bishop blanket blossom
  bobcat bonnet border bottle boulder bramble brass bread breeze brick bridge brook broom bucket buffalo bugle
  butter button cabin cactus camel candle canoe canvas canyon carbon cargo carpet carrot castle cedar cello
  cherry chess chimney cider cinder circus citrus clay cliff cloak clover cobalt cocoa comet compass copper
  coral cotton cradle crane cricket crystal cushion cymbal daisy dancer desert diamond dolphin domino donkey
  dragon drum eagle easel echo elbow elk ember engine falcon feather fern ferry fiddle fig finch fjord flannel
  flint flute forest fossil fountain fox galaxy garden garlic garnet gecko ginger glacier glove goat goose
  granite grape gravel guitar hammer harbor harvest hazel helmet heron hickory honey hopper hornet igloo indigo
  iris island ivory ivy jacket jasmine jigsaw jungle juniper kayak kettle kitten koala ladder lagoon lantern
  larch lark lemon lilac linen lizard lobster locket lotus magnet mango mantle maple marble meadow melon mitten
  moss mountain muffin mustard napkin nectar needle nickel nutmeg oak oasis ocean octopus olive onion opal
  orange orbit orchard otter oyster paddle palm panda paper parrot parsley peach pebble pelican pencil pepper
  piano pickle pigeon pillow pine planet plum pocket pollen pony poplar potato prairie puffin pumpkin puzzle
  quartz quilt rabbit radish raven ribbon river robin rocket rosemary saddle saffron salmon sandal satin sparrow
  spruce teapot thimble tulip turtle umbrella velvet violin walnut whistle willow zebra
`.trim().split(/\s+/)

export function newMeetingCode () {
  return pretty([...crypto.randomBytes(LENGTH)].map((b) => LETTERS[b & 31]).join(''))
}

const pretty = (s) => s.match(/.{4}/g).join('-')

// What someone typed, as the code it is, or null. Letters read as digits
// are taken as those.
export function readMeetingCode (text) {
  const s = String(text || '').toUpperCase().replace(/[\s\-–—_.]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0')
  return s.length === LENGTH && [...s].every((c) => LETTERS.includes(c)) ? pretty(s) : null
}

const sha = (...parts) => { const h = crypto.createHash('sha256'); for (const p of parts) h.update(crypto.createHash('sha256').update(p).digest()); return h.digest() }

async function keysFor (code) {
  const clean = readMeetingCode(code)
  if (!clean) throw new Error($t('This isn’t a valid code. A code has three groups of four letters and numbers.'))
  const long = await new Promise((resolve, reject) => crypto.scrypt(clean, 'commonplace/meet/v1', 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))))
  return { topic: long.subarray(0, 32), key: long.subarray(32) }
}

export const wordsFor = (transcript) => [0, 1, 2].map((i) => WORDS[transcript[i]])

// Whole messages over one connection: u32 length | sealed JSON. use(key)
// changes the key both ways, once both sides have the new one.
class Line {
  constructor (socket, key, onMessage) {
    this.socket = socket
    this.key = key
    this.max = MAX_OPENING
    let chunks = []
    let size = 0
    let need = null
    socket.on('data', (chunk) => {
      chunks.push(chunk)
      size += chunk.length
      for (;;) {
        if (need == null) {
          if (size < 4) return
          if (chunks[0].length < 4) chunks = [Buffer.concat(chunks)]
          need = 4 + chunks[0].readUInt32BE(0)
          if (need > this.max) { socket.destroy(); return }
        }
        if (size < need) return
        const buf = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks)
        const rest = buf.subarray(need)
        const plain = open(this.key, buf.subarray(4, need))
        chunks = rest.length ? [rest] : []
        size = rest.length
        need = null
        let msg = null
        try { msg = plain && JSON.parse(plain.toString('utf8')) } catch {}
        if (!msg || typeof msg !== 'object') { socket.destroy(); return }
        onMessage(msg)
      }
    })
  }

  send (msg) {
    if (this.socket.destroyed) return
    const body = seal(this.key, Buffer.from(JSON.stringify(msg)))
    const head = Buffer.alloc(4)
    head.writeUInt32BE(body.length)
    this.socket.write(Buffer.concat([head, body]))
  }

  use (key) { this.key = key; this.max = MAX_FRAME }
}

// My part of a meeting, and what comes of both.
class Meeting {
  constructor (mine) {
    this.eph = newEncryptionKeyPair()
    this.part = JSON.stringify({ eph: this.eph.publicKey.toString('hex'), nonce: crypto.randomBytes(32).toString('hex'), mine })
  }

  get commit () { return sha('commit', this.part).toString('hex') }

  // first: the part of whoever joined, second: of whoever offered.
  meet (theirs, first, second) {
    const said = JSON.parse(String(theirs))
    if (!/^[0-9a-f]{64}$/.test(said.eph) || !/^[0-9a-f]{64}$/.test(said.nonce)) throw new Error('bad part')
    const all = sha('meeting', sha('commit', first), second)
    const shared = crypto.diffieHellman({ privateKey: x25519PrivateFromRaw(this.eph.privateKey), publicKey: x25519PublicFromRaw(Buffer.from(said.eph, 'hex')) })
    this.words = wordsFor(all)
    this.key = Buffer.from(crypto.hkdfSync('sha256', shared, all, 'commonplace/meet/v1/session', 32))
    this.them = said.mine && typeof said.mine === 'object' ? said.mine : {}
  }
}

// Where both look: the peer-to-peer network (swarm(): options for it), and
// the network they're on (so it works without internet).
async function gather ({ topic, server, swarm, lan }, onSocket) {
  const net = new Hyperswarm(swarm())
  const seen = new Set()
  const take = (socket) => { socket.on('error', () => {}); seen.add(socket); socket.on('close', () => seen.delete(socket)); onSocket(socket) }
  net.on('connection', (socket) => { dropIfSilent(socket); take(socket) })
  const look = net.join(topic, { server, client: !server })
  const near = lan === false ? null : new LanTransport({ connections: new Set(), addConnection: take }, { ...(lan && typeof lan === 'object' ? lan : {}), keyPair: net.keyPair, topics: () => [topic] })
  await near?.start().catch(() => {})
  // (Two that start looking at the same moment can miss each other.)
  const again = setInterval(() => look.refresh({ server, client: !server }).catch(() => {}), LOOK_AGAIN_MS)
  return async () => {
    clearInterval(again)
    for (const s of seen) s.destroy()
    await Promise.all([net.destroy().catch(() => {}), near?.destroy()])
  }
}

// Shows a code and waits for the other computer. onMeet(them, words) asks
// the person here whether the words match (true: go on). Resolves with
// { them, words, send, onMessage, close, closed }.
export function offerMeeting (opts) { return meetUp({ ...opts, offers: true }) }

// Goes to the computer showing the code.
export function joinMeeting (opts) { return meetUp({ ...opts, offers: false }) }

const WHY = {
  used: $t('Another computer has already used this code. If that wasn’t you, nothing was shared with it. Show a new code and try again.'),
  busy: $t('Another computer is using this code right now. If it isn’t yours, choose No on it and show a new code.'),
  no: $t('The other computer declined.')
}

function meetUp ({ code, offers, mine = {}, onMeet = async () => true, swarm = () => ({}), lan = true, signal = null, expiresIn = HOUR, onStatus = () => {} }) {
  return new Promise((resolve, reject) => {
    let stop = async () => {}
    let settled = false
    let chosen = null // the connection the people were asked about
    const fail = (message) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      setTimeout(() => stop(), 300).unref?.() // (what was said last can leave)
      reject(new Error(message))
    }
    const timer = setTimeout(() => fail(offers ? $t('The code expired. Show a new one.') : $t('No computer showing this code was found. Check that it’s on, online and still showing the code.')), expiresIn)
    signal?.addEventListener('abort', () => fail($t('Canceled.')))
    if (signal?.aborted) { fail($t('Canceled.')); return }

    const agreed = (line, meeting) => {
      settled = true
      clearTimeout(timer)
      const early = []
      let hear = null
      line.hear = (msg) => (hear ? hear(msg) : early.push(msg))
      resolve({
        them: meeting.them,
        words: meeting.words,
        send: (msg) => line.send(msg),
        onMessage (fn) { hear = fn; for (const m of early.splice(0)) fn(m) },
        closed: new Promise((done) => (line.socket.destroyed ? done() : line.socket.on('close', done))),
        // (after: long enough for what was sent last to leave.)
        close: (after = 500) => new Promise((done) => setTimeout(() => stop().then(done), after))
      })
    }

    // Both have what they need: ask here, tell the other.
    const ask = async (line, meeting) => {
      chosen = line
      line.use(meeting.key)
      let yes = false
      let theirs = false
      line.hear = (msg) => {
        if (msg.t === 'no') return fail(WHY.no)
        if (msg.t !== 'yes') return
        theirs = true
        if (yes) agreed(line, meeting)
      }
      line.socket.on('close', () => {
        if (settled) return
        // (Whoever offers goes on waiting: the other may have lost its line.)
        if (offers) { if (chosen === line) { chosen = null; onStatus({ phase: 'gone' }) } } else fail($t('The connection to the other computer was lost. Try again.'))
      })
      onStatus({ phase: 'met', them: meeting.them, words: meeting.words })
      const ok = await Promise.resolve(onMeet(meeting.them, meeting.words)).catch(() => false)
      if (settled || chosen !== line) return
      if (!ok) { line.send({ t: 'no' }); fail($t('Stopped, because the words didn’t match.')); return }
      yes = true
      line.send({ t: 'yes' })
      if (theirs) agreed(line, meeting)
    }

    const greet = (socket, key) => {
      const meeting = new Meeting(mine)
      let commit = null
      const line = new Line(socket, key, (msg) => {
        if (line.hear) return line.hear(msg)
        try {
          if (offers) {
            if (msg.t === 'hello' && !commit) {
              if (settled || chosen) { line.send({ t: settled ? 'used' : 'busy' }); return }
              commit = String(msg.commit)
              line.send({ t: 'meet', part: meeting.part })
            } else if (msg.t === 'show' && commit) {
              if (settled || chosen) { line.send({ t: settled ? 'used' : 'busy' }); return }
              if (sha('commit', String(msg.part)).toString('hex') !== commit) { socket.destroy(); return }
              meeting.meet(msg.part, String(msg.part), meeting.part)
              ask(line, meeting)
            }
          } else if (msg.t === 'meet' && !chosen && !settled) {
            meeting.meet(msg.part, meeting.part, String(msg.part))
            line.send({ t: 'show', part: meeting.part })
            ask(line, meeting)
          } else if (WHY[msg.t] && !chosen) fail(WHY[msg.t])
        } catch { socket.destroy() }
      })
      if (!offers && !chosen && !settled) line.send({ t: 'hello', commit: meeting.commit })
    }

    keysFor(code)
      .then(({ topic, key }) => gather({ topic, server: offers, swarm, lan }, (socket) => greet(socket, key)))
      .then((end) => { stop = once(end); if (settled && !chosen) stop() })
      .catch((err) => fail(err.message))
  })
}

const once = (fn) => { let ran = null; return () => (ran ||= fn()) }
