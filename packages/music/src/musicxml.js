// MusicXML scores (.musicxml, .xml, and .mxl, which is one zipped), as
// notation programs save them, read into the song shape midi.js describes.
// Repeats are played once.

import { $t } from '@commonplace/words'
import { DOMParser } from '@xmldom/xmldom'
import { openZip } from '@commonplace/formats/zip'
import { TPQ, BAR } from './time.js'
import { soundFor } from './midi.js'

const kids = (n, name) => Array.from(n?.childNodes || []).filter((c) => c.nodeType === 1 && (!name || c.nodeName === name))
const kid = (n, name) => kids(n, name)[0]
const text = (n, name) => kid(n, name)?.textContent.trim() ?? ''
const all = (n, name) => Array.from(n.getElementsByTagName(name))
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

export async function readMusicXml (bytes) {
  let source = null
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const zip = await openZip(bytes, { max: 100e6 })
    const about = zip.file('META-INF/container.xml')
    const named = about && /full-path="([^"]+)"/.exec(await about.async('text'))?.[1]
    const part = zip.file(named || '') || Object.values(zip.files).find((f) => /\.(musicxml|xml)$/i.test(f.name) && !f.name.startsWith('META-INF'))
    if (!part) throw new Error($t('This file contains no score.'))
    source = await part.async('text')
  } else source = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8').decode(bytes)
  let root = null
  try { root = new DOMParser({ onError () {} }).parseFromString(source, 'text/xml')?.documentElement } catch {}
  if (root?.nodeName === 'score-timewise') throw new Error($t('This score uses the timewise format. Save it as a partwise MusicXML file first.'))
  if (root?.nodeName !== 'score-partwise') throw new Error($t('This isn’t a MusicXML score.'))

  const song = { tempo: 120, beats: 4, beat: 4, key: 0, scale: 'major', tempos: [], marks: [], tracks: [] }
  const parts = new Map(kids(kid(root, 'part-list'), 'score-part').map((p) => [p.getAttribute('id'), { name: text(p, 'part-name'), program: Number(all(p, 'midi-program')[0]?.textContent) - 1, channel: Number(all(p, 'midi-channel')[0]?.textContent) }]))
  let first = true
  for (const part of kids(root, 'part')) {
    const about = parts.get(part.getAttribute('id')) || { name: '' }
    let [division, shift, start, end, drums] = [1, 0, 0, 0, about.channel === 10]
    const notes = []
    const tied = new Map() // pitch and voice -> the note it goes on from
    const ticks = (n) => Math.round((Number(n) || 0) * (TPQ / division))
    for (const measure of kids(part, 'measure')) {
      let at = start
      let last = at
      end = start
      for (const n of kids(measure)) {
        if (n.nodeName === 'attributes') {
          division = Number(text(n, 'divisions')) || division
          const [key, time] = [kid(n, 'key'), kid(n, 'time')]
          if (first && start === 0 && key) { const f = Number(text(key, 'fifths')) || 0; const minor = text(key, 'mode') === 'minor'; song.scale = minor ? 'minor' : 'major'; song.key = (((f * 7 + (minor ? 9 : 0)) % 12) + 12) % 12 }
          if (first && start === 0 && time) { song.beats = Math.max(1, Math.min(16, Number(text(time, 'beats')) || 4)); const b = Number(text(time, 'beat-type')); song.beat = [2, 4, 8, 16].includes(b) ? b : 4 }
          const t = kid(n, 'transpose')
          if (t) shift = (Number(text(t, 'chromatic')) || 0) + 12 * (Number(text(t, 'octave-change')) || 0)
        }
        if (n.nodeName === 'backup') at -= ticks(text(n, 'duration'))
        if (n.nodeName === 'forward') at += ticks(text(n, 'duration'))
        if (n.nodeName === 'direction' || n.nodeName === 'sound') {
          const bpm = Number((n.nodeName === 'sound' ? n : all(n, 'sound').find((s) => s.getAttribute('tempo')))?.getAttribute('tempo')) || Number(all(n, 'per-minute')[0]?.textContent)
          if (first && bpm > 0) { if (at === 0) song.tempo = bpm; else song.tempos.push({ at, bpm }) }
          const mark = first && all(n, 'rehearsal')[0]?.textContent.trim()
          if (mark) song.marks.push({ at, name: mark })
        }
        if (n.nodeName !== 'note' || kid(n, 'grace')) continue
        const length = ticks(text(n, 'duration'))
        if (kid(n, 'chord')) at = last
        last = at
        const pitch = kid(n, 'pitch')
        const drum = kid(n, 'unpitched')
        if (drum) drums = true
        if (pitch || drum) {
          const p = pitch
            ? 12 * (Number(text(pitch, 'octave')) + 1) + STEP[text(pitch, 'step')] + (Math.round(Number(text(pitch, 'alter'))) || 0) + shift
            : drumAt(text(drum, 'display-step'), text(drum, 'display-octave'))
          const ties = kids(n, 'tie').map((x) => x.getAttribute('type'))
          const key = `${p}|${text(n, 'voice')}|${text(n, 'staff')}`
          const before = ties.includes('stop') && tied.get(key)
          if (before && before.at + before.length === at) before.length += length
          else { const made = { at, length: Math.max(1, length), pitch: Math.max(0, Math.min(127, p)), velocity: 90 }; notes.push(made); tied.set(key, made) }
          if (!ties.includes('start')) tied.delete(key)
        }
        at += length
        end = Math.max(end, at)
      }
      end = Math.max(end, at)
      start = end
    }
    first = false
    const bar = BAR(song)
    if (notes.length) song.tracks.push({ name: about.name, kind: drums ? 'drums' : 'notes', sound: drums ? 'kit-round' : about.program >= 0 ? soundFor(about.program) : 'keys', clips: [{ name: about.name, start: 0, length: Math.ceil(end / bar) * bar, notes }] })
  }
  return song
}

// A drum by where it's written on the staff, as most scores have them.
const STAFF = { F4: 36, C5: 38, G5: 42, F5: 51, A5: 49, D5: 45, E5: 48, A4: 41, D4: 42, E4: 36 }
const drumAt = (step, octave) => STAFF[`${step}${octave}`] || 38
