// Ready-made designs for "New from a template": publications, set up with
// their masters, styles and a story to write over.

import { $t } from '@commonplace/words'
import { addShape, allShapes, SHAPES } from '@commonplace/whiteboard/model'
import { addPage, makeBook, mastersIn, mm, readBook } from './book.js'
import { settle } from './model.js'
import { newStory, setStyle } from './story.js'

const INK = '#1f2430'
const GREEN = '#2f6b55'

function start (ydoc, book) {
  const all = ydoc.getMap(SHAPES)
  for (const k of [...all.keys()]) all.delete(k)
  const page = makeBook(ydoc, book)
  settle(ydoc) // (so what’s put on a page is where the page is)
  const master = mastersIn(allShapes(ydoc))[0].id
  const b = readBook(ydoc)
  const add = (parent, fields) => addShape(ydoc, { ...fields, parent })
  // (On the master, right-hand pages are drawn; left-hand ones mirror them.)
  const m = { x: -(b.w + 160), y: 0 }
  const foot = b.h - b.bottom + mm(6)
  return { b, page, master, add, m, foot, inner: b.w - b.inside - b.outside }
}
// Pages after the first, a story running through all of them.
function flowing (ydoc, page, from, words, frames) {
  const story = newStory(ydoc, words)
  frames.forEach((f, i) => { const on = i ? addPage(ydoc, { from }) : page; addShape(ydoc, { type: 'story', color: 'none', x: 0, y: 0, w: 400, h: 400, fills: true, ...f, parent: on, story, at: i + 1 }) })
  return story
}

const NEWS = `# What this newsletter is about, in one good headline

> A sentence or two under the headline says why anybody should read on.

This is one story, and it runs through every frame it’s given: down this column, into the next, and over onto the pages that follow. Double-click it to write your own. Everything after moves along by itself.

Paragraphs are set in styles. Change Body or Heading once, in the panel at the side with nothing selected, and every one of them changes.

## A heading, when the subject turns

Pictures can sit anywhere, over one column or across two. Select one and choose how far the words keep away from it, and they run around it.

The page number and the name at the foot of each page are on the master page, to the left of the first. Change them there and they change everywhere.

## What’s on this month

- Something on the first Friday
- Something else, a week after
- And a reminder about the thing people forget

## Coming next

A story from a document in your Drive can go here instead: select this text, then choose Bring in a document in the panel. When the document changes, it says so.

When it’s finished, save it as a PDF to send round, or for a print shop, with marks to cut by and color past the edge.`

const BOOK_TEXT = `# The first chapter

It begins here. This is a small book: pages face each other, page numbers sit on the outside, and the name of the chapter runs along the top by itself.

Write in it by double-clicking, or bring in a document from your Drive. If there’s more than fits, the panel at the side says how many words are left over, and Add pages makes as many as they need.

It prints two ways. A print shop takes the PDF as it is. At home, choose Booklet to fold when you save it: the pages come out in the order that makes a book of them when the sheets are printed on both sides, stacked and folded.

{next page}

# The second chapter

Every line that starts with one # is a title, and the contents page lists them all with the pages they’re on.`

export const designTemplates = [
  {
    id: 'design.publication',
    name: $t('Publication'),
    description: $t('Blank pages with margins, and a master page for repeated elements'),
    build (ydoc) {
      ydoc.transact(() => {
        const { b, page, master, add, m, foot, inner } = start(ydoc, { w: mm(210), h: mm(297), facing: false })
        add(master, { type: 'text', x: m.x + b.inside, y: m.y + foot, w: inner, h: 26, text: '{page}', size: 12, align: 'center', color: INK })
        flowing(ydoc, page, master, '', [{}])
      })
    }
  },
  {
    id: 'design.newsletter',
    name: $t('Newsletter'),
    description: $t('Four pages in columns, with a masthead and a continuous story'),
    build (ydoc) {
      ydoc.transact(() => {
        const { b, page, master, add, m, foot, inner } = start(ydoc, { w: mm(210), h: mm(297), facing: true, cols: 3, gutter: mm(6), top: mm(18), bottom: mm(22), inside: mm(16), outside: mm(16) })
        const plain = plainMaster(ydoc, b)
        add(master, { type: 'rect', x: m.x + b.inside, y: m.y + foot - mm(2), w: inner, h: 1, color: INK, stroke: 'none', radius: 0 })
        add(master, { type: 'text', x: m.x + b.inside, y: m.y + foot, w: inner * 0.7, h: 26, text: $t('The Lantern'), size: 11, color: INK, italic: true })
        add(master, { type: 'text', x: m.x + b.inside + inner * 0.7, y: m.y + foot, w: inner * 0.3, h: 26, text: '{page}', size: 11, align: 'right', color: INK })
        const x = b.w + b.inside // (the first page is on the right)
        ydoc.getMap(SHAPES).get(page).set('from', plain)
        add(page, { type: 'rect', x: b.w - b.bleed, y: -b.bleed, w: b.w + b.bleed * 2, h: mm(52), color: GREEN, stroke: 'none', radius: 0 })
        add(page, { type: 'text', x: x - 8, y: mm(12), w: inner + 16, h: 100, text: $t('The Lantern'), size: 74, font: 'Playfair Display', color: '#ffffff', leading: 1.1 })
        add(page, { type: 'text', x, y: mm(38), w: inner, h: 28, text: $t('News from the harbour    Winter'), size: 14, italic: true, color: '#e4efe9' })
        setStyle(ydoc, 'title', { size: 32, font: 'Playfair Display' })
        setStyle(ydoc, 'body', { size: 12.8, leading: 1.45 })
        const col = (inner - b.gutter * 2) / 3
        add(page, { type: 'rect', x: x + col * 2 + b.gutter * 2, y: mm(64), w: col, h: mm(62), color: '#d9d2c3', stroke: 'none', radius: 0, around: 10 })
        flowing(ydoc, page, master, NEWS, [{ fills: false, x, y: mm(62), w: inner, h: b.h - mm(62) - b.bottom, cols: 3, gutter: b.gutter }, {}, {}, {}])
      })
    }
  },
  {
    id: 'design.booklet',
    name: $t('Booklet'),
    description: $t('A small book with a cover, a table of contents and chapters'),
    build (ydoc) {
      ydoc.transact(() => {
        const { b, page, master, add, m, foot, inner } = start(ydoc, { w: mm(148), h: mm(210), facing: true, first: 1, top: mm(22), bottom: mm(24), inside: mm(20), outside: mm(16) })
        const plain = plainMaster(ydoc, b)
        add(master, { type: 'text', x: m.x + b.inside, y: m.y + mm(10), w: inner, h: 24, text: '{heading}', size: 10.5, italic: true, align: 'right', color: '#6a706b' })
        add(master, { type: 'text', x: m.x + b.inside, y: m.y + foot, w: inner, h: 24, text: '{page}', size: 11, align: 'right', color: INK })
        const shapes = ydoc.getMap(SHAPES)
        shapes.get(page).set('from', plain)
        shapes.get(page).set('color', GREEN)
        add(page, { type: 'text', x: b.w + b.inside, y: mm(56), w: inner, h: 130, text: $t('A small book'), size: 44, color: '#ffffff', font: 'EB Garamond', leading: 1.1 })
        add(page, { type: 'text', x: b.w + b.inside, y: mm(84), w: inner, h: 30, text: $t('By you'), size: 16, italic: true, color: '#e4efe9', font: 'EB Garamond' })
        for (const [style, more] of [['body', { size: 14.5, leading: 1.45, align: 'justify', drop: 3 }], ['title', { size: 28, after: 30 }], ['heading', { size: 18 }], ['subheading', { size: 15 }], ['quote', { size: 15 }], ['list', { size: 14.5 }]]) setStyle(ydoc, style, { font: 'EB Garamond', ...more })
        const contents = addPage(ydoc, { from: plain })
        flowing(ydoc, contents, plain, '# Contents\n\n{contents}', [{}])
        flowing(ydoc, addPage(ydoc, { from: master }), master, BOOK_TEXT, [{}, {}])
      })
    }
  }
]

// A second master, with nothing on it: covers.
function plainMaster (ydoc, b) {
  return addShape(ydoc, { type: 'frame', x: -(b.w + 160), y: b.h + 120, w: b.w, h: b.h, color: '#ffffff', name: $t('Plain'), master: 2 })
}
