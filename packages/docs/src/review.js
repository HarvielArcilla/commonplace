// Reviewing a document: comments and suggested changes (runs in the window).
//
// Comments are anchored with a `comment` mark on the text they're about, so
// the anchor moves with the text as people edit. Several comments can cover
// the same words. The threads themselves live in the document's 'comments'
// map (see ./comments.js). People who can only comment can't add marks to
// the text, so their threads carry the anchor instead: two CRDT relative
// positions ({ kind: 'text', from, to }), which move with the text the same
// way, drawn as decorations that look like the mark.
//
// Suggesting mode turns every edit into a tracked change instead: inserted
// text gets an `insertion` mark, deleted text a `deletion` mark and stays
// visible, formatting changes a `modification` mark. Anyone who can edit can
// accept or reject each suggestion. Who suggested what is kept in the
// document's 'suggestions' map, by suggestion id.

import { $t } from '@commonplace/words'
import { Extension, Mark, mergeAttributes } from '@tiptap/core'
import { Document } from '@tiptap/extension-document'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import * as Y from 'yjs'
import { ySyncPluginKey, absolutePositionToRelativePosition, relativePositionToAbsolutePosition } from '@tiptap/y-tiptap'
import {
  suggestChanges, suggestChangesKey, isSuggestChangesEnabled, transformToSuggestionTransaction,
  enableSuggestChanges, disableSuggestChanges
} from '@handlewithcare/prosemirror-suggest-changes'
import { settle, suggestBlock, suggestionOn } from './settle.js'

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')

// ---- comments ---------------------------------------------------------------

export const CommentMark = Mark.create({
  name: 'comment',
  inclusive: false,
  excludes: '', // overlapping comments on the same words
  addAttributes () {
    return { id: { default: null, parseHTML: (el) => el.getAttribute('data-comment'), renderHTML: (a) => ({ 'data-comment': a.id }) } }
  },
  parseHTML () { return [{ tag: 'span[data-comment]' }] },
  renderHTML ({ HTMLAttributes }) { return ['span', mergeAttributes(HTMLAttributes, { class: 'cp-comment' }), 0] },
  addCommands () {
    return {
      addComment: (id) => ({ tr, state, dispatch }) => {
        const { from, to, empty } = state.selection
        if (empty) return false
        // Commenting isn't an edit, even in suggesting mode.
        if (dispatch) dispatch(tr.addMark(from, to, state.schema.marks.comment.create({ id })).setMeta(suggestChangesKey, { skip: true }))
        return true
      },
      removeComment: (id) => ({ tr, state, dispatch }) => {
        const type = state.schema.marks.comment
        state.doc.descendants((node, pos) => {
          for (const m of node.marks) if (m.type === type && m.attrs.id === id) tr.removeMark(pos, pos + node.nodeSize, m)
        })
        if (dispatch) dispatch(tr.setMeta(suggestChangesKey, { skip: true }))
        return true
      }
    }
  }
})

const anchorsKey = new PluginKey('cp-text-anchors')
const toB64 = (bytes) => btoa(String.fromCharCode(...bytes))
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

// An anchor for the text from..to that doesn't change the document.
export function textAnchor (editor, from, to) {
  const ys = ySyncPluginKey.getState(editor.state)
  if (!ys?.binding) return null
  const rel = (pos) => toB64(Y.encodeRelativePosition(absolutePositionToRelativePosition(pos, ys.type, ys.binding.mapping)))
  return { kind: 'text', from: rel(from), to: rel(to) }
}

// Where the threads anchored that way are now: Map(id -> { from, to }).
function textAnchored (state) {
  const out = new Map()
  const ys = ySyncPluginKey.getState(state)
  if (!ys?.binding) return out
  ys.doc.getMap('comments').forEach((thread, id) => {
    const a = thread?.get?.('anchor')
    if (a?.kind !== 'text') return
    try {
      const at = (s) => relativePositionToAbsolutePosition(ys.doc, ys.type, Y.decodeRelativePosition(fromB64(s)), ys.binding.mapping)
      const from = at(a.from)
      const to = at(a.to)
      if (from != null && to != null && to > from && to <= state.doc.content.size) out.set(id, { from, to })
    } catch {}
  })
  return out
}

// Draws text-anchored threads like the comment mark.
export const CommentAnchors = Extension.create({
  name: 'commentAnchors',
  addProseMirrorPlugins () {
    return [new Plugin({
      key: anchorsKey,
      props: {
        decorations (state) {
          const decos = [...textAnchored(state)].map(([id, { from, to }]) => Decoration.inline(from, to, { class: 'cp-comment', 'data-comment': id }))
          return decos.length ? DecorationSet.create(state.doc, decos) : DecorationSet.empty
        }
      }
    })]
  },
  addCommands () {
    return {
      // Redraws after the threads change (they live outside the text).
      refreshCommentAnchors: () => ({ tr, dispatch }) => {
        if (dispatch) dispatch(tr.setMeta(anchorsKey, true).setMeta(suggestChangesKey, { skip: true }).setMeta('addToHistory', false))
        return true
      }
    }
  }
})

// Where each comment's text is now: Map(id -> { from, to, text }).
export function commentAnchors (editor) {
  const out = new Map()
  for (const [id, { from, to }] of textAnchored(editor.state)) out.set(id, { from, to, text: editor.state.doc.textBetween(from, to, ' ') })
  const type = editor.schema.marks.comment
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return
    for (const m of node.marks) {
      if (m.type !== type) continue
      const a = out.get(m.attrs.id)
      if (a) { a.to = pos + node.nodeSize; a.text += node.text } else out.set(m.attrs.id, { from: pos, to: pos + node.nodeSize, text: node.text })
    }
  })
  return out
}

// ---- suggestions --------------------------------------------------------------

const suggestionMark = (name, tag, excludes, extraAttrs = {}) => Mark.create({
  name,
  inclusive: false,
  excludes,
  addAttributes () {
    return {
      id: { default: null, parseHTML: (el) => el.getAttribute('data-id'), renderHTML: (a) => ({ 'data-id': a.id }) },
      ...extraAttrs
    }
  },
  parseHTML () { return [{ tag: `${tag}[data-id]` }] },
  renderHTML ({ HTMLAttributes }) { return [tag, mergeAttributes(HTMLAttributes, { class: `cp-${name}` }), 0] }
})

export const Insertion = suggestionMark('insertion', 'ins', 'deletion modification insertion')
export const Deletion = suggestionMark('deletion', 'del', 'insertion modification deletion')
export const Modification = suggestionMark('modification', 'span', 'deletion insertion', {
  type: { default: null, rendered: false },
  attrName: { default: null, rendered: false },
  previousValue: { default: null, rendered: false },
  newValue: { default: null, rendered: false }
})

// Whole blocks suggested (see settle.js).
export const SuggestedBlock = Extension.create({
  name: 'suggestedBlock',
  addGlobalAttributes () {
    return [{
      types: ['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'codeBlock', 'table', 'image', 'horizontalRule', 'blockMath', 'pageBreak', 'keptBlock', 'tableOfContents', 'bibliography', 'pageList'],
      attributes: { suggested: { default: null, keepOnSplit: false, parseHTML: () => null, renderHTML: (a) => (a.suggested ? { 'data-suggested': a.suggested.split(':')[0] } : {}) } }
    }]
  }
})

// (The suggestion library marks the block itself, for a moment: the shared
// document doesn't keep marks on blocks.)
export const ReviewDocument = Document.extend({ marks: 'insertion modification deletion' })

const tracked = (tr) => {
  const y = tr.getMeta('y-sync$') || {}
  return !tr.getMeta('history$') && !tr.getMeta('collab$') && !y.isUndoRedoOperation && !y.isChangeOrigin && !('skip' in (tr.getMeta(suggestChangesKey) || {}))
}

export const Suggestions = Extension.create({
  name: 'suggestions',
  addOptions () { return { onNewSuggestion: () => {} } },
  addExtensions () { return [Insertion, Deletion, Modification, SuggestedBlock] },
  addProseMirrorPlugins () {
    return [suggestChanges()]
  },
  // In suggesting mode, every edit I make becomes a suggestion.
  dispatchTransaction ({ transaction, next }) {
    const state = this.editor.state
    if (!isSuggestChangesEnabled(state) || !transaction.docChanged || !tracked(transaction)) return next(transaction)
    const created = []
    const tr = transformToSuggestionTransaction(transaction, state, () => { const id = newId(); created.push(id); return id })
    const marked = []
    tr.doc.forEach((node, pos) => { const m = node.marks.find((x) => ['insertion', 'deletion'].includes(x.type.name)); if (m) marked.push({ node, pos, m }) })
    for (const { node, pos, m } of marked.reverse()) {
      const was = suggestionOn(node)
      // (Taking out what was only suggested takes it away.)
      if (was?.kind === 'insertion' && m.type.name === 'deletion') { tr.delete(pos, pos + node.nodeSize); continue }
      tr.removeNodeMark(pos, m)
      if (!was) suggestBlock(tr, pos, m.type.name, m.attrs.id)
    }
    next(tr)
    if (created.length) queueMicrotask(() => this.options.onNewSuggestion(created))
  },
  addCommands () {
    const run = (cmd) => ({ state, dispatch }) => cmd(state, dispatch)
    const settling = (id, accept) => ({ tr, dispatch }) => { if (dispatch) dispatch(settle(tr, { id, accept }).setMeta(suggestChangesKey, { skip: true })); return true }
    return {
      setSuggesting: (on) => run(on ? enableSuggestChanges : disableSuggestChanges),
      acceptSuggestion: (id) => settling(id, true),
      rejectSuggestion: (id) => settling(id, false),
      settleSuggestions: (accept) => settling(null, accept)
    }
  }
})

export const isSuggesting = (editor) => isSuggestChangesEnabled(editor.state)

const NAMES = { image: 'picture', horizontalRule: 'line', table: $t('empty table'), blockMath: 'formula', pageBreak: $t('page break'), tableOfContents: $t('table of contents'), bibliography: $t('list of sources'), pageList: $t('list of pages'), paragraph: $t('empty line') }

// Every suggestion in document order: [{ id, kinds, inserted, deleted, from }].
export function suggestionList (editor) {
  const { insertion, deletion, modification } = editor.schema.marks
  const out = new Map()
  let block = 0
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock) block++
    const whole = suggestionOn(node)
    // (Its words are marked too, and said then.)
    if (whole && !out.has(whole.id)) out.set(whole.id, { id: whole.id, kinds: new Set([whole.kind]), inserted: '', deleted: '', from: pos })
    if (whole && !node.textContent.replace(/\u200B/g, '')) out.get(whole.id)[whole.kind === 'insertion' ? 'inserted' : 'deleted'] += `[${NAMES[node.type.name] || 'block'}]`
    for (const m of node.marks) {
      if (m.type !== insertion && m.type !== deletion && m.type !== modification) continue
      const s = out.get(m.attrs.id) || { id: m.attrs.id, kinds: new Set(), inserted: '', deleted: '', from: pos }
      s.kinds.add(m.type.name)
      const said = m.type === insertion ? 'inserted' : m.type === deletion ? 'deleted' : null
      const text = (node.text || '').replace(/\u200B/g, '')
      // (Each paragraph on a line of its own.)
      if (said && text) { s[said] += s.block && s.block !== block && s[said] ? `\n${text}` : text; s.block = block }
      out.set(m.attrs.id, s)
    }
  })
  return [...out.values()].map(({ block: _block, ...s }) => {
    const said = { inserted: s.inserted.trim(), deleted: s.deleted.trim() }
    // (Only the break between two paragraphs, or an empty one.)
    if (!said.inserted && !said.deleted) for (const [kind, key] of [['insertion', 'inserted'], ['deletion', 'deleted']]) if (s.kinds.has(kind)) said[key] = '[empty line]'
    return { ...s, kinds: [...s.kinds], ...said }
  })
}

// The document as it would be if every pending suggestion were rejected:
// what exports use, since suggestions aren't part of the text until accepted.
export const withoutSuggestions = (editor) => settle(editor.state.tr, { accept: false }).doc.toJSON()
