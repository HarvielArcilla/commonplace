// A document's outline, for its margin: its headings, indented by level;
// click one to go there. The heading you're in is marked.

import { $t } from '@commonplace/words'
import { el } from './ui.js'

export function createOutline (o) {
  const list = el('ol', { class: 'outline', 'aria-label': $t('Outline') })
  const element = el('nav', { class: 'outline-nav' }, el('p', { class: 'margin-heading' }, $t('Outline')), list)
  let sig = ''

  const headings = () => {
    const out = []
    o.editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading') out.push({ level: node.attrs.level || 1, text: node.textContent.trim(), pos })
      return node.type.name !== 'heading' // (nothing to find inside a heading)
    })
    return out
  }

  // The heading the cursor is under.
  const currentPos = (list) => {
    const at = o.editor.state.selection.from
    let cur = null
    for (const h of list) if (h.pos <= at) cur = h.pos
    return cur
  }

  const go = (pos) => {
    const { view } = o.editor
    o.editor.chain().setTextSelection(pos + 1).run()
    const dom = view.nodeDOM(pos)
    if (dom?.scrollIntoView) dom.scrollIntoView({ block: 'start', behavior: 'smooth' })
    view.focus()
  }

  function refresh () {
    if (!o.editor) return element
    const items = headings()
    const cur = currentPos(items)
    const next = JSON.stringify([items, cur])
    if (next === sig) return element
    sig = next
    const top = Math.min(...items.map((h) => h.level))
    list.replaceChildren(...(items.length
      ? items.map((h) => el('li', { class: `outline-item level-${h.level - top}`, 'aria-current': h.pos === cur ? 'location' : null },
        el('button', { type: 'button', title: h.text, onclick: () => go(h.pos) }, h.text || $t('Untitled heading'))))
      : [el('li', { class: 'outline-empty' }, $t('Headings you add appear here for navigation.'))]))
    return element
  }

  return { get element () { return refresh() } }
}
