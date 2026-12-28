// The window's half of browser links: the connection to each browser, and
// drawing the file for it. The background process (src/web-links.js) decides
// who's let in and makes the page; nothing is sent here that it didn't give.
//
//   browser: { t: 'hi' }                 app: { t: 'need', locked, ask }
//   browser: { t: 'in', password, name } app: { t: 'no', why } or the page:
//   app: { t: 'page', size, title, by }, then its bytes, then { t: 'end' }
//   app: { t: 'over', why }              (turned off, or not let in)

import { $t } from '@commonplace/words'
import { confirmAction } from './ui.js'
import { state, cp } from './state.js'
import { drawn, readable } from './reading-view.js'

const PIECE = 64 * 1024 // bytes of a page at a time
const FULL = 4 * 1024 * 1024 // waiting to go out; then it waits
const MOST_SAID = 4096 // letters in what a browser says
const MOST_ADDRESSES_MS = 4000

const open = new Map() // session -> { pc, line, asked, sending, again }

export function initWebHost () {
  cp.onWebLinks('offer', (x) => meet(x).catch(() => drop(x.session)))
  cp.onWebLinks('over', (session, why) => { const s = open.get(session); if (!s) return; say(s, { t: 'over', why }); setTimeout(() => close(session), 300) })
  cp.onWebLinks('newer', (session) => { const s = open.get(session); if (s) show(session, s).catch(() => drop(session)) })
  cp.onWebLinks('asking', ask)
}

const say = (s, note) => { if (s.line?.readyState === 'open') s.line.send(JSON.stringify(note)) }
function close (session) { const s = open.get(session); open.delete(session); s?.pc.close() }
function drop (session) { close(session); cp.webLinks('end', session).catch(() => {}) }

async function meet ({ session, offer }) {
  const { iceServers } = await cp.callConfig()
  const pc = new RTCPeerConnection({ iceServers })
  const s = { pc, line: null, asked: false, sending: false, again: false }
  open.set(session, s)
  pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) drop(session) }
  pc.ondatachannel = ({ channel }) => {
    if (s.line || channel.label !== 'page') { channel.close(); return }
    s.line = channel
    channel.bufferedAmountLowThreshold = FULL / 2
    channel.onclose = () => drop(session)
    channel.onmessage = ({ data }) => hear(session, s, data).catch((err) => { console.warn('browser link:', err?.message || err); say(s, { t: 'over', why: 'trouble' }); setTimeout(() => drop(session), 300) })
  }
  await pc.setRemoteDescription({ type: 'offer', sdp: offer })
  await pc.setLocalDescription()
  await addressesOf(pc)
  await cp.webLinks('answered', session, pc.localDescription.sdp)
}

// (Sent whole, in one note, so it waits for this computer's addresses.)
const addressesOf = (pc) => new Promise((resolve) => {
  if (pc.iceGatheringState === 'complete') return resolve()
  const timer = setTimeout(resolve, MOST_ADDRESSES_MS)
  pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve() } }
})

async function hear (session, s, data) {
  if (typeof data !== 'string' || data.length > MOST_SAID) return
  let note
  try { note = JSON.parse(data) } catch { return }
  if (note?.t === 'hi') say(s, { t: 'need', ...await cp.webLinks('hello', session) })
  if (note?.t !== 'in') return
  if (s.asked) return // (one at a time)
  s.asked = true
  try {
    const res = await cp.webLinks('admit', session, { password: String(note.password || ''), name: String(note.name || '') })
    if (res.ok) await show(session, s)
    else say(s, { t: 'no', why: res.no })
  } finally { s.asked = false }
}

// Sends the page, or sends it again if the file changed meanwhile.
async function show (session, s) {
  if (s.sending) { s.again = true; return }
  s.sending = true
  try {
    do {
      s.again = false
      const docId = await cp.webLinks('file', session)
      const file = state.files.find((f) => f.docId === docId)
      if (!readable(file)) throw new Error('not one that can be shown')
      const { bytes, title, by } = await cp.webLinks('page', session, await drawn(file))
      say(s, { t: 'page', size: bytes.length, title, by })
      for (let at = 0; at < bytes.length; at += PIECE) {
        if (s.line.readyState !== 'open') return
        if (s.line.bufferedAmount > FULL) await new Promise((resolve) => { s.line.onbufferedamountlow = resolve; s.pc.addEventListener('connectionstatechange', resolve, { once: true }) })
        s.line.send(bytes.subarray(at, at + PIECE))
      }
      say(s, { t: 'end' })
    } while (s.again)
  } finally { s.sending = false }
}

// Someone's at the door: one question at a time.
let turn = Promise.resolve()
function ask ({ session, title, name }) {
  turn = turn.then(async () => {
    if (!open.has(session)) return
    const yes = await confirmAction({
      title: name ? $t('Let {name} view “{title}”?', { name, title: title || $t('Untitled') }) : $t('Let someone view “{title}”?', { title: title || $t('Untitled') }),
      body: $t('They opened your browser link. They typed this name themselves, so check with them if you’re not sure. They’ll only be able to view this file.'),
      confirm: $t('Allow'),
      danger: false
    })
    await cp.webLinks('decide', session, Boolean(yes))
  }).catch(() => {})
}
