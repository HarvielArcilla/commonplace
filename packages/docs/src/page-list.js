// The list-of-pages block in a document (commonWiki: see wiki.js).

import { $t } from '@commonplace/words'
import { Node, mergeAttributes } from '@tiptap/core'

// The block: { where, sort, columns: 'status, owner' }. What it shows is
// drawn by the window (options.render(attrs, dom, update)).
export const PageList = Node.create({
  name: 'pageList',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addOptions () { return { render: null } },
  addAttributes () {
    const data = (name, fallback = '') => ({ default: fallback, parseHTML: (el) => el.getAttribute(`data-${name}`) ?? fallback, renderHTML: (a) => ({ [`data-${name}`]: a[name] }) })
    return { where: data('where'), sort: data('sort', 'title'), columns: data('columns') }
  },
  parseHTML () { return [{ tag: 'div[data-type="page-list"]' }] },
  renderHTML ({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'page-list' }), $t('Page list')] },
  renderText ({ node }) { return $t('[List of pages{hasWhere, select, true { where {where}} other {}}]', { where: node.attrs.where ? node.attrs.where : '', hasWhere: Boolean(node.attrs.where) }) },
  renderMarkdown (node) { return `<!-- pages where="${(node.attrs?.where || '').replace(/"/g, '&quot;')}" sort="${node.attrs?.sort || 'title'}" columns="${node.attrs?.columns || ''}" -->` },
  addCommands () {
    return { insertPageList: (attrs) => ({ commands }) => commands.insertContent({ type: this.name, attrs }) }
  },
  addNodeView () {
    const render = () => this.options.render
    return ({ node, getPos, editor }) => {
      const dom = document.createElement('div')
      dom.className = 'cp-page-list'
      dom.contentEditable = 'false'
      let attrs = node.attrs
      const update = (next) => { const pos = getPos(); if (typeof pos === 'number') editor.chain().command(({ tr }) => { tr.setNodeMarkup(pos, undefined, { ...attrs, ...next }); return true }).run() }
      const draw = () => render()?.(attrs, dom, update, editor.isEditable)
      draw()
      return {
        dom,
        update (n) { if (n.type.name !== 'pageList') return false; attrs = n.attrs; draw(); return true },
        ignoreMutation: () => true,
        stopEvent: (e) => dom.contains(e.target) && e.type !== 'dragstart'
      }
    }
  }
})
