// A song from another program's file, put into one of ours (midi.js,
// musicxml.js and dawproject.js read them), beside what's in it already.

import { addClip, addEffect, addTrack, readSong, setSong, setTempoAt, setMark, setTrack, MASTER } from './model.js'

// alone: into an empty song, so its tempo, key and time come too.
export function putInSong (ydoc, from, { alone = !readSong(ydoc).tracks.length, at = 0 } = {}) {
  const made = []
  ydoc.transact(() => {
    if (alone) {
      const { tempo, beats, beat, key, scale } = from
      setSong(ydoc, { tempo, beats, beat, key, scale })
      for (const c of from.tempos || []) setTempoAt(ydoc, c.at, c.bpm)
      for (const m of from.marks || []) if (m.name) setMark(ydoc, m.at, m.name)
      if (from.master) setTrack(ydoc, MASTER, from.master)
    }
    const ids = new Map()
    for (const { clips = [], effects = [], id, out: _out, ...fields } of from.tracks) {
      if (!fields.name) delete fields.name
      const track = addTrack(ydoc, fields.kind, fields)
      made.push(track)
      if (id) ids.set(id, track)
      for (const { notes, ...clip } of clips) addClip(ydoc, track, { ...clip, start: clip.start + at }, notes)
      for (const e of effects) addEffect(ydoc, track, e.type, e)
    }
    for (const t of from.tracks) if (t.out && ids.has(t.out)) setTrack(ydoc, ids.get(t.id), { out: ids.get(t.out) })
  })
  return made
}
