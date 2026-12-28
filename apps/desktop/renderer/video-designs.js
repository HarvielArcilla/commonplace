// Frames of designs, taken from commonDesign to lay over a video: which files
// there are, and one frame packed up as it is now (@commonplace/design/still).

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { readShape } from '@commonplace/whiteboard/model'
import { facesIn, frames, readyShapes } from '@commonplace/design/model'
import { packFrame } from '@commonplace/design/still'
import { movesOn, readMotion } from '@commonplace/design/motion'
import { svg } from './ui.js'
import { kindIcon } from './icons.js'
import { state, cp } from './state.js'
import { pickList } from './pick-list.js'
import { facesReady } from './typefaces.js'
import { measureWith } from './motion-draw.js'

export const designs = () => state.files.filter((f) => f.kind === 'design' && !f.trashedAt && f.mayTake !== false && !f.waitingForPeer).sort((a, b) => (b.lastChangeAt || 0) - (a.lastChangeAt || 0)).map((f) => ({ id: f.docId, name: f.title || $t('Untitled'), icon: svg(kindIcon('design')) }))

// frame: which one, or none to ask beside the anchor when there are several.
export async function packed ({ file, frame = null, anchor = null }) {
  const f = state.files.find((x) => x.docId === file)
  const ydoc = new Y.Doc()
  try {
    Y.applyUpdate(ydoc, await cp.docState(file))
    const list = frames(ydoc)
    if (!list.length) throw new Error($t('“{title}” contains no frames.', { title: f?.title || $t('That design') }))
    let id = frame && list.some((x) => x.id === frame) ? frame : null
    if (frame && !id) throw new Error($t('This frame is no longer in the design.'))
    if (!id && list.length > 1 && anchor) {
      const moves = movesOn(readyShapes(ydoc, undefined, measureWith()), readMotion(ydoc))
      id = await new Promise((resolve) => pickList(anchor, { items: list.map((x) => ({ id: x.id, name: x.name || $t('Frame'), note: moves(x.id) ? $t('Animated') : '' })), placeholder: $t('Choose a frame'), onPick: resolve, onClose: () => setTimeout(() => resolve(null), 0) }))
      if (!id) return null
    }
    id ||= list[0].id
    const measure = measureWith()
    await facesReady(facesIn(readyShapes(ydoc, undefined, measure)))
    measure.version = 1
    const name = [f?.title || $t('Design'), list.length > 1 ? readShape(ydoc, id).name : null].filter(Boolean).join(', ')
    return { file, frame: id, name, at: Date.now(), ...packFrame(ydoc, id, measure) }
  } finally { ydoc.destroy() }
}
