// The page a browser link opens (site/build.mjs puts it at open/). It finds
// a computer that has the file, checks it's one the link is for, opens what
// it sends, and shows it. It keeps nothing, and tells nobody.
//
// A file's page is shown in a frame that can run no scripts, send no forms
// and reach nothing, under a bar the frame can't cover: whoever shared it
// chose what's in it, and it mustn't pass for this site. A form, a video and
// comments are drawn here, from their words alone.

import { checkAnswer, fromPassword, newId, noteKeys, openHead, openPiece, pageKey, readLink, roomOf, sealBack, STUN } from '../src/index.js'
import { Introducer } from '../src/introducer.js'
import { drawForm } from './form.js'
import { startMedia } from './media.js'
import { startTalk } from './talk.js'
import { $ } from './dom.js'
import { language, words } from './words.js'

const TRY_FOR = 15e3
const ADDRESSES_MS = 3000
const MOST_PAGE = 600 * 1024 * 1024

document.documentElement.lang = language

const reading = () => !$('file').hidden
function tell (title, more = '', { busy = false } = {}) {
  $('ask').hidden = true
  $('note').hidden = false
  $('note-title').textContent = title
  $('note-more').textContent = more
  $('note').classList.toggle('busy', busy)
}

// ---- finding the computer ----------------------------------------------------------

// One try: a connection to it with a channel open, or null.
async function connect (link, room, line, turn) {
  const pc = new RTCPeerConnection({ iceServers: STUN.map((urls) => ({ urls })) })
  const channel = pc.createDataChannel('page')
  channel.binaryType = 'arraybuffer'
  await pc.setLocalDescription()
  await new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve()
    setTimeout(resolve, ADDRESSES_MS)
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') resolve() })
  })
  const id = newId()
  const offer = pc.localDescription.sdp
  const done = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), TRY_FOR)
    const end = (ok) => { clearTimeout(timer); resolve(ok) }
    channel.onopen = () => end(true)
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') end(false) }
    line.onNote = async (_room, text) => {
      const note = await room.open('answer', text)
      if (note?.id !== id || pc.signalingState !== 'have-local-offer') return
      // (Anyone with the link can put an answer here. Only a computer it's
      // for can sign one.)
      if (!await checkAnswer(link.print, { ...note, room: room.room, offer }) || pc.signalingState !== 'have-local-offer') return
      pc.setRemoteDescription({ type: 'answer', sdp: note.answer }).catch(() => end(false))
    }
    room.seal('hello', { t: 'hello', id, offer, turn }).then((text) => line.send(room.room, text))
  })
  line.onNote = () => {}
  if (done) return { pc, channel }
  pc.close()
  return null
}

async function find (link) {
  const room = await roomOf(await noteKeys(link.secret))
  const line = new Introducer({ addresses: link.introducers })
  line.listen([room.room])
  // (After a lost connection, what's here stays while it looks.)
  if (!reading()) tell(words.finding, '', { busy: true })
  try {
    for (let turn = 0; ; turn++) {
      const got = await connect(link, room, line, turn)
      if (got) return got
      if (!reading()) tell(words.away, words.awayMore, { busy: true })
    }
  } finally { line.close() }
}

// ---- what it says ------------------------------------------------------------------

// What let me in, for when the connection is lost: { proof, part, pass, name }.
const given = { proof: '', part: '', pass: '', name: '' }
let shown = null // what's on the page: { stop() }
let talk = null // the comments (talk.js)

// Shows what comes, until it's over. Resolves to why it ended, or null when
// the connection was lost.
function show (link, { pc, channel }) {
  return new Promise((resolve) => {
    let coming = null // the page on its way: { head, key, n, done, take(bytes, last) }
    let turn = Promise.resolve() // (pieces are opened in the order they came)
    const waiting = new Map() // what's been sent back -> [resolve, reject]
    const say = (note) => { if (channel.readyState === 'open') channel.send(JSON.stringify(note)) }
    const end = (why) => { for (const [, no] of waiting.values()) no('lost'); waiting.clear(); pc.close(); resolve(why) }
    const ask = () => say({ t: 'in', proof: given.proof, name: given.name, pass: given.pass })
    const key = () => pageKey(link.secret, given.part)

    // Something for whoever shared this alone. Resolves to { held }, and
    // rejects with why not.
    const sendBack = async (value, id = newId()) => {
      const sealed = await sealBack(link.secret, shown.head.post, { ...value, id })
      return new Promise((resolve, reject) => {
        if (channel.readyState !== 'open') { reject('lost'); return }  
        waiting.set(id, [resolve, reject])
        say({ t: 'back', id, sealed })
      })
    }

    $('ask').onsubmit = async (e) => {
      e.preventDefault()
      $('wrong').textContent = ''
      $('go').disabled = true
      if (!$('name').hidden) { $('go').textContent = words.waiting; given.name = $('name').value }
      if (!$('password').hidden) Object.assign(given, await fromPassword(link.secret, $('password').value))
      ask()
    }
    const askFor = ({ locked, ask }) => {
      $('ask-title').textContent = locked ? words.locked : words.asks
      $('ask-more').textContent = [locked && words.lockedMore, ask && words.asksMore].filter(Boolean).join(' ')
      $('password').hidden = $('password').disabled = !locked
      $('name').hidden = $('name').disabled = !ask
      $('go').textContent = ask ? words.ask : words.open
      $('go').disabled = false
      $('note').hidden = true
      $('ask').hidden = false
      ;(locked ? $('password') : $('name')).focus()
    }

    async function hear (data) {
      if (typeof data !== 'string') {
        if (!coming || coming.done) return
        const c = coming
        const { bytes, last } = await openPiece(c.key, c.head.stream, c.n++, data)
        c.got += bytes.length
        if (c.got > MOST_PAGE) throw new Error('too much')
        await c.take(bytes, last)
        c.done = last
        return
      }
      let note
      try { note = JSON.parse(data) } catch { return }
      if (note.t === 'need') {
        if (given.pass || (!note.ask && (!note.locked || given.proof))) {
          if (!reading()) tell(words.loading, '', { busy: true })
          ask()
        } else { clear(); askFor(note) }
      } else if (note.t === 'no') {
        if (note.why === 'declined') return end('declined')
        Object.assign(given, { proof: '', part: '' })
        if ($('ask').hidden) return askFor({ locked: true, ask: false })
        $('wrong').textContent = note.why === 'wait' ? words.slow : words.wrong
        $('go').textContent = $('name').hidden ? words.open : words.ask
        $('go').disabled = false
        $('password').select()
      } else if (note.t === 'ok') {
        if (typeof note.pass === 'string') given.pass = note.pass
        if (!reading()) tell(words.loading, '', { busy: true })
      } else if (note.t === 'busy') {
        if (!reading()) tell(words.making, note.part > 0 ? `${Math.round(Math.min(1, note.part) * 100)}%` : '', { busy: true })
      } else if (note.t === 'page') {
        const k = await key()
        const head = await openHead(k, note.head)
        if (!head) throw new Error('not sealed for this link')
        // (An older version than the one here, from an always-on computer
        // that hasn't had the newer one yet: what's here stays.)
        coming = shown && head.at < shown.head.at ? null : begin(head, k, sendBack)
      } else if (note.t === 'talk') {
        const list = shown?.head.talk && await openHead(await key(), note.sealed)
        if (list) { talk ||= startTalk((value) => talk.send(value)); talk.send = sendBack; talk.draw(list.threads) }
      } else if (note.t === 'got') { waiting.get(note.id)?.[0]({ held: Boolean(note.held) }); waiting.delete(note.id) } else if (note.t === 'not') { waiting.get(note.id)?.[1](String(note.why)); waiting.delete(note.id) } else if (note.t === 'over') end(String(note.why || 'over'))
    }

    channel.onmessage = ({ data }) => { turn = turn.then(() => hear(data)).catch(() => end('trouble')) }
    channel.onclose = () => end(null)
    pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) setTimeout(() => { if (pc.connectionState !== 'connected') end(null) }, 8000) }
    window.addEventListener('pagehide', () => pc.close(), { once: true })
    if (shown?.back) shown.back(sendBack) // (a form begun before the connection was lost)
    say({ t: 'hi' })
  })
}

// ---- drawing it ----------------------------------------------------------------------

// What takes a page's pieces as they come. head: { kind: 'page', 'form' or
// 'media', stream, at, title, by, post, … }.
function begin (head, key, sendBack) {
  const c = { head, key, n: 0, got: 0, done: false }
  const place = (node, more = {}) => {
    shown?.stop?.()
    shown = { head, ...more }
    document.title = `${head.title || words.document} · commonplace`
    $('by').textContent = head.kind === 'form' ? words.byForm(head.by) : words.by(head.by)
    $('stale').textContent = ''
    $('frame').replaceChildren(node)
    $('frame').className = `shows-${head.kind}`
    $('talk-open').hidden = !head.talk
    if (!head.talk) $('talk').hidden = true
    $('note').hidden = $('ask').hidden = true
    $('file').hidden = false
  }
  if (head.kind === 'form') {
    c.take = async () => {
      const form = drawForm(head, sendBack, shown?.head.kind === 'form' ? shown.answers : null)
      place(form.node, { answers: form.answers, back: form.back })
    }
  } else if (head.kind === 'media') {
    const media = startMedia(head)
    c.take = async (bytes, last) => { if (!c.placed) { c.placed = true; place(media.node, { stop: media.stop }) } await media.take(bytes, last) }
  } else {
    const pieces = []
    c.take = async (bytes, last) => {
      pieces.push(bytes)
      if (!last) return
      const frame = document.createElement('iframe')
      frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox')
      frame.referrerPolicy = 'no-referrer'
      frame.title = head.title || words.document
      frame.srcdoc = await new Blob(pieces).text()
      place(frame)
    }
  }
  return c
}

function clear () {
  shown?.stop?.()
  shown = null
  $('frame').replaceChildren()
  $('talk').hidden = true
  $('file').hidden = true
  document.title = 'commonplace'
}

// ---- start -------------------------------------------------------------------------

async function start () {
  $('about').textContent = words.about
  $('password').placeholder = words.password
  $('password').setAttribute('aria-label', words.password)
  $('name').placeholder = words.name
  $('name').setAttribute('aria-label', words.name)
  if (window.top !== window) return // (not inside another site)
  if (!window.RTCPeerConnection || !window.crypto?.subtle) { tell(words.old, words.oldMore); return }
  const link = readLink(window.location.hash)
  if (!link) { tell(words.broken, words.brokenMore); return }
  for (;;) {
    const why = await show(link, await find(link))
    if (why === null) { $('stale').textContent = shown?.head.kind === 'form' ? '' : words.stale; continue }
    clear()
    if (why === 'declined') tell(words.declined)
    else if (why === 'trouble') tell(words.trouble, words.troubleMore)
    else tell(words.off, words.offMore)
    return
  }
}
window.addEventListener('hashchange', () => window.location.reload())
start().catch(() => tell(words.trouble, words.troubleMore))
