// Patterns to start from: drums, bass lines and chords, written in steps of a
// sixteenth, and put in the song's own key. They're notes like any others
// once they're in a song.

import { $t } from '@commonplace/words'
import { TPQ } from './time.js'
import { degree } from './theory.js'

const STEP = TPQ / 4
// Drums: a letter for each, X loud, x less, o quiet.
const LOUD = { X: 118, x: 96, o: 58 }
const K = 36; const S = 38; const C = 39; const H = 42; const O = 46; const R = 51; const M = 37; const Z = 70; const T = 45; const W = 56
const drums = (id, name, bars, rows, meter = 4) => ({ id, name, group: $t('Drums'), kind: 'drums', bars, meter, notes: () => Object.entries(rows).flatMap(([pitch, line]) => [...line.replace(/ /g, '')].flatMap((c, i) => (LOUD[c] ? [{ at: i * STEP, length: STEP, pitch: Number(pitch), velocity: LOUD[c] }] : []))) })
// Lines: 'step:degree:length', degrees counted up the scale from the key.
const line = (id, name, group, base, bars, text) => ({ id, name, group, kind: 'notes', part: base < 48 ? 'bass' : 'lead', bars, notes: (key, scale) => text.split(/\s+/).map((w) => { const [at, d, length, v] = w.split(':').map(Number); return { at: at * STEP, length: length * STEP, pitch: degree(d, key, scale, base), velocity: v || 96 } }) })
const chords = (id, name, roots, hits, extra = []) => ({ id, name, group: $t('Chords'), kind: 'notes', part: 'chords', bars: roots.length, notes: (key, scale) => roots.flatMap((root, bar) => hits.flatMap(([at, length]) => [0, 2, 4, ...extra].map((k) => {
  // (Kept close together, whichever chord it is.)
  const p = degree(root + k, key, scale, 48)
  return { at: (bar * 16 + at) * STEP, length: length * STEP, pitch: p > 67 + key % 5 ? p - 12 : p, velocity: 84 }
}))) })

export const PATTERNS = [
  drums('four-on-the-floor', $t('Four on the floor'), 1, { [K]: 'X...X...X...X...', [C]: '....X.......X...', [H]: 'o.x.o.x.o.x.o.x.', [O]: '..x...x...x...x.' }),
  drums('straight-rock', $t('Straight rock'), 1, { [K]: 'X.....x.X.x.....', [S]: '....X.......X...', [H]: 'x.x.x.x.x.x.x.x.' }),
  drums('laid-back', $t('Laid back'), 2, { [K]: 'X.....x...x..... X.....x...x...x.', [S]: '....X..o.o..X... ....X..o.o..X..o', [H]: 'x.o.x.o.x.o.x.o. x.o.x.o.x.o.x.xx' }),
  drums('boom-bap', $t('Boom bap'), 2, { [K]: 'X..x......x..... X..x...x..x.....', [S]: '....X.......X... ....X.......X.o.', [H]: 'x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x.' }),
  drums('half-time', $t('Half time'), 2, { [K]: 'X.........x..... ..x...x...x.....', [S]: '........X....... ........X.......', [H]: 'x.oox.oxx.oox.ox x.oox.oxxoxox.xx' }),
  drums('breakbeat', $t('Breakbeat'), 2, { [K]: 'X.X.......xx.... X.X.......x.....', [S]: '....X..o.o..X..o ....X..o.o....X.', [R]: 'x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x.' }),
  drums('bossa', $t('Bossa'), 2, { [K]: 'X..xX..xX..xX..x X..xX..xX..xX..x', [M]: 'x..x..x...x..x.. ..x...x..x..x...', [Z]: 'xoooxoooxoooxooo xoooxoooxoooxooo' }),
  drums('shuffle', $t('Shuffle'), 1, { [K]: 'X.......X..x....', [S]: '....X.......X...', [R]: 'x..xx..xx..xx..x' }),
  drums('afro-house', $t('Afro house'), 1, { [K]: 'X...X...X...X...', [M]: '..x..x....x..x..', [Z]: 'oxoxoxoxoxoxoxox', [T]: '......x.....x.x.', [W]: '..........x.....' }),
  drums('brushed-waltz', $t('Brushed waltz'), 1, { [K]: 'X...........', [S]: '....o...o...', [R]: 'x...x..ox...' }, 3),
  line('root-notes', $t('Root notes'), $t('Bass'), 36, 1, '0:0:3 4:0:3 8:0:3 12:0:3'),
  line('eighths', $t('Eighths'), $t('Bass'), 36, 1, '0:0:2:110 2:0:1:70 4:0:2 6:0:1:70 8:0:2:104 10:0:1:70 12:0:2 14:4:1:80'),
  line('off-the-beat', $t('Off the beat'), $t('Bass'), 36, 1, '2:0:2 6:0:2 10:0:2 14:0:2'),
  line('walking', $t('Walking'), $t('Bass'), 36, 2, '0:0:4 4:2:4 8:4:4 12:5:4 16:7:4 20:5:4 24:4:4 28:2:4'),
  line('acid', $t('Acid'), $t('Bass'), 36, 1, '0:0:1:118 2:0:1:70 3:7:1:110 5:0:1:80 6:2:2:100 8:0:1:118 10:6:1:90 11:0:1:70 12:4:1:110 14:3:2:90'),
  chords('one-five-six-four', $t('One, five, six, four'), [0, 4, 5, 3], [[0, 16]]),
  chords('six-four-one-five', $t('Six, four, one, five'), [5, 3, 0, 4], [[0, 16]]),
  chords('two-five-one', $t('Two, five, one'), [1, 4, 0, 0], [[0, 16]], [6]),
  chords('stabs', $t('Stabs'), [0, 0, 3, 4], [[0, 2], [6, 2], [10, 1], [14, 1]]),
  chords('pushed', $t('Pushed'), [0, 5, 3, 4], [[0, 6], [6, 10]], [6]),
  line('arpeggio', $t('Arpeggio'), $t('Melodies'), 60, 1, '0:0:1 1:2:1 2:4:1 3:7:1 4:9:1 5:7:1 6:4:1 7:2:1 8:0:1 9:2:1 10:4:1 11:7:1 12:9:1 13:7:1 14:4:1 15:2:1'),
  line('call-and-answer', $t('Call and answer'), $t('Melodies'), 60, 2, '0:4:3 3:5:1 4:4:2 6:2:4 12:0:2 14:2:2 16:4:3 19:5:1 20:7:2 22:5:4 28:4:4')
]
export const lengthOf = (pattern) => pattern.bars * (pattern.meter || 4) * 4 * STEP
