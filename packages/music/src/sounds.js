// What a song is played with: the sounds that come with commonplace, what can
// be changed about each, and the effects. Only numbers and names: they're
// made into sound by the app (renderer/music-voices.js, music-effects.js).

import { $t } from '@commonplace/words'

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const pct = (x) => `${Math.round(x * 100)}%`
const secs = (x) => (x < 1 ? `${Math.round(x * 1000)} ms` : `${x.toFixed(2)} s`)
const db = (x) => `${x > 0 ? '+' : ''}${Math.round(x * 10) / 10} dB`
const hz = (x) => (x >= 1000 ? `${(x / 1000).toFixed(x >= 10000 ? 0 : 1)} kHz` : `${Math.round(x)} Hz`)
const rate = (x) => `${x.toFixed(2)} Hz`

// A filter's place, 0..1, as a frequency: each step sounds as far as the next.
export const cutoffHz = (x) => 40 * 2 ** (clamp(x, 0, 1) * 8.8)

// What can be changed, by how the sound is made: name -> [label, least, most,
// what it is without, step, how it's written] or [label, [[value, name]...],
// what it is without]. Grouped as they're shown.
const ENVELOPE = { attack: [$t('Attack'), 0.001, 4, 0.005, 0.001, secs], decay: [$t('Decay'), 0.01, 6, 0.4, 0.01, secs], sustain: [$t('Sustain'), 0, 1, 0.7, 0.01, pct], release: [$t('Release'), 0.01, 8, 0.25, 0.01, secs] }
const TOUCH = { touch: [$t('Touch'), 0, 1, 0.7, 0.01, pct], tune: [$t('sound|Tune'), -100, 100, 0, 1, (x) => `${Math.round(x)} c`] }
const WAVES = [['sawtooth', $t('Saw')], ['square', $t('wave|Square')], ['triangle', $t('Triangle')], ['sine', $t('Sine')]]
export const PARAMS = {
  synth: [
    [$t('Oscillators'), { wave: ['First', WAVES, 'sawtooth'], wave2: [$t('Second'), WAVES, 'sawtooth'], blend: [$t('Second level'), 0, 1, 0, 0.01, pct], up2: [$t('Second pitch'), -24, 24, 0, 1, (x) => `${Math.round(x)} st`], voices: [$t('Voices'), 1, 7, 1, 1, (x) => String(Math.round(x))], spread: [$t('Spread'), 0, 60, 12, 1, (x) => `${Math.round(x)} c`], sub: [$t('Sub'), 0, 1, 0, 0.01, pct], noise: [$t('Noise'), 0, 1, 0, 0.01, pct] }],
    [$t('Filter'), { cutoff: [$t('Cutoff'), 0, 1, 0.7, 0.005, (x) => hz(cutoffHz(x))], reso: [$t('Resonance'), 0, 1, 0.1, 0.01, pct], sweep: [$t('Sweep'), -1, 1, 0, 0.01, pct], fAttack: [$t('Sweep in'), 0.001, 4, 0.005, 0.001, secs], fDecay: [$t('Sweep out'), 0.01, 6, 0.3, 0.01, secs] }],
    [$t('Volume envelope'), ENVELOPE],
    [$t('Movement'), { lfoTo: ['LFO target', [['none', $t('None')], ['pitch', $t('sound|Pitch')], ['cutoff', $t('Filter')], ['volume', $t('Volume')]], 'none'], lfoRate: [$t('Speed'), 0.05, 20, 5, 0.05, rate], lfoDepth: [$t('Depth'), 0, 1, 0.2, 0.01, pct], glide: [$t('Glide'), 0, 1, 0, 0.01, secs] }],
    [$t('Playing'), TOUCH]
  ],
  fm: [
    [$t('Tone'), { ratio: [$t('Ratio'), 0.5, 12, 2, 0.5, (x) => `${x}×`], depth: [$t('Brightness'), 0, 1, 0.3, 0.01, pct], bell: [$t('Fade in'), 0.02, 6, 0.6, 0.01, secs], second: [$t('Shimmer'), 0, 1, 0, 0.01, pct] }],
    [$t('Volume envelope'), ENVELOPE],
    [$t('Playing'), TOUCH]
  ],
  pluck: [
    [$t('String'), { bright: [$t('Brightness'), 0, 1, 0.5, 0.01, pct], ring: [$t('Decay time'), 0.2, 8, 2.5, 0.1, secs], body: [$t('Body'), 0, 1, 0.3, 0.01, pct], release: [$t('Damping'), 0.02, 2, 0.15, 0.01, secs] }],
    [$t('Playing'), TOUCH]
  ],
  drums: [
    [$t('Kit'), { kick: [$t('Kick'), -24, 6, 0, 0.5, db], snare: [$t('Snare'), -24, 6, 0, 0.5, db], hats: [$t('Hats'), -24, 6, 0, 0.5, db], others: [$t('Other drums'), -24, 6, 0, 0.5, db], pitch: [$t('sound|Pitch'), -12, 12, 0, 1, (x) => `${Math.round(x)} st`], length: [$t('Length'), 0.3, 2.5, 1, 0.05, pct], snap: [$t('Snap'), 0, 1, 0.5, 0.01, pct] }]
  ],
  file: [
    [$t('Sample'), { root: [$t('Root note'), 0, 127, 60, 1, (x) => String(Math.round(x))], loop: [$t('Loop'), [['no', $t('No')], ['yes', $t('Yes')]], 'no'] }],
    [$t('Filter'), { cutoff: [$t('Cutoff'), 0, 1, 1, 0.005, (x) => hz(cutoffHz(x))], reso: [$t('Resonance'), 0, 1, 0, 0.01, pct] }],
    [$t('Volume envelope'), { ...ENVELOPE, sustain: [$t('Sustain'), 0, 1, 1, 0.01, pct] }],
    [$t('Playing'), TOUCH]
  ]
}
const DEFS = Object.fromEntries(Object.entries(PARAMS).map(([how, groups]) => [how, Object.assign({}, ...groups.map((g) => g[1]))]))

// The sounds: how each is made, and what's its own about it.
const sound = (name, group, how, is = {}) => ({ name, group, how, is })
export const SOUNDS = {
  keys: sound($t('Electric piano'), $t('Keys'), 'fm', { ratio: 1, depth: 0.22, bell: 1.2, second: 0.25, attack: 0.002, decay: 2.2, sustain: 0.12, release: 0.3 }),
  tines: sound($t('Tines'), $t('Keys'), 'fm', { ratio: 7, depth: 0.12, bell: 0.3, second: 0.1, decay: 1.6, sustain: 0.1, release: 0.4 }),
  organ: sound($t('Organ'), $t('Keys'), 'synth', { wave: 'sine', wave2: 'triangle', blend: 0.5, up2: 12, sub: 0.6, cutoff: 0.85, attack: 0.006, decay: 0.1, sustain: 0.95, release: 0.08, lfoTo: 'volume', lfoRate: 6.2, lfoDepth: 0.14 }),
  bells: sound($t('Bells'), $t('Keys'), 'fm', { ratio: 3.5, depth: 0.45, bell: 1.8, second: 0.4, attack: 0.001, decay: 4, sustain: 0, release: 2.5 }),
  glass: sound($t('Glass'), $t('Keys'), 'fm', { ratio: 4, depth: 0.18, bell: 0.8, second: 0.5, attack: 0.02, decay: 3, sustain: 0.15, release: 1.6 }),
  nylon: sound($t('Nylon guitar'), $t('Strings'), 'pluck', { bright: 0.35, ring: 2.4, body: 0.55 }),
  steel: sound($t('Steel guitar'), $t('Strings'), 'pluck', { bright: 0.75, ring: 4, body: 0.35 }),
  harp: sound($t('Harp'), $t('Strings'), 'pluck', { bright: 0.45, ring: 5, body: 0.2, release: 1.6 }),
  strings: sound($t('String section'), $t('Strings'), 'synth', { voices: 5, spread: 16, wave2: 'sawtooth', blend: 0.35, up2: 12, cutoff: 0.62, attack: 0.28, decay: 1, sustain: 0.85, release: 0.6, lfoTo: 'pitch', lfoRate: 5, lfoDepth: 0.03 }),
  bass: sound($t('Round bass'), $t('Bass'), 'synth', { wave: 'triangle', sub: 0.5, cutoff: 0.5, sweep: 0.15, attack: 0.004, decay: 0.5, sustain: 0.6, release: 0.12 }),
  acid: sound($t('Acid bass'), $t('Bass'), 'synth', { wave: 'sawtooth', cutoff: 0.28, reso: 0.78, sweep: 0.42, fDecay: 0.22, attack: 0.002, decay: 0.3, sustain: 0.5, release: 0.06, glide: 0.05 }),
  sub: sound($t('Sub'), $t('Bass'), 'synth', { wave: 'sine', sub: 0, cutoff: 0.6, attack: 0.008, decay: 0.4, sustain: 0.9, release: 0.1 }),
  growl: sound($t('Growl'), $t('Bass'), 'synth', { wave: 'square', wave2: 'sawtooth', blend: 0.5, up2: -12, voices: 3, spread: 18, cutoff: 0.42, reso: 0.35, lfoTo: 'cutoff', lfoRate: 4, lfoDepth: 0.4, sustain: 0.9, release: 0.1 }),
  upright: sound($t('Upright bass'), $t('Bass'), 'pluck', { bright: 0.18, ring: 1.4, body: 0.8, release: 0.1 }),
  lead: sound($t('Bright lead'), $t('Leads'), 'synth', { voices: 3, spread: 14, cutoff: 0.8, reso: 0.15, attack: 0.004, decay: 0.3, sustain: 0.8, release: 0.18, glide: 0.04 }),
  whistle: sound($t('Whistle'), $t('Leads'), 'synth', { wave: 'sine', noise: 0.04, cutoff: 0.75, attack: 0.05, sustain: 0.95, release: 0.2, lfoTo: 'pitch', lfoRate: 5.2, lfoDepth: 0.08 }),
  chip: sound($t('Chip'), $t('Leads'), 'synth', { wave: 'square', cutoff: 1, attack: 0.001, decay: 0.12, sustain: 0.5, release: 0.03 }),
  brass: sound($t('Brass'), $t('Leads'), 'synth', { voices: 3, spread: 10, cutoff: 0.42, sweep: 0.3, fAttack: 0.06, fDecay: 0.5, attack: 0.03, decay: 0.3, sustain: 0.8, release: 0.15 }),
  pad: sound($t('Warm pad'), $t('Pads'), 'synth', { voices: 5, spread: 22, wave2: 'triangle', blend: 0.5, up2: -12, cutoff: 0.5, reso: 0.1, attack: 0.9, decay: 2, sustain: 0.8, release: 1.8, lfoTo: 'cutoff', lfoRate: 0.15, lfoDepth: 0.12 }),
  haze: sound($t('Haze'), $t('Pads'), 'synth', { wave: 'triangle', wave2: 'sine', blend: 0.6, up2: 7, noise: 0.05, voices: 4, spread: 28, cutoff: 0.55, attack: 1.6, sustain: 0.85, release: 3 }),
  choir: sound($t('Choir'), $t('Pads'), 'synth', { wave: 'triangle', voices: 7, spread: 26, cutoff: 0.56, reso: 0.25, attack: 0.45, sustain: 0.9, release: 1.1, lfoTo: 'pitch', lfoRate: 4.6, lfoDepth: 0.05 }),
  stab: sound($t('Stab'), $t('Pads'), 'synth', { voices: 7, spread: 34, cutoff: 0.6, sweep: 0.25, attack: 0.002, decay: 0.35, sustain: 0, release: 0.2 }),
  'kit-round': sound($t('Round kit'), $t('Drums'), 'drums', { style: 'round' }),
  'kit-club': sound($t('Club kit'), $t('Drums'), 'drums', { style: 'club' }),
  'kit-dust': sound($t('Dusty kit'), $t('Drums'), 'drums', { style: 'dust' }),
  'kit-box': sound($t('Beat box'), $t('Drums'), 'drums', { style: 'box' })
}
// (Lines for these are written low.)
export const isBass = (id) => /^(bass|acid|sub|growl|upright)$/.test(id)
const FROM_FILE = { name: $t('From a file'), group: $t('Files'), how: 'file', is: {} }

export const soundOf = (id, kind) => (id === 'file' ? FROM_FILE : SOUNDS[id] && (SOUNDS[id].how === 'drums') === (kind === 'drums') ? SOUNDS[id] : SOUNDS[kind === 'drums' ? 'kit-round' : 'keys'])

const valueOf = (def, x, or) => (Array.isArray(def[1]) ? (def[1].some(([v]) => v === x) ? x : or) : Number.isFinite(x) ? clamp(x, def[1], def[2]) : or)
export const homeOf = (sound, name) => { const def = DEFS[sound.how][name]; return valueOf(def, sound.is[name], def.length === 3 ? def[2] : def[3]) }
// What a track's sound is, with the changes made to it.
export function readParams (sound, fields) {
  const out = { ...sound.is }
  for (const [name, def] of Object.entries(DEFS[sound.how])) out[name] = valueOf(def, fields[`p-${name}`], homeOf(sound, name))
  return out
}

// ---- effects ------------------------------------------------------------------------------------

const MIX = (x = 0.3) => [$t('Mix'), 0, 1, x, 0.01, pct]
const ON = [['no', $t('No')], ['yes', $t('Yes')]]
export const STEPS = [[1 / 32, '1/32'], [1 / 16, '1/16'], [1 / 12, '1/8 triplet'], [1 / 8, '1/8'], [3 / 16, '1/8 dotted'], [1 / 4, '1/4'], [3 / 8, '1/4 dotted'], [1 / 2, '1/2']]
export const EFFECTS = {
  eq: [$t('Equalizer'), { cut: [$t('Low cut'), 20, 1000, 20, 1, hz], low: [$t('Lows'), -18, 18, 0, 0.5, db], lowAt: [$t('Low frequency'), 40, 600, 120, 1, hz], mid: [$t('Mids'), -18, 18, 0, 0.5, db], midAt: [$t('Mids frequency'), 150, 8000, 1000, 10, hz], midWide: [$t('Mids Q'), 0.2, 8, 1, 0.1, (x) => x.toFixed(1)], high: [$t('Highs'), -18, 18, 0, 0.5, db], highAt: [$t('High frequency'), 1500, 16000, 6000, 50, hz], top: [$t('High cut'), 1000, 20000, 20000, 50, hz] }],
  squeeze: [$t('Compressor'), { threshold: [$t('Threshold'), -60, 0, -20, 0.5, db], ratio: [$t('Ratio'), 1, 20, 3, 0.1, (x) => `${x.toFixed(1)}:1`], attack: [$t('Attack'), 0.001, 0.3, 0.01, 0.001, secs], release: [$t('Release'), 0.02, 1, 0.2, 0.01, secs], knee: [$t('Knee'), 0, 40, 12, 1, db], gain: [$t('Makeup gain'), 0, 24, 3, 0.5, db] }],
  limit: [$t('Limiter'), { push: [$t('sound|Drive'), 0, 18, 0, 0.5, db], ceiling: [$t('Ceiling'), -12, 0, -1, 0.1, db] }],
  drive: [$t('sound|Drive'), { amount: [$t('Amount'), 0, 1, 0.3, 0.01, pct], tone: [$t('Tone'), 0, 1, 0.7, 0.01, (x) => hz(cutoffHz(x))], mix: MIX(1) }],
  crush: [$t('Crusher'), { bits: [$t('Bits'), 1, 12, 6, 0.5, (x) => String(x)], tone: [$t('Tone'), 0, 1, 0.8, 0.01, (x) => hz(cutoffHz(x))], mix: MIX(1) }],
  filter: [$t('Filter'), { shape: [$t('Filter type'), [['lowpass', $t('Lows')], ['bandpass', $t('Band')], ['highpass', $t('Highs')]], 'lowpass'], cutoff: [$t('Cutoff'), 0, 1, 0.6, 0.005, (x) => hz(cutoffHz(x))], reso: [$t('Resonance'), 0, 1, 0.2, 0.01, pct], rate: ['LFO rate', 0, 10, 0, 0.05, rate], depth: ['LFO depth', 0, 1, 0, 0.01, pct] }],
  chorus: [$t('Chorus'), { rate: [$t('Speed'), 0.05, 8, 0.8, 0.05, rate], depth: [$t('Depth'), 0, 1, 0.4, 0.01, pct], mix: MIX(0.5) }],
  phaser: [$t('Phaser'), { rate: [$t('Speed'), 0.05, 8, 0.4, 0.05, rate], depth: [$t('Depth'), 0, 1, 0.6, 0.01, pct], back: [$t('Feedback'), 0, 0.9, 0.4, 0.01, pct], mix: MIX(0.5) }],
  shake: [$t('Tremolo'), { rate: [$t('Speed'), 0.1, 20, 5, 0.1, rate], depth: [$t('Depth'), 0, 1, 0.5, 0.01, pct], sides: [$t('Auto-pan'), ON, 'no'] }],
  echo: [$t('Echo'), { time: [$t('Every'), STEPS, 3 / 16], back: [$t('Feedback'), 0, 0.95, 0.35, 0.01, pct], tone: [$t('Tone'), 0, 1, 0.65, 0.01, (x) => hz(cutoffHz(x))], sides: [$t('Auto-pan'), ON, 'yes'], mix: MIX(0.3) }],
  room: [$t('Reverb'), { size: [$t('Size'), 0.2, 10, 2, 0.1, secs], before: [$t('Pre-delay'), 0, 0.2, 0.015, 0.001, secs], tone: [$t('Tone'), 0, 1, 0.7, 0.01, (x) => hz(cutoffHz(x))], mix: MIX(0.3) }],
  width: ['Width', { wide: [$t('Width'), 0, 2, 1, 0.01, pct] }],
  duck: [$t('Duck'), { under: [$t('Trigger'), null, ''], amount: [$t('By'), 0, 1, 0.6, 0.01, pct], release: [$t('Release'), 0.03, 1, 0.22, 0.01, secs] }]
}
export function readEffect (f) {
  const is = {}
  for (const [name, def] of Object.entries(EFFECTS[f.type][1])) is[name] = def[1] === null ? String(f[name] || '') : valueOf(def, f[name], def.length === 3 ? def[2] : def[3])
  return { is }
}
export const effectHome = (def) => (def.length === 3 ? def[2] : def[3])
