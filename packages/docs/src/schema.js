// A document's nodes and marks, as the editor has them (editor.js), for
// reading and writing documents without a window.

import * as Y from 'yjs'
import { getSchema, Mark } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Code from '@tiptap/extension-code'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import TextAlign from '@tiptap/extension-text-align'
import { TextStyleKit } from '@tiptap/extension-text-style'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import Highlight from '@tiptap/extension-highlight'
import { Mathematics } from '@tiptap/extension-mathematics'
import { prosemirrorJSONToYXmlFragment } from '@tiptap/y-tiptap'
import { Chip } from './chips.js'
import { Footnote, TableOfContents } from './extras.js'
import { PageList } from './page-list.js'
import { Bibliography } from './references.js'
import { PageBreak } from './pagination.js'
import { Indent } from './indent.js'
import { LineSpacing } from './line-spacing.js'
import { EmbedFrom } from './embeds.js'
import { CommentMark, Insertion, Deletion, Modification, SuggestedBlock } from './review.js'
import { Kept, KeptBlock } from './kept.js'
import { spanned } from './units.js'

const raised = (name, tag, excludes) => Mark.create({
  name,
  excludes,
  parseHTML () { return [{ tag: `${tag}:not([data-type])` }] },
  renderHTML () { return [tag, 0] },
  renderMarkdown: (node, h) => `<${tag}>${h.renderChildren(node)}</${tag}>`
})
export const Superscript = raised('superscript', 'sup', 'subscript superscript')
export const Subscript = raised('subscript', 'sub', 'superscript subscript')

// Code among words can be a link, or bold, as in Markdown it often is.
export const InlineCode = Code.extend({ excludes: 'code' })

export const Checklist = [TaskList, TaskItem.configure({ nested: true })]

export const EXTENSIONS = [
  InlineCode,
  StarterKit.configure({ undoRedo: false, code: false, heading: { levels: [1, 2, 3] }, link: { openOnClick: false, HTMLAttributes: { rel: 'noopener noreferrer', target: null } } }),
  ...Checklist,
  Mathematics,
  TableKit,
  Image.configure({ allowBase64: true, inline: false }),
  EmbedFrom,
  Indent,
  LineSpacing,
  CommentMark,
  Insertion,
  Deletion,
  Modification,
  SuggestedBlock,
  Superscript,
  Subscript,
  Kept,
  KeptBlock,
  PageBreak,
  Footnote,
  TableOfContents,
  Bibliography,
  Chip,
  PageList,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TextStyleKit.configure({ backgroundColor: false, lineHeight: false }),
  Highlight.configure({ multicolor: true })
]

// A cell takes up a sensible number of columns and rows, whatever someone
// else's copy says: a table is laid out in memory a place at a time.
export function sensibleCells (schema) {
  for (const type of [schema.nodes.tableCell, schema.nodes.tableHeader]) {
    const attrs = type.computeAttrs
    type.computeAttrs = (a) => attrs.call(type, a && ((a.colspan ?? 1) !== 1 || (a.rowspan ?? 1) !== 1) ? { ...a, colspan: spanned(a.colspan), rowspan: spanned(a.rowspan, 5000) } : a)
  }
  return schema
}

let made = null
export const schemaOf = () => (made ||= sensibleCells(getSchema(EXTENSIONS)))

// The editor's nodes (as JSON) as Yjs has them, ready to put in a document.
export function toY (nodes) {
  const f = new Y.Doc().getXmlFragment('x')
  prosemirrorJSONToYXmlFragment(schemaOf(), { type: 'doc', content: nodes }, f)
  return f.toArray().map((el) => el.clone())
}
