// Things in a Word file that the editor doesn't edit (a text box, a chart,
// a field, a picture among words): shown where they are, as what they look
// like or what they're called, and kept in the file. `ref` says which one
// it is (docx/read.js).
// A picture among words in Markdown is one too: `src` is where it is, and
// `href` where a click on it would go.

import { Node, mergeAttributes } from '@tiptap/core'

export function imageMarkdown ({ label, src, href }) {
  const image = `![${label || ''}](${src || ''})`
  return href ? `[${image}](${href})` : image
}

const attribute = (name) => ({ default: null, parseHTML: (el) => el.getAttribute(`data-${name}`), renderHTML: (a) => (a[name] == null ? {} : { [`data-${name}`]: a[name] }) })
const options = (block) => ({
  name: block ? 'keptBlock' : 'kept',
  group: block ? 'block' : 'inline',
  inline: !block,
  atom: true,
  selectable: true,
  addAttributes () { return { ref: attribute('ref'), kind: attribute('kind'), label: attribute('label'), src: attribute('src'), width: attribute('width'), height: attribute('height'), href: attribute('href') } },
  parseHTML () { return [{ tag: `${block ? 'div' : 'span'}[data-type="kept"]` }] },
  renderHTML ({ node, HTMLAttributes }) {
    const { src, label, width, height, kind } = node.attrs
    const picture = /^data:image\/(png|jpeg|gif|webp|bmp|svg\+xml);/.test(src || '')
    const { 'data-src': _src, ...rest } = HTMLAttributes
    return [block ? 'div' : 'span', mergeAttributes(rest, { 'data-type': 'kept', class: `cp-kept cp-kept-${kind || 'thing'}${picture ? ' cp-kept-picture' : ''}`, contenteditable: 'false' }),
      picture ? ['img', { src, alt: label || '', ...(width ? { width } : {}), ...(height ? { height } : {}) }] : label || '…']
  },
  renderText ({ node }) { return node.attrs.kind === 'field' ? node.attrs.label || '' : '' },
  renderMarkdown (node) { if (node.attrs?.kind === 'image') return imageMarkdown(node.attrs); return node.attrs?.kind === 'field' || node.attrs?.kind === 'symbol' ? node.attrs.label || '' : '' }
})

export const Kept = Node.create(options(false))
export const KeptBlock = Node.create(options(true))
