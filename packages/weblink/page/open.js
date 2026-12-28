// The page a browser link opens (site/build.mjs puts it at open/). It finds
// the computer that has the file, checks it's the one the link is for, and
// shows the page that computer sends. It keeps nothing, and tells nobody.
//
// What's sent is shown in a frame that can run no scripts, send no forms and
// reach nothing, under a bar the frame can't cover: whoever shared it chose
// what's in it, and it mustn't pass for this site.

import { checkAnswer, newId, readLink, roomOf, STUN } from '../src/index.js'
import { Introducer } from '../src/introducer.js'
import { language, words } from './words.js'

const TRY_FOR = 15e3
const ADDRESSES_MS = 3000
const MOST_PAGE = 80 * 1024 * 1024

const $ = (id) => document.getElementById(id)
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
async function connect (link, room, line) {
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
      // (Anyone with the link can put an answer here. Only that computer can
      // sign one.)
      if (!await checkAnswer(link.print, { ...note, room: room.room, offer }) || pc.signalingState !== 'have-local-offer') return
      pc.setRemoteDescription({ type: 'answer', sdp: note.answer }).catch(() => end(false))
    }
    room.seal('hello', { t: 'hello', id, offer }).then((text) => line.send(room.room, text))
  })
  line.onNote = () => {}
  if (done) return { pc, channel }
  pc.close()
  return null
}

async function find (link) {
  const room = await roomOf(link.secret)
  const line = new Introducer({ addresses: link.introducers })
  line.listen([room.room])
  // (After a lost connection, what's here stays while it looks.)
  if (!reading()) tell(words.finding, '', { busy: true })
  try {
    for (;;) {
      const got = await connect(link, room, line)
      if (got) return got
      if (!reading()) tell(words.away, words.awayMore, { busy: true })
    }
  } finally { line.close() }
}

// ---- what it says ------------------------------------------------------------------

// Shows what comes, until it's over. Resolves to why it ended, or null when
// the connection was lost.
let given = null // the password that let me in, for when the connection is lost
function show ({ pc, channel }) {
  return new Promise((resolve) => {
    let coming = null // the page on its way: { size, title, by, got, pieces }
    const say = (note) => { if (channel.readyState === 'open') channel.send(JSON.stringify(note)) }
    const end = (why) => { pc.close(); resolve(why) }

    $('ask').onsubmit = (e) => {
      e.preventDefault()
      $('wrong').textContent = ''
      $('go').disabled = true
      if (!$('name').hidden) $('go').textContent = words.waiting
      given = { password: $('password').value }
      say({ t: 'in', ...given, name: $('name').value })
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

    channel.onmessage = ({ data }) => {
      if (typeof data !== 'string') {
        if (!coming) return
        coming.got += data.byteLength
        if (coming.got > coming.size) { coming = null; return }
        coming.pieces.push(data)
        return
      }
      let note
      try { note = JSON.parse(data) } catch { return }
      if (note.t === 'need') {
        if (!note.ask && (!note.locked || (given && reading()))) {
          if (!reading()) tell(words.loading, '', { busy: true })
          say({ t: 'in', ...given })
        } else { clear(); askFor(note) }
      } else if (note.t === 'no') {
        if (note.why === 'declined') return end('declined')
        $('wrong').textContent = note.why === 'wait' ? words.slow : words.wrong
        $('go').textContent = $('name').hidden ? words.open : words.ask
        $('go').disabled = false
        $('password').select()
      } else if (note.t === 'page') {
        coming = note.size > 0 && note.size <= MOST_PAGE ? { size: note.size, title: String(note.title || '').slice(0, 300), by: String(note.by || '').slice(0, 80), got: 0, pieces: [] } : null
        if (!reading()) tell(words.loading, '', { busy: true })
      } else if (note.t === 'end' && coming?.got === coming?.size && coming) {
        draw(coming)
        coming = null
      } else if (note.t === 'over') end(String(note.why || 'over'))
    }
    channel.onclose = () => resolve(null)
    pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) setTimeout(() => { if (pc.connectionState !== 'connected') end(null) }, 8000) }
    window.addEventListener('pagehide', () => pc.close(), { once: true })
    say({ t: 'hi' })
  })
}

async function draw ({ pieces, title, by }) {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox')
  frame.referrerPolicy = 'no-referrer'
  frame.title = title || words.document
  frame.srcdoc = await new Blob(pieces).text()
  document.title = `${title || words.document} · commonplace`
  $('by').textContent = words.by(by)
  $('stale').textContent = ''
  $('frame').replaceChildren(frame)
  $('note').hidden = $('ask').hidden = true
  $('file').hidden = false
}

function clear () {
  $('frame').replaceChildren()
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
    const why = await show(await find(link))
    if (why === null) { $('stale').textContent = words.stale; continue }
    clear()
    if (why === 'declined') tell(words.declined)
    else if (why === 'trouble') tell(words.trouble, words.troubleMore)
    else tell(words.off, words.offMore)
    return
  }
}
window.addEventListener('hashchange', () => window.location.reload())
start().catch(() => tell(words.trouble, words.troubleMore))
