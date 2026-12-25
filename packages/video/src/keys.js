// Values that change over time (keyframes): where a clip, an overlay or a
// title is, how large, how turned, how much it shows and how loud it is, at
// moments someone chose, and in between them on the way. No DOM code.
//
//   ydoc.getMap('video.keys')  '<id>.<field>.<at>': [value, ease], as
//     @commonplace/core/moments keeps them; at: whole microseconds of the
//     clip's own time, so trimming or moving it keeps each on its frame

import { copyMoments, EASES, readMoments, removeMoment, removeMoments, setMoment, valueAt } from '@commonplace/core/moments'

export { EASES, valueAt }
export const KEYS = 'video.keys'
// What can change over time: [least, most, what it is without].
export const MOVES = { x: [-1, 2, 0.5], y: [-1, 2, 0.5], size: [0.02, 8, 1], turn: [-1080, 1080, 0], opacity: [0, 1, 1], volume: [0, 2, 1] }

// Map(id -> { field: [{ at, value, ease }, in order] }).
export const readKeys = (ydoc) => readMoments(ydoc.getMap(KEYS), MOVES)

// An item's own time at a moment of the video.
export const ownTime = (item, t) => (item.in || 0) + Math.round((t - item.start) * (item.speed || 1))

// One thing about an item at a moment: what its keys say, or what it is.
export const nowOf = (item, field, t) => (item.keys?.[field] ? valueAt(item.keys[field], ownTime(item, t)) : item[field])

export const setKey = (ydoc, item, field, t, value, ease = null) => setMoment(ydoc.getMap(KEYS), MOVES, item.id, field, ownTime(item, t), value, ease)
export const removeKey = (ydoc, id, field, at) => removeMoment(ydoc.getMap(KEYS), id, field, at)
export const removeKeys = (ydoc, id, field = null) => removeMoments(ydoc.getMap(KEYS), id, field)
export const copyKeys = (ydoc, from, to) => copyMoments(ydoc.getMap(KEYS), from, to)
