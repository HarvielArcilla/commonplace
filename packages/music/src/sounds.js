// What a song is played with: the sounds that come with commonplace, what can
// be changed about each, and the effects. Only numbers and names: they're
// made into sound by the app (renderer/music-voices.js, music-effects.js).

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
const ENVELOPE = { attack: ['Attack', 0.001, 4, 0.005, 0.001, secs], decay: ['Decay', 0.01, 6, 0.4, 0.01, secs], sustain: ['Sustain', 0, 1, 0.7, 0.01, pct], release: ['Release', 0.01, 8, 0.25, 0.01, secs] }
const TOUCH = { touch: ['Touch', 0, 1, 0.7, 0.01, pct], tune: ['Tune', -100, 100, 0, 1, (x) => `${Math.round(x)} c`] }
const WAVES = [['sawtooth', 'Saw'], ['square', 'Square'], ['triangle', 'Triangle'], ['sine', 'Sine']]
export const PARAMS = {
  synth: [
    ['Oscillators', { wave: ['First', WAVES, 'sawtooth'], wave2: ['Second', WAVES, 'sawtooth'], blend: ['Second’s part', 0, 1, 0, 0.01, pct], up2: ['Second’s pitch', -24, 24, 0, 1, (x) => `${Math.round(x)} st`], voices: ['Voices', 1, 7, 1, 1, (x) => String(Math.round(x))], spread: ['Spread', 0, 60, 12, 1, (x) => `${Math.round(x)} c`], sub: ['Sub', 0, 1, 0, 0.01, pct], noise: ['Noise', 0, 1, 0, 0.01, pct] }],
    ['Filter', { cutoff: ['Cutoff', 0, 1, 0.7, 0.005, (x) => hz(cutoffHz(x))], reso: ['Resonance', 0, 1, 0.1, 0.01, pct], sweep: ['Sweep', -1, 1, 0, 0.01, pct], fAttack: ['Sweep in', 0.001, 4, 0.005, 0.001, secs], fDecay: ['Sweep out', 0.01, 6, 0.3, 0.01, secs] }],
    ['Volume over a note', ENVELOPE],
    ['Movement', { lfoTo: ['Moves', [['none', 'Nothing'], ['pitch', 'Pitch'], ['cutoff', 'Filter'], ['volume', 'Volume']], 'none'], lfoRate: ['Speed', 0.05, 20, 5, 0.05, rate], lfoDepth: ['Depth', 0, 1, 0.2, 0.01, pct], glide: ['Glide', 0, 1, 0, 0.01, secs] }],
    ['Playing', TOUCH]
  ],
  fm: [
    ['Tone', { ratio: ['Ratio', 0.5, 12, 2, 0.5, (x) => `${x}×`], depth: ['Brightness', 0, 1, 0.3, 0.01, pct], bell: ['Fades in', 0.02, 6, 0.6, 0.01, secs], second: ['Shimmer', 0, 1, 0, 0.01, pct] }],
    ['Volume over a note', ENVELOPE],
    ['Playing', TOUCH]
  ],
  pluck: [
    ['String', { bright: ['Brightness', 0, 1, 0.5, 0.01, pct], ring: ['Rings for', 0.2, 8, 2.5, 0.1, secs], body: ['Body', 0, 1, 0.3, 0.01, pct], release: ['Damped in', 0.02, 2, 0.15, 0.01, secs] }],
    ['Playing', TOUCH]
  ],
  drums: [
    ['Kit', { kick: ['Kick', -24, 6, 0, 0.5, db], snare: ['Snare', -24, 6, 0, 0.5, db], hats: ['Hats', -24, 6, 0, 0.5, db], others: ['The others', -24, 6, 0, 0.5, db], pitch: ['Pitch', -12, 12, 0, 1, (x) => `${Math.round(x)} st`], length: ['Length', 0.3, 2.5, 1, 0.05, pct], snap: ['Snap', 0, 1, 0.5, 0.01, pct] }]
  ],
  file: [
    ['Sample', { root: ['Its own note', 0, 127, 60, 1, (x) => String(Math.round(x))], loop: ['Goes round', [['no', 'No'], ['yes', 'Yes']], 'no'] }],
    ['Filter', { cutoff: ['Cutoff', 0, 1, 1, 0.005, (x) => hz(cutoffHz(x))], reso: ['Resonance', 0, 1, 0, 0.01, pct] }],
    ['Volume over a note', { ...ENVELOPE, sustain: ['Sustain', 0, 1, 1, 0.01, pct] }],
    ['Playing', TOUCH]
  ]
}
const DEFS = Object.fromEntries(Object.entries(PARAMS).map(([how, groups]) => [how, Object.assign({}, ...groups.map((g) => g[1]))]))

// The sounds: how each is made, and what's its own about it.
const sound = (name, group, how, is = {}) => ({ name, group, how, is })
export const SOUNDS = {
  keys: sound('Electric piano', 'Keys', 'fm', { ratio: 1, depth: 0.22, bell: 1.2, second: 0.25, attack: 0.002, decay: 2.2, sustain: 0.12, release: 0.3 }),
  tines: sound('Tines', 'Keys', 'fm', { ratio: 7, depth: 0.12, bell: 0.3, second: 0.1, decay: 1.6, sustain: 0.1, release: 0.4 }),
  organ: sound('Organ', 'Keys', 'synth', { wave: 'sine', wave2: 'triangle', blend: 0.5, up2: 12, sub: 0.6, cutoff: 0.85, attack: 0.006, decay: 0.1, sustain: 0.95, release: 0.08, lfoTo: 'volume', lfoRate: 6.2, lfoDepth: 0.14 }),
  bells: sound('Bells', 'Keys', 'fm', { ratio: 3.5, depth: 0.45, bell: 1.8, second: 0.4, attack: 0.001, decay: 4, sustain: 0, release: 2.5 }),
  glass: sound('Glass', 'Keys', 'fm', { ratio: 4, depth: 0.18, bell: 0.8, second: 0.5, attack: 0.02, decay: 3, sustain: 0.15, release: 1.6 }),
  nylon: sound('Nylon guitar', 'Strings', 'pluck', { bright: 0.35, ring: 2.4, body: 0.55 }),
  steel: sound('Steel guitar', 'Strings', 'pluck', { bright: 0.75, ring: 4, body: 0.35 }),
  harp: sound('Harp', 'Strings', 'pluck', { bright: 0.45, ring: 5, body: 0.2, release: 1.6 }),
  strings: sound('String section', 'Strings', 'synth', { voices: 5, spread: 16, wave2: 'sawtooth', blend: 0.35, up2: 12, cutoff: 0.62, attack: 0.28, decay: 1, sustain: 0.85, release: 0.6, lfoTo: 'pitch', lfoRate: 5, lfoDepth: 0.03 }),
  bass: sound('Round bass', 'Bass', 'synth', { wave: 'triangle', sub: 0.5, cutoff: 0.5, sweep: 0.15, attack: 0.004, decay: 0.5, sustain: 0.6, release: 0.12 }),
  acid: sound('Acid bass', 'Bass', 'synth', { wave: 'sawtooth', cutoff: 0.28, reso: 0.78, sweep: 0.42, fDecay: 0.22, attack: 0.002, decay: 0.3, sustain: 0.5, release: 0.06, glide: 0.05 }),
  sub: sound('Sub', 'Bass', 'synth', { wave: 'sine', sub: 0, cutoff: 0.6, attack: 0.008, decay: 0.4, sustain: 0.9, release: 0.1 }),
  growl: sound('Growl', 'Bass', 'synth', { wave: 'square', wave2: 'sawtooth', blend: 0.5, up2: -12, voices: 3, spread: 18, cutoff: 0.42, reso: 0.35, lfoTo: 'cutoff', lfoRate: 4, lfoDepth: 0.4, sustain: 0.9, release: 0.1 }),
  upright: sound('Upright bass', 'Bass', 'pluck', { bright: 0.18, ring: 1.4, body: 0.8, release: 0.1 }),
  lead: sound('Bright lead', 'Leads', 'synth', { voices: 3, spread: 14, cutoff: 0.8, reso: 0.15, attack: 0.004, decay: 0.3, sustain: 0.8, release: 0.18, glide: 0.04 }),
  whistle: sound('Whistle', 'Leads', 'synth', { wave: 'sine', noise: 0.04, cutoff: 0.75, attack: 0.05, sustain: 0.95, release: 0.2, lfoTo: 'pitch', lfoRate: 5.2, lfoDepth: 0.08 }),
  chip: sound('Chip', 'Leads', 'synth', { wave: 'square', cutoff: 1, attack: 0.001, decay: 0.12, sustain: 0.5, release: 0.03 }),
  brass: sound('Brass', 'Leads', 'synth', { voices: 3, spread: 10, cutoff: 0.42, sweep: 0.3, fAttack: 0.06, fDecay: 0.5, attack: 0.03, decay: 0.3, sustain: 0.8, release: 0.15 }),
  pad: sound('Warm pad', 'Pads', 'synth', { voices: 5, spread: 22, wave2: 'triangle', blend: 0.5, up2: -12, cutoff: 0.5, reso: 0.1, attack: 0.9, decay: 2, sustain: 0.8, release: 1.8, lfoTo: 'cutoff', lfoRate: 0.15, lfoDepth: 0.12 }),
  haze: sound('Haze', 'Pads', 'synth', { wave: 'triangle', wave2: 'sine', blend: 0.6, up2: 7, noise: 0.05, voices: 4, spread: 28, cutoff: 0.55, attack: 1.6, sustain: 0.85, release: 3 }),
  choir: sound('Choir', 'Pads', 'synth', { wave: 'triangle', voices: 7, spread: 26, cutoff: 0.56, reso: 0.25, attack: 0.45, sustain: 0.9, release: 1.1, lfoTo: 'pitch', lfoRate: 4.6, lfoDepth: 0.05 }),
  stab: sound('Stab', 'Pads', 'synth', { voices: 7, spread: 34, cutoff: 0.6, sweep: 0.25, attack: 0.002, decay: 0.35, sustain: 0, release: 0.2 }),
  'kit-round': sound('Round kit', 'Drums', 'drums', { style: 'round' }),
  'kit-club': sound('Club kit', 'Drums', 'drums', { style: 'club' }),
  'kit-dust': sound('Dusty kit', 'Drums', 'drums', { style: 'dust' }),
  'kit-box': sound('Beat box', 'Drums', 'drums', { style: 'box' })
}
const FROM_FILE = { name: 'From a file', group: 'Files', how: 'file', is: {} }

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

const MIX = (x = 0.3) => ['Mix', 0, 1, x, 0.01, pct]
const ON = [['no', 'No'], ['yes', 'Yes']]
export const STEPS = [[1 / 32, '1/32'], [1 / 16, '1/16'], [1 / 12, '1/8 triplet'], [1 / 8, '1/8'], [3 / 16, '1/8 dotted'], [1 / 4, '1/4'], [3 / 8, '1/4 dotted'], [1 / 2, '1/2']]
export const EFFECTS = {
  eq: ['Equalizer', { cut: ['Low cut', 20, 1000, 20, 1, hz], low: ['Lows', -18, 18, 0, 0.5, db], lowAt: ['Lows from', 40, 600, 120, 1, hz], mid: ['Mids', -18, 18, 0, 0.5, db], midAt: ['Mids at', 150, 8000, 1000, 10, hz], midWide: ['Mids’ width', 0.2, 8, 1, 0.1, (x) => x.toFixed(1)], high: ['Highs', -18, 18, 0, 0.5, db], highAt: ['Highs from', 1500, 16000, 6000, 50, hz], top: ['High cut', 1000, 20000, 20000, 50, hz] }],
  squeeze: ['Compressor', { threshold: ['Threshold', -60, 0, -20, 0.5, db], ratio: ['Ratio', 1, 20, 3, 0.1, (x) => `${x.toFixed(1)}:1`], attack: ['Attack', 0.001, 0.3, 0.01, 0.001, secs], release: ['Release', 0.02, 1, 0.2, 0.01, secs], knee: ['Knee', 0, 40, 12, 1, db], gain: ['Make up', 0, 24, 3, 0.5, db] }],
  limit: ['Limiter', { push: ['Push', 0, 18, 0, 0.5, db], ceiling: ['Ceiling', -12, 0, -1, 0.1, db] }],
  drive: ['Drive', { amount: ['Amount', 0, 1, 0.3, 0.01, pct], tone: ['Tone', 0, 1, 0.7, 0.01, (x) => hz(cutoffHz(x))], mix: MIX(1) }],
  crush: ['Crusher', { bits: ['Bits', 1, 12, 6, 0.5, (x) => String(x)], tone: ['Tone', 0, 1, 0.8, 0.01, (x) => hz(cutoffHz(x))], mix: MIX(1) }],
  filter: ['Filter', { shape: ['Keeps', [['lowpass', 'Lows'], ['bandpass', 'The middle'], ['highpass', 'Highs']], 'lowpass'], cutoff: ['Cutoff', 0, 1, 0.6, 0.005, (x) => hz(cutoffHz(x))], reso: ['Resonance', 0, 1, 0.2, 0.01, pct], rate: ['Moves at', 0, 10, 0, 0.05, rate], depth: ['Moves by', 0, 1, 0, 0.01, pct] }],
  chorus: ['Chorus', { rate: ['Speed', 0.05, 8, 0.8, 0.05, rate], depth: ['Depth', 0, 1, 0.4, 0.01, pct], mix: MIX(0.5) }],
  phaser: ['Phaser', { rate: ['Speed', 0.05, 8, 0.4, 0.05, rate], depth: ['Depth', 0, 1, 0.6, 0.01, pct], back: ['Feedback', 0, 0.9, 0.4, 0.01, pct], mix: MIX(0.5) }],
  shake: ['Tremolo', { rate: ['Speed', 0.1, 20, 5, 0.1, rate], depth: ['Depth', 0, 1, 0.5, 0.01, pct], sides: ['Side to side', ON, 'no'] }],
  echo: ['Echo', { time: ['Every', STEPS, 3 / 16], back: ['Feedback', 0, 0.95, 0.35, 0.01, pct], tone: ['Tone', 0, 1, 0.65, 0.01, (x) => hz(cutoffHz(x))], sides: ['Side to side', ON, 'yes'], mix: MIX(0.3) }],
  room: ['Reverb', { size: ['Size', 0.2, 10, 2, 0.1, secs], before: ['Starts after', 0, 0.2, 0.015, 0.001, secs], tone: ['Tone', 0, 1, 0.7, 0.01, (x) => hz(cutoffHz(x))], mix: MIX(0.3) }],
  width: ['Width', { wide: ['Width', 0, 2, 1, 0.01, pct] }],
  duck: ['Duck', { under: ['When this plays', null, ''], amount: ['By', 0, 1, 0.6, 0.01, pct], release: ['Back in', 0.03, 1, 0.22, 0.01, secs] }]
}
export function readEffect (f) {
  const is = {}
  for (const [name, def] of Object.entries(EFFECTS[f.type][1])) is[name] = def[1] === null ? String(f[name] || '') : valueOf(def, f[name], def.length === 3 ? def[2] : def[3])
  return { is }
}
export const effectHome = (def) => (def.length === 3 ? def[2] : def[3])
