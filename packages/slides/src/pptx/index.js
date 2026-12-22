// PowerPoint files (.pptx, .pptm, .potx, .ppsx), opened as a presentation
// and saved back into the same file.

import { orDamaged } from '@commonplace/formats/damaged'
import * as Y from 'yjs'
import { fill } from '../fill.js'
import { Deck, MAX_PPTX_BYTES } from './read.js'
import { savePptx } from './save.js'
import { blankPptx } from './blank.js'

export { savePptx, MAX_PPTX_BYTES }

// Fills an empty presentation from a file. Returns { slides, left }: what
// has been left out of sight, in words.
export const openPptx = orDamaged(async (ydoc, bytes) => {
  const d = await Deck.open(bytes)
  fill(ydoc, d)
  return { slides: d.slides.length, left: [...d.left] }
})

export async function updateFromPptx (ydoc, bytes) { fill(ydoc, await Deck.open(bytes)) }

// A presentation as a new PowerPoint file: its changes from an empty one.
export async function exportPptx (ydoc, { title = '' } = {}) {
  const bytes = await blankPptx(ydoc, title)
  const base = new Y.Doc()
  await openPptx(base, bytes)
  return savePptx(bytes, base, ydoc)
}

