// A frame of a design by itself, to put in another file: a small design of
// its own, holding only what that frame shows (its colors looked up, what's
// on its master with it), and how it moves. It opens with nothing else at
// hand, and whoever reads it reads it as any design. No DOM code.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { allShapes, SHAPES } from '@commonplace/whiteboard/model'
import { childrenOf, readyShapes } from './model.js'
import { lastsOf, MOTION, movesOn, readMotion } from './motion.js'
import { STORIES, STYLES, storyText } from './story.js'

export const MOST_BYTES = 12e6

// { bytes, w, h, lasts (milliseconds; 0 when nothing moves) }
export function packFrame (ydoc, frameId, measure) {
  const all = readyShapes(ydoc, undefined, measure)
  const f = all.find((s) => s.id === frameId)
  if (f?.type !== 'frame') return null
  const out = new Y.Doc()
  const list = [f, ...(f.under || []).map((s) => ({ ...s, id: `m-${s.id}`, parent: f.id })), ...childrenOf(all, frameId)]
  const ids = new Set(list.map((s) => s.id))
  // (Copies of a component need it with them, and it those that are in it;
  // it draws nothing itself.)
  for (const s of list) {
    const c = s.type === 'instance' && !ids.has(s.ref) && all.find((x) => x.id === s.ref)
    if (c) for (const x of [{ ...c, parent: null }, ...childrenOf(all, c.id)]) if (!ids.has(x.id)) { ids.add(x.id); list.push(x) }
  }
  const [shapes, motion, was] = [out.getMap(SHAPES), out.getMap(MOTION), ydoc.getMap(MOTION)]
  out.transact(() => {
    list.forEach((s, z) => {
      const { id, text, laid, under, spread, side, no, mate, moved, of, page, master, from, fills, locked, mattes, ...rest } = s
      const m = new Y.Map()
      shapes.set(id, m)
      for (const [k, v] of Object.entries({ ...rest, z })) if (v != null && k !== 'parent') m.set(k, v)
      if (s.parent && ids.has(s.parent)) m.set('parent', s.parent)
      if (text != null) m.set('text', new Y.Text(text))
      if (s.type === 'story' && !out.getMap(STORIES).has(s.story)) out.getMap(STORIES).set(s.story, new Y.Text(storyText(ydoc, s.story)?.toString() || ''))
    })
    for (const [k, v] of ydoc.getMap(STYLES)) out.getMap(STYLES).set(k, v)
    for (const [k, v] of was) if (ids.has(k.slice(0, k.indexOf('.')))) motion.set(k, v)
  })
  const bytes = Y.encodeStateAsUpdate(out)
  out.destroy()
  if (bytes.length > MOST_BYTES) throw new Error($t('This frame contains too much data to insert in another file. Reduce the size of its images first.'))
  return { bytes, w: f.w, h: f.h, lasts: movesOn(all, readMotion(ydoc))(frameId) ? lastsOf(f) : 0 }
}

// Open again: { ydoc, frame }, or null when it isn't one.
export function openFrame (bytes) {
  const ydoc = new Y.Doc()
  try { Y.applyUpdate(ydoc, bytes) } catch { ydoc.destroy(); return null }
  const frame = allShapes(ydoc).find((s) => s.type === 'frame' && !s.parent)?.id
  if (!frame) { ydoc.destroy(); return null }
  return { ydoc, frame }
}
