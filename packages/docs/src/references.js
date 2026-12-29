// Numbers that keep themselves right: the ones in captions, where the words
// speak of them, and citations with their list of works.
//
// The first three are chips (chips.js), so everything that reads a document
// has what they say as their label:
//
//   number  "1" in "Figure 1": ref is its series and its own id, "Figure|id"
//   see     what's said of a caption or a heading: ref is that one's id
//   mark    no words: in a heading, so that something can point at it
//   cite    "(Smith, 2020)": ref is "id,id;12-14" (which sources; pages)
//
// What each should say is worked out here whenever the document changes, and
// written where it's different.

import { Node, Extension, mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { suggestChangesKey } from '@handlewithcare/prosemirror-suggest-changes'
import { $t } from '@commonplace/words'
import { citation, citeStyle, entry, readSources } from './sources.js'
import { entriesOf, leaning, partsOf } from './entries.js'

export const citeOf = (ref) => { const [ids, page = ''] = String(ref || '').split(';'); return { ids: ids.split(',').filter(Boolean), page } }
export const citeRef = (ids, page = '') => `${ids.join(',')}${page.trim() ? `;${page.trim().replace(/;/g, ',')}` : ''}`

// The captions and headings in a document, in order: [{ id, kind, label (what's said of it), words, pos }].
export function targetsIn (doc) {
  const out = []
  const counts = new Map()
  doc.descendants((node, pos, parent) => {
    if (node.type.name === 'heading') { let id = null; node.forEach((c) => { if (c.type.name === 'chip' && c.attrs.kind === 'mark') id ||= c.attrs.ref }); out.push({ kind: 'heading', id, label: node.textContent.trim(), words: node.textContent.trim(), pos }); return false }
    if (node.type.name !== 'chip' || node.attrs.kind !== 'number') return true
    const { series, id } = partsOf(node.attrs.ref)
    const n = (counts.get(series) || 0) + 1
    counts.set(series, n)
    out.push({ kind: 'number', series, id, label: String(n), words: parent.textBetween(0, parent.content.size, ' ', (c) => (c === node ? String(n) : c.attrs.label || '')).trim(), pos })
    return false
  })
  return out
}

// What has to change for everything to say what it should: [{ pos, attrs }].
export function corrections (doc, sources, style) {
  const said = new Map()
  for (const t of targetsIn(doc)) if (t.id && !said.has(t.id)) said.set(t.id, t)
  const byId = new Map(sources.map((s) => [s.id, s]))
  const order = [] // sources as they're first cited
  const found = []
  const lists = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'bibliography') lists.push({ node, pos })
    if (node.type.name === 'chip' && ['number', 'see', 'cite'].includes(node.attrs.kind)) found.push({ node, pos })
    if (node.type.name === 'chip' && node.attrs.kind === 'cite') for (const id of citeOf(node.attrs.ref).ids) if (byId.has(id) && !order.includes(id)) order.push(id)
    return true
  })
  const out = []
  const counts = new Map()
  for (const { node, pos } of found) {
    const { kind, ref, label } = node.attrs
    let next = label
    if (kind === 'number') { const { series } = partsOf(ref); const n = (counts.get(series) || 0) + 1; counts.set(series, n); next = String(n) } else if (kind === 'see') {
      const to = said.get(ref)
      // (Word says "Figure 1" for what's just a number here: its number changes.)
      next = !to ? label : to.kind === 'heading' ? to.label || label : /\d/.test(label) ? label.replace(/\d+(?=\D*$)/, to.label) : to.label
    } else { const { ids, page } = citeOf(ref); next = citation(style, ids.map((id, i) => ({ source: byId.get(id) || null, n: order.indexOf(id) + 1, page: i === ids.length - 1 ? page : '' }))) }
    if (next !== label) out.push({ pos, attrs: { ...node.attrs, label: next } })
  }
  if (lists.length) {
    const works = order.map((id) => byId.get(id))
    // (By name, as the sources come; or as they're cited, where they're numbered.)
    const lines = style === 'ieee' ? works.map((s, i) => entry(style, s, i + 1)) : sources.filter((s) => order.includes(s.id)).map((s) => entry(style, s))
    const next = JSON.stringify(lines)
    for (const { node, pos } of lists) if (node.attrs.entries !== next) out.push({ pos, attrs: { ...node.attrs, entries: next } })
  }
  return out
}

// ---- in the editor -----------------------------------------------------------------------------

export const Bibliography = Node.create({
  name: 'bibliography',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes () { return { entries: { default: '[]', parseHTML: (n) => n.getAttribute('data-entries') || '[]', renderHTML: (a) => ({ 'data-entries': a.entries }) } } },
  parseHTML () { return [{ tag: 'section[data-type="bibliography"]' }] },
  renderHTML ({ node, HTMLAttributes }) {
    const lines = entriesOf(node.attrs)
    return ['section', mergeAttributes(HTMLAttributes, { 'data-type': 'bibliography', class: 'cp-works', contenteditable: 'false' }),
      ...(lines.length ? lines.map((l) => ['p', {}, ...leaning(l).map((t) => (t.italic ? ['em', {}, t.text] : ['span', {}, t.text]))]) : [['p', { class: 'empty' }, $t('Sources you cite will be listed here.')]])]
  },
  renderMarkdown: (node) => entriesOf(node.attrs).join('\n\n'),
  addCommands () { return { insertBibliography: () => ({ chain }) => chain().insertContent({ type: this.name }).createParagraphNear().run() } }
})

const key = new PluginKey('cp-references')
const SETTLE_MS = 1000

// options.ydoc: where the sources are.
export const References = Extension.create({
  name: 'references',
  addOptions () { return { ydoc: null } },
  addProseMirrorPlugins () {
    const { ydoc } = this.options
    if (!ydoc) return []
    const { editor } = this
    const fix = (state) => {
      const list = corrections(state.doc, readSources(ydoc), citeStyle(ydoc))
      if (!list.length) return null
      const tr = state.tr
      for (const { pos, attrs } of list) tr.setNodeMarkup(pos, null, attrs)
      return tr.setMeta(key, true).setMeta(suggestChangesKey, { skip: true })
    }
    const refresh = () => { if (!editor.isDestroyed && editor.isEditable) { const tr = fix(editor.state); if (tr) editor.view.dispatch(tr) } }
    return [new Plugin({
      key,
      // What's typed here is put right at once; what comes from others after
      // a moment, as they'll usually have done it themselves.
      appendTransaction (trs, _old, state) {
        if (!editor.isEditable || !trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta('y-sync$')?.isChangeOrigin || t.getMeta(key))) return null
        return fix(state)
      },
      view () {
        let timer = 0
        const soon = () => { clearTimeout(timer); timer = setTimeout(refresh, SETTLE_MS) }
        const now = (_e, tr) => { if (tr.local) setTimeout(refresh); else soon() }
        const [sources, page] = [ydoc.getMap('sources'), ydoc.getMap('page')]
        sources.observe(now)
        page.observe(now)
        return {
          update (view, prev) { if (!prev.doc.eq(view.state.doc)) soon() },
          destroy () { clearTimeout(timer); sources.unobserve(now); page.unobserve(now) }
        }
      }
    })]
  }
})
