// A page's own text (index.html, tab.html), in the reader's language. Each
// sentence is a message; the elements inside one are numbered, so that a
// translation can move them: 'Enter one <1>host:port</1> per line.'

import { language } from './index.js'

const SKIP = /^(script|style|svg|code|template|textarea)$/i
export const SAID = ['title', 'aria-label', 'placeholder', 'alt']
const tidy = (s) => s.replace(/\s+/g, ' ')
const words = (s) => /[A-Za-z]{2}/.test(s)

// The same walk over a window's DOM and over a parsed file (extract.js), by
// what each needs: kids, text (of a text node, or null), name, and all (the
// text inside an element).
export function sentences (root, { kids, text, name, all }) {
  const found = []
  const walk = (el) => {
    if (SKIP.test(name(el))) return
    let within = kids(el).filter((k) => text(k) !== null || name(k))
    if (!within.some((k) => text(k) !== null && words(text(k)))) { for (const k of within) if (text(k) === null) walk(k); return }
    // (An empty badge or a checkbox at either end isn't part of the sentence.)
    const blank = (k) => !words(text(k) ?? (SKIP.test(name(k)) && name(k) !== 'code' ? '' : all(k)))
    while (within.length && blank(within[0])) within = within.slice(1)
    while (within.length && blank(within.at(-1))) within = within.slice(0, -1)
    let n = 0
    const said = within.map((k) => { if (text(k) !== null) return tidy(text(k)); n++; return all(k).trim() ? `<${n}>${tidy(all(k))}</${n}>` : `<${n}/>` }).join('')
    found.push({ said: said.trim(), nodes: within })
  }
  walk(root)
  return found
}

export function dress (document, $t) {
  document.documentElement.lang = language().tag
  const dom = { kids: (e) => [...e.childNodes], text: (n) => (n.nodeType === 3 ? n.data : null), name: (n) => (n.nodeType === 1 ? n.localName : ''), all: (e) => e.textContent }
  for (const { said, nodes } of sentences(document.body, dom)) {
    const to = $t(said)
    if (to === said) continue
    const inside = nodes.filter((k) => k.nodeType === 1)
    // (The spaces around the sentence stay.)
    const [before, after] = [/^\s/.test(nodes[0].data || ''), /\s$/.test(nodes.at(-1).data || '')].map((x) => (x ? ' ' : ''))
    const made = to.split(/(<\d+>.*?<\/\d+>|<\d+\/>)/).filter(Boolean).map((p) => {
      const [, n, , text] = p.match(/^<(\d+)(>(.*)<\/\d+>|\/>)$/) || []
      const el = n && inside[n - 1]
      if (!el) return document.createTextNode(p)
      if (text !== undefined) el.textContent = text
      return el
    })
    nodes[0].before(before, ...made, after)
    for (const k of nodes) if (k.nodeType === 3) k.remove()
  }
  for (const el of document.querySelectorAll(SAID.map((a) => `[${a}]`).join())) for (const a of SAID) if (words(el.getAttribute(a) || '')) el.setAttribute(a, $t(el.getAttribute(a)))
  document.title = $t(document.title)
}
