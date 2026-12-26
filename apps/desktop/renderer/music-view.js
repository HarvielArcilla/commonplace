// commonMusic: a song and the studio round it. The song is shared values
// (@commonplace/music/model), so everybody in it sees each change as it's
// made; each computer plays it for itself (music-engine.js).
//
//   music-arrange.js  tracks and clips along the bars
//   music-roll.js     a clip's notes          music-steps.js  drums, by step
//   music-mixer.js    levels and effects      music-panels.js the panel
//   music-library.js  sounds, patterns, files music-record.js recording

import { $t, decimal } from '@commonplace/words'
import * as Y from 'yjs'
import { BAR, BEAT, TPQ, placeName, clockName } from '@commonplace/music/time'
import {
  readSong, setSong, addTrack, setTrack, removeTrack, copyTrack, setSound, addClip, setClip, copyClip, splitClip, valueAt, ROOTS, MASTER, SILENT, KINDS
} from '@commonplace/music/model'
import { SOUNDS, isBass } from '@commonplace/music/sounds'
import { PATTERNS, lengthOf } from '@commonplace/music/patterns'
import { isBlack, noteName, NOTES, SCALES } from '@commonplace/music/theory'
import { heard } from '@commonplace/music/play'
import { putInSong } from '@commonplace/music/into'
import { META } from '@commonplace/core/container'
import { el, svg, toast, cleanError, openMenu } from './ui.js'
import { icons } from './icons.js'
import { cp, state, openFile } from './state.js'
import { iconButton, inUse } from './studio.js'
import { createEngine, render } from './music-engine.js'
import { createFiles, work, channelsOf } from './music-files.js'
import { createArrange } from './music-arrange.js'
import { createRoll } from './music-roll.js'
import { createSteps } from './music-steps.js'
import { createMixer } from './music-mixer.js'
import { createLibrary } from './music-library.js'
import { chooseTake, readTakes, record as putDown } from '@commonplace/music/takes'
import { timeComments } from './time-comments.js'
import { songTab, trackTab, clipTab } from './music-panels.js'
import { inputs, recordSound, keyPitch, midiKeys } from './music-record.js'

const SOUND_FILE = /\.(wav|mp3|m4a|ogg|oga|opus|flac|aac|aif|aiff|sf2)$/i
// How far up a fader is, 0..1, for a level in dB: fine near the top.
const TOP = 10 ** (6 / 40)
const toFader = (db) => (db <= SILENT ? 0 : 10 ** (db / 40) / TOP)
const fromFader = (u) => { const db = 40 * Math.log10(Math.max(1e-6, u * TOP)); return db <= SILENT + 1 ? SILENT : Math.round(db * 10) / 10 }

const remembered = (key, or) => { try { return JSON.parse(localStorage.getItem(`commonplace.music.${key}`)) ?? or } catch { return or } }
const remember = (key, value) => { try { localStorage.setItem(`commonplace.music.${key}`, JSON.stringify(value)) } catch {} }

export function mountMusic (o, { initialContent = null } = {}) {
  const made = studio(o, o.ydoc)
  document.querySelector('#desk').replaceChildren(made.root)
  requestAnimationFrame(() => { made.draw(); made.v.arrange.settle(); if (initialContent?.type === 'sound') made.v.begin = () => made.v.dropped(initialContent); if (!made.v.ro) made.start() })
  return {
    focus: () => made.v.arrange.root.focus({ preventScroll: true }),
    setEditable: (on) => made.setEditable(on),
    margin: false,
    noToolbar: true,
    notes: () => { const { song } = made.v; const n = song.tracks.length; return [n ? $t('{n, plural, one {# track} other {# tracks}}', { n }) : null, song.end ? clockName(song.clock.seconds(song.end)).split('.')[0] : null, `${NOTES[song.key]} ${SCALES[song.scale][0].toLowerCase()}`].filter(Boolean).map((text) => ({ text })) },
    foot: () => made.foot,
    more: () => [
      o.awareness && !made.v.ro ? { label: $t('Export a recording to this folder'), hint: $t('As a .wav file, for a video or to share'), icon: icons.sound, onSelect: () => made.keep() } : null,
      { label: $t('Measure loudness'), hint: $t('Using the streaming services’ standard'), icon: icons.loud, onSelect: () => made.measure() },
      o.awareness && !made.v.ro ? { label: $t('Import music…'), hint: $t('Audio, MIDI, MusicXML, SoundFonts, DAWproject'), icon: icons.import, onSelect: () => made.v.bringSound(null, made.v.at) } : null
    ].filter(Boolean),
    comments: made.v.talk.comments,
    preview (update) {
      const past = new Y.Doc()
      Y.applyUpdate(past, update)
      const shown = studio({ ...o, ydoc: past, awareness: null }, past)
      shown.setEditable(false)
      made.v.stop()
      made.root.replaceWith(shown.root)
      requestAnimationFrame(() => shown.draw())
      return { title: past.getMap(META).get('title') || '', close () { shown.root.replaceWith(made.root); shown.destroy(); past.destroy(); made.draw() } }
    },
    exportFormats: { wav: $t('Audio (.wav)'), m4a: $t('Compressed audio (.m4a)'), ogg: $t('Compressed audio (.ogg)'), stems: $t('Stems (.zip)'), mid: 'MIDI (.mid)', dawproject: 'DAWproject (.dawproject)' },
    exportHints: { wav: $t('Full quality, 24-bit'), m4a: $t('Plays anywhere'), ogg: $t('Opus, the smallest size'), stems: $t('A .wav file per track, all the same length, for mixing elsewhere'), mid: $t('For notation and other instruments'), dawproject: $t('Opens in Bitwig, Studio One and Cubase, with tracks and clips') },
    exportPayload: (format) => made.exportAs(format),
    destroy: () => made.destroy()
  }
}

function studio (o, ydoc) {
  const ctx = new AudioContext({ latencyHint: 'interactive' })
  const v = {
    o, ydoc, ro: !o.awareness, song: readSong(ydoc), picked: { track: null, clips: new Set(), effect: null }, at: 0, zoom: remembered('zoom', 0.05), tall: remembered('tall', 62), snapping: remembered('snap', true), following: true,
    playing: false, armed: null, curve: null, others: new Map(), openParts: new Set(), live: new Map(), heard: new Set(), recording: null, octave: 3, typing: false, click: remembered('click', false), input: remembered('input', null), toFader, fromFader, plus: icons.plus, gone: false
  }
  v.undo = new Y.UndoManager(ROOTS.map((n) => ydoc.getMap(n)), { trackedOrigins: new Set([null]), captureTimeout: 600 })
  v.step = () => v.undo.stopCapturing()
  const near = () => {
    const here = state.files.find((f) => f.docId === o.docId)?.folderId || null
    return state.files.filter((f) => f.upload?.ready && !f.trashedAt && (f.folderId || null) === here && (SOUND_FILE.test(f.upload.name) || ['audio', 'video'].includes(f.upload.kind)))
  }
  v.near = async () => near().map((f) => ({ source: f.docId, name: f.upload.name, font: /\.sf2$/i.test(f.upload.name) })).sort((a, b) => a.name.localeCompare(b.name))
  v.nameOf = (source) => state.files.find((f) => f.docId === source)?.upload?.name || ''
  v.files = createFiles({ ctx, url: async (source) => (await cp.previewFile(source))?.src || null, changed: () => { if (!v.gone) { v.engine.set(v.song); draw() } } })
  v.engine = createEngine(ctx, v.files)
  v.engine.click = v.click
  const byId = (song) => (id) => (id === MASTER ? song.master : song.tracks.find((t) => t.id === id)) || null
  // (As it is this moment, between draws.)
  v.read = () => { const song = readSong(ydoc); return { song, by: byId(song) } }
  v.track = (id) => byId(v.song)(id)
  v.clip = (id) => { for (const track of v.song.tracks) { const clip = track.clips.find((c) => c.id === id); if (clip) return { clip, track } } return null }
  // (A curve drawn over the song decides, where there's one.)
  v.volumeOf = (t) => (t.curves.volume ? valueAt(t.curves.volume, v.playing ? v.engine.at() : v.at) : t.volume)
  v.iconOf = (t) => (t.id === MASTER ? ['master', icons.loud] : t.kind === 'drums' ? ['drums', icons.drums] : t.kind === 'audio' ? ['audio', icons.sound] : t.kind === 'bus' ? ['bus', icons.layers] : ['notes', icons.keys])

  // ---- what it's made of ---------------------------------------------------------------------------------------

  v.addButton = () => el('button', { type: 'button', class: 'mu-add', onclick: (e) => addMenu(e.currentTarget) }, svg(icons.plus), $t('Track'))
  v.closeButton = () => el('button', { type: 'button', class: 'studio-close', title: $t('Back to the song (Esc)'), 'aria-label': $t('Back to the song'), onclick: () => v.pick({}) }, '×')
  v.pointAt = (e) => ({ getBoundingClientRect: () => new DOMRect(e.clientX, e.clientY, 0, 0), focus () { v.arrange.root.focus({ preventScroll: true }) }, setAttribute () {}, removeAttribute () {}, getAttribute: () => null, textContent: '', closest: () => null, contains: () => false, isConnected: true })
  v.welcome = () => [
    el('h2', {}, $t('Empty song')), el('p', {}, $t('Start with a beat, an instrument or a recording.')),
    el('div', { class: 'photo-buttons' }, ...[[$t('Beat'), icons.drums, () => v.dropped({ pattern: 'straight-rock' })], [$t('Chords'), icons.keys, () => v.dropped({ pattern: 'one-five-six-four' })], [$t('Instrument'), icons.keys, () => v.dropped({ sound: 'keys' })], [$t('Recording'), icons.sound, () => add('audio')], [$t('Import a file…'), icons.import, () => v.bringSound(null, 0)]].map(([label, icon, run]) => el('button', { type: 'button', class: 'btn', disabled: v.ro || null, onclick: run }, svg(icon), label)))
  ]
  v.talk = timeComments({ now: () => (v.playing ? v.engine.at() : v.at), say: (t) => $t('bar {n}, {time}', { n: Math.floor(t / BAR(v.song)) + 1, time: clockName(v.song.clock.seconds(t)).split('.')[0] }), go: (t) => { v.stop(); v.go(t) }, draw: () => v.arrange?.draw() })
  v.arrange = createArrange(v)
  v.roll = createRoll(v)
  v.steps = createSteps(v)
  v.mixer = createMixer(v)
  v.library = createLibrary(v)
  const bar = transport()
  const body = el('div', { class: 'photo-tab-body' })
  const panel = el('div', { class: 'photo-panel mu-panel' }, body)
  const under = el('div', { class: 'mu-under', hidden: '' })
  const underHead = el('div', { class: 'mu-under-head' })
  const underBody = el('div', { class: 'mu-under-body' })
  const pull = el('div', { class: 'mu-pull', role: 'separator', 'aria-orientation': 'horizontal', title: $t('Drag to resize') })
  under.append(pull, underHead, underBody)
  const root = el('div', { class: 'music-app studio' }, bar.root, el('div', { class: 'mu-middle' }, v.library.root, el('div', { class: 'mu-center' }, v.arrange.root, under), panel))
  under.style.height = `${remembered('under', 300)}px`
  pull.addEventListener('pointerdown', (e) => {
    pull.setPointerCapture(e.pointerId)
    const [y, h] = [e.clientY, under.offsetHeight]
    const move = (m) => { under.style.height = `${Math.max(140, Math.min(root.clientHeight - 220, h + y - m.clientY))}px`; v.arrange.lines() }
    pull.addEventListener('pointermove', move)
    pull.addEventListener('lostpointercapture', () => { pull.removeEventListener('pointermove', move); remember('under', under.offsetHeight) }, { once: true })
  })
  let shown = null // what's in the lower half: 'notes', 'mixer' or nothing
  function showUnder (what) {
    shown = what
    under.hidden = !what
    drawUnder()
    bar.draw()
    v.arrange.lines()
  }
  let editing = null // the clip whose notes are shown
  function drawUnder () {
    if (!shown) return
    const found = editing && v.clip(editing)
    if (shown === 'notes' && !found) return showUnder(null)
    const tool = shown === 'mixer' ? v.mixer : found.track.kind === 'drums' ? v.steps : v.roll
    if (underBody.firstChild !== tool.root) underBody.replaceChildren(tool.root)
    if (shown === 'notes') tool.show(editing); else tool.draw()
    const title = shown === 'mixer' ? $t('Mixer') : found.clip.name || found.track.name
    if (underHead.dataset.for !== `${shown}|${editing}|${title}|${v.ro}`) {
      underHead.dataset.for = `${shown}|${editing}|${title}|${v.ro}`
      underHead.replaceChildren(el('h2', {}, title), ...tool.tools(), el('button', { type: 'button', class: 'studio-close', title: $t('Close (Esc)'), 'aria-label': $t('Close'), onclick: () => showUnder(null) }, '×'))
    } else if (shown === 'notes') tool.tools()
  }
  v.edit = (id) => {
    const { clip, track } = v.clip(id)
    if (clip.source) return v.pick({ track: track.id, clips: [id] })
    editing = id
    showUnder('notes')
    ;(track.kind === 'drums' ? v.steps : v.roll).focus()
  }

  // ---- drawing ----------------------------------------------------------------------------------------------------

  function draw () {
    if (v.gone) return
    v.song = readSong(ydoc)
    v.heard = heard(v.song)
    for (const id of v.picked.clips) if (!v.clip(id)) v.picked.clips.delete(id)
    if (v.picked.track && !v.track(v.picked.track)) v.picked.track = v.picked.effect = null
    if (v.armed && !v.song.tracks.some((t) => t.id === v.armed)) v.armed = null
    v.arrange.draw()
    drawUnder()
    bar.draw()
    v.redrawPanel(false)
  }
  v.draw = draw
  let panelFor = ''
  v.redrawPanel = (fresh = true) => {
    const { track, clips } = v.picked
    const clip = clips.size ? v.clip([...clips][0]) : null
    const sig = clip ? `c${[...clips].join()}` : track ? `t${track}` : 'song'
    if (!fresh && sig === panelFor && inUse(body)) return
    const at = sig === panelFor ? body.scrollTop : 0
    panelFor = sig
    v.live.clear()
    body.replaceChildren(...(clip ? clipTab(v, clip.clip, clip.track) : track ? trackTab(v, v.track(track)) : songTab(v)))
    body.scrollTop = at
    if (v.picked.effect && v.lastEffect !== v.picked.effect) body.querySelector('.mu-effect[open]:last-of-type')?.scrollIntoView({ block: 'nearest' })
    v.lastEffect = v.picked.effect
  }
  v.pick = ({ track = null, clips = [], effect = null }) => {
    v.picked = { track, clips: new Set(clips), effect }
    if (shown === 'notes' && clips.length === 1 && clips[0] !== editing && !v.clip(clips[0])?.clip.source) editing = clips[0]
    tell()
    draw()
  }

  let queued = false
  const onDoc = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (v.gone) return; draw(); v.engine.set(v.song); o.refreshMargin?.() }) } }
  for (const name of ROOTS) ydoc.getMap(name).observe(onDoc)

  // Where others are, and where I am.
  const tell = () => o.awareness?.setLocalStateField('music', { clip: [...v.picked.clips][0] || null, at: v.hereAt ?? null })
  v.here = (clip, at) => { v.hereAt = at; if (!v.telling) v.telling = setTimeout(() => { v.telling = 0; o.awareness?.setLocalStateField('music', { clip, at: v.hereAt }) }, 80) }
  const people = () => {
    v.others = new Map()
    for (const [id, s] of o.awareness.getStates()) if (id !== ydoc.clientID && s.music?.clip) v.others.set(s.music.clip, { ...s.music, color: s.user?.color, name: s.user?.name })
    if (shown === 'notes') v.roll.draw()
    v.arrange.draw()
  }
  o.awareness?.on('change', people)

  // ---- playing ------------------------------------------------------------------------------------------------------

  let frame = 0
  const watch = () => {
    if (v.gone) return
    v.arrange.place()
    bar.time()
    if (shown === 'notes') { v.roll.clip && underBody.firstChild === v.roll.root ? v.roll.draw() : v.steps.light() }
    for (const [canvas, redraw] of v.live) if (canvas.isConnected) redraw()
    if (v.playing && v.song.tracks.some((t) => t.curves.volume)) { if (shown === 'mixer') v.mixer.draw(); else v.arrange.faders() }
    meters()
    frame = v.playing || v.recording ? requestAnimationFrame(watch) : 0
    if (!frame) setTimeout(() => { if (!v.gone && !v.playing) meters(true) }, 400)
  }
  const falling = new Map()
  function meters (off = false) {
    const level = (id) => { const now = off ? 0 : v.recording?.track === id ? v.recording.level() : v.engine.level(id); const x = Math.max(now, (falling.get(id) || 0) * 0.9); falling.set(id, off ? 0 : x); return off ? 0 : x }
    const got = new Map([...v.song.tracks, v.song.master].map((t) => [t.id, level(t.id)]))
    v.arrange.meters((id) => Math.min(1, toFader(20 * Math.log10(Math.max(1e-6, got.get(id) || 0)))))
    if (shown === 'mixer') v.mixer.meters((id) => got.get(id) || 0)
    bar.meter(got.get(MASTER) || 0)
  }
  v.go = (at) => { v.at = Math.max(0, at); if (v.playing && !v.recording) v.engine.play(v.at); v.arrange.place(); bar.time() }
  v.play = async () => {
    if (v.playing) return v.stop()
    v.library.quiet()
    v.playing = true
    v.mixer.again()
    v.engine.set(v.song)
    // (At the end already: from the beginning.)
    if (!v.song.loop && v.song.end && v.at >= v.song.end) v.at = 0
    await v.engine.play(v.at)
    bar.draw()
    if (!frame) watch()
  }
  v.stop = () => {
    if (v.recording) return finishRecording()
    if (!v.playing) return
    v.at = v.engine.at()
    v.engine.stop()
    v.playing = false
    v.at = v.began ?? v.at
    v.began = undefined
    bar.draw()
    v.arrange.place()
    bar.time()
    if (shown === 'notes') drawUnder()
  }

  // ---- recording ----------------------------------------------------------------------------------------------------------

  v.arm = (id) => { v.armed = id; if (id) v.pick({ track: id }); else draw() }
  const held = new Map() // pitch -> { at, velocity, letGo }
  async function record () {
    if (v.recording) return finishRecording()
    if (v.ro) return
    let track = v.song.tracks.find((t) => t.id === (v.armed || v.picked.track) && t.kind !== 'bus')
    if (!track) { v.step(); const id = addTrack(ydoc, 'audio'); draw(); v.pick({ track: id }); track = v.track(id) }
    v.engine.stop()
    v.playing = false
    // (Going round a loop, every time round is a take, or more notes.)
    const loop = v.song.loop && v.at < v.song.loopTo ? { from: v.song.loopFrom, to: v.song.loopTo } : null
    const from = loop ? loop.from : v.at
    const sound = track.kind === 'audio'
    const take = { track: track.id, from, loop, notes: [], sound: null, level: () => take.sound?.level() || 0 }
    try {
      if (sound) { await ctx.resume(); take.sound = await recordSound(ctx, v.input) }
    } catch (err) {
      toast(err.name === 'NotAllowedError' ? $t('commonplace isn’t allowed to use the microphone. Allow it in this computer’s privacy settings.') : err.name === 'NotFoundError' || err.name === 'OverconstrainedError' ? $t('No input found. Connect a microphone, or choose another input.') : cleanError(err))
      return
    }
    v.recording = take
    v.playing = true
    // (What was recorded here before isn't heard under the new one.)
    const quiet = (t) => (t.id === track.id && sound ? { ...t, clips: t.clips.filter((c) => !c.source || c.start + c.length <= from || (loop && c.start >= loop.to)) } : t)
    v.engine.set({ ...v.song, loop: Boolean(loop), tracks: v.song.tracks.map(quiet) })
    // A bar of clicks first.
    v.engine.click = true
    const bars = v.song.clock.seconds(from + BAR(v.song)) - v.song.clock.seconds(from)
    take.start = await v.engine.play(from, { before: bars })
    bar.draw()
    if (!frame) watch()
  }
  async function finishRecording () {
    const take = v.recording
    v.recording = null
    const to = v.engine.at()
    for (const [pitch] of held) keyUp(pitch)
    v.engine.stop()
    v.playing = false
    v.engine.click = v.click
    bar.draw()
    const [a, b] = [take.from, take.loop ? take.loop.to : Math.max(take.from + 1, to)]
    if (take.sound) {
      const got = await take.sound.stop()
      if (!got) { toast($t('No sound was received from that input.')); draw(); return }
      try {
        // (What came before the first beat isn't part of it; it's left out.)
        const early = Math.max(0, take.start - got.at)
        const bytes = await work('wav', { channels: got.channels, rate: got.rate, bits: 24 })
        const n = state.files.filter((f) => /^Take \d+/.test(f.upload?.name || '')).length + 1
        const { source, name } = await cp.musicTake(o.docId, `${$t('Take {n}', { n })}.wav`, bytes)
        const length = got.channels[0].length / got.rate
        if (length - early < 0.05) return
        v.step()
        const round = take.loop ? v.song.clock.seconds(take.loop.to) - v.song.clock.seconds(take.loop.from) : Infinity
        const named = name.replace(/\.\w+$/, '')
        let id = null
        // (A last time round that was hardly begun isn't a take.)
        const rounds = Math.min(200, Math.max(1, Math.floor((length - early) / round + 0.75)))
        for (let i = 0; i < rounds; i++) {
          const at = early + (rounds > 1 ? i * round : 0)
          id = putDown(ydoc, take.track, { source, name: rounds > 1 ? $t('{named}, round {i}', { named, i: i + 1 }) : named, start: a, in: Math.round(at * 1e6), out: Math.round(Math.min(length, at + round) * 1e6) })
        }
        if (rounds > 1) toast($t('{rounds} takes recorded. The last one is active. Choose another in the clip’s panel.', { rounds }), null, { timeout: 7000 })
        v.pick({ track: take.track, clips: [id] })
      } catch (err) { toast(cleanError(err)) }
    } else if (take.notes.length) {
      const bar1 = Math.floor(a / BAR(v.song)) * BAR(v.song)
      const end = Math.ceil(b / BAR(v.song)) * BAR(v.song)
      v.step()
      const id = addClip(ydoc, take.track, { start: bar1, length: end - bar1 }, take.notes.map((n) => ({ ...n, at: Math.max(0, n.at - bar1) })))
      v.pick({ track: take.track, clips: [id] })
      v.edit(id)
    }
    v.at = a
    draw()
    o.refreshMargin?.()
  }

  // A key: heard, and written down while recording.
  function keyDown (pitch, velocity = 0.8) {
    const id = v.armed || v.picked.track
    const t = v.song.tracks.find((x) => x.id === id && x.sound)
    if (!t || held.has(pitch)) return
    held.set(pitch, { at: v.recording ? Math.round(v.engine.at()) : null, velocity, letGo: v.engine.press(t.id, pitch, velocity) })
    lit()
  }
  function keyUp (pitch) {
    const h = held.get(pitch)
    if (!h) return
    held.delete(pitch)
    h.letGo()
    if (v.recording && h.at >= v.recording.from) v.recording.notes.push({ at: h.at, length: Math.max(TPQ / 16, Math.round(v.engine.at()) - h.at), pitch, velocity: Math.round(h.velocity * 127) })
    lit()
  }
  const lit = () => { for (const k of body.querySelectorAll('.mu-keys [data-pitch]')) k.classList.toggle('down', held.has(Number(k.dataset.pitch))) }
  let midi = null
  if (o.awareness) midiKeys({ on: keyDown, off: keyUp }).then((m) => { v.gone ? m?.close() : (midi = m) })

  // A small piano in the panel, to hear a sound with.
  v.keyboard = (t) => {
    const from = t.kind === 'drums' ? 36 : 12 * (v.octave + 1)
    const keys = Array.from({ length: 25 }, (_, i) => from + i)
    const whites = keys.filter((p) => !isBlack(p))
    const piano = el('div', { class: 'mu-keys', role: 'group', 'aria-label': $t('Keyboard') }, ...keys.map((p) => el('button', { type: 'button', tabindex: '-1', 'data-pitch': String(p), class: isBlack(p) ? 'black' : '', style: isBlack(p) ? `left:${(whites.filter((w) => w < p).length / whites.length) * 100}%` : null, 'aria-label': noteName(p) }, p % 12 === 0 ? noteName(p) : '')))
    let down = null
    const to = (e) => { const k = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.mu-keys [data-pitch]'); const p = k ? Number(k.dataset.pitch) : null; if (p === down) return; if (down != null) keyUp(down); down = p; if (p != null) keyDown(p) }
    piano.addEventListener('pointerdown', (e) => { e.preventDefault(); to(e); const up = () => { window.removeEventListener('pointermove', to); if (down != null) keyUp(down); down = null }; window.addEventListener('pointermove', to); window.addEventListener('pointerup', up, { once: true }) })
    const octave = (by) => { v.octave = Math.max(0, Math.min(7, v.octave + by)); v.redrawPanel() }
    return el('div', { class: 'mu-piano' }, piano, el('div', { class: 'photo-buttons' },
      t.kind === 'drums' ? null : iconButton(icons.back1, $t('An octave lower'), () => octave(-1)), t.kind === 'drums' ? null : iconButton(icons.on1, $t('An octave higher'), () => octave(1)),
      el('label', { class: 'check', title: $t('Press A to play C, W for the black key above it, and so on (K)') }, el('input', { type: 'checkbox', checked: v.typing ? '' : null, onchange: (e) => { v.typing = e.target.checked; bar.draw() } }), $t('Musical typing'))))
  }

  // ---- putting things in ------------------------------------------------------------------------------------------------------

  function add (kind, fields = {}) { v.step(); const id = addTrack(ydoc, kind, fields); draw(); v.pick({ track: id }); return id }
  function addMenu (anchor) {
    if (v.ro) return
    openMenu(anchor, [
      { label: $t('Instrument'), hint: $t('Notes played by a sound from the library'), icon: icons.keys, onSelect: () => add('notes') },
      { label: $t('Drums'), hint: $t('Step sequencer with a drum kit'), icon: icons.drums, onSelect: () => { const id = add('drums'); const clip = addClip(ydoc, id, { start: 0, length: BAR(v.song) * 4, every: BAR(v.song) }); draw(); v.edit(clip) } },
      { label: $t('Recording'), hint: $t('A voice, a guitar or an audio file'), icon: icons.sound, onSelect: () => add('audio') },
      { label: $t('Bus'), hint: $t('Groups several tracks to process them together'), icon: icons.layers, onSelect: () => add('bus') },
      { sep: true },
      { label: $t('From a file…'), hint: $t('MIDI, MusicXML, DAWproject, recordings, SoundFonts'), icon: icons.import, onSelect: () => v.bringSound(null, v.at) }
    ], { label: $t('Add a track') })
  }
  // Something from the library, onto a track (or one of its own) at a place.
  v.dropped = (what, on = null, at = null) => {
    if (v.ro) return
    const place = at ?? Math.floor(v.at / BAR(v.song)) * BAR(v.song)
    v.step()
    if (what.sound) {
      const kind = SOUNDS[what.sound].how === 'drums' ? 'drums' : 'notes'
      const id = on?.kind === kind ? on.id : at == null && v.track(v.picked.track)?.kind === kind ? v.picked.track : null
      if (id) { setSound(ydoc, id, what.sound); draw(); v.pick({ track: id }) } else add(kind, { sound: what.sound })
    } else if (what.pattern) {
      const p = PATTERNS.find((x) => x.id === what.pattern)
      // Clicked, a bass line goes to the bass, and after what's there already.
      const fits = (t) => t.kind === p.kind && (p.kind === 'drums' || (p.part === 'bass') === isBass(t.soundId))
      const to = on ? (on.kind === p.kind ? on : null) : [v.track(v.picked.track), ...v.song.tracks].find((t) => t && fits(t))
      const id = to?.id || addTrack(ydoc, p.kind, p.part === 'bass' ? { sound: 'bass' } : p.part === 'chords' ? { sound: 'keys' } : {})
      const long = Math.max(lengthOf(p), BAR(v.song) * 4)
      const taken = to && to.clips.some((c) => c.start < place + long && c.start + c.length > place)
      const start = !on && taken ? Math.ceil(Math.max(...to.clips.map((c) => c.start + c.length)) / BAR(v.song)) * BAR(v.song) : place
      const clip = addClip(ydoc, id, { start, length: long, every: lengthOf(p) < long ? lengthOf(p) : null, name: p.name }, p.notes(v.song.key, v.song.scale))
      draw()
      v.pick({ track: id, clips: [clip] })
    } else if (what.source) putSound(what, on, place)
  }
  async function putSound ({ source, name, font }, on, at) {
    if (font) { const id = on?.kind === 'notes' ? on.id : add('notes', { name: name.replace(/\.\w+$/, '') }); setSound(ydoc, id, 'file', { source, preset: 0 }); draw(); v.pick({ track: id }); return }
    const f = v.files.file(source)
    await f.loaded
    if (!f.buffer) return toast(f.state === 'away' ? $t('“{name}” isn’t on this computer yet.', { name }) : $t('“{name}” can’t be read as audio.', { name }))
    const track = on?.kind === 'audio' ? on.id : addTrack(ydoc, 'audio', { name: name.replace(/\.\w+$/, '') })
    const clip = addClip(ydoc, track, { source, name: name.replace(/\.\w+$/, ''), start: at, in: 0, out: Math.round(f.buffer.duration * 1e6) })
    draw()
    v.pick({ track, clips: [clip] })
  }
  function putIn (list, on, at) {
    for (const f of list) {
      if (f.song) { const n = putInSong(ydoc, f.song, { at: v.song.tracks.length ? at : 0 }).length; toast(n ? $t('{n, plural, one {# track} other {# tracks}} from “{name}”', { n, name: f.name }) : $t('“{name}” contains nothing to play.', { name: f.name })) } else putSound(f, on, at)
    }
    if (list.length) { draw(); v.library.changed() }
  }
  v.bringSound = async (track, at) => { if (v.ro) return; try { v.step(); putIn(await cp.musicBring(o.docId, track ? 'sounds' : null), v.track(track), at ?? 0) } catch (err) { toast(cleanError(err)) } }
  v.pickSample = async (track) => {
    const all = await v.near()
    const use = (f) => { v.step(); setSound(ydoc, track, 'file', { source: f.source, preset: f.font ? 0 : null }) }
    const other = { label: $t('Another file…'), icon: icons.import, onSelect: async () => { try { const [f] = await cp.musicBring(o.docId, 'sounds'); if (f?.source) use(f) } catch (err) { toast(cleanError(err)) } } }
    if (!all.length) return other.onSelect()
    openMenu(body.querySelector('.mu-sound select'), [...all.slice(0, 30).map((f) => ({ label: f.name, icon: f.font ? icons.keys : icons.sound, onSelect: () => use(f) })), { sep: true }, other], { label: $t('Play from a file') })
  }
  v.droppedFiles = async (files, on, at) => {
    for (const f of files) { try { v.step(); putIn([await cp.musicTake(o.docId, f.name, new Uint8Array(await f.arrayBuffer()))], on, at) } catch (err) { toast(cleanError(err)) } }
  }
  v.tempoOf = (buffer) => work('tempo', { channels: [buffer.getChannelData(0)], rate: buffer.sampleRate })

  // ---- heard from the library ---------------------------------------------------------------------------------------------------

  function tryOut (song, seconds, done) {
    if (v.playing) v.stop()
    const engine = createEngine(ctx, v.files)
    engine.set(song)
    engine.play(0)
    const timer = setTimeout(() => { engine.close(); done() }, seconds * 1000)
    return () => { clearTimeout(timer); engine.close() }
  }
  const trial = (kind, sound, notes, length) => {
    const d = new Y.Doc()
    const { tempo, key, scale, beats, beat, swing } = v.song
    setSong(d, { tempo, key, scale, beats, beat, swing })
    addClip(d, addTrack(d, kind, { sound }), { start: 0, length }, notes)
    const song = readSong(d)
    d.destroy()
    return song
  }
  v.listenSound = (id, done) => {
    const drums = SOUNDS[id].how === 'drums'
    const low = isBass(id) ? 36 : 60
    const notes = drums ? PATTERNS[1].notes() : [0, 4, 7, 12].map((n, i) => ({ at: i * TPQ, length: i === 3 ? TPQ * 3 : TPQ, pitch: low + v.song.key + n, velocity: 100 }))
    return tryOut(trial(drums ? 'drums' : 'notes', id, notes, BAR(v.song) * 2), 3.6, done)
  }
  v.listenPattern = (p, done) => {
    const long = Math.min(lengthOf(p), BAR(v.song) * 2)
    const song = trial(p.kind, p.kind === 'drums' ? 'kit-round' : p.part === 'bass' ? 'bass' : 'keys', p.notes(v.song.key, v.song.scale), long)
    return tryOut(song, song.clock.seconds(long) + 0.5, done)
  }
  v.listenFile = (f, done) => {
    if (v.playing) v.stop()
    let node = null
    let off = false
    const it = v.files.file(f.source)
    it.loaded.then(() => {
      if (off) return
      if (it.font) { const d = new Y.Doc(); const id = addTrack(d, 'notes'); setSound(d, id, 'file', { source: f.source, preset: 0 }); addClip(d, id, { start: 0, length: 4 * TPQ * 2 }, [0, 4, 7, 12].map((n, i) => ({ at: i * TPQ, length: TPQ, pitch: 60 + n, velocity: 100 }))); node = { stop: tryOut(readSong(d), 3.6, done) }; return }
      if (!it.buffer) { toast($t('“{name}” can’t be read as audio.', { name: f.name })); return done() }
      ctx.resume()
      node = ctx.createBufferSource()
      node.buffer = it.buffer
      node.connect(ctx.destination)
      node.onended = done
      node.start()
    })
    return () => { off = true; try { node?.stop() } catch {} }
  }

  // ---- what's done to clips and tracks ------------------------------------------------------------------------------------------------

  v.cut = () => { v.step(); ydoc.transact(() => { const at = v.playing ? v.engine.at() : v.at; for (const id of v.picked.clips.size ? v.picked.clips : (v.track(v.picked.track)?.clips || []).map((c) => c.id)) splitClip(ydoc, id, at) }) }
  v.repeat = () => {
    const clips = [...v.picked.clips].map((id) => v.clip(id))
    if (!clips.length || v.ro) return
    const [a, b] = [Math.min(...clips.map((c) => c.clip.start)), Math.max(...clips.map((c) => c.clip.start + c.clip.length))]
    v.step()
    let made = []
    ydoc.transact(() => { made = clips.map((c) => copyClip(ydoc, c.clip.id, { start: Math.round(c.clip.start + b - a) })) })
    draw()
    v.pick({ track: v.picked.track, clips: made })
  }
  v.takesOf = (clip) => (clip.set ? readTakes(ydoc, clip.set) : [])
  v.hearTake = (clip, id) => { v.step(); if (!chooseTake(ydoc, clip, id, (source) => (v.files.file(source).buffer?.duration ?? Infinity) * 1e6)) toast($t('Nothing was recorded here in that take.')) }
  v.clipMenu = (e, id) => {
    const { clip, track } = v.clip(id)
    if (v.ro) return
    openMenu(v.pointAt(e), [
      clip.source ? null : { label: $t('Edit notes'), hint: $t('Double-click'), onSelect: () => v.edit(id) },
      { label: $t('Duplicate after'), hint: $t('Ctrl or ⌘ D'), onSelect: v.repeat },
      { label: $t('Split at playhead'), hint: 'S', onSelect: v.cut },
      { label: clip.mute ? $t('Unmute') : $t('Muted'), hint: '0', onSelect: () => muteClips() },
      clip.source ? { label: $t('Use as an instrument'), hint: $t('On its own track, played from the keyboard'), onSelect: () => { const made = add('notes', { name: clip.name || track.name }); setSound(ydoc, made, 'file', { source: clip.source }) } } : null,
      { label: $t('Loop this section'), onSelect: () => setSong(ydoc, { loopFrom: clip.start, loopTo: clip.start + clip.length, loop: true }) },
      ...(v.takesOf(clip).length > 1 ? [{ sep: true }, { heading: $t('Takes') }, ...v.takesOf(clip).map((t) => ({ label: t.name, checked: t.id === clip.take, onSelect: () => v.hearTake(clip, t.id) }))] : []),
      { sep: true },
      { label: $t('Delete'), danger: true, onSelect: () => v.arrange.remove() }
    ].filter(Boolean), { label: $t('Clip') })
  }
  const muteClips = () => { v.step(); const on = [...v.picked.clips].some((id) => !v.clip(id).clip.mute); ydoc.transact(() => { for (const id of v.picked.clips) setClip(ydoc, id, { mute: on || null }) }) }
  v.trackMenu = (e, t) => openMenu(v.pointAt(e), v.ro ? [] : [
    { label: $t('Copy'), onSelect: () => { v.step(); const id = copyTrack(ydoc, t.id); draw(); v.pick({ track: id }) } },
    t.kind === 'notes' || t.kind === 'drums' ? { label: $t('Bounce to audio'), hint: $t('With its effects, as it sounds now'), onSelect: () => bounce(t) } : null,
    t.kind !== 'bus' ? { label: $t('Route through a new bus'), onSelect: () => { v.step(); const bus = addTrack(ydoc, 'bus', { name: $t('{name} bus', { name: t.name }) }); setTrack(ydoc, t.id, { out: bus }) } } : null,
    { sep: true },
    { label: $t('Delete'), danger: true, onSelect: () => { v.step(); removeTrack(ydoc, t.id) } }
  ].filter(Boolean), { label: KINDS[t.kind] })
  async function bounce (t) {
    if (!t.clips.length) return
    toast($t('Bouncing “{name}”…', { name: t.name }), null, { timeout: 60000 })
    try {
      const song = readSong(ydoc)
      const from = Math.min(...t.clips.map((c) => c.start))
      const dry = { ...song, master: { ...song.master, effects: [], volume: 0, pan: 0 }, tracks: song.tracks.map((x) => (x.id === t.id ? { ...x, volume: 0, pan: 0, room: 0, echo: 0, out: MASTER, curves: {} } : x)) }
      const sound = await render(dry, v.files, { from, only: t.id, tail: 2 })
      const bytes = await work('wav', { channels: channelsOf(sound), rate: sound.sampleRate, bits: 24 })
      const { source, name } = await cp.musicTake(o.docId, `${t.name}.wav`, bytes)
      v.step()
      ydoc.transact(() => {
        const id = addTrack(ydoc, 'audio', { name: t.name, color: t.color, volume: t.volume, pan: t.pan, room: t.room, echo: t.echo })
        addClip(ydoc, id, { source, name: name.replace(/\.\w+$/, ''), start: from, in: 0, out: Math.round(sound.duration * 1e6) })
        setTrack(ydoc, t.id, { mute: true })
      })
      toast($t('“{name}” was bounced to audio. The original track is muted.', { name: t.name }))
    } catch (err) { toast(cleanError(err)) }
  }
  // The tempo, from presses on the beat.
  let taps = []
  v.tap = () => {
    const now = performance.now()
    if (now - (taps.at(-1) || 0) > 2000) taps = []
    taps.push(now)
    if (taps.length > 8) taps.shift()
    if (taps.length >= 3) setSong(ydoc, { tempo: Math.max(20, Math.min(400, Math.round(60000 / ((taps.at(-1) - taps[0]) / (taps.length - 1))))) })
  }

  // ---- along the top -------------------------------------------------------------------------------------------------------------------

  function transport () {
    const undo = iconButton(icons.undo, $t('Undo (Ctrl or ⌘ Z)'), () => v.undo.undo())
    const redo = iconButton(icons.redo, $t('Redo (Ctrl or ⌘ Shift Z)'), () => v.undo.redo())
    const start = iconButton(icons.toStart, $t('Go to start (Enter)'), () => v.go(0))
    const play = el('button', { type: 'button', class: 'tool mu-play', onclick: () => v.play() })
    const rec = el('button', { type: 'button', class: 'tool mu-rec', title: $t('Record (R)'), 'aria-label': $t('sound|Record'), onclick: () => record().catch((err) => toast(cleanError(err))) }, el('i'))
    const from = iconButton(icons.chevron, $t('Recording input'), async (e) => {
      const at = e.currentTarget
      const [list, keys] = [await inputs().catch(() => []), midi?.names() || []]
      openMenu(at, [{ heading: $t('Record from') }, { label: $t('System default input'), checked: !v.input, onSelect: () => { v.input = null; remember('input', null) } }, ...list.filter((i) => i.id && i.id !== 'default').map((i) => ({ label: i.name, checked: v.input === i.id, onSelect: () => { v.input = i.id; remember('input', i.id) } })), { sep: true }, { heading: keys.length ? $t('Keyboard: {keys}', { keys: keys.join(', ') }) : $t('Connect a MIDI keyboard to use it') }], { label: $t('Inputs') })
    })
    const loop = iconButton(icons.restart, $t('Loop between the loop markers (C)'), () => { v.step(); setSong(ydoc, { loop: !v.song.loop }) })
    const click = iconButton(icons.metronome, $t('Metronome (M)'), () => { v.click = v.engine.click = !v.click; remember('click', v.click); draw() })
    const place = el('span', { class: 'mu-place' })
    const time = el('span', { class: 'mu-time' })
    const tempo = el('button', { type: 'button', class: 'mu-lcd-part', title: $t('Tempo and time signature'), onclick: () => v.pick({}) })
    const key = el('button', { type: 'button', class: 'mu-lcd-part', title: $t('music|Key'), onclick: () => v.pick({}) })
    const meter = el('div', { class: 'mu-master', title: $t('Master volume') }, el('i'))
    const snapping = iconButton(icons.snap, $t('Snap to the beat'), () => { v.snapping = !v.snapping; remember('snap', v.snapping); draw() })
    const notes = el('button', { type: 'button', class: 'btn', title: $t('Edit the selected clip’s notes (E)'), onclick: () => toNotes() }, $t('Notes'))
    const mixer = el('button', { type: 'button', class: 'btn', title: $t('Mixer (X)'), onclick: () => showUnder(shown === 'mixer' ? null : 'mixer') }, $t('Mixer'))
    const typing = el('span', { class: 'mu-typing', hidden: '' }, $t('Musical typing'))
    return {
      root: el('div', { class: 'mu-bar', role: 'toolbar', 'aria-label': $t('Playback and recording') },
        el('div', { class: 'mu-bar-left' }, undo, redo, el('span', { class: 'sep' }), snapping, typing),
        el('div', { class: 'mu-bar-mid' }, start, play, rec, from, loop, click, el('div', { class: 'mu-lcd' }, place, time, tempo, key), meter),
        el('div', { class: 'mu-bar-right' }, notes, mixer)),
      draw () {
        undo.disabled = v.ro || !v.undo.undoStack.length
        redo.disabled = v.ro || !v.undo.redoStack.length
        const now = v.playing ? 'stop' : 'play'
        if (play.dataset.now !== now) { play.dataset.now = now; play.replaceChildren(svg(icons[now])); play.title = v.playing ? $t('Stop (space)') : $t('Play (space)'); play.setAttribute('aria-label', v.playing ? $t('Stop') : $t('Play')) }
        rec.disabled = from.disabled = v.ro
        rec.setAttribute('aria-pressed', String(Boolean(v.recording)))
        loop.setAttribute('aria-pressed', String(v.song.loop))
        loop.disabled = v.ro
        click.setAttribute('aria-pressed', String(v.click))
        snapping.setAttribute('aria-pressed', String(v.snapping))
        notes.setAttribute('aria-pressed', String(shown === 'notes'))
        mixer.setAttribute('aria-pressed', String(shown === 'mixer'))
        typing.hidden = !v.typing
        key.textContent = $t('{NOTES} {isMajor, select, true {maj} other {{isMinor, select, true {min} other {{SCALES}}}}}', { NOTES: NOTES[v.song.key], SCALES: !(v.song.scale === 'major') && !(v.song.scale === 'minor') ? SCALES[v.song.scale][0].toLowerCase() : '', isMinor: !(v.song.scale === 'major') && v.song.scale === 'minor', isMajor: v.song.scale === 'major' })
        this.time()
      },
      time () {
        const at = v.playing ? v.engine.at() : v.at
        place.textContent = placeName(at, v.song)
        time.textContent = clockName(v.song.clock.seconds(at))
        const says = `${Math.round(v.song.clock.bpm(at) * 100) / 100} bpm · ${v.song.beats}/${v.song.beat}`
        if (tempo.textContent !== says) tempo.textContent = says
      },
      meter (x) { meter.firstChild.style.setProperty('--level', String(Math.min(1, toFader(20 * Math.log10(Math.max(1e-6, x)))))); meter.classList.toggle('over', x > 1) }
    }
  }
  function toNotes () {
    if (shown === 'notes') return showUnder(null)
    const id = [...v.picked.clips].find((c) => !v.clip(c).clip.source) || (v.track(v.picked.track)?.clips || []).find((c) => !c.source)?.id || editing || v.song.tracks.flatMap((t) => t.clips).find((c) => !c.source)?.id
    if (id && v.clip(id)) v.edit(id); else toast($t('Double-click an empty spot on an instrument track to add a clip first.'))
  }

  // How much a compressor is taking off, live.
  v.reduction = (track, effect) => {
    const [bar, says] = [el('i'), el('span', {}, $t('0 dB'))]
    const node = el('div', { class: 'mu-less', title: $t('Gain reduction') }, el('div', {}, bar), says)
    v.live.set(node, () => { const x = Math.min(0, v.engine.squeezed(track, effect)); bar.style.setProperty('--level', String(Math.min(1, -x / 24))); says.textContent = $t('{x} dB', { x: Math.round(x * 10) / 10 }) })
    return node
  }

  // ---- the keyboard ------------------------------------------------------------------------------------------------------------------------

  const typingIn = (e) => e.target.closest?.('input:not([type=range], [type=checkbox]), textarea, select, dialog, [contenteditable]')
  const onKey = (e) => {
    if (typingIn(e) || document.querySelector('.menu, dialog[open]')) return
    const mod = e.metaKey || e.ctrlKey
    if (v.typing && !mod) {
      const pitch = keyPitch(e, v.octave)
      if (pitch != null) { e.preventDefault(); if (!e.repeat) keyDown(pitch); return }
      if (e.key === 'z' || e.key === 'x') { v.octave = Math.max(0, Math.min(7, v.octave + (e.key === 'z' ? -1 : 1))); v.redrawPanel(); return }
    }
    const some = v.picked.clips.size > 0
    const nudge = (by) => { v.step(); ydoc.transact(() => { for (const id of v.picked.clips) setClip(ydoc, id, { start: Math.max(0, v.clip(id).clip.start + by) }) }) }
    const does = mod
      ? { z: () => (e.shiftKey ? v.undo.redo() : v.undo.undo()), y: () => v.undo.redo(), d: some && v.repeat, a: () => v.pick({ track: v.picked.track, clips: v.song.tracks.flatMap((t) => t.clips.map((c) => c.id)) }) }[e.key.toLowerCase()]
      : { ' ': () => v.play(), Enter: () => v.go(0), r: () => record(), c: () => { if (!v.ro) setSong(ydoc, { loop: !v.song.loop }) }, m: () => { v.click = v.engine.click = !v.click; remember('click', v.click); draw() }, k: () => { v.typing = !v.typing; draw(); v.redrawPanel() }, e: toNotes, x: () => showUnder(shown === 'mixer' ? null : 'mixer'), s: some && v.cut, 0: some && muteClips, Delete: some && v.arrange.remove, Backspace: some && v.arrange.remove, Escape: () => (some || v.picked.track ? v.pick({}) : showUnder(null)), ArrowLeft: () => (some && !v.ro ? nudge(-(v.arrange.grid() || 10)) : v.go(v.at - BEAT(v.song))), ArrowRight: () => (some && !v.ro ? nudge(v.arrange.grid() || 10) : v.go(v.at + BEAT(v.song))) }[e.key]
    if (!does) return
    if (e.target.matches?.('button') && (e.key === ' ' || e.key === 'Enter') && !e.target.closest('.mu-arrange')) return
    e.preventDefault()
    does()
  }
  const onKeyUp = (e) => { const pitch = keyPitch(e, v.octave); if (pitch != null) keyUp(pitch) }
  document.addEventListener('keydown', onKey)
  document.addEventListener('keyup', onKeyUp)
  const letAll = () => { for (const p of [...held.keys()]) keyUp(p) }
  window.addEventListener('blur', letAll)
  const onFiles = () => { v.files.lookAgain(); v.library.changed() }
  window.addEventListener('commonplace:files', onFiles)
  const seen = new ResizeObserver(() => { if (root.isConnected) v.arrange.draw() })
  seen.observe(root)

  const says = el('button', { type: 'button', class: 'mu-zoom', title: $t('Fit song to window'), onclick: () => v.arrange.fit() }, $t('Fit'))
  const tall = (by) => { v.tall = Math.max(44, Math.min(140, v.tall + by)); remember('tall', v.tall); draw() }
  const foot = [iconButton(icons.up, $t('Shorter tracks'), () => tall(-12)), iconButton(icons.down, $t('Taller tracks'), () => tall(12)), el('span', { class: 'sep' }), el('button', { type: 'button', class: 'tool', title: $t('Zoom out'), 'aria-label': $t('Zoom out'), onclick: () => { v.arrange.zoomTo(v.zoom / 1.35); remember('zoom', v.zoom) } }, '−'), says, el('button', { type: 'button', class: 'tool', title: $t('Zoom in'), 'aria-label': $t('Zoom in'), onclick: () => { v.arrange.zoomTo(v.zoom * 1.35); remember('zoom', v.zoom) } }, '+')]
  v.engine.set(v.song)
  v.library.draw()

  // ---- finished ------------------------------------------------------------------------------------------------------------------------------

  async function finished (only = null) {
    const song = readSong(ydoc)
    if (!song.end) throw new Error($t('This song is empty.'))
    await v.files.ready(song)
    return render(song, v.files, { only })
  }
  const wav = async (sound, bits = 24) => work('wav', { channels: channelsOf(sound), rate: sound.sampleRate, bits })
  async function exportAs (format) {
    if (format === 'mid') { const { writeMidi } = await import('@commonplace/music/midi'); const song = readSong(ydoc); return { payload: { bytes: writeMidi(song) }, note: song.tracks.some((t) => t.kind === 'audio') ? $t('without recordings, which MIDI can’t contain') : null } }
    if (format === 'dawproject') {
      const song = readSong(ydoc)
      const files = new Map()
      for (const { source } of song.tracks.flatMap((t) => t.clips)) {
        const f = source && !files.has(source) && v.files.file(source)
        if (!f) continue
        await f.loaded
        const src = f.buffer && (await cp.previewFile(source))?.src
        if (src) files.set(source, { name: v.nameOf(source), bytes: new Uint8Array(await (await fetch(src)).arrayBuffer()), rate: f.buffer.sampleRate, channels: f.buffer.numberOfChannels, seconds: f.buffer.duration })
      }
      const { writeDawProject } = await import('@commonplace/music/dawproject')
      return { payload: { bytes: await writeDawProject(song, files) }, note: $t('with its tracks, clips and levels, but not commonMusic’s instruments and effects') }
    }
    if (format === 'stems') {
      const { default: JSZip } = await import('jszip')
      const zip = new JSZip()
      const song = readSong(ydoc)
      for (const [i, t] of song.tracks.entries()) if (t.clips.length) zip.file(`${String(i + 1).padStart(2, '0')} ${t.name.replace(/[/\\:*?"<>|]+/g, '-')}.wav`, await wav(await finished(t.id)))
      return { payload: { bytes: await zip.generateAsync({ type: 'uint8array', compression: 'STORE' }) } }
    }
    const sound = await finished()
    if (format === 'wav') return { payload: { bytes: await wav(sound) } }
    const { encodeSound } = await import('./music-save.js')
    return { payload: { bytes: await encodeSound(sound, format) } }
  }
  async function keep () {
    toast($t('Exporting the song…'), null, { timeout: 60000 })
    try {
      const title = ydoc.getMap(META).get('title') || $t('Song')
      const { source, name } = await cp.musicTake(o.docId, `${title}.wav`, await wav(await finished()))
      toast($t('“{name}” saved next to the song', { name }), { label: $t('Open'), run: () => openFile(source) })
    } catch (err) { toast(cleanError(err)) }
  }
  async function measure () {
    try {
      const sound = await finished()
      const { lufs, peak } = await work('loudness', { channels: channelsOf(sound), rate: sound.sampleRate })
      const about = lufs === -Infinity ? $t('The song is silent.') : $t('{lufs} LUFS, peaks at {peak} dB. {isLufs2, select, true {Louder than streaming services’ target, so they’ll turn it down.} other {{isLufs, select, true {Quieter than most music on streaming services (about −14). A limiter on the master can raise it.} other {Close to streaming services’ target (−14).}}}}', { lufs: decimal(lufs), peak: peak.toFixed(1), isLufs: !(lufs > -11) && lufs < -17, isLufs2: lufs > -11 })
      toast(peak > 0 ? $t('{about} It clips in places, which causes distortion.', { about }) : about, null, { timeout: 12000 })
    } catch (err) { toast(cleanError(err)) }
  }

  return {
    v,
    root,
    draw,
    foot,
    exportAs,
    measure,
    keep,
    start () { v.begin?.(); v.begin = null },
    setEditable (on) { if (v.ro === !on) return; v.ro = !on; root.classList.toggle('read-only', v.ro); underHead.dataset.for = ''; v.library.draw(); draw(); if (on) this.start() },
    destroy () {
      v.gone = true
      cancelAnimationFrame(frame)
      v.recording?.sound?.stop()
      seen.disconnect()
      midi?.close()
      for (const name of ROOTS) ydoc.getMap(name).unobserve(onDoc)
      o.awareness?.off('change', people)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', letAll)
      window.removeEventListener('commonplace:files', onFiles)
      v.undo.destroy()
      v.engine.close()
      v.files.destroy()
      ctx.close()
    }
  }
}
