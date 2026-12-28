// A link that opens a file in a browser, without commonplace. What's here
// runs on both sides: in the app that has the file, and in the page the link
// opens (page/open.js). It uses only what every browser has (WebCrypto).
//
// The link holds two things, after the # that browsers never send anywhere:
//
//   secret  16 random bytes. Everything that's sealed for this link is sealed
//           with keys from it. It has nothing to do with the file's own keys,
//           which are never sent.
//   print   the first 16 bytes of the SHA-256 of a public key made for this
//           link alone. Whoever answers signs with it, so nobody else with
//           the link can pose as the computer it leads to.
//
// The two find each other through introduction servers (introducer.js), which
// pass on two sealed notes and see neither the file, its name nor the link:
//
//   browser -> app   { t: 'hello', id, offer, turn }
//   app -> browser   { t: 'answer', id, answer, key, sign }
//
// offer and answer are WebRTC's. Each holds the fingerprint of the
// certificate its side will use, so once the browser has checked `sign`
// over both, the encrypted connection that follows goes to that computer
// and nobody between. Everything about the file goes through that (host.js).
//
// It's sealed once more in there, because the computer that answers can be an
// always-on one, which isn't to know what it passes on. What each has:
//
//                       notes   signing key   page (and password's part)
//   my computers          x          x            x
//   an always-on one      x          x
//   someone with the link x                       x (with the password)
//
// What comes back from a browser (answers to a form, comments) is sealed to
// one more key of the link's (`post`), that only my computers have the
// private half of. So neither an always-on computer nor somebody else with
// the link can read it, or both of them together.

const enc = new TextEncoder()
const dec = new TextDecoder()
const VERSION = 2
const { subtle } = globalThis.crypto
const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))
const EC = { name: 'ECDSA', namedCurve: 'P-256' }
const DH = { name: 'ECDH', namedCurve: 'P-256' }
const SIGN = { name: 'ECDSA', hash: 'SHA-256' }
const GCM = 'AES-GCM'
const ROUNDS = 600000 // of PBKDF2, for a password

export const LINK_PAGE = 'https://harvielarcilla.github.io/commonplace/open/'
export const INTRODUCERS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net']
// (These tell each side its public address, and learn nothing else.)
export const STUN = ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']
export const MOST_NOTE = 48 * 1024 // letters in one sealed note
export const MOST_BACK = 128 * 1024 // letters in one sealed thing from a browser
export const MOST_INTRODUCERS = 5
export const PIECE = 48 * 1024 // bytes of a page in one message

export function toText (bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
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

// A new one: { secret, key, post (both private, for my own computers), tail }.
// tail: what goes after the #. introducers: named in it only when they
// aren't the usual ones.
export async function newLink ({ introducers = INTRODUCERS } = {}) {
  const secret = toText(random(16))
  const pair = await subtle.generateKey(EC, true, ['sign', 'verify'])
  const post = await subtle.generateKey(DH, true, ['deriveBits'])
  const print = (await hash(new Uint8Array(await subtle.exportKey('raw', pair.publicKey)))).subarray(0, 16)
  return { secret, key: await subtle.exportKey('jwk', pair.privateKey), post: await subtle.exportKey('jwk', post.privateKey), tail: tailOf(secret, toText(print), introducers) }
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

// ---- keys ------------------------------------------------------------------------

async function derive (from, info, salt = '') {
  const base = await subtle.importKey('raw', from, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(`commonplace/weblink/${VERSION}/${salt}`), info: enc.encode(info) }, base, 256))
}
const aes = (raw) => subtle.importKey('raw', raw, GCM, false, ['encrypt', 'decrypt'])

// Where a link's notes go, and the keys they're sealed with, each way its
// own, so a note can't be sent back as an answer: { room, hello, answer }.
// All that whoever answers needs, with the signing key.
export async function noteKeys (secret) {
  const raw = fromText(secret)
  return { room: [...await derive(raw, 'room')].map((b) => b.toString(16).padStart(2, '0')).join(''), hello: toText(await derive(raw, 'hello')), answer: toText(await derive(raw, 'answer')) }
}

// What a password comes to: `proof`, to show that it's known, and `part`,
// without which the page can't be opened. Neither says what it is, even to
// someone who has the link, but by trying each password (slowly).
export async function fromPassword (secret, password) {
  const base = await subtle.importKey('raw', enc.encode(String(password).normalize('NFKC')), 'PBKDF2', false, ['deriveBits'])
  const slow = new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: await derive(fromText(secret), 'password'), iterations: ROUNDS }, base, 256))
  return { proof: toText(await derive(slow, 'proof')), part: toText(await derive(slow, 'part')) }
}
export const hashOf = async (proof) => toText(await hash(enc.encode(String(proof))))

// The key a page is sealed with.
export const pageKey = async (secret, part = '') => aes(await derive(joined([fromText(secret), fromText(part)]), 'page'))

// ---- notes -----------------------------------------------------------------------

async function sealJson (key, value) {
  const iv = random(12)
  return toText(joined([iv, new Uint8Array(await subtle.encrypt({ name: GCM, iv }, key, enc.encode(JSON.stringify(value))))]))
}
// (null when it isn't one, or was changed.)
async function openJson (key, text, most) {
  try {
    if (typeof text !== 'string' || text.length > most) return null
    const bytes = fromText(text)
    const value = JSON.parse(dec.decode(await subtle.decrypt({ name: GCM, iv: bytes.subarray(0, 12) }, key, bytes.subarray(12))))
    return value && typeof value === 'object' ? value : null
  } catch { return null }
}

// Seals and opens the notes of a room. (Anyone may put things in a room.)
export async function roomOf ({ room, hello, answer }) {
  const keys = { hello: await aes(fromText(hello)), answer: await aes(fromText(answer)) }
  return {
    room,
    seal: (way, note) => sealJson(keys[way], note),
    async open (way, text) {
      const note = await openJson(keys[way], text, MOST_NOTE)
      return note && note.t === way && typeof note.id === 'string' && note.id.length <= 64 ? note : null
    }
  }
}

export const newId = () => toText(random(16))

// ---- pages -----------------------------------------------------------------------

// A page goes as its head (sealed JSON: what it is, and `stream`, 8 random
// bytes) and then pieces, each sealed with the stream's name and its own
// number, and saying whether it's the last. So pieces can't be left out, put
// in another order, or taken from another page.
export const sealHead = sealJson
export const openHead = (key, text) => openJson(key, text, 2 * 1024 * 1024)
export const newStream = () => toText(random(8))

const nameOf = (stream, n) => { const iv = new Uint8Array(12); iv.set(fromText(stream)); new DataView(iv.buffer).setUint32(8, n); return iv }
export async function sealPiece (key, stream, n, bytes, last) {
  return new Uint8Array(await subtle.encrypt({ name: GCM, iv: nameOf(stream, n) }, key, joined([Uint8Array.of(last ? 1 : 0), bytes])))
}
// { bytes, last }; throws when it isn't that piece.
export async function openPiece (key, stream, n, sealed) {
  const all = new Uint8Array(await subtle.decrypt({ name: GCM, iv: nameOf(stream, n) }, key, sealed))
  return { bytes: all.subarray(1), last: all[0] === 1 }
}

// ---- what comes back ---------------------------------------------------------------

export async function postAddress (post) {
  const { d: _d, ...open } = post
  return toText(new Uint8Array(await subtle.exportKey('raw', await subtle.importKey('jwk', { ...open, key_ops: [], ext: true }, DH, true, []))))
}
async function backKey (secret, mine, theirs, one) {
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: theirs }, mine, 256))
  return aes(await derive(joined([shared, fromText(secret)]), `back/${one}`))
}
// Something for my computers alone. `to`: postAddress, which the page says.
export async function sealBack (secret, to, value) {
  const pair = await subtle.generateKey(DH, true, ['deriveBits'])
  const one = toText(new Uint8Array(await subtle.exportKey('raw', pair.publicKey)))
  const key = await backKey(secret, pair.privateKey, await subtle.importKey('raw', fromText(to), DH, false, []), one)
  return `${one}.${await sealJson(key, value)}`
}
export async function openBack (secret, post, text) {
  try {
    if (typeof text !== 'string' || text.length > MOST_BACK) return null
    const [one, sealed] = text.split('.')
    const mine = await subtle.importKey('jwk', { ...post, key_ops: ['deriveBits'], ext: true }, DH, false, ['deriveBits'])
    return await openJson(await backKey(secret, mine, await subtle.importKey('raw', fromText(one), DH, false, []), one), sealed, MOST_BACK)
  } catch { return null }
}

// ---- who answers -------------------------------------------------------------------

const said = async (room, id, offer, answer) => joined([enc.encode(`commonplace/weblink/${VERSION}/answer/${room}/${id}/`), await hash(enc.encode(offer)), await hash(enc.encode(answer))])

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
