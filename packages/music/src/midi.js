// MIDI files (.mid), read and written: notes, tempo, time and names.
//
// A song from elsewhere is { tempo, beats, beat, key, scale, tempos: [{ at,
// bpm }], marks: [{ at, name }], tracks: [{ name, kind, sound, volume, pan,
// clips: [{ name, start, length, notes }] }] }, in our ticks; into.js puts one in a song.

import { $t } from '@commonplace/words'
import { TPQ, BAR } from './time.js'
import { playedNotes } from './model.js'

// The nearest of our sounds to each family of eight in General MIDI.
const FAMILIES = ['keys', 'bells', 'organ', 'nylon', 'bass', 'strings', 'strings', 'brass', 'whistle', 'whistle', 'lead', 'pad', 'haze', 'harp', 'bells', 'haze']
const PROGRAMS = { 0: 'keys', 6: 'tines', 25: 'steel', 26: 'steel', 32: 'upright', 38: 'acid', 39: 'growl', 46: 'harp', 52: 'choir', 53: 'choir', 54: 'choir', 80: 'chip' }
export const soundFor = (program) => PROGRAMS[program] || FAMILIES[program >> 3] || 'keys'
const PROGRAM_OF = { keys: 4, tines: 6, organ: 16, bells: 14, glass: 92, nylon: 24, steel: 25, harp: 46, strings: 48, bass: 33, acid: 38, sub: 39, growl: 39, upright: 32, lead: 81, whistle: 78, chip: 80, brass: 61, pad: 89, haze: 95, choir: 52, stab: 62 }

export function readMidi (bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at) => (at + 4 <= v.byteLength ? String.fromCharCode(...bytes.subarray(at, at + 4)) : '')
  let head = 0
  // (.rmi: the same, inside another file.)
  if (tag(0) === 'RIFF') { head = 12; while (head < v.byteLength && tag(head) !== 'MThd') head++ }
  if (tag(head) !== 'MThd') throw new Error($t('This isn’t a MIDI file.'))
  const division = v.getUint16(head + 12)
  if (division & 0x8000) throw new Error($t('This MIDI file uses SMPTE timing, which isn’t supported yet.'))
  const scale = TPQ / (division || TPQ)
  const song = { tempo: 120, beats: 4, beat: 4, key: 0, scale: 'major', tempos: [], marks: [], tracks: [] }
  let at = head + 8 + v.getUint32(head + 4)
  const words = new TextDecoder()
  while (at + 8 <= v.byteLength) {
    const end = Math.min(v.byteLength, at + 8 + v.getUint32(at + 4))
    if (tag(at) === 'MTrk') readTrack(at + 8, end)
    at = end
  }

  function readTrack (at, end) {
    const channels = new Map() // channel -> what's on it
    const on = (c) => { if (!channels.has(c)) channels.set(c, { program: 0, volume: null, pan: null, notes: [], held: new Map() }); return channels.get(c) }
    let [t, running, name] = [0, 0, '']
    const byte = () => (at < end ? bytes[at++] : 0)
    const count = () => { let n = 0; for (let i = 0; i < 4; i++) { const b = byte(); n = n * 128 + (b & 127); if (b < 128) break } return n }
    const off = (c, pitch) => { const held = c.held.get(pitch)?.shift(); if (held) c.notes.push({ at: held.at, length: Math.max(1, Math.round(t * scale) - held.at), pitch, velocity: held.velocity }) }
    while (at < end) {
      t += count()
      const now = Math.round(t * scale)
      let status = byte()
      if (status < 0x80) { at--; status = running } else if (status < 0xf0) running = status
      if (status === 0xff) {
        const what = byte()
        const size = count()
        const data = bytes.subarray(at, Math.min(end, at + size))
        at += size
        if (what === 0x2f) break
        if (what === 3 && !name) name = words.decode(data).trim()
        if (what === 6) song.marks.push({ at: now, name: words.decode(data).trim() })
        if (what === 0x51 && size === 3) { const bpm = Math.round((6e9 / ((data[0] << 16) | (data[1] << 8) | data[2]))) / 100; if (now === 0) song.tempo = bpm; else song.tempos.push({ at: now, bpm }) }
        if (what === 0x58 && size >= 2 && now === 0) { song.beats = Math.max(1, Math.min(16, data[0])); song.beat = [2, 4, 8, 16].includes(2 ** data[1]) ? 2 ** data[1] : 4 }
        if (what === 0x59 && size === 2) { const sharps = data[0] > 127 ? data[0] - 256 : data[0]; song.scale = data[1] ? 'minor' : 'major'; song.key = (((sharps * 7 + (data[1] ? 9 : 0)) % 12) + 12) % 12 }
        continue
      }
      if (status === 0xf0 || status === 0xf7) { at += count(); continue }
      const [kind, channel] = [status >> 4, on(status & 15)]
      if (kind === 9 || kind === 8) {
        const [pitch, velocity] = [byte() & 127, byte() & 127]
        if (kind === 9 && velocity) { if (!channel.held.has(pitch)) channel.held.set(pitch, []); channel.held.get(pitch).push({ at: now, velocity }) } else off(channel, pitch)
      } else if (kind === 12) channel.program = byte() & 127
      else if (kind === 13) byte()
      else {
        const [a, b] = [byte(), byte()]
        if (kind === 11 && a === 7 && channel.volume == null) channel.volume = b
        if (kind === 11 && a === 10 && channel.pan == null) channel.pan = b
      }
    }
    for (const [n, c] of [...channels].sort((a, b) => a[0] - b[0])) {
      for (const pitch of c.held.keys()) while (c.held.get(pitch).length) off(c, pitch)
      if (!c.notes.length) continue
      const drums = n === 9
      const bar = BAR(song)
      const start = Math.floor(Math.min(...c.notes.map((x) => x.at)) / bar) * bar
      const last = Math.max(...c.notes.map((x) => x.at + x.length))
      song.tracks.push({
        name: name || '', kind: drums ? 'drums' : 'notes', sound: drums ? 'kit-round' : soundFor(c.program),
        volume: c.volume == null ? 0 : c.volume ? Math.round(400 * Math.log10(c.volume / 100)) / 10 : -60, pan: c.pan == null ? 0 : Math.round(((c.pan - 64) / 63) * 20) / 20,
        clips: [{ name: name || '', start, length: Math.max(bar, Math.ceil((last - start) / bar) * bar), notes: c.notes.map((x) => ({ ...x, at: x.at - start })) }]
      })
    }
  }
  return song
}

export function writeMidi (song) {
  const chunks = []
  const encode = new TextEncoder()
  const vlq = (n) => { const out = [n & 127]; while ((n >>= 7)) out.unshift((n & 127) | 128); return out }
  const meta = (what, data) => [0xff, what, ...vlq(data.length), ...data]
  const track = (events) => {
    // (What ends goes before what starts at the same moment.)
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    const out = []
    let was = 0
    for (const [at, , data] of events) { out.push(...vlq(Math.max(0, at - was))); for (const b of data) out.push(b); was = Math.max(was, at) }
    out.push(0, 0xff, 0x2f, 0)
    const head = new Uint8Array(8)
    head.set(encode.encode('MTrk'))
    new DataView(head.buffer).setUint32(4, out.length)
    chunks.push(head, Uint8Array.from(out))
  }
  const beat = (bpm) => { const us = Math.min(0xffffff, Math.round(6e7 / bpm)); return meta(0x51, [us >> 16, (us >> 8) & 255, us & 255]) }
  // Sharps (or flats) of its key, counted round the circle of fifths.
  const minor = ['minor', 'dorian', 'phrygian', 'harmonic', 'blues'].includes(song.scale)
  const fifths = ((((song.key + (minor ? 3 : 0)) * 7) % 12) + 12) % 12
  const sharps = fifths > 6 ? fifths - 12 : fifths
  track([
    [0, 0, meta(0x58, [song.beats, Math.log2(song.beat), 24, 8])], [0, 0, meta(0x59, [sharps & 255, minor ? 1 : 0])], [0, 0, beat(song.tempo)],
    ...song.tempos.map((c) => [c.at, 0, beat(c.bpm)]), ...song.marks.map((m) => [m.at, 0, meta(6, [...encode.encode(m.name)])])
  ])
  const tracks = song.tracks.filter((t) => t.kind === 'notes' || t.kind === 'drums')
  let free = 0
  for (const t of tracks) {
    const n = t.kind === 'drums' ? 9 : (free === 9 ? ++free : free) % 16
    if (t.kind !== 'drums') free++
    const events = [
      [0, 0, meta(3, [...encode.encode(t.name)])],
      ...(t.kind === 'drums' ? [] : [[0, 1, [0xc0 | n, PROGRAM_OF[t.soundId] ?? 0]]]),
      [0, 1, [0xb0 | n, 7, t.volume <= -60 ? 0 : Math.max(0, Math.min(127, Math.round(100 * 10 ** (t.volume / 40))))]], [0, 1, [0xb0 | n, 10, Math.round(64 + t.pan * 63)]]
    ]
    for (const c of t.clips) if (!c.mute && !c.source) for (const x of playedNotes(c)) { const at = Math.round(x.at); events.push([at, 3, [0x90 | n, x.pitch, x.velocity]], [at + Math.max(1, Math.round(x.length)), 2, [0x80 | n, x.pitch, 64]]) }
    track(events)
  }
  const head = new Uint8Array(14)
  head.set(encode.encode('MThd'))
  const v = new DataView(head.buffer)
  v.setUint32(4, 6); v.setUint16(8, 1); v.setUint16(10, tracks.length + 1); v.setUint16(12, TPQ)
  return concat([head, ...chunks])
}
export function concat (parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}
