// Several takes of the same place in a song: one is heard, the others are
// kept. Going round a loop while recording makes one each time; so does
// recording again over a recording. Cut a clip, and each part can have the
// take that was best there. No DOM code.
//
//   ydoc.getMap('music.takes')  '<take>.<field>': set (which takes belong
//                               together), source, name, n (which it was),
//                               into (where in its recording the set's
//                               beginning is, whole microseconds; before the
//                               recording starts when it's less than 0)
// and a clip has `set` and `take`. Whatever's trimmed or cut, a clip's place
// in one take is its place in another, moved by the difference of `into`.

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import { gather, put } from '@commonplace/core/fields'
import { CLIPS, TAKES, addClip, readSettings, readSong, removeClip, setClip, splitClip } from './model.js'

const SHORT = 10000 // us: less than this isn't a clip

export function readTakes (ydoc, set) {
  return [...gather(ydoc.getMap(TAKES), 'set')].filter(([, t]) => t.set === set && typeof t.source === 'string' && Number.isFinite(t.into))
    .map(([id, t]) => ({ id, source: t.source, name: String(t.name || $t('Take')), n: Number.isFinite(t.n) ? t.n : 0, into: Math.round(t.into) }))
    .sort((a, b) => a.n - b.n || (a.id < b.id ? -1 : 1))
}

function addTake (ydoc, set, fields) {
  const id = newId()
  put(ydoc.getMap(TAKES), id, { set, n: (readTakes(ydoc, set).at(-1)?.n || 0) + 1, ...fields })
  return id
}

// Hears another take in a clip. long(source): how long a recording is, in
// microseconds, if that's known. Says whether there was enough of it here.
export function chooseTake (ydoc, clip, takeId, long = () => Infinity) {
  const all = readTakes(ydoc, clip.set)
  const to = all.find((t) => t.id === takeId)
  if (!to) return false
  const by = to.into - (all.find((t) => t.id === clip.take)?.into ?? 0)
  // (One that began later or ended sooner is heard for what there is of it.)
  const from = Math.max(0, clip.in + by)
  const out = Math.min(long(to.source), clip.out + by)
  if (out - from < Math.max(SHORT, (clip.out - clip.in) / 4)) return false
  const { clock } = readSettings(ydoc)
  const start = clock.ticks(clock.seconds(clip.start) + (from - clip.in - by) / 1e6 / clip.speed)
  setClip(ydoc, clip.id, { take: to.id, source: to.source, name: to.name, in: from, out, ...(from !== clip.in + by ? { start: Math.round(start) } : {}) })
  return true
}

// Puts a recording on a track: { source, name, start (tick), in, out }.
// Over one that's there, it's another take of that, and the one that's
// heard, just where it was recorded. Returns its clip's id.
export function record (ydoc, track, rec) {
  const at = (clock, start, us, speed = 1) => clock.ticks(clock.seconds(start) + us / 1e6 / speed)
  const clips = () => readSong(ydoc).tracks.find((t) => t.id === track)?.clips.filter((c) => c.source) || []
  const { clock } = readSettings(ydoc)
  const [a, b] = [rec.start, Math.round(at(clock, rec.start, rec.out - rec.in))]
  const over = (c) => c.start < b - 1 && c.start + c.length > a + 1
  // (One kept in time with the song, or backwards, is left as it is.)
  const under = clips().find((c) => over(c) && c.speed === 1 && !c.backwards)
  if (!under) return addClip(ydoc, track, rec)
  let made = null
  ydoc.transact(() => {
    let { set, take } = under
    if (!set) {
      set = newId()
      take = addTake(ydoc, set, { source: under.source, name: under.name || $t('Take 1'), into: under.in })
      setClip(ydoc, under.id, { set, take })
    }
    // Where the set begins, as this recording counts.
    const old = readTakes(ydoc, set).find((t) => t.id === take)
    const begins = clock.seconds(under.start) - (under.in - (old?.into ?? under.in)) / 1e6
    const into = Math.round(rec.in + (begins - clock.seconds(rec.start)) * 1e6)
    const mine = addTake(ydoc, set, { source: rec.source, name: rec.name, into })
    for (const c of clips()) {
      if (c.set !== set || !over(c)) continue
      let id = c.id
      if (c.start < a - 1) id = splitClip(ydoc, id, a) || id
      if (c.start + c.length > b + 1) splitClip(ydoc, id, b)
      if (made) { removeClip(ydoc, id); continue }
      made = id
      put(ydoc.getMap(CLIPS), id, { take: mine, source: rec.source, name: rec.name, start: a, in: rec.in, out: rec.out, fadeIn: null, fadeOut: null })
    }
  })
  return made
}
