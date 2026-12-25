// Songs to start from.

import { BAR } from './time.js'
import { PATTERNS, lengthOf } from './patterns.js'
import { addClip, addEffect, addTrack, readSettings, setMark, setSong, MASTER } from './model.js'

// rows: [kind, fields, [[pattern, from bar, for bars]...], effects]
function song (ydoc, settings, rows, marks = []) {
  setSong(ydoc, settings)
  const s = readSettings(ydoc)
  for (const [kind, fields, parts = [], effects = []] of rows) {
    const track = addTrack(ydoc, kind, fields)
    for (const [name, from, bars] of parts) {
      const p = PATTERNS.find((x) => x.name === name)
      const every = lengthOf(p)
      addClip(ydoc, track, { start: from * BAR(s), length: bars * BAR(s), ...(bars * BAR(s) > every ? { every } : {}), name }, p.notes(s.key, s.scale))
    }
    for (const [type, is] of effects) addEffect(ydoc, track, type, is)
  }
  for (const [bar, name] of marks) setMark(ydoc, bar * BAR(s), name)
  addEffect(ydoc, MASTER, 'limit', { push: 2 })
}

const template = (id, name, description, build) => ({ id, name, description, build: (ydoc) => ydoc.transact(() => build(ydoc)) })
export const TEMPLATES = [
  template('late-night', 'Late night', 'A slow beat, electric piano and an upright bass, to write over.', (ydoc) => song(ydoc, { tempo: 82, key: 9, scale: 'minor', swing: 0.45, loop: true, loopFrom: 0, loopTo: 8 * 1920 }, [
    ['drums', { sound: 'kit-dust' }, [['Laid back', 0, 8]]],
    ['notes', { sound: 'upright', volume: -2 }, [['Walking', 0, 8]]],
    ['notes', { sound: 'keys', room: 0.25, volume: -5 }, [['Pushed', 0, 8]], [['chorus', { mix: 0.3 }]]],
    ['notes', { sound: 'whistle', volume: -10, echo: 0.35, room: 0.3 }, [['Call and answer', 4, 4]]]
  ], [[0, 'Beginning'], [4, 'Tune']])),
  template('club', 'Four to the floor', 'A house track: kick, acid bass and stabs that duck under it.', (ydoc) => song(ydoc, { tempo: 124, key: 5, scale: 'minor', loop: true, loopFrom: 0, loopTo: 8 * 1920 }, [
    ['drums', { sound: 'kit-club' }, [['Four on the floor', 0, 16]]],
    ['notes', { sound: 'acid', volume: -6 }, [['Acid', 2, 14]], [['drive', { amount: 0.25 }]]],
    ['notes', { sound: 'stab', volume: -9, echo: 0.3 }, [['Stabs', 4, 12]]],
    ['notes', { sound: 'pad', volume: -12, room: 0.4 }, [['Six, four, one, five', 8, 8]]]
  ], [[0, 'In'], [4, 'Groove'], [8, 'Lift']])),
  template('band', 'Band', 'Tracks for a band: drums, bass, two guitars and a voice, ready to record.', (ydoc) => song(ydoc, { tempo: 112, key: 7, scale: 'major' }, [
    ['drums', { sound: 'kit-round' }, [['Straight rock', 0, 8]]],
    ['notes', { sound: 'bass' }, [['Eighths', 0, 8]]],
    ['audio', { name: 'Guitar' }, [], [['eq', { cut: 90 }]]],
    ['audio', { name: 'Second guitar', pan: 0.35 }, [], [['eq', { cut: 90 }]]],
    ['audio', { name: 'Voice', room: 0.2 }, [], [['eq', { cut: 100, high: 2 }], ['squeeze', { threshold: -22, ratio: 3 }]]]
  ])),
  template('podcast', 'Podcast', 'Two voices with leveling, and music under them.', (ydoc) => song(ydoc, { tempo: 90 }, [
    ['audio', { name: 'Host' }, [], [['eq', { cut: 80, high: 1.5 }], ['squeeze', { threshold: -24, ratio: 3, gain: 5 }]]],
    ['audio', { name: 'Guest' }, [], [['eq', { cut: 80, high: 1.5 }], ['squeeze', { threshold: -24, ratio: 3, gain: 5 }]]],
    ['notes', { name: 'Opening', sound: 'keys', volume: -14, room: 0.3 }, [['One, five, six, four', 0, 4]]]
  ]))
]
