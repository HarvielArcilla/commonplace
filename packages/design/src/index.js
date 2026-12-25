// commonDesign app descriptor: what commonDrive needs to create, preview,
// merge and restore designs. The canvas itself lives in the desktop app.
//
// A design is kept the way a board is (one Y.Map per shape), so it merges,
// keeps history and settles conflicts shape by shape the same way.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { whiteboardApp } from '@commonplace/whiteboard'
import { chosenVersions } from '@commonplace/core/container'
import { allShapes, SHAPES } from '@commonplace/whiteboard/model'
import { BOOK, pagesIn, readBook } from './book.js'
import { COLORS } from './colors.js'
import { childrenOf, initDesign, placed, preview } from './model.js'
import { FROM, STORIES, STYLES, setWords, storyFrom, storyText } from './story.js'
import { MOTION } from './motion.js'
import { designTemplates } from './templates.js'

const stories = (ydoc) => [...ydoc.getMap(STORIES)].filter(([, t]) => t instanceof Y.Text).map(([id, t]) => [id, t.toString()])

// What can change: each shape, and each story's words.
function units (ydoc) {
  const out = whiteboardApp.units(ydoc)
  for (const [id, words] of stories(ydoc)) out.set(`story|${id}`, { kind: 'story', sig: words, text: words, words, prev: null })
  return out
}
function resolve (ydoc, rec, choice) {
  if (!rec.unit.startsWith('story|')) return whiteboardApp.resolve(ydoc, rec, choice)
  if (choice === 'current') return
  const id = rec.unit.slice(6)
  const present = chosenVersions(rec, choice).map((v) => JSON.parse(v.snapshot))
  if (!present.length) ydoc.getMap(STORIES).delete(id)
  else if (storyText(ydoc, id)) setWords(ydoc, id, present.join('\n\n'))
  else ydoc.getMap(STORIES).set(id, new Y.Text(present.join('\n\n')))
}

// (A publication is known by its cover. Its words show as gray.)
function thumbnail (ydoc) {
  if (!readBook(ydoc)) return whiteboardApp.thumbnail(ydoc)
  const all = placed(ydoc)
  const [cover] = pagesIn(all)
  const on = cover ? [cover, ...childrenOf(all, cover.id)] : []
  return whiteboardApp.thumbnail(ydoc, on.map((s) => (s.type === 'story' ? { ...s, type: 'rect', color: '#e9ebe7' } : s)))
}

export const designApp = {
  type: 'design',
  kind: 'design',
  name: $t('Design'),
  description: $t('Posters, social images, screen mockups, newsletters and booklets, with frames, shapes, text, images and components. Exports .png, .svg and .pdf.'),
  schemaVersion: 1,
  exports: ['png', 'svg', 'pdf', 'mp4', 'gif', 'webm'],
  initContent (ydoc) { initDesign(ydoc) },
  preview,
  thumbnail,
  starts: [{ name: $t('Publication'), template: 'design.publication', description: $t('A newsletter, booklet or report, with ordered pages and text that flows between them.') }],
  words: (ydoc) => [...stories(ydoc).map(([, words]) => words), ...allShapes(ydoc).map((s) => s.text || s.name).filter(Boolean)].join('\n'),
  linksTo: (ydoc) => stories(ydoc).map(([id]) => storyFrom(ydoc, id)?.file).filter(Boolean),
  units,
  resolve,
  snapshotUnit: (u) => (u?.words != null ? JSON.stringify(u.words) : whiteboardApp.snapshotUnit(u)),
  templates: designTemplates,
  history: { roots: [SHAPES, BOOK, STYLES, STORIES, FROM, MOTION, COLORS].map((name) => ({ name, type: 'map' })) }
}

export default designApp
