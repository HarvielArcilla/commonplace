// commonMusic: a song, as tracks of clips. Everything is a shared value with
// a name of its own, so two people changing different things both count, and
// what's heard is worked out from them on each computer. No DOM code.
//
// Times are in ticks (time.js), but within a recording: whole microseconds
// of it.
//
//   ydoc.getMap('music')         tempo, beats and beat (4/4), key (0..11),
//                                scale, swing (0..1), loop, loopFrom, loopTo
//   ydoc.getMap('music.tempo')   '<tick>': the tempo from there on
//   ydoc.getMap('music.marks')   '<tick>': what the part from there is called
//   ydoc.getMap('music.tracks')  '<id>.<field>': kind (KINDS), name, order,
//                                color, volume (dB), pan (-1..1), mute, solo,
//                                room and echo (how much goes to each, 0..1),
//                                out (a bus it goes through), sound (one of
//                                sounds.js, or 'file'), source and preset
//                                (a sound from a file), 'p-<name>' (a change
//                                to its sound). 'master' is always there.
//   ydoc.getMap('music.effects') '<id>.<field>': track, type (EFFECTS), order,
//                                off, and its own settings
//   ydoc.getMap('music.clips')   '<id>.<field>': track, start, name, color,
//                                mute, and
//     of notes:  length; every (what repeats, when it's shorter); from (what
//                is cut off its beginning)
//     recorded:  source, in, out, gain (dB), fadeIn, fadeOut, pitch
//                (semitones), bpm (its own tempo, to follow the song's),
//                backwards, set and take (takes.js: 'music.takes')
//   ydoc.getMap('music.notes')   '<clip>.<note>': [at, length, pitch,
//                                velocity]. A drum's note is named by where it
//                                is, so two people adding one add one.
//   ydoc.getMap('music.curves')  '<track>.<what>.<tick>': a value that
//                                changes over the song (CURVES)

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import { gather, put, drop, inOrder, reorder } from '@commonplace/core/fields'
import { TPQ, BAR, clockOf } from './time.js'
import { SCALES } from './theory.js'
import { SOUNDS, EFFECTS, soundOf, readParams, readEffect } from './sounds.js'

export const SONG = 'music'
export const TEMPO = 'music.tempo'
export const MARKS = 'music.marks'
export const TRACKS = 'music.tracks'
export const FX = 'music.effects'
export const CLIPS = 'music.clips'
export const NOTES = 'music.notes'
export const CURVES = 'music.curves'
export const TAKES = 'music.takes'
export const ROOTS = [SONG, TEMPO, MARKS, TRACKS, FX, CLIPS, NOTES, CURVES, TAKES]

export const MASTER = 'master'
export const KINDS = { notes: $t('Instrument'), drums: $t('Drums'), audio: $t('Recording'), bus: $t('Bus') }
export const COLORS = ['#7fc4a4', '#7fa3d6', '#d3a95c', '#c98ab8', '#d98a6c', '#8fb7bd', '#a9b665', '#a893d8']
export const SILENT = -60 // as quiet as a fader goes: nothing
// What can change over the song: [name, least, most, what it is without].
export const CURVE_OF = { volume: [$t('Volume'), SILENT, 6, 0], pan: [$t('sound|Pan'), -1, 1, 0], cutoff: [$t('Filter'), 0, 1, 1], room: [$t('Reverb'), 0, 1, 0], echo: [$t('Echo'), 0, 1, 0] }

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const num = (x, or, lo = -Infinity, hi = Infinity) => clamp(Number.isFinite(x) ? x : or, lo, hi)
const tick = (x, or = 0) => Math.round(num(x, or, 0, 1e9))
export const gainOf = (db) => (db <= SILENT ? 0 : 10 ** (db / 20))

// ---- reading ----------------------------------------------------------------------------------

export function readSettings (ydoc) {
  const m = ydoc.getMap(SONG)
  const beat = [2, 4, 8, 16].includes(m.get('beat')) ? m.get('beat') : 4
  const s = {
    tempo: num(m.get('tempo'), 120, 20, 400), beats: Math.round(num(m.get('beats'), 4, 1, 16)), beat,
    key: Math.round(num(m.get('key'), 0, 0, 11)), scale: SCALES[m.get('scale')] ? m.get('scale') : 'major',
    swing: num(m.get('swing'), 0, 0, 1), loop: m.get('loop') === true, loopFrom: tick(m.get('loopFrom'))
  }
  s.loopTo = Math.max(s.loopFrom + TPQ / 4, tick(m.get('loopTo'), s.loopFrom + BAR(s) * 4))
  s.tempos = numbered(ydoc.getMap(TEMPO)).filter((c) => Number.isFinite(c.value)).map((c) => ({ at: c.at, bpm: clamp(c.value, 20, 400) }))
  s.marks = numbered(ydoc.getMap(MARKS)).map((c) => ({ at: c.at, name: String(c.value) }))
  s.clock = clockOf(s.tempo, s.tempos)
  return s
}
const numbered = (map) => [...map.entries()].map(([k, value]) => ({ at: Number(k), value })).filter((c) => Number.isInteger(c.at) && c.at >= 0).sort((a, b) => a.at - b.at)

function readTrack (id, f, i) {
  const kind = id === MASTER ? 'bus' : KINDS[f.kind] ? f.kind : 'notes'
  const sound = kind === 'drums' || kind === 'notes' ? soundOf(f.sound, kind) : null
  return {
    id, kind, sound, soundId: sound && Object.keys(SOUNDS).find((k) => SOUNDS[k] === sound), name: f.name || (id === MASTER ? $t('Master') : KINDS[kind]), order: num(f.order, 0), color: /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : COLORS[i % COLORS.length],
    volume: num(f.volume, 0, SILENT, 6), pan: num(f.pan, 0, -1, 1), mute: f.mute === true, solo: f.solo === true, room: num(f.room, 0, 0, 1), echo: num(f.echo, 0, 0, 1), out: f.out || '',
    source: f.source || '', preset: Math.round(num(f.preset, 0, 0)), params: sound ? readParams(sound, f) : {}, effects: [], clips: [], curves: {}
  }
}

const lengthInTicks = (clock, start, us) => Math.max(1, clock.ticks(clock.seconds(start) + us / 1e6) - start)
function readClip (id, f, notes, song) {
  const c = { id, track: f.track, start: tick(f.start), name: f.name || '', color: f.color || null, mute: f.mute === true }
  if (f.source) {
    const from = tick(f.in)
    const out = Math.max(from + 1000, tick(f.out, from + 1e6))
    const bpm = num(f.bpm, 0, 0, 400)
    // How many times faster than recorded it goes.
    const speed = bpm ? clamp(song.clock.bpm(c.start) / bpm, 0.25, 4) : 1
    const lasts = (out - from) / speed
    const fadeIn = Math.min(tick(f.fadeIn), lasts)
    return { ...c, source: f.source, in: from, out, bpm, speed, lasts, gain: num(f.gain, 0, SILENT, 12), pitch: Math.round(num(f.pitch, 0, -24, 24)), backwards: f.backwards === true, set: f.set || null, take: f.take || null, fadeIn, fadeOut: Math.min(tick(f.fadeOut), lasts - fadeIn), length: lengthInTicks(song.clock, c.start, lasts) }
  }
  const length = Math.max(1, tick(f.length, BAR(song)))
  const every = tick(f.every)
  return { ...c, length, every: every >= TPQ / 8 ? every : 0, from: tick(f.from), notes: notes.get(id) || [] }
}

export function readNotes (ydoc) {
  const out = new Map()
  for (const [key, v] of ydoc.getMap(NOTES).entries()) {
    const dot = key.indexOf('.')
    if (dot < 1 || !Array.isArray(v) || !v.every(Number.isFinite)) continue
    const clip = key.slice(0, dot)
    let list = out.get(clip)
    if (!list) out.set(clip, (list = []))
    list.push({ id: key.slice(dot + 1), at: Math.max(0, v[0]), length: Math.max(1, v[1]), pitch: clamp(Math.round(v[2]), 0, 127), velocity: clamp(Math.round(v[3] ?? 100), 1, 127) })
  }
  for (const list of out.values()) list.sort((a, b) => a.at - b.at || a.pitch - b.pitch)
  return out
}

// The whole song: its settings, tracks: [in order], and master.
export function readSong (ydoc) {
  const song = readSettings(ydoc)
  const records = gather(ydoc.getMap(TRACKS))
  const master = readTrack(MASTER, records.get(MASTER) || {}, 0)
  const tracks = [...records].filter(([id, f]) => id !== MASTER && f.kind).map(([id, f]) => ({ id, order: num(f.order, 0), f }))
  song.tracks = inOrder(tracks).map(({ id, f }, i) => readTrack(id, f, i))
  song.master = master
  const by = new Map([...song.tracks, master].map((t) => [t.id, t]))
  const notes = readNotes(ydoc)
  for (const [id, f] of gather(ydoc.getMap(CLIPS), 'track')) by.get(f.track)?.clips.push(readClip(id, f, notes, song))
  for (const [id, f] of gather(ydoc.getMap(FX), 'track')) if (EFFECTS[f.type]) by.get(f.track)?.effects.push({ id, type: f.type, order: num(f.order, 0), off: f.off === true, ...readEffect(f) })
  for (const [key, value] of ydoc.getMap(CURVES).entries()) {
    const [track, what, at] = key.split('.')
    const c = CURVE_OF[what]
    if (c && by.has(track) && Number.isFinite(value) && Number.isInteger(Number(at))) (by.get(track).curves[what] ||= []).push({ at: Number(at), value: clamp(value, c[1], c[2]) })
  }
  for (const t of by.values()) {
    // (A bus goes only to everything, so nothing goes round in a circle.)
    if (t.kind === 'bus' || by.get(t.out)?.kind !== 'bus') t.out = MASTER
    t.clips.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))
    inOrder(t.effects)
    for (const list of Object.values(t.curves)) list.sort((a, b) => a.at - b.at)
  }
  song.end = Math.max(0, ...song.tracks.flatMap((t) => t.clips.map((c) => c.start + c.length)))
  return song
}

// A curve's value somewhere: straight from one point to the next.
export function valueAt (points, at) {
  const i = points.findIndex((p) => p.at > at)
  if (i === 0) return points[0].value
  if (i < 0) return points.at(-1).value
  const [a, b] = [points[i - 1], points[i]]
  return a.value + ((b.value - a.value) * (at - a.at)) / (b.at - a.at)
}

// A clip's notes as they're played, repeats and all: [{ at (in the song),
// length, pitch, velocity, id }]. What sticks out at the end is cut off.
export function playedNotes (clip) {
  const out = []
  const body = clip.every || clip.from + clip.length + 1 // (all of it, once)
  for (let round = 0; round * body < clip.length + clip.from && round < 10000; round++) {
    const shift = round * body - clip.from
    for (const n of clip.notes) {
      if (n.at >= body) continue
      const at = n.at + shift
      if (at < 0 || at >= clip.length) continue
      out.push({ id: n.id, at: clip.start + at, length: Math.min(n.length, clip.length - at, clip.every ? body - n.at : Infinity), pitch: n.pitch, velocity: n.velocity })
    }
  }
  return out
}

// ---- changing ---------------------------------------------------------------------------------

export const setSong = (ydoc, fields) => { const m = ydoc.getMap(SONG); ydoc.transact(() => { for (const [k, v] of Object.entries(fields)) if (m.get(k) !== v) m.set(k, v) }) }
// tempo: null takes the change out.
export function setTempoAt (ydoc, at, bpm) { if (at <= 0) { if (bpm) setSong(ydoc, { tempo: bpm }) } else bpm ? ydoc.getMap(TEMPO).set(String(Math.round(at)), clamp(bpm, 20, 400)) : ydoc.getMap(TEMPO).delete(String(Math.round(at))) }
export function setMark (ydoc, at, name) { const k = String(Math.round(at)); name ? ydoc.getMap(MARKS).set(k, name) : ydoc.getMap(MARKS).delete(k) }

export function addTrack (ydoc, kind, fields = {}) {
  const id = newId()
  ydoc.transact(() => {
    const { tracks } = readSong(ydoc)
    const used = tracks.map((t) => t.color)
    const color = COLORS.find((c) => !used.includes(c)) || COLORS[tracks.length % COLORS.length]
    const sound = kind === 'notes' ? 'keys' : kind === 'drums' ? 'kit-round' : null
    const name = SOUNDS[fields.sound || sound]?.name || (kind === 'bus' ? $t('Bus {filterCount}', { filterCount: tracks.filter((t) => t.kind === 'bus').length + 1 }) : $t('Recording'))
    put(ydoc.getMap(TRACKS), id, { kind, order: (tracks.at(-1)?.order ?? -1) + 1, color, name, sound, ...fields })
  })
  return id
}
export const setTrack = (ydoc, id, fields) => ydoc.transact(() => put(ydoc.getMap(TRACKS), id, fields))
// Another sound: the changes made to the one before go with it.
export function setSound (ydoc, id, sound, more = {}) {
  const map = ydoc.getMap(TRACKS)
  ydoc.transact(() => {
    const was = SOUNDS[map.get(`${id}.sound`)]
    for (const k of [...map.keys()]) if (k.startsWith(`${id}.p-`)) map.delete(k)
    const named = map.get(`${id}.name`)
    const rename = SOUNDS[sound] && (!named || named === was?.name) ? { name: SOUNDS[sound].name } : {}
    put(map, id, { sound, source: null, preset: null, ...rename, ...more })
  })
}
export const setParam = (ydoc, id, name, value) => put(ydoc.getMap(TRACKS), id, { [`p-${name}`]: value })
export function removeTrack (ydoc, id) {
  if (id === MASTER) return
  ydoc.transact(() => {
    const t = readSong(ydoc).tracks.find((x) => x.id === id)
    for (const c of t?.clips || []) removeClip(ydoc, c.id)
    for (const e of t?.effects || []) drop(ydoc.getMap(FX), e.id)
    drop(ydoc.getMap(CURVES), id)
    drop(ydoc.getMap(TRACKS), id)
  })
}
export const moveTrack = (ydoc, id, before) => ydoc.transact(() => reorder(ydoc.getMap(TRACKS), readSong(ydoc).tracks, id, before))
export function copyTrack (ydoc, id) {
  const made = newId()
  const { tracks } = readSong(ydoc)
  const i = tracks.findIndex((x) => x.id === id)
  if (i < 0) return null
  ydoc.transact(() => {
    const [t, fields, effects] = [tracks[i], gather(ydoc.getMap(TRACKS)).get(id), gather(ydoc.getMap(FX))]
    put(ydoc.getMap(TRACKS), made, { ...fields, name: `${t.name} copy` })
    for (const e of t.effects) put(ydoc.getMap(FX), newId(), { ...effects.get(e.id), track: made })
    for (const c of t.clips) copyClip(ydoc, c.id, { track: made })
    const curves = ydoc.getMap(CURVES)
    for (const [k, v] of [...curves.entries()]) if (k.startsWith(`${id}.`)) curves.set(made + k.slice(id.length), v)
    moveTrack(ydoc, made, tracks[i + 1]?.id ?? null)
  })
  return made
}

export function addEffect (ydoc, track, type, fields = {}) {
  const id = newId()
  const last = [...gather(ydoc.getMap(FX), 'track').values()].filter((e) => e.track === track).reduce((n, e) => Math.max(n, num(e.order, 0)), -1)
  ydoc.transact(() => put(ydoc.getMap(FX), id, { track, type, order: last + 1, ...fields }))
  return id
}
export const setEffect = (ydoc, id, fields) => ydoc.transact(() => put(ydoc.getMap(FX), id, fields))
export const removeEffect = (ydoc, id) => ydoc.transact(() => drop(ydoc.getMap(FX), id))
export const moveEffect = (ydoc, track, id, before) => ydoc.transact(() => reorder(ydoc.getMap(FX), track.effects, id, before))

// notes: [{ at, length, pitch, velocity }]
export function addClip (ydoc, track, fields, notes = []) {
  const id = newId()
  ydoc.transact(() => { put(ydoc.getMap(CLIPS), id, { ...fields, track, start: Math.max(0, Math.round(fields.start || 0)) }); addNotes(ydoc, id, notes) })
  return id
}
export const setClip = (ydoc, id, fields) => ydoc.transact(() => put(ydoc.getMap(CLIPS), id, fields))
export function removeClip (ydoc, id) { ydoc.transact(() => { drop(ydoc.getMap(CLIPS), id); drop(ydoc.getMap(NOTES), id) }) }
export function copyClip (ydoc, id, fields) {
  const made = newId()
  ydoc.transact(() => {
    put(ydoc.getMap(CLIPS), made, { ...gather(ydoc.getMap(CLIPS)).get(id), ...fields })
    const notes = ydoc.getMap(NOTES)
    for (const [k, v] of [...notes.entries()]) if (k.startsWith(`${id}.`)) notes.set(made + k.slice(id.length), v)
  })
  return made
}

const findClip = (ydoc, id) => { for (const t of readSong(ydoc).tracks) { const clip = t.clips.find((c) => c.id === id); if (clip) return { clip, track: t } } return null }
// Cut in two at a place in the song. Returns the second one's id.
export function splitClip (ydoc, id, at) {
  const { clip } = findClip(ydoc, id) || {}
  const into = clip ? Math.round(at) - clip.start : 0
  if (!clip || into < 1 || into >= clip.length) return null
  let made = null
  ydoc.transact(() => {
    if (clip.source) {
      const { clock } = readSettings(ydoc)
      const us = Math.round((clock.seconds(clip.start + into) - clock.seconds(clip.start)) * 1e6 * clip.speed)
      const cut = clip.backwards ? clip.out - us : clip.in + us
      made = copyClip(ydoc, id, { start: clip.start + into, fadeIn: null, ...(clip.backwards ? { out: cut } : { in: cut }) })
      setClip(ydoc, id, { fadeOut: null, ...(clip.backwards ? { in: cut } : { out: cut }) })
    } else {
      made = copyClip(ydoc, id, { start: clip.start + into, length: clip.length - into, from: clip.every ? (clip.from + into) % clip.every : clip.from + into })
      setClip(ydoc, id, { length: into })
    }
  })
  return made
}
// Where the edges of a clip go: start (keeping what's in it where it is) and
// length, in ticks.
export function trimClip (ydoc, id, { start, end }) {
  const { clip } = findClip(ydoc, id) || {}
  if (!clip) return
  const song = readSettings(ydoc)
  const [from, to] = [Math.max(0, Math.round(start ?? clip.start)), Math.round(end ?? clip.start + clip.length)]
  if (to - from < 1) return
  if (clip.source) {
    const us = (a, b) => Math.round((song.clock.seconds(b) - song.clock.seconds(a)) * 1e6 * clip.speed)
    const [head, tail] = [start == null ? 0 : us(clip.start, from), end == null ? 0 : us(clip.start + clip.length, to)]
    const next = clip.backwards ? { in: Math.max(0, clip.in - tail), out: clip.out - head } : { in: Math.max(0, clip.in + head), out: clip.out + tail }
    if (next.out - next.in >= 10000) setClip(ydoc, id, { start: from, ...next })
    return
  }
  const cut = from - clip.start
  const body = clip.every || 0
  const kept = clip.from + cut
  // (Pulled out to the left: more of what was cut off, or an empty beginning.)
  if (kept < 0 && !body) {
    const notes = ydoc.getMap(NOTES)
    ydoc.transact(() => { for (const n of clip.notes) notes.set(`${id}.${n.id}`, [n.at - kept, n.length, n.pitch, n.velocity]); setClip(ydoc, id, { start: from, length: to - from, from: 0 }) })
  } else setClip(ydoc, id, { start: from, length: to - from, from: body ? ((kept % body) + body) % body : kept })
}

// ---- notes --------------------------------------------------------------------------------------

export const drumId = (at, pitch) => `${Math.round(at)}-${pitch}`
export function addNotes (ydoc, clip, notes) {
  const map = ydoc.getMap(NOTES)
  const ids = []
  ydoc.transact(() => { for (const n of notes) { const id = n.id || newId(); ids.push(id); map.set(`${clip}.${id}`, [Math.round(n.at), Math.max(1, Math.round(n.length)), n.pitch, n.velocity ?? 100]) } })
  return ids
}
export const setNotes = addNotes
export const removeNotes = (ydoc, clip, ids) => ydoc.transact(() => { for (const id of ids) ydoc.getMap(NOTES).delete(`${clip}.${id}`) })
// One drum on or off at a step. Named by its place, so it's there once.
export function toggleStep (ydoc, clip, at, pitch, on, velocity = 100) {
  const { notes = [] } = findClip(ydoc, clip)?.clip || {}
  const here = notes.filter((n) => n.pitch === pitch && Math.abs(n.at - at) < TPQ / 16)
  ydoc.transact(() => {
    removeNotes(ydoc, clip, here.map((n) => n.id))
    if (on) addNotes(ydoc, clip, [{ id: drumId(at, pitch), at, length: TPQ / 4, pitch, velocity }])
  })
}

export function setCurvePoint (ydoc, track, what, at, value) {
  const c = CURVE_OF[what]
  const key = `${track}.${what}.${Math.max(0, Math.round(at))}`
  value == null ? ydoc.getMap(CURVES).delete(key) : ydoc.getMap(CURVES).set(key, clamp(value, c[1], c[2]))
}
export const removeCurve = (ydoc, track, what) => { const m = ydoc.getMap(CURVES); ydoc.transact(() => { for (const k of [...m.keys()]) if (k.startsWith(`${track}.${what}.`)) m.delete(k) }) }

// ---- for the Drive ---------------------------------------------------------------------------------

export function preview (ydoc) {
  const s = readSong(ydoc)
  return s.tracks.length ? `${s.tracks.map((t) => t.name).slice(0, 6).join(', ')}. ${Math.round(s.tempo)} bpm` : $t('Empty song')
}
// The arrangement, small: [[color, [from, to] ...]], each 0..1 along it.
export function thumbnail (ydoc) {
  const s = readSong(ydoc)
  const end = Math.max(s.end, BAR(s) * 4)
  const at = (t) => Math.round((t / end) * 1000) / 1000
  return { rows: s.tracks.slice(0, 7).map((t) => [t.color, t.clips.slice(0, 24).map((c) => [at(c.start), at(c.start + c.length)])]) }
}
