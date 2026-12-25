// Calls and screen sharing, from any file or shared folder.
//
// Media goes straight between computers (WebRTC, encrypted end to end).
// Setting a call up takes a few small messages, which go through the
// file's own sealed connections (engine.signal), so only people with
// access to the file can join, and each side knows who the other is.
// Everyone in a call connects to everyone else: right for a handful of
// people. (Larger calls, through a Server computer, come later.)
//
// Messages (data of a signal):
//   { t: 'join', title }   I'm in this call (to everyone; again every 10 s)
//   { t: 'here', title }   so am I (to someone who just joined)
//   { t: 'leave' }
//   { t: 'desc', desc }    an offer or answer      (to one computer)
//   { t: 'ice', cand }     a network address       (to one computer)
//   { t: 'screen', id }    the stream with this id is my screen (or null)
//   { t: 'lead', on, doc }  follow me: I'm in this file (follow.js); again
//                          when that changes, and with every 'join'
//   { t: 'notes', on, doc }  my computer is writing down what's said, on
//                          this page (null: only I have it; call-notes.js);
//                          again with 'join'

import { cleanError, el, toast, confirmAction } from './ui.js'
import { cp, openFile, state } from './state.js'
import { takeNotes } from './call-notes.js'
import { followed, follow, followTo, onFollowChanged, setPen, drawing } from './tabs.js'

const BEAT_MS = 10e3
const GONE_MS = 30e3

let config = null
let invitedTo = null // the call the last "started a call" note was about
let call = null // the call I'm in: { docId, title, local, screen, peers, beat, dock, ... }
const rooms = new Map() // docId -> Map(key -> { from, title, at }): calls going on that I'm not in
const listeners = new Set()

const keyOf = (from) => `${from.userId}:${from.deviceId || ''}`

// Whether a call is going on in this file or folder: { people, title } or null.
export function callIn (docId) {
  if (call?.docId === docId) return { people: call.peers.size + 1, title: call.title, mine: true }
  const room = rooms.get(docId)
  if (!room?.size) return null
  const [first] = room.values()
  return { people: room.size, title: first.title, mine: false, names: [...room.values()].map((r) => r.from.name) }
}

// What a Call button says for this file or folder.
export function callLabel (docId) {
  const c = callIn(docId)
  return !c ? 'Call' : c.mine ? 'In call' : `Join call (${c.people})`
}

// A Call button for a shared folder's bar, kept up to date.
export function callButton (docId, title) {
  const b = el('button', { type: 'button', class: 'btn btn-quiet crumb-chat crumb-call', onclick: () => (callIn(docId)?.mine ? call.dock?.querySelector('button')?.focus() : joinCall(docId, title)) }, callLabel(docId))
  const off = onCallsChanged(() => { if (!b.isConnected) return off(); b.textContent = callLabel(docId); b.setAttribute('aria-pressed', String(Boolean(callIn(docId)?.mine))) })
  return b
}

export const onCallsChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const changed = () => { for (const fn of listeners) { try { fn() } catch {} } }

// ---- joining and leaving ------------------------------------------------------------

export async function joinCall (docId, title) {
  if (call?.docId === docId) return
  config = await cp.callConfig()
  if (config.relaysOnly && !(await confirmAction({ danger: false, title: 'Show your address to this call?', body: 'Calls go straight between computers, so the people in it can see this computer’s network address. Everything else still goes through always-on computers only.', confirm: 'Join the call' }))) return
  if (call) await leaveCall()
  let local
  try {
    local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false })
  } catch {
    local = new MediaStream()
    toast('No microphone: you can listen and watch, and share your screen.')
  }
  call = { docId, title, local, camera: null, screen: null, peers: new Map(), muted: false }
  call.beat = setInterval(() => { send({ t: 'join', title }); if (call.leading) lead(); if (call.notes?.on) tellNotes() }, BEAT_MS)
  send({ t: 'join', title })
  rooms.delete(docId)
  if (invitedTo === docId) { try { document.querySelector('#toast')?.hidePopover() } catch {} invitedTo = null }
  showDock()
  changed()
}

export async function leaveCall () {
  if (!call) return
  const c = call
  if (c.leading) send({ t: 'lead', on: false })
  if (c.notes?.on) { tellNotes(false); toast('What was said is written down.', { label: 'Open', run: () => openFile(c.notes.docId) }) }
  const written = c.notes?.stop()
  if (followed()?.lead) follow(null)
  if (drawing()) setPen(false)
  call = null
  clearInterval(c.beat)
  cp.callSignal(c.docId, { t: 'leave' }).catch(() => {})
  // (The last words are still being listened to; the sound itself ends now.)
  written?.catch(() => {})
  for (const p of c.peers.values()) p.pc.close()
  for (const s of [c.local, c.camera, c.screen]) for (const t of s?.getTracks() || []) t.stop()
  c.dock?.remove()
  c.voicesBox?.remove()
  changed()
}

// (Plain JSON only: browser objects can't cross to the app.)
function send (data, to = null) {
  if (!call) return
  cp.callSignal(call.docId, data, to).catch((err) => console.warn('call:', err?.message || err))
}

// ---- signals ------------------------------------------------------------------------

cp.onCallSignal?.((docId, from, data) => {
  if (!data || typeof data !== 'object') return
  const key = keyOf(from)
  const to = { userId: from.userId, deviceId: from.deviceId }
  if (!call || call.docId !== docId) {
    // Someone else's call: remember it, and say so when it starts.
    if (data.t === 'join' || data.t === 'here') {
      let room = rooms.get(docId)
      const fresh = !room?.size
      if (!room) rooms.set(docId, (room = new Map()))
      const known = room.has(key)
      room.set(key, { from, title: String(data.title || '').slice(0, 120), at: Date.now() })
      if (fresh && !known && data.t === 'join') invite(docId, from, data.title)
      changed()
    } else if (data.t === 'leave') { rooms.get(docId)?.delete(key); changed() }
    return
  }
  if (data.t === 'join' || data.t === 'here') {
    const isNew = !call.peers.has(key)
    const p = peer(from)
    p.seen = Date.now()
    if (data.t === 'join' && isNew) send({ t: 'here', title: call.title }, to)
    if (isNew) { if (call.leading) lead(); if (call.notes?.on) tellNotes(); renderDock() }
    return
  }
  if (data.t === 'leave') return dropPeer(key)
  const p = call.peers.get(key) || peer(from)
  if (data.t === 'desc') onDescription(p, data.desc)
  else if (data.t === 'ice') onCandidate(p, data.cand)
  else if (data.t === 'lead') onLead(p, data)
  else if (data.t === 'notes') onNotes(p, data)
  else if (data.t === 'screen') { p.screenId = typeof data.id === 'string' ? data.id : null; renderDock() }
})

function invite (docId, from, title) {
  invitedTo = docId
  toast(`${from.name} started a call${title ? ` in ${title}` : ''}`, { label: 'Join', run: () => joinCall(docId, title) }, { timeout: 20000 })
}

// Forget calls nobody has said anything about for a while.
setInterval(() => {
  const now = Date.now()
  let any = false
  for (const room of rooms.values()) for (const [k, r] of room) if (now - r.at > GONE_MS) { room.delete(k); any = true }
  if (call) for (const [k, p] of call.peers) if (now - p.seen > GONE_MS) { dropPeer(k); any = true }
  if (any) changed()
}, BEAT_MS)

// ---- follow me ------------------------------------------------------------------------

function lead () { send({ t: 'lead', on: true, doc: state.open && !state.open.local ? state.open.docId : null }) }

function toggleLead () {
  call.leading = !call.leading
  if (call.leading) { if (followed()) follow(null); lead() } else send({ t: 'lead', on: false })
  renderDock()
}

const personOf = (p) => ({ userId: p.from.userId, name: p.from.name || 'Someone', color: p.from.color || '#2f6b55' })

function onLead (p, { on, doc }) {
  const was = p.leading
  p.leading = on ? { doc: typeof doc === 'string' ? doc : null } : null
  const who = personOf(p)
  // Already with them: on to the next file, or on my own again.
  if (followed()?.lead && followed().userId === who.userId) {
    if (!p.leading) follow(null)
    else if (p.leading.doc !== was?.doc && p.leading.doc) followTo(who, p.leading.doc)
  }
  if (Boolean(was) !== Boolean(on)) renderDock()
}

// Called when I open another file, or go back to the Drive.
export function movedTo () { if (call?.leading) lead(); if (call?.dock) renderDock() }
onFollowChanged(() => { if (call?.dock) renderDock() })

// ---- writing down what's said ---------------------------------------------------------

function tellNotes (on = true) { send({ t: 'notes', on, doc: (call.notes?.shared && call.notes.docId) || null }) }

async function toggleNotes () {
  const c = call
  if (c.notes?.on) { tellNotes(false); toast('What was said is written down.', { label: 'Open', run: () => openFile(c.notes.docId) }); await c.notes.stop(); return }
  c.notesWait = true
  renderDock()
  try {
    const notes = await takeNotes({
      title: c.title,
      beside: c.docId,
      people: [state.me.name, ...[...c.peers.values()].map((p) => p.from.name || 'Someone')].filter(Boolean),
      voices: () => {
        const all = new Map(c.muted && !c.local.getAudioTracks().length ? [] : [['me', { who: state.me.name || 'Me', stream: c.local }]])
        for (const p of c.peers.values()) for (const s of p.streams.values()) if (s.id !== p.screenId) all.set(`${p.key} ${s.id}`, { who: p.from.name || 'Someone', stream: s })
        return all
      },
      onChange: () => { if (call === c) renderDock() }
    })
    if (!notes) return
    if (call !== c) { notes.stop(); return }
    c.notes = notes
    tellNotes()
  } catch (err) { toast(cleanError(err)) } finally { c.notesWait = false; if (call === c) renderDock() }
}

function onNotes (p, { on, doc }) {
  const was = p.notes
  p.notes = on ? { doc: typeof doc === 'string' ? doc : null } : null
  if (on && !was) toast(`${p.from.name || 'Someone'}’s computer is writing down what’s said.`, null, { timeout: 8000 })
  if (Boolean(was) !== Boolean(on)) renderDock()
}

// ---- one connection per person in the call -----------------------------------------

function peer (from) {
  const key = keyOf(from)
  let p = call.peers.get(key)
  if (p) return p
  const me = keyOf(config.me)
  const to = { userId: from.userId, deviceId: from.deviceId }
  const pc = new RTCPeerConnection({ iceServers: config.iceServers })
  // "Perfect negotiation": either side may offer; when both do at once,
  // the polite one gives way. The first offer is always the impolite
  // one's: two first offers crossing leave the connection without the
  // addresses it needs.
  p = { key, from, pc, polite: me < key, makingOffer: false, ignoreOffer: false, streams: new Map(), screenId: null, seen: Date.now(), senders: new Map(), early: [] }
  call.peers.set(key, p)
  for (const s of [call.local, call.camera, call.screen]) if (s) addStream(p, s)
  pc.onnegotiationneeded = async () => {
    if (p.polite && !pc.remoteDescription) return
    try {
      p.makingOffer = true
      await pc.setLocalDescription()
      send({ t: 'desc', desc: pc.localDescription.toJSON() }, to)
    } catch {} finally { p.makingOffer = false }
  }
  pc.onicecandidate = ({ candidate }) => { if (candidate) send({ t: 'ice', cand: candidate.toJSON() }, to) }
  pc.ontrack = ({ track, streams }) => {
    const stream = streams[0] || new MediaStream([track])
    p.streams.set(stream.id, stream)
    track.onended = () => renderDock()
    stream.onremovetrack = () => { if (!stream.getTracks().length) p.streams.delete(stream.id); renderDock() }
    renderDock()
  }
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') pc.restartIce()
    renderDock()
  }
  if (call.screen) send({ t: 'screen', id: call.screen.id }, to)
  changed()
  return p
}

async function onDescription (p, desc) {
  const { pc } = p
  const to = { userId: p.from.userId, deviceId: p.from.deviceId }
  try {
    const collision = desc.type === 'offer' && (p.makingOffer || pc.signalingState !== 'stable')
    p.ignoreOffer = !p.polite && collision
    if (p.ignoreOffer) return
    await pc.setRemoteDescription(desc)
    // (Addresses that came before the description they belong to.)
    for (const cand of p.early.splice(0)) await pc.addIceCandidate(cand).catch(() => {})
    if (desc.type === 'offer') {
      await pc.setLocalDescription()
      send({ t: 'desc', desc: pc.localDescription.toJSON() }, to)
    }
  } catch (err) { console.warn('call:', err?.message || err) }
}

async function onCandidate (p, cand) {
  if (!cand) return
  if (!p.pc.remoteDescription) { p.early.push(cand); return }
  try { await p.pc.addIceCandidate(cand) } catch (err) { if (!p.ignoreOffer) console.warn('call:', err?.message || err) }
}

function dropPeer (key) {
  const p = call?.peers.get(key)
  if (!p) return
  p.pc.close()
  call.peers.delete(key)
  renderDock()
  changed()
}

function addStream (p, stream) {
  for (const track of stream.getTracks()) {
    if (p.senders.has(track.id)) continue
    p.senders.set(track.id, p.pc.addTrack(track, stream))
  }
}

function removeStream (stream) {
  for (const p of call.peers.values()) {
    for (const track of stream.getTracks()) {
      const sender = p.senders.get(track.id)
      if (sender) { try { p.pc.removeTrack(sender) } catch {} p.senders.delete(track.id) }
    }
  }
}

// ---- microphone, camera, screen -----------------------------------------------------

function toggleMute () {
  call.muted = !call.muted
  for (const t of call.local.getAudioTracks()) t.enabled = !call.muted
  renderDock()
}

async function toggleCamera () {
  if (call.camera) {
    removeStream(call.camera)
    for (const t of call.camera.getTracks()) t.stop()
    call.camera = null
  } else {
    try { call.camera = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 } }) } catch { toast('No camera available.'); return }
    for (const p of call.peers.values()) addStream(p, call.camera)
  }
  renderDock()
}

async function toggleScreen () {
  if (call.screen) return stopScreen()
  const id = await pickScreen()
  if (!id || !call) return
  await cp.pickScreen(id)
  try {
    call.screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false })
  } catch { toast('Couldn’t share that screen.'); return }
  call.screen.getVideoTracks()[0].onended = () => stopScreen()
  for (const p of call.peers.values()) addStream(p, call.screen)
  send({ t: 'screen', id: call.screen.id })
  renderDock()
}

function stopScreen () {
  if (!call?.screen) return
  removeStream(call.screen)
  for (const t of call.screen.getTracks()) t.stop()
  call.screen = null
  send({ t: 'screen', id: null })
  renderDock()
}

// Which screen or window to share: the system's own list, as pictures.
async function pickScreen () {
  const sources = await cp.screens().catch(() => [])
  if (!sources.length) { toast('There’s nothing to share on this computer.'); return null }
  return new Promise((resolve) => {
    const d = el('dialog', { class: 'dialog screen-picker', 'aria-label': 'Share your screen' })
    const done = (id) => { d.close(); d.remove(); resolve(id) }
    d.append(
      el('h2', {}, 'Share your screen'),
      el('p', { class: 'fineprint-plain' }, 'Everyone in the call sees what you pick until you stop.'),
      el('div', { class: 'screen-grid' }, ...sources.map((s) => el('button', { type: 'button', class: 'screen-option', onclick: () => done(s.id) },
        el('img', { src: s.thumb, alt: '' }), el('span', {}, s.name)))),
      el('div', { class: 'dialog-actions' }, el('button', { type: 'button', class: 'btn', onclick: () => done(null) }, 'Cancel')))
    d.addEventListener('cancel', () => done(null))
    document.body.append(d)
    d.showModal()
  })
}

// ---- the call, on screen ------------------------------------------------------------

function showDock () {
  call.dock = el('section', { class: 'call-dock', 'aria-label': `Call in ${call.title}` })
  call.voicesBox = el('div', { hidden: '' })
  document.body.append(call.dock, call.voicesBox)
  call.dock.addEventListener('pointerdown', carry)
  renderDock()
}

// The call can be carried out of the way by its header.
function carry (e) {
  const { dock } = call
  if (e.button !== 0 || call.large || !e.target.closest('.call-head') || e.target.closest('button')) return
  e.preventDefault()
  const box = dock.getBoundingClientRect()
  const within = (v, max) => Math.max(8, Math.min(v, max - 8))
  const move = (m) => {
    dock.style.right = `${within(innerWidth - box.right - (m.clientX - e.clientX), innerWidth - box.width)}px`
    dock.style.bottom = `${within(innerHeight - box.bottom - (m.clientY - e.clientY), innerHeight - box.height)}px`
  }
  dock.setPointerCapture(e.pointerId)
  dock.addEventListener('pointermove', move)
  dock.addEventListener('lostpointercapture', () => dock.removeEventListener('pointermove', move), { once: true })
}

const live = (s) => s.getVideoTracks().some((t) => t.readyState === 'live')

// One person (their camera, or their initial), or a shared screen. Sound
// plays separately (voices), so tiles are always silent.
function tile (stream, label, { screen = false } = {}) {
  const hasVideo = stream && live(stream)
  let video = null
  if (hasVideo) {
    video = el('video', { autoplay: '', playsinline: '' })
    video.srcObject = stream
    video.muted = true
  }
  return el('figure', { class: `call-tile${screen ? ' call-screen' : ''}${hasVideo ? '' : ' call-voice'}` },
    video,
    hasVideo ? null : el('span', { class: 'call-initial', 'aria-hidden': 'true' }, (label || '?').trim()[0]?.toUpperCase() || '?'),
    el('figcaption', {}, label))
}

// The others' voices: one hidden player per stream with sound, kept across
// redraws so nobody cuts out.
function voices () {
  const want = new Map()
  for (const p of call.peers.values()) for (const s of p.streams.values()) if (s.id !== p.screenId && s.getAudioTracks().length) want.set(s.id, s)
  call.voices ||= new Map()
  for (const [id, a] of call.voices) if (!want.has(id)) { a.srcObject = null; a.remove(); call.voices.delete(id) }
  for (const [id, s] of want) {
    if (call.voices.has(id)) continue
    const a = el('audio', { autoplay: '' })
    a.srcObject = s
    call.voicesBox.append(a)
    call.voices.set(id, a)
  }
}

function renderDock () {
  if (!call?.dock) return
  const tiles = []
  const screens = []
  for (const p of call.peers.values()) {
    const name = p.from.name || 'Someone'
    if (p.pc.connectionState !== 'connected' && !p.streams.size) {
      tiles.push(el('figure', { class: 'call-tile call-voice call-waiting' }, el('span', { class: 'call-initial' }, name[0].toUpperCase()), el('figcaption', {}, `${name} · connecting`)))
      continue
    }
    const streams = [...p.streams.values()]
    tiles.push(tile(streams.find((s) => s.id !== p.screenId && live(s)), name))
    const screen = streams.find((s) => s.id === p.screenId)
    if (screen) screens.push(tile(screen, `${name}’s screen`, { screen: true }))
  }
  tiles.push(tile(call.camera, call.muted ? 'You (muted)' : 'You'))
  if (call.screen) screens.push(tile(call.screen, 'Your screen', { screen: true }))
  voices()
  if (call.notes?.on) call.notes.look()
  const writer = [...call.peers.values()].find((p) => p.notes)
  const button = (label, pressed, onclick, extra = '') => el('button', { type: 'button', class: `btn ${extra}`, 'aria-pressed': pressed == null ? null : String(pressed), onclick }, label)
  const leader = [...call.peers.values()].find((p) => p.leading)
  const shared = state.open && !state.open.local
  call.dock.classList.toggle('call-large', Boolean(call.large))
  call.dock.replaceChildren(...[
    el('header', { class: 'call-head' },
      el('strong', {}, call.title),
      el('span', { class: 'call-count' }, call.peers.size ? `${call.peers.size + 1} people` : 'Waiting for others'),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': call.large ? 'Make the call smaller' : 'Make the call larger', onclick: () => { call.large = !call.large; renderDock() } }, call.large ? '⤡' : '⤢')),
    screens.length ? el('div', { class: 'call-stage' }, ...screens) : null,
    el('div', { class: `call-tiles${screens.length ? ' call-strip' : ''}` }, ...tiles),
    leader && followed()?.userId !== leader.from.userId ? el('div', { class: 'call-leader' }, `${leader.from.name || 'Someone'} is showing everyone around`, el('button', { type: 'button', class: 'btn', onclick: () => followTo(personOf(leader), leader.leading.doc) }, 'Follow')) : null,
    // (Always said, while it's going on, to everyone.)
    writer || call.notes?.on ? el('div', { class: 'call-leader' }, writer ? `${writer.from.name || 'Someone'}’s computer is writing down what’s said` : 'Your computer is writing down what’s said', (writer ? writer.notes.doc : call.notes.docId) ? el('button', { type: 'button', class: 'btn', onclick: () => openFile(writer ? writer.notes.doc : call.notes.docId) }, 'Open') : null) : null,
    el('div', { class: 'call-controls' },
      button(call.muted ? 'Unmute' : 'Mute', call.muted, toggleMute),
      button(call.camera ? 'Stop camera' : 'Camera', Boolean(call.camera), toggleCamera),
      button(call.screen ? 'Stop sharing' : 'Share screen', Boolean(call.screen), toggleScreen),
      button(call.leading ? 'Stop leading' : 'Follow me', Boolean(call.leading), toggleLead),
      writer ? null : button(call.notesWait ? 'Getting ready…' : call.notes?.on ? 'Stop writing' : 'Write it down', Boolean(call.notes?.on), call.notesWait ? null : toggleNotes),
      shared ? button(drawing() ? 'Stop drawing' : 'Draw', drawing(), () => setPen(!drawing())) : null,
      button('Leave', null, leaveCall, 'btn-danger-solid'))
  ].filter(Boolean))
}

window.addEventListener('beforeunload', () => { if (call) cp.callSignal(call.docId, { t: 'leave' }) })
