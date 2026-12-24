// Pictures and tables in a document that come from another file
// (@commonplace/core/embed). They're ordinary pictures and tables, so they
// print, export and take comments like any other; `from` says where each is
// from. What's shown on one (that it's changed since, a way to its file) is
// drawn by the window over it, and is never part of the document.

import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { cleanFrom } from '@commonplace/core/embed'

export const EmbedFrom = Extension.create({
  name: 'embedFrom',
  addGlobalAttributes () {
    return [{
      types: ['image', 'table'],
      attributes: {
        from: { default: null, parseHTML: (el) => cleanFrom(el.getAttribute('data-from')), renderHTML: (a) => (a.from ? { 'data-from': JSON.stringify(a.from) } : {}) }
      }
    }]
  }
})

const key = new PluginKey('cp-embeds')

// render(from, pos): an element to show over it. Drawn again when its
// `from` changes, or after refreshEmbeds.
export const EmbedMarks = Extension.create({
  name: 'embedMarks',
  addOptions () { return { render: null } },
  addProseMirrorPlugins () {
    const { render } = this.options
    if (!render) return []
    const draw = (doc, round) => {
      const marks = []
      doc.descendants((node, pos) => {
        const from = node.attrs.from
        if (from) {
          marks.push(
            Decoration.widget(pos, (_view, getPos) => { const box = document.createElement('div'); box.className = 'cp-embed-at'; box.contentEditable = 'false'; box.append(render(from, getPos)); return box }, { side: 5, key: `${round} ${JSON.stringify(from)}`, ignoreSelection: true, stopEvent: () => true }),
            Decoration.node(pos, pos + node.nodeSize, { class: 'cp-embed' }))
        }
        return !from && node.type.name !== 'paragraph'
      })
      return DecorationSet.create(doc, marks)
    }
    return [new Plugin({
      key,
      state: {
        init: (_c, state) => ({ round: 0, set: draw(state.doc, 0) }),
        apply (tr, was) {
          const again = tr.getMeta(key)
          if (!tr.docChanged && !again) return was
          const round = was.round + (again ? 1 : 0)
          return { round, set: draw(tr.doc, round) }
        }
      },
      props: { decorations: (state) => key.getState(state).set }
    })]
  }
})

export const refreshEmbeds = (editor) => editor.view.dispatch(editor.state.tr.setMeta(key, true).setMeta('addToHistory', false))

// Everything in it that's from somewhere: [{ from, pos }].
export function embedsIn (doc) {
  const out = []
  doc.descendants((node, pos) => { if (node.attrs.from) out.push({ from: node.attrs.from, pos }); return !node.attrs.from })
  return out
}

const ACROSS = 570 // between a page's usual margins

// A table as taken from a sheet (sheets/embed.js), as this document's own.
export function tableOf ({ rows, widths = null }, { heading = false, paged = false } = {}) {
  const words = (x) => {
    const marks = [x.b && { type: 'bold' }, x.i && { type: 'italic' }, x.u && { type: 'underline' }, paged && x.fg && { type: 'textStyle', attrs: { color: x.fg } }].filter(Boolean)
    return { type: 'paragraph', attrs: paged && x.al ? { textAlign: x.al } : {}, content: x.text ? [{ type: 'text', text: x.text, ...(marks.length ? { marks } : {}) }] : [] }
  }
  // (Columns as wide beside each other as they were, across the page.)
  const all = widths?.length === rows[0]?.length ? widths.reduce((n, w) => n + w, 0) : 0
  const wide = (c) => (all ? { attrs: { colwidth: [Math.round(widths[c] / all * ACROSS)] } } : {})
  return { type: 'table', content: rows.map((r, i) => ({ type: 'tableRow', content: r.map((x, c) => ({ type: heading && i === 0 ? 'tableHeader' : 'tableCell', ...wide(c), content: [words(x)] })) })) }
}

// Puts what it is now in place of what it was: a picture keeps its width, a
// table is made again. `node` is JSON: an image's attributes, or a table.
export function replaceEmbed (editor, pos, node, from) {
  const { state } = editor
  const was = state.doc.nodeAt(pos)
  if (!was?.attrs.from) return false
  const tr = state.tr
  if (was.type.name === 'image') {
    const { width } = was.attrs
    const { w, h, ...more } = node
    tr.setNodeMarkup(pos, null, { ...was.attrs, ...more, ...(width ? { height: Math.round(width * h / w) } : {}), from })
  } else tr.replaceWith(pos, pos + was.nodeSize, state.schema.nodeFromJSON({ ...node, attrs: { ...was.attrs, from } }))
  editor.view.dispatch(tr)
  return true
}

// It stays as it is, and is this document's own from now on.
export function detachEmbed (editor, pos) {
  const was = editor.state.doc.nodeAt(pos)
  if (was?.attrs.from) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, null, { ...was.attrs, from: null }))
}
