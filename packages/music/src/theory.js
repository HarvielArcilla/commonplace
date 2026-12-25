// Notes, scales and chords. A pitch is a MIDI number: 60 is middle C (C4).

import { $t } from '@commonplace/words'
import { TPQ } from './time.js'

export const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
export const noteName = (pitch) => `${NOTES[((pitch % 12) + 12) % 12]}${Math.floor(pitch / 12) - 1}`
export const isBlack = (pitch) => [1, 3, 6, 8, 10].includes(pitch % 12)
export const hertz = (pitch) => 440 * 2 ** ((pitch - 69) / 12)

export const SCALES = {
  major: [$t('Major'), [0, 2, 4, 5, 7, 9, 11]],
  minor: [$t('Minor'), [0, 2, 3, 5, 7, 8, 10]],
  harmonic: [$t('Harmonic minor'), [0, 2, 3, 5, 7, 8, 11]],
  dorian: [$t('Dorian'), [0, 2, 3, 5, 7, 9, 10]],
  phrygian: [$t('Phrygian'), [0, 1, 3, 5, 7, 8, 10]],
  lydian: [$t('Lydian'), [0, 2, 4, 6, 7, 9, 11]],
  mixolydian: [$t('Mixolydian'), [0, 2, 4, 5, 7, 9, 10]],
  pentatonic: [$t('Pentatonic'), [0, 2, 4, 7, 9]],
  blues: [$t('Blues'), [0, 3, 5, 6, 7, 10]],
  chromatic: [$t('Chromatic'), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]]
}
const steps = (scale) => (SCALES[scale] || SCALES.major)[1]
export const inScale = (pitch, key, scale) => steps(scale).includes((((pitch - key) % 12) + 12) % 12)
// The nearest pitch in the scale (the lower of two as near).
export function toScale (pitch, key, scale) {
  for (let d = 0; d < 7; d++) { if (inScale(pitch - d, key, scale)) return pitch - d; if (inScale(pitch + d, key, scale)) return pitch + d }
  return pitch
}
// The pitch a number of steps up the scale from its first note near `base`.
export function degree (n, key, scale, base = 48) {
  const s = steps(scale)
  return base + key + Math.floor(n / s.length) * 12 + s[((n % s.length) + s.length) % s.length]
}

export const CHORDS = { major: ['', [0, 4, 7]], minor: ['m', [0, 3, 7]], dim: ['dim', [0, 3, 6]], aug: ['aug', [0, 4, 8]], sus2: ['sus2', [0, 2, 7]], sus4: ['sus4', [0, 5, 7]], maj7: ['maj7', [0, 4, 7, 11]], min7: ['m7', [0, 3, 7, 10]], dom7: ['7', [0, 4, 7, 10]], dim7: ['dim7', [0, 3, 6, 9]], half: ['m7♭5', [0, 3, 6, 10]], add9: ['add9', [0, 2, 4, 7]], six: ['6', [0, 4, 7, 9]] }
// What a few pitches together are called, or ''.
export function chordName (pitches) {
  if (pitches.length < 3) return ''
  const low = Math.min(...pitches)
  const set = [...new Set(pitches.map((p) => p % 12))]
  for (const root of [low % 12, ...set.filter((p) => p !== low % 12)]) {
    const shape = set.map((p) => (p - root + 12) % 12).sort((a, b) => a - b).join()
    const found = Object.values(CHORDS).find(([, s]) => s.join() === shape)
    if (found) return `${NOTES[root]}${found[0]}${root === low % 12 ? '' : `/${NOTES[low % 12]}`}`
  }
  return ''
}
// The chord on each step of a scale: [[name, pitches]].
export function chordsIn (key, scale, seventh = false) {
  const s = steps(scale).length === 7 ? scale : 'major'
  return [0, 1, 2, 3, 4, 5, 6].map((n) => { const p = [0, 2, 4, ...(seventh ? [6] : [])].map((k) => degree(n + k, key, s, 60)); return [chordName(p) || noteName(p[0]), p] })
}

// The drums, by the pitches everyone gives them (General MIDI).
export const DRUMS = [[36, $t('Kick')], [38, $t('Snare')], [37, $t('Rim')], [39, $t('Clap')], [42, $t('Hat')], [46, $t('Open hat')], [51, $t('Ride')], [49, $t('Crash')], [41, $t('Low tom')], [45, $t('Mid tom')], [48, $t('High tom')], [56, $t('Cowbell')], [70, $t('Shaker')], [54, $t('Tambourine')], [62, $t('Conga')], [75, $t('Claves')]]
// Other drums a file may use, played with the nearest of ours.
const NEAR = { 35: 36, 40: 38, 44: 42, 43: 41, 47: 45, 50: 48, 53: 51, 59: 51, 52: 49, 55: 49, 57: 49, 60: 62, 61: 62, 63: 62, 64: 62, 69: 70, 82: 70, 76: 75, 77: 75 }
export const drumOf = (pitch) => (DRUMS.some(([p]) => p === pitch) ? pitch : NEAR[pitch] || 37)
export const drumName = (pitch) => DRUMS.find(([p]) => p === pitch)?.[1] || noteName(pitch)

// ---- changing notes: each { id, at, length, pitch, velocity } --------------------------------

// Onto the grid, all the way (1) or part of it, ends as well or not.
export const quantize = (notes, grid, { strength = 1, ends = false } = {}) => notes.map((n) => {
  const at = Math.max(0, Math.round(n.at + (Math.round(n.at / grid) * grid - n.at) * strength))
  return { ...n, at, length: ends ? Math.max(grid, Math.round(n.length / grid) * grid) : n.length }
})
// A little off, as a person would play it. random: 0..1, so it can be tested.
export const humanize = (notes, random = Math.random, amount = 1) => notes.map((n) => ({
  ...n,
  at: Math.max(0, Math.round(n.at + (random() - 0.5) * TPQ * 0.05 * amount)),
  velocity: Math.max(1, Math.min(127, Math.round(n.velocity + (random() - 0.5) * 24 * amount)))
}))
export const transpose = (notes, by) => notes.map((n) => ({ ...n, pitch: Math.max(0, Math.min(127, n.pitch + by)) }))
// Each held until the next one starts.
export function legato (notes) {
  const starts = [...new Set(notes.map((n) => n.at))].sort((a, b) => a - b)
  return notes.map((n) => ({ ...n, length: (starts.find((s) => s > n.at) ?? n.at + n.length) - n.at }))
}
export function backwards (notes) {
  const [a, b] = [Math.min(...notes.map((n) => n.at)), Math.max(...notes.map((n) => n.at + n.length))]
  return notes.map((n) => ({ ...n, at: a + b - n.at - n.length }))
}
// A chord's notes one after another, over and over for as long as it lasts.
export function arpeggio (notes, step, how = 'up') {
  const out = []
  for (const at of [...new Set(notes.map((n) => n.at))]) {
    const chord = notes.filter((n) => n.at === at).sort((a, b) => a.pitch - b.pitch)
    const round = how === 'down' ? [...chord].reverse() : how === 'both' && chord.length > 2 ? [...chord, ...chord.slice(1, -1).reverse()] : chord
    const length = Math.max(...chord.map((n) => n.length))
    for (let i = 0; i * step < length; i++) { const { id: _was, ...n } = round[i % round.length]; out.push({ ...n, at: at + i * step, length: Math.min(step, length - i * step) }) }
  }
  return out
}
