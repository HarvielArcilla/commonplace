// A link that opens a file in a browser, without commonplace. What's here
// runs on both sides: in the app that has the file, and in the page the link
// opens (page/open.js). It uses only what every browser has (WebCrypto).
//
// The link holds two things, after the # that browsers never send anywhere:
//
//   secret  16 random bytes. They let whoever has the link find the computer
//           that has the file, and say something only it can read. They have
//           nothing to do with the file's own keys, which are never sent.
//   print   the first 16 bytes of the SHA-256 of a public key made for this
//           link alone. The computer signs its answer with it, so nobody
//           else with the link can pose as that computer.
//
// The two find each other through introduction servers (introducer.js), which
// pass on two sealed notes and see neither the file, its name nor the link:
//
//   browser -> app   { t: 'hello', id, offer }
//   app -> browser   { t: 'answer', id, answer, key, sign }
//
// offer and answer are WebRTC's. Each holds the fingerprint of the
// certificate its side will use, so once the browser has checked `sign`
// over both, the encrypted connection that follows goes to that computer
// and nobody between. Everything about the file goes through that.

const enc = new TextEncoder()
const dec = new TextDecoder()
const VERSION = 1
const { subtle } = globalThis.crypto
const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))
const EC = { name: 'ECDSA', namedCurve: 'P-256' }
const SIGN = { name: 'ECDSA', hash: 'SHA-256' }

export const LINK_PAGE = 'https://harvielarcilla.github.io/commonplace/open/'
export const INTRODUCERS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net']
// (These tell each side its public address, and learn nothing else.)
export const STUN = ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']
export const MOST_NOTE = 48 * 1024 // letters in one sealed note
export const MOST_INTRODUCERS = 5

export const toText = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export function fromText (text) {
  if (typeof text !== 'string' || !/^[\w-]*$/.test(text)) throw new Error('not base64url')
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
}
const hash = async (...parts) => new Uint8Array(await subtle.digest('SHA-256', joined(parts)))
function joined (parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

// wss:// anywhere; ws:// only on this computer (for testing).
export function isIntroducer (address) {
  let url
  try { url = new URL(address) } catch { return false }
  if (url.username || url.password || url.hash) return false
  return url.protocol === 'wss:' || (url.protocol === 'ws:' && ['127.0.0.1', 'localhost'].includes(url.hostname))
}

// ---- links ---------------------------------------------------------------------

// A new one: { secret, key (private: only for my own computers), tail }.
// tail: what goes after the #. introducers: named in it only when they
// aren't the usual ones.
export async function newLink ({ introducers = INTRODUCERS } = {}) {
  const secret = random(16)
  const pair = await subtle.generateKey(EC, true, ['sign', 'verify'])
  const print = (await hash(new Uint8Array(await subtle.exportKey('raw', pair.publicKey)))).subarray(0, 16)
  return { secret: toText(secret), key: await subtle.exportKey('jwk', pair.privateKey), tail: tailOf(toText(secret), toText(print), introducers) }
}
const usual = (list) => list.length === INTRODUCERS.length && list.every((x, i) => x === INTRODUCERS[i])
function tailOf (secret, print, introducers) {
  const base = toText(joined([Uint8Array.of(VERSION), fromText(secret), fromText(print)]))
  return usual(introducers) ? base : `${base}.${toText(enc.encode(introducers.slice(0, MOST_INTRODUCERS).join(' ')))}`
}

// What a link's tail says, or null: { secret, print, introducers }.
export function readLink (tail) {
  try {
    const [base, list, ...more] = String(tail || '').replace(/^#/, '').split('.')
    const bytes = fromText(base)
    if (more.length || bytes.length !== 33 || bytes[0] !== VERSION) return null
    const introducers = list ? dec.decode(fromText(list)).split(' ').slice(0, MOST_INTRODUCERS) : [...INTRODUCERS]
    if (!introducers.length || !introducers.every(isIntroducer)) return null
    return { secret: toText(bytes.subarray(1, 17)), print: toText(bytes.subarray(17)), introducers }
  } catch { return null }
}

// ---- notes -----------------------------------------------------------------------

// What a link's secret gives: { room (where its notes go), seal, open }.
// Each way has a key of its own, so a note can't be sent back as an answer.
export async function roomOf (secret) {
  const base = await subtle.importKey('raw', fromText(secret), 'HKDF', false, ['deriveBits', 'deriveKey'])
  const from = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('commonplace/weblink/1'), info: enc.encode(info) })
  const keyFor = (way) => subtle.deriveKey(from(way), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const keys = { hello: await keyFor('hello'), answer: await keyFor('answer') }
  const room = [...new Uint8Array(await subtle.deriveBits(from('room'), base, 256))].map((b) => b.toString(16).padStart(2, '0')).join('')
  return {
    room,
    async seal (way, note) {
      const iv = random(12)
      return toText(joined([iv, new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, keys[way], enc.encode(JSON.stringify(note))))]))
    },
    // The note, or null when it isn't one (anyone may put things in a room).
    async open (way, text) {
      try {
        if (text.length > MOST_NOTE) return null
        const bytes = fromText(text)
        const note = JSON.parse(dec.decode(await subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, keys[way], bytes.subarray(12))))
        return note && typeof note === 'object' && note.t === way && typeof note.id === 'string' && note.id.length <= 64 ? note : null
      } catch { return null }
    }
  }
}

export const newId = () => toText(random(16))

// ---- who answers -------------------------------------------------------------------

const said = async (room, id, offer, answer) => joined([enc.encode(`commonplace/weblink/1/answer/${room}/${id}/`), await hash(enc.encode(offer)), await hash(enc.encode(answer))])

// The app's: signs that it answered this offer with this answer.
export async function signAnswer (jwk, { room, id, offer, answer }) {
  const key = await subtle.importKey('jwk', { ...jwk, key_ops: ['sign'], ext: true }, EC, false, ['sign'])
  const { d: _d, ...open } = jwk
  const pub = await subtle.importKey('jwk', { ...open, key_ops: ['verify'], ext: true }, EC, true, ['verify'])
  return { key: toText(new Uint8Array(await subtle.exportKey('raw', pub))), sign: toText(new Uint8Array(await subtle.sign(SIGN, key, await said(room, id, offer, answer)))) }
}

// The browser's: whether it's from the computer the link is for.
export async function checkAnswer (print, { room, id, offer, answer, key, sign }) {
  try {
    const raw = fromText(key)
    if (toText((await hash(raw)).subarray(0, 16)) !== print) return false
    return await subtle.verify(SIGN, await subtle.importKey('raw', raw, EC, false, ['verify']), fromText(sign), await said(room, id, offer, answer))
  } catch { return false }
}
