// Text that's written to be drawn, drawn beside it: Graphviz and Mermaid
// diagrams, R Markdown and Quarto (their words; the code isn't run), AsciiDoc, reStructuredText and LaTeX (its words and maths; typeset-pane.js has
// its real pages). It's drawn here, in the window, from the text as it is,
// and only as a picture: no scripts, nothing fetched. Each drawer loads
// the first time a file needs it.

import { $t } from '@commonplace/words'
import DOMPurify from 'dompurify'
import katex from 'katex'
import { offer } from './page-frame.js'

const KINDS = { dot: 'graphviz', gv: 'graphviz', mmd: 'mermaid', mermaid: 'mermaid', adoc: 'asciidoc', asciidoc: 'asciidoc', asc: 'asciidoc', rmd: 'rmarkdown', qmd: 'rmarkdown', rst: 'rst', rest: 'rst', tex: 'latex', latex: 'latex', ltx: 'latex' }
export const renderedAs = (name) => KINDS[(/\.([a-z0-9]+)$/i.exec(String(name || ''))?.[1] || '').toLowerCase()] || null

const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const dark = () => document.documentElement.dataset.theme === 'dark'

// The maths in some HTML (as \( \) and \[ \]), drawn.
function maths (html) {
  const draw = (tex, displayMode) => katex.renderToString(unesc(tex), { displayMode, throwOnError: false, output: 'htmlAndMathml', trust: false, strict: 'ignore' })
  return html
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => draw(tex, true))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, tex) => draw(tex, false))
}

let viz = null
let mermaidReady = null
let drawn = 0

async function toHtml (kind, text) {
  if (kind === 'graphviz') {
    viz ||= (await import('@viz-js/viz')).instance()
    const r = (await viz).render(text, { format: 'svg' })
    if (r.status !== 'success') throw new Error(r.errors.map((e) => e.message).join('\n') || $t('This graph contains an error.'))
    return r.output.replace(/^[\s\S]*?(<svg)/, '$1')
  }
  if (kind === 'mermaid') {
    mermaidReady ||= import('mermaid').then((m) => m.default)
    const mermaid = await mermaidReady
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark() ? 'dark' : 'neutral', fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--ui') })
    try {
      return (await mermaid.render(`cp-mermaid-${++drawn}`, text)).svg
    } finally {
      document.getElementById(`dcp-mermaid-${drawn}`)?.remove() // (what it leaves behind when it can't)
    }
  }
  if (kind === 'asciidoc') {
    const { convert } = await import('@asciidoctor/core')
    // (secure: nothing it includes or reads from disk)
    return maths(await convert(text, { safe: 'secure', standalone: false, attributes: { showtitle: true, stem: 'latexmath' } }))
  }
  if (kind === 'rmarkdown') {
    // (---, then what the page says about itself; and ```{r name, echo=FALSE})
    const about = /^\s*---\n([\s\S]*?)\n---[ \t]*(\n|$)/.exec(text)
    const says = (k) => new RegExp(`^${k}:[ \\t]*["']?(.*?)["']?[ \\t]*$`, 'm').exec(about?.[1] || '')?.[1]
    const head = [says('title') && `<h1>${escape(says('title'))}</h1>`, ...['subtitle', 'author', 'date'].map((k) => says(k) && !/^[`!]/.test(says(k)) && `<p class="date">${escape(says(k))}</p>`)].filter(Boolean).join('')
    const body = (about ? text.slice(about[0].length) : text).replace(/^([ \t]*`{3,})\{\.?(\w+)[^}\n]*\}/gm, '$1$2')
    return (head ? `<header class="doc-title">${head}</header>` : '') + (await import('./math-markdown.js')).mathMarkdown(body)
  }
  if (kind === 'rst') return maths((await import('@commonplace/code/render/rst')).rstToHtml(text))
  if (kind === 'latex') return maths((await import('@commonplace/code/render/latex')).latexToHtml(text))
  return ''
}

// What's shown is only ever a picture of the text.
export function clean (html) {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
    ADD_TAGS: ['foreignObject', 'style'], // (Mermaid's labels, and its colors)
    HTML_INTEGRATION_POINTS: { foreignobject: true },
    FORBID_TAGS: ['form', 'input', 'button', 'iframe', 'object', 'embed', 'link', 'meta', 'base'],
    FORBID_ATTR: ['srcset']
  })
}

const STYLE = `
:host { display: block; overflow: auto; background: var(--paper); color: var(--ink); }
.doc { max-width: 46rem; margin: 0 auto; padding: 40px 48px 96px; font: 16px/1.65 var(--serif); }
.doc.diagram { max-width: none; display: flex; justify-content: center; align-items: flex-start; padding: 32px; }
.doc.diagram svg { max-width: 100%; height: auto; }
h1, h2, h3, h4, h5, h6 { font-family: var(--serif); font-weight: 600; line-height: 1.25; margin: 1.6em 0 .5em; }
h1 { font: 400 2.2rem/1.15 var(--display); margin-top: .4em; } h2 { font-size: 1.4rem; } h3 { font-size: 1.15rem; } h4, h5, h6 { font-size: 1rem; }
p, ul, ol, dl, pre, blockquote, table, figure, aside { margin: 0 0 1em; }
a { color: var(--accent); }
code, pre { font: 13px/1.5 var(--mono); }
:not(pre) > code { background: var(--rule); padding: .1em .3em; border-radius: 3px; }
pre { background: var(--paper-raised); border: 1px solid var(--rule); padding: 12px 14px; overflow: auto; border-radius: 4px; }
blockquote { border-left: 2px solid var(--rule); margin-left: 0; padding-left: 1em; color: var(--ink-soft); }
table { border-collapse: collapse; } td, th { border: 1px solid var(--rule); padding: 4px 10px; text-align: left; }
dt { font-weight: 600; } dd { margin: 0 0 .6em 1.5em; }
dl.fields { display: grid; grid-template-columns: max-content 1fr; gap: 2px 16px; } dl.fields dd { margin: 0; }
aside, .admonitionblock, .sidebarblock, .theorem { border-left: 2px solid var(--accent); padding: 4px 0 4px 14px; }
aside > strong { display: block; } .admonitionblock td.icon { font-weight: 600; border: 0; padding-left: 0; vertical-align: top; } .admonitionblock td { border: 0; }
.doc-title { text-align: center; margin-bottom: 2em; } .doc-title h1 { margin: 0 0 .3em; } .authors span + span::before { content: ' · '; } .date, .authors { color: var(--ink-soft); margin: 0; }
.abstract { font-size: .95em; margin: 0 2em 2em; } .abstract h2 { font-size: 1rem; text-align: center; }
.math { overflow-x: auto; } .katex-display { margin: .6em 0; }
.footnote { font-size: .85em; color: var(--ink-soft); } .ref { color: var(--ink-soft); } .qed { text-align: right; } .sc { font-variant: small-caps; }
figure { text-align: center; } figcaption { font-style: italic; color: var(--ink-soft); }
.center { text-align: center; } .center table { margin: 0 auto 1em; }
img { max-width: 100%; }
li > p { margin: 0; } .admonitionblock .title { font: 600 1rem var(--serif); }
.missing-img { display: inline-block; border: 1px dashed var(--rule); color: var(--ink-soft); padding: 6px 10px; font: 12px var(--ui); }
.mistake { position: sticky; top: 0; z-index: 1; margin: 0; padding: 8px 16px; background: var(--paper-raised); border-bottom: 1px solid var(--rule); font: 12px/1.45 var(--ui); color: var(--ink-soft); white-space: pre-wrap; }
.mistake strong { color: var(--ink); font-weight: 600; }
.empty { color: var(--ink-faint); font: 13px var(--ui); text-align: center; padding-top: 4em; }
`

// A pane that shows the text, drawn; reload() draws it again.
export function renderedPane (getText, name, title = $t('Page')) {
  const kind = renderedAs(name)
  const host = document.createElement('div')
  host.className = 'page-frame rendered-page'
  host.setAttribute('role', 'document')
  host.setAttribute('aria-label', title)
  const shadow = host.attachShadow({ mode: 'open' })
  const sheet = document.createElement('style')
  sheet.textContent = STYLE
  const katexCss = document.createElement('link') // (KaTeX's own styles; its fonts are the window's)
  katexCss.rel = 'stylesheet'
  katexCss.href = 'dist/vendor.css'
  const note = document.createElement('p')
  note.className = 'mistake'
  note.hidden = true
  const doc = document.createElement('article')
  doc.className = `doc${kind === 'graphviz' || kind === 'mermaid' ? ' diagram' : ''}`
  shadow.append(katexCss, sheet, note, doc)

  // Links: a place in the page goes there; one out of it is offered.
  shadow.addEventListener('click', (e) => {
    const a = e.composedPath().find((n) => n.tagName === 'A' || n.tagName === 'a')
    if (!a) return
    e.preventDefault()
    const href = a.getAttribute('href') || a.getAttribute('xlink:href') || ''
    if (href.startsWith('#')) shadow.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ block: 'start' })
    else if (/^(https?:|mailto:)/i.test(href)) offer(href)
  })

  let n = 0
  let shown = false
  async function draw () {
    const mine = ++n
    const text = getText()
    let html = null
    let mistake = null
    if (!text.trim()) html = '<p class="empty">Nothing to show yet.</p>'
    else {
      try { html = await toHtml(kind, text) } catch (err) { mistake = String(err?.message || err).replace(/^Error:\s*/, '') }
    }
    if (mine !== n) return // (a newer one is on its way)
    note.hidden = !mistake
    if (mistake) {
      note.innerHTML = `<strong>${shown ? $t('Showing the last valid version.') : $t('This can’t be displayed yet.')}</strong> ${escape(mistake.slice(0, 600))}`
      return
    }
    doc.innerHTML = clean(html)
    for (const img of doc.querySelectorAll('img')) {
      if (/^data:image\//.test(img.getAttribute('src') || '')) continue
      // (Pictures from elsewhere aren't fetched.)
      const box = document.createElement('span')
      box.className = 'missing-img'
      box.textContent = img.getAttribute('alt') || img.getAttribute('src') || $t('Image')
      img.replaceWith(box)
    }
    shown = true
  }
  draw()
  return { frame: host, reload: draw }
}
