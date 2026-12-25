// commonMusic (packages/music): songs as shared values, musical time, and
// the files other programs keep music in.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import * as m from '@commonplace/music/model'
import { TPQ, BAR, clockOf, swung, placeName } from '@commonplace/music/time'
import * as t from '@commonplace/music/theory'
import { eventsOf, between, heard } from '@commonplace/music/play'
import { reshape, tempoOf } from '@commonplace/music/stretch'
import { writeWav, readAiff, loudnessOf } from '@commonplace/music/wav'
import { readMidi, writeMidi } from '@commonplace/music/midi'
import { readMusicXml } from '@commonplace/music/musicxml'
import { writeDawProject, readDawProject } from '@commonplace/music/dawproject'
import { readSoundFont } from '@commonplace/music/sf2'
import { putInSong } from '@commonplace/music/into'
import { PATTERNS } from '@commonplace/music/patterns'
import { musicApp } from '@commonplace/music'

const two = () => { const a = new Y.Doc(); const b = new Y.Doc(); return [a, b, () => { Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); Y.applyUpdate(b, Y.encodeStateAsUpdate(a)) }] }
const note = (at, pitch, length = TPQ, velocity = 100) => ({ at, pitch, length, velocity })
const plain = (song) => JSON.parse(JSON.stringify(song))

test('two people on one song: different things both count, the same drum is one', () => {
  const [a, b, sync] = two()
  const track = m.addTrack(a, 'drums')
  const clip = m.addClip(a, track, { start: 0, length: 1920 })
  sync()
  m.toggleStep(a, clip, 480, 36, true)
  m.toggleStep(b, clip, 480, 36, true)
  m.toggleStep(b, clip, 960, 38, true)
  m.setTrack(a, track, { volume: -6 })
  m.setTrack(b, track, { pan: 0.5, mute: true })
  m.setClip(a, clip, { start: 1920 })
  m.setClip(b, clip, { length: 3840, every: 1920 })
  sync()
  const [x, y] = [m.readSong(a), m.readSong(b)]
  assert.deepEqual(plain(x), plain(y))
  const [only] = x.tracks
  assert.deepEqual([only.volume, only.pan, only.mute, only.clips[0].start, only.clips[0].every], [-6, 0.5, true, 1920, 1920])
  assert.deepEqual(only.clips[0].notes.map((n) => n.pitch), [36, 38])
  // One takes the track out while the other changes it: it stays out.
  m.removeTrack(a, track)
  m.setTrack(b, track, { volume: 3 })
  m.setClip(b, clip, { name: 'Late' })
  sync()
  assert.equal(m.readSong(a).tracks.length, 0)
  assert.deepEqual(plain(m.readSong(a)), plain(m.readSong(b)))
})

test('tracks: order, copying with everything on it, and another sound', () => {
  const d = new Y.Doc()
  const [a, b, c] = ['notes', 'audio', 'bus'].map((k) => m.addTrack(d, k))
  m.moveTrack(d, c, a)
  assert.deepEqual(m.readSong(d).tracks.map((x) => x.id), [c, a, b])
  m.addClip(d, a, { start: 0, length: 960 }, [note(0, 60)])
  m.addEffect(d, a, 'echo', { mix: 0.5 })
  m.setCurvePoint(d, a, 'volume', 0, -10)
  m.setTrack(d, a, { out: c })
  m.setParam(d, a, 'decay', 1)
  const copy = m.copyTrack(d, a)
  const song = m.readSong(d)
  assert.deepEqual(song.tracks.map((x) => x.id), [c, a, copy, b])
  const [was, now] = [song.tracks[1], song.tracks[2]]
  assert.deepEqual([now.clips[0].notes, now.effects[0].is, now.curves, now.out, now.params], [was.clips[0].notes, was.effects[0].is, was.curves, c, was.params])
  m.setSound(d, a, 'acid')
  const after = m.readSong(d).tracks[1]
  assert.deepEqual([after.name, after.params.decay, after.soundId], ['Acid bass', 0.3, 'acid'])
  m.setTrack(d, c, { out: a })
  assert.equal(m.readSong(d).tracks[0].out, 'master', 'a bus goes nowhere but the end')
})

test('what repeats, what’s cut, and what’s heard', () => {
  const d = new Y.Doc()
  const track = m.addTrack(d, 'notes')
  const id = m.addClip(d, track, { start: 960, length: 3 * 480, every: 480 }, [note(0, 60, 240), note(360, 62, 480)])
  const played = () => m.readSong(d).tracks[0].clips.flatMap((c) => m.playedNotes(c)).map((n) => [n.at, n.length, n.pitch])
  const whole = [[960, 240, 60], [1320, 120, 62], [1440, 240, 60], [1800, 120, 62], [1920, 240, 60], [2280, 120, 62]]
  assert.deepEqual(played(), whole)
  // Cut anywhere, it sounds the same (but for a note cut in two).
  assert.ok(m.splitClip(d, id, 1440 + 300))
  assert.deepEqual(played(), whole)
  assert.equal(m.splitClip(d, id, 0), null)
  const [first, second] = m.readSong(d).tracks[0].clips
  m.trimClip(d, first.id, { start: 1200 })
  assert.deepEqual(played().slice(0, 2), [[1320, 120, 62], [1440, 240, 60]])
  m.trimClip(d, second.id, { end: 1920 })
  assert.deepEqual(played().at(-1), [1800, 120, 62])

  const events = eventsOf(m.readSong(d).tracks[0], m.readSong(d))
  assert.deepEqual(events.map((e) => e.at), [1.375, 1.5, 1.875])
  assert.deepEqual([between(events, 1.4, 1.875).length, between(events, 1.5, 1.876).length, between(events, 9, 10).length], [1, 2, 0])

  const bus = m.addTrack(d, 'bus')
  const other = m.addTrack(d, 'notes')
  m.setTrack(d, track, { out: bus, solo: true })
  assert.deepEqual([...heard(m.readSong(d))].sort(), [track, bus, 'master'].sort())
  m.setTrack(d, track, { solo: false, mute: true })
  assert.deepEqual([...heard(m.readSong(d))].sort(), [other, bus, 'master'].sort())
})

test('a recording: cut, trimmed, turned round, and kept to the beat', () => {
  const d = new Y.Doc()
  const track = m.addTrack(d, 'audio')
  const id = m.addClip(d, track, { source: 'x', start: 0, in: 1e6, out: 5e6 })
  const clips = () => m.readSong(d).tracks[0].clips
  assert.equal(clips()[0].length, 4 * 2 * TPQ)
  m.splitClip(d, id, 2 * TPQ)
  assert.deepEqual(clips().map((c) => [c.start, c.in, c.out]), [[0, 1e6, 2e6], [960, 2e6, 5e6]])
  m.setClip(d, id, { backwards: true })
  m.splitClip(d, id, TPQ)
  assert.deepEqual(clips().slice(0, 2).map((c) => [c.start, c.in, c.out]), [[0, 1.5e6, 2e6], [480, 1e6, 1.5e6]])
  m.setSong(d, { tempo: 60 })
  assert.equal(clips()[2].length, 3 * TPQ)
  m.setClip(d, clips()[2].id, { bpm: 120 })
  assert.deepEqual([clips()[2].speed, clips()[2].length], [0.5, 6 * TPQ], 'at half its own tempo it takes twice as long')
  m.trimClip(d, clips()[2].id, { start: 960 + TPQ })
  assert.equal(clips()[2].in, 2.5e6)
})

test('musical time: tempo changes, swing, and names of places', () => {
  const clock = clockOf(120, [{ at: 960, bpm: 60 }, { at: 1920, bpm: 240 }])
  assert.deepEqual([clock.seconds(960), clock.seconds(1920), clock.seconds(2400), clock.bpm(959), clock.bpm(960)], [1, 3, 3.25, 120, 60])
  for (const x of [0, 100, 960, 1500, 1920, 9999]) assert.ok(Math.abs(clock.ticks(clock.seconds(x)) - x) < 1e-6)
  assert.deepEqual([swung(0, 1), Math.round(swung(120, 1)), swung(240, 1), swung(120, 0)], [0, 160, 240, 120])
  assert.equal(placeName(1920 + 480 + 120, { beats: 4, beat: 4 }), '2.2.2')
  assert.equal(BAR({ beats: 6, beat: 8 }), 1440)
})

test('keys, chords, and changing notes', () => {
  assert.deepEqual([t.chordName([60, 64, 67]), t.chordName([57, 60, 64, 67]), t.chordName([64, 67, 72]), t.chordName([60, 61, 62])], ['C', 'Am7', 'C/E', ''])
  assert.deepEqual(t.chordsIn(0, 'major').map(([n]) => n), ['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim'])
  assert.deepEqual([t.toScale(61, 0, 'major'), t.inScale(61, 0, 'major'), t.noteName(60), t.drumOf(44)], [60, false, 'C4', 42])
  assert.deepEqual(t.quantize([note(130, 60)], 120).map((n) => n.at), [120])
  assert.deepEqual(t.quantize([note(140, 60)], 120, { strength: 0.5 }).map((n) => n.at), [130])
  assert.deepEqual(t.legato([note(0, 60, 10), note(480, 62, 10)]).map((n) => n.length), [480, 10])
  assert.deepEqual(t.arpeggio([note(0, 60, 480), note(0, 64, 480), note(0, 67, 480)], 120).map((n) => [n.at, n.pitch]), [[0, 60], [120, 64], [240, 67], [360, 60]])
  assert.deepEqual(t.backwards([note(0, 60, 480), note(480, 62, 240)]).map((n) => n.at), [240, 0])
  for (const p of PATTERNS) for (const n of p.notes(3, 'minor')) assert.ok(n.at >= 0 && n.pitch > 20 && n.pitch < 110, p.name)
})

const rms = (x, from = 0, to = x.length) => { let s = 0; for (let i = from; i < to; i++) s += x[i] * x[i]; return Math.sqrt(s / (to - from)) }
const crossings = (x) => { let n = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) n++; return n }
test('faster without higher, higher without faster', () => {
  const rate = 48000
  const tone = Float32Array.from({ length: rate * 2 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 220 * i) / rate))
  for (const speed of [0.7, 1.5]) {
    const [out] = reshape([tone], rate, { speed })
    assert.ok(Math.abs(out.length - tone.length / speed) <= 1)
    const heardAt = crossings(out) / (out.length / rate)
    assert.ok(Math.abs(heardAt - 220) < 3, `${speed}: ${heardAt} Hz`)
    assert.ok(Math.abs(rms(out, 5000, out.length - 5000) - 0.3535) < 0.02, `${speed}: ${rms(out)}`)
  }
  const [up] = reshape([tone], rate, { semitones: 12 })
  assert.ok(Math.abs(up.length - tone.length) < 3)
  assert.ok(Math.abs(crossings(up) / 2 - 440) < 5, crossings(up) / 2)
  const beat = new Float32Array(rate * 16)
  for (let k = 0; k * 0.625 < 16; k++) for (let i = 0; i < 2000; i++) beat[Math.round(k * 0.625 * rate) + i] = Math.sin(i / 8) * Math.exp(-i / 400)
  assert.ok(Math.abs(tempoOf(beat, rate) - 96) <= 1, String(tempoOf(beat, rate)))
  assert.equal(tempoOf(new Float32Array(rate * 10), rate), 0)
})

test('.wav written, .aif read, and how loud it is', () => {
  const rate = 48000
  const tone = Float32Array.from({ length: rate * 5 }, (_, i) => 10 ** (-23 / 20) * Math.sin((2 * Math.PI * 997 * i) / rate))
  // (The standard's own check: this tone in both channels is −23 LUFS.)
  const { lufs, peak } = loudnessOf([tone, tone], rate)
  assert.ok(Math.abs(lufs + 23) < 0.1, String(lufs))
  assert.ok(Math.abs(peak + 23) < 0.01)
  for (const bits of [16, 24, 32]) {
    const w = writeWav([tone.subarray(0, 100), tone.subarray(0, 100)], rate, bits)
    assert.equal(w.length, 44 + 100 * 2 * bits / 8)
    assert.equal(new DataView(w.buffer).getUint32(24, true), rate)
  }
  const aif = new Uint8Array(54 + 8)
  const v = new DataView(aif.buffer)
  const say = (at, s) => aif.set([...s].map((c) => c.charCodeAt(0)), at)
  say(0, 'FORM'); v.setUint32(4, 54); say(8, 'AIFFCOMM'); v.setUint32(16, 18); v.setUint16(20, 2); v.setUint32(22, 2); v.setUint16(26, 16)
  v.setUint16(28, 0x400e); v.setUint32(30, 0xac440000)
  say(38, 'SSND'); v.setUint32(42, 16); v.setInt16(54, 16384); v.setInt16(56, -16384); v.setInt16(58, 0); v.setInt16(60, 32767)
  const read = readAiff(aif)
  assert.deepEqual([read.rate, read.channels.map((c) => [...c].map((x) => Math.round(x * 100) / 100))], [44100, [[0.5, 0], [-0.5, 1]]])
  assert.equal(readAiff(new Uint8Array(100)), null)
})

test('MIDI: a song out and in again is the same song', () => {
  const d = new Y.Doc()
  m.setSong(d, { tempo: 96, beats: 3, beat: 4, key: 2, scale: 'minor' })
  m.setTempoAt(d, 1440, 120)
  m.setMark(d, 1440, 'Refrain')
  const [a, b] = [m.addTrack(d, 'notes', { sound: 'strings', name: 'Violins', pan: -0.5 }), m.addTrack(d, 'drums')]
  m.addClip(d, a, { start: 1440, length: 2880, every: 1440 }, [note(0, 62, 480, 90), note(480, 65, 960, 70)])
  m.addClip(d, b, { start: 0, length: 1440 }, [note(0, 36, 120), note(480, 38, 120)])
  const back = readMidi(writeMidi(m.readSong(d)))
  const into = new Y.Doc()
  putInSong(into, back)
  const [was, now] = [m.readSong(d), m.readSong(into)]
  assert.deepEqual([now.tempo, now.beats, now.key, now.scale, now.tempos, now.marks], [96, 3, 2, 'minor', [{ at: 1440, bpm: 120 }], [{ at: 1440, name: 'Refrain' }]])
  assert.deepEqual(now.tracks.map((x) => [x.name, x.kind, x.soundId, x.pan]), [['Violins', 'notes', 'strings', -0.5], ['Round kit', 'drums', 'kit-round', 0]])
  assert.deepEqual(now.tracks.map((x) => eventsOf(x, now)), was.tracks.map((x) => eventsOf(x, was)))
  for (const key of [0, 1, 5, 6, 7, 11]) for (const scale of ['major', 'minor']) { m.setSong(d, { key, scale }); const r = readMidi(writeMidi(m.readSong(d))); assert.deepEqual([r.key, r.scale], [key, scale]) }
  // Damaged: it says so, or gives what it can. It never hangs.
  assert.throws(() => readMidi(new Uint8Array(50)), /MIDI/)
  const bytes = writeMidi(was)
  for (let i = 14; i < bytes.length; i += 3) { const x = Uint8Array.from(bytes); x[i] = 255; readMidi(x) }
})

test('MusicXML: notes, chords, ties, two staves, and drums', async () => {
  const xml = `<?xml version="1.0"?><!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd"><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part><score-part id="P2"><part-name>Clarinet</part-name></score-part></part-list>
  <part id="P1"><measure number="1"><attributes><divisions>2</divisions><key><fifths>1</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction><sound tempo="90"/></direction>
  <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice></note><note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice></note><note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>4</duration><tie type="start"/><voice>1</voice></note>
  <backup><duration>8</duration></backup><note><pitch><step>G</step><octave>2</octave></pitch><duration>8</duration><voice>5</voice></note></measure>
  <measure number="2"><note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>2</duration><tie type="stop"/><voice>1</voice></note><note><rest/><duration>6</duration></note></measure></part>
  <part id="P2"><measure number="1"><attributes><divisions>1</divisions><transpose><chromatic>-2</chromatic></transpose></attributes><note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration></note></measure></part></score-partwise>`
  const song = await readMusicXml(new TextEncoder().encode(xml))
  assert.deepEqual([song.tempo, song.key, song.scale], [90, 7, 'major'])
  assert.deepEqual(song.tracks[0].clips[0].notes.map((n) => [n.at, n.length, n.pitch]), [[0, 960, 67], [0, 960, 71], [960, 1440, 78], [0, 1920, 43]])
  assert.deepEqual([song.tracks[1].name, song.tracks[1].clips[0].notes[0].pitch], ['Clarinet', 60])
  await assert.rejects(readMusicXml(new TextEncoder().encode('<html/>')), /MusicXML/)
})

test('DAWproject: tracks, notes, recordings and levels go across', async () => {
  const d = new Y.Doc()
  m.setSong(d, { tempo: 100 })
  m.setMark(d, 960, 'A & B')
  const bus = m.addTrack(d, 'bus', { name: 'Together' })
  const a = m.addTrack(d, 'notes', { name: 'Tune', volume: -6, pan: 0.5, out: bus })
  m.addClip(d, a, { start: 480, length: 1920, every: 480, name: 'Riff' }, [note(0, 60, 240, 127)])
  const b = m.addTrack(d, 'audio', { name: 'Voice', mute: true })
  m.addClip(d, b, { source: 'file1', start: 960, in: 5e5, out: 25e5, fadeIn: 1e5 })
  const files = new Map([['file1', { name: 'voice.wav', bytes: writeWav([new Float32Array(100)], 48000, 16), rate: 48000, channels: 1, seconds: 4 }]])
  const { song, files: found, missing } = await readDawProject(await writeDawProject(m.readSong(d), files))
  const into = new Y.Doc()
  putInSong(into, song)
  const now = m.readSong(into)
  assert.deepEqual([now.tempo, now.marks, found.map((f) => f.path), missing], [100, [{ at: 960, name: 'A & B' }], ['audio/voice.wav'], 0])
  assert.deepEqual(now.tracks.map((x) => [x.name, x.kind, x.volume, x.pan, x.mute]), [['Together', 'bus', 0, 0, false], ['Tune', 'notes', -6, 0.5, false], ['Voice', 'audio', 0, 0, true]])
  assert.equal(now.tracks[1].out, now.tracks[0].id)
  const of = (s) => s.tracks.map((x) => x.clips.map((c) => [c.name, c.start, c.length, c.every, c.in, c.out, c.fadeIn, c.notes?.map((n) => [n.at, n.length, n.pitch, n.velocity])]))
  assert.deepEqual(of(now), of(m.readSong(d)))
})

test('a SoundFont: its presets, and what each plays', () => {
  const parts = []
  const chunk = (name, bytes) => { const out = new Uint8Array(8 + bytes.length + (bytes.length & 1)); out.set([...name].map((c) => c.charCodeAt(0))); new DataView(out.buffer).setUint32(4, bytes.length, true); out.set(bytes, 8); return out }
  const join = (list) => { const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of list) { out.set(p, at); at += p.length } return out }
  const rec = (size, fill) => { const b = new Uint8Array(size); const v = new DataView(b.buffer); fill(v, (at, s) => b.set([...s].map((c) => c.charCodeAt(0)), at)); return b }
  const gen = (what, value) => rec(4, (v) => { v.setUint16(0, what, true); v.setInt16(2, value, true) })
  const smpl = rec(400, (v) => { for (let i = 0; i < 200; i++) v.setInt16(i * 2, i * 100, true) })
  parts.push(chunk('LIST', join([new TextEncoder().encode('sdta'), chunk('smpl', smpl)])))
  parts.push(chunk('LIST', join([new TextEncoder().encode('pdta'),
    chunk('phdr', join([rec(38, (v, s) => { s(0, 'Flute'); v.setUint16(20, 73, true); v.setUint16(24, 0, true) }), rec(38, (v, s) => { s(0, 'EOP'); v.setUint16(24, 1, true) })])),
    chunk('pbag', join([gen(0, 0), gen(1, 0)])), chunk('pmod', new Uint8Array(10)), chunk('pgen', join([gen(41, 0), gen(0, 0)])),
    chunk('inst', join([rec(22, (v, s) => { s(0, 'Flute'); v.setUint16(20, 0, true) }), rec(22, (v, s) => { s(0, 'EOI'); v.setUint16(20, 2, true) })])),
    chunk('ibag', join([gen(0, 0), gen(1, 0), gen(5, 0)])), chunk('imod', new Uint8Array(10)),
    chunk('igen', join([gen(38, 0), gen(43, 60 | (72 << 8)), gen(54, 1), gen(58, 64), gen(53, 0), gen(0, 0)])),
    chunk('shdr', join([rec(46, (v, s) => { s(0, 'flute'); v.setUint32(20, 50, true); v.setUint32(24, 150, true); v.setUint32(28, 60, true); v.setUint32(32, 140, true); v.setUint32(36, 22050, true); v.setUint8(40, 60); v.setUint16(44, 1, true) }), rec(46, (v, s) => s(0, 'EOS'))]))])))
  const font = readSoundFont(chunk('RIFF', join([new TextEncoder().encode('sfbk'), ...parts])))
  assert.deepEqual(font.presets, [{ name: 'Flute', bank: 0, program: 73 }])
  const [z, ...more] = font.zones(0)
  assert.equal(more.length, 0)
  assert.deepEqual([z.keys, z.velocities, z.root, z.loop, z.release, z.sample.rate, z.sample.data.length], [[60, 72], [0, 127], 64, [10, 90], 1, 22050, 100])
  assert.equal(z.sample.data[0], Math.fround(5000 / 32768))
  assert.throws(() => readSoundFont(new Uint8Array(20)), /SoundFont/)
})

test('songs to start from, and what the Drive shows', () => {
  for (const template of musicApp.templates) {
    const d = new Y.Doc()
    template.build(d)
    const song = m.readSong(d)
    assert.ok(song.tracks.length >= 3)
    assert.ok(musicApp.preview(d).includes('bpm'))
    for (const [, spans] of musicApp.thumbnail(d).rows) for (const [a, b] of spans) assert.ok(a >= 0 && b <= 1 && a < b)
  }
  assert.equal(musicApp.preview(new Y.Doc()), 'An empty song')
})
