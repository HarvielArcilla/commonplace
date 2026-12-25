// Musical time. Everything in a song is placed in ticks, TPQ to a quarter
// note, so it stays on the beat whatever the tempo. No DOM code.

import { $t } from '@commonplace/words'

export const TPQ = 480
export const BAR = (song) => (song.beats * TPQ * 4) / song.beat
export const BEAT = (song) => (TPQ * 4) / song.beat

// Grids to put things on: [ticks, name]. 0 is off; 'bar' depends on the song.
export const GRIDS = [['bar', $t('Bar')], [TPQ, '1/4'], [TPQ / 2, '1/8'], [TPQ / 3, '1/8 triplet'], [TPQ / 4, '1/16'], [TPQ / 6, '1/16 triplet'], [TPQ / 8, '1/32'], [0, $t('Off')]]
export const gridOf = (song, grid) => (grid === 'bar' ? BAR(song) : Number(grid) || 0)
export const snap = (t, grid) => (grid ? Math.round(t / grid) * grid : Math.round(t))
export const snapDown = (t, grid) => (grid ? Math.floor(t / grid + 1e-6) * grid : Math.floor(t))

// The song's clock: from its tempo and any changes to it, [{ at, bpm }].
export function clockOf (tempo, changes = []) {
  const steps = [{ at: 0, bpm: tempo, from: 0 }]
  for (const c of [...changes].sort((a, b) => a.at - b.at)) {
    if (c.at <= 0) { steps[0].bpm = c.bpm; continue }
    const last = steps.at(-1)
    steps.push({ at: c.at, bpm: c.bpm, from: last.from + ((c.at - last.at) * 60) / (last.bpm * TPQ) })
  }
  // (Few enough that looking from the end is quick.)
  const step = (field, x) => { let i = steps.length - 1; while (i > 0 && steps[i][field] > x) i--; return steps[i] }
  return {
    steps,
    seconds: (tick) => { const s = step('at', tick); return s.from + ((tick - s.at) * 60) / (s.bpm * TPQ) },
    ticks: (seconds) => { const s = step('from', seconds); return s.at + ((seconds - s.from) * s.bpm * TPQ) / 60 },
    bpm: (tick) => step('at', tick).bpm
  }
}

// Swing: every second one of a pair of sixteenths comes late.
export function swung (tick, swing) {
  if (!swing) return tick
  const pair = TPQ / 2
  const base = Math.floor(tick / pair) * pair
  const at = (tick - base) / pair
  const half = 0.5 + swing / 6 // (at its most, a triplet)
  return base + pair * (at < 0.5 ? (at / 0.5) * half : half + ((at - 0.5) / 0.5) * (1 - half))
}

// '12.3.2': bar, beat and sixteenth, from 1.
export function placeName (tick, song) {
  const [bar, beat] = [BAR(song), BEAT(song)]
  const t = Math.max(0, Math.floor(tick))
  return `${Math.floor(t / bar) + 1}.${Math.floor((t % bar) / beat) + 1}.${Math.floor((t % beat) / (TPQ / 4)) + 1}`
}
export function clockName (seconds) {
  const s = Math.max(0, seconds)
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s * 10) % 10)}`
}
