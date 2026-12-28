// What a notebook's cells gave back, drawn: tables, pictures, charts, maths
// and errors; and a whole Jupyter notebook as it was saved, for one that's
// only looked at (notebook-view.js is where they're edited and run).
// Nothing drawn here runs. What's in it comes from whoever made it, so anything
// written as a page is stripped to a picture of itself first, and shown
// apart from the rest of the window.

import { $t } from '@commonplace/words'
import { el, toast } from './ui.js'
import { cp } from './state.js'
import { createCodeViewer } from '@commonplace/code/editor'
import { clean } from './rendered.js'
import { mathMarkdown, drawMaths } from './math-markdown.js'
import { offer } from './page-frame.js'
import { chartIn, plotly, vegaChart } from './notebook-charts.js'

const EXT = { python: 'py', r: 'r', julia: 'jl', javascript: 'js', typescript: 'ts', scala: 'scala', ruby: 'rb', bash: 'sh', sql: 'sql', 'c++': 'cpp', 'c#': 'cs', csharp: 'cs', rust: 'rs', go: 'go', kotlin: 'kt', java: 'java', haskell: 'hs', octave: 'm', matlab: 'm', lua: 'lua', perl: 'pl', powershell: 'ps1', 'f#': 'fs' }
const MAGIC = { bash: 'sh', sh: 'sh', html: 'html', HTML: 'html', javascript: 'js', js: 'js', latex: 'tex', markdown: 'md', sql: 'sql', R: 'r', writefile: 'py', ruby: 'rb', perl: 'pl' }

// The file name to color a cell's code by.
export const cellName = (lang, text = '') => `cell.${MAGIC[/^%%(\w+)/.exec(text)?.[1]] || EXT[String(lang).toLowerCase()] || 'txt'}`

// Drawn as they come near, so a long notebook opens at once.
export function asTheyComeNear () {
  const waiting = new Map()
  const near = new IntersectionObserver((seen) => {
    for (const s of seen) if (s.isIntersecting) { near.unobserve(s.target); waiting.get(s.target)?.(); waiting.delete(s.target) }
  }, { rootMargin: '800px' })
  return { later: (node, fn) => { waiting.set(node, fn); near.observe(node); return node }, stop: () => near.disconnect() }
}

// Draws what a cell gave back (each as outputsOf sorted it). What needs
// stopping later goes on `done`.
export function outputDrawer (later, done) {
  const chart = (draw, what) => {
    const holder = el('div', { class: 'nb-chart-box' })
    return later(holder, () => draw(holder, what).then((stop) => stop && done.push(stop)).catch((err) => holder.replaceChildren(el('p', { class: 'nb-note' }, /[’.]$/.test(err.message) ? err.message : $t('This chart couldn’t be displayed.')))))
  }
  const output = (o) => {
    if (o.kind === 'plotly') return chart(plotly, o)
    if (o.kind === 'vega') return chart(vegaChart, o)
    if (o.kind === 'image') return el('img', { class: 'nb-img', src: o.src, alt: '', style: o.width ? `width:${Number(o.width)}px` : null })
    if (o.kind === 'markdown') return page(mathMarkdown(o.text), 'nb-md')
    if (o.kind === 'latex') return page(drawMaths(o.text.trim().replace(/^\$\\displaystyle\s*/, '$').replace(/^(\${1,2}|\\\[)|(\${1,2}|\\\])$/g, ''), true), 'nb-md')
    if (o.kind === 'html') {
      const found = chartIn(o.text)
      if (found) return output(found)
      // (scikit-learn's diagrams need their script; its words will do.)
      const shown = !/class="sk-top-container"/.test(o.text) && page(o.text, 'nb-html')
      if (shown) return shown
      if (o.plain) return output({ kind: 'text', text: o.plain })
      return el('p', { class: 'nb-note' }, $t('This output is a script. commonplace doesn’t run scripts from outputs.'))
    }
    if (o.kind === 'widget') return el('p', { class: 'nb-note' }, $t('This is an interactive widget, which works only in Jupyter.'))
    if (o.kind === 'error') return el('pre', { class: 'nb-out nb-error', tabindex: '0' }, el('strong', {}, o.value ? `${o.name}: ${o.value}` : o.name), o.trace ? '\n\n' : null, ...ansi(o.trace))
    return el('pre', { class: `nb-out${o.err ? ' nb-err' : ''}`, tabindex: '0' }, ...ansi(o.text), o.cut ? el('em', {}, $t('\n… truncated.')) : null)
  }
  return output
}

// Markdown drawn, with its maths and the pictures pasted into it.
export const words = (text, pictures) => page(mathMarkdown(withPictures(text, pictures)), 'nb-md')

export async function notebook (box, source, name, done) {
  const nb = await cp.viewNotebook(source)
  box.replaceChildren(still(nb, $t('{kernel} notebook, as last saved', { kernel: nb.kernel || nb.lang.replace(/^[a-z]/, (c) => c.toUpperCase()) }), done))
}

// A whole notebook, to look at.
export function still (nb, head, done) {
  const { later, stop } = asTheyComeNear()
  done.push(stop)
  const output = outputDrawer(later, done)
  const code = (text) => {
    const holder = el('div', { class: 'nb-code-box' }, el('pre', {}, text))
    return later(holder, () => {
      holder.replaceChildren()
      const viewer = createCodeViewer({ parent: holder, text, fileName: cellName(nb.lang, text) })
      done.push(() => viewer.destroy())
    })
  }
  const cells = nb.cells.map((c) => {
    if (c.type === 'markdown') return words(c.source, c.pictures) || el('div')
    if (c.type !== 'code') return el('pre', { class: 'nb-raw' }, c.source)
    const outputs = c.outputs.map(output)
    return el('section', { class: 'nb-cell' },
      el('span', { class: 'nb-count', title: c.count ? $t('Cell run {count}', { count: c.count }) : $t('Not run') }, c.count ?? ''),
      el('div', {},
        c.source.trim() ? (c.hidden ? el('details', { class: 'nb-fold' }, el('summary', {}, $t('Code')), code(c.source)) : code(c.source)) : null,
        ...(c.folded && outputs.length ? [el('details', { class: 'nb-fold' }, el('summary', {}, $t('Output')), ...outputs)] : outputs)))
  })
  return el('article', { class: 'nb' },
    head ? el('p', { class: 'nb-head' }, head) : null,
    ...cells,
    nb.cells.length ? null : el('p', { class: 'file-note' }, $t('This notebook is empty.')))
}

// Something written as a page, made safe and kept in a box of its own (its
// styles can't reach the window, nor the window's it).
function page (html, kind) {
  const host = el('div', { class: `nb-page ${kind}` })
  const shadow = host.attachShadow({ mode: 'open' })
  const doc = document.createElement('div')
  doc.innerHTML = clean(html)
  for (const img of doc.querySelectorAll('img')) {
    if (/^data:image\//.test(img.getAttribute('src') || '')) continue
    const says = document.createElement('span')
    says.className = 'missing'
    says.textContent = img.getAttribute('alt') || img.getAttribute('src') || $t('Image')
    says.title = $t('An image stored outside this notebook')
    img.replaceWith(says)
  }
  const bare = doc.cloneNode(true)
  for (const s of bare.querySelectorAll('style')) s.remove()
  if (!bare.textContent.trim() && !bare.querySelector('img, svg, table, hr, video')) return null
  const katexCss = document.createElement('link')
  katexCss.rel = 'stylesheet'
  katexCss.href = 'dist/vendor.css'
  const sheet = document.createElement('style')
  sheet.textContent = STYLE
  shadow.append(katexCss, sheet, doc)
  shadow.addEventListener('click', (e) => {
    const a = e.composedPath().find((n) => /^a$/i.test(n.tagName || ''))
    if (!a) return
    e.preventDefault()
    const href = a.getAttribute('href') || ''
    if (/^(https?:|mailto:)/i.test(href)) offer(href)
    else if (href.startsWith('#')) jump(host, decodeURIComponent(href.slice(1)))
  })
  // (Whatever its styles say, it stays within its own box.)
  return el('div', { class: 'nb-safe' }, host)
}

// A link to a heading: Jupyter names them by their words, with hyphens.
function jump (from, id) {
  const slug = (s) => s.trim().replace(/\s+/g, '-').toLowerCase()
  for (const host of from.closest('.nb').querySelectorAll('.nb-page')) {
    const h = host.shadowRoot.getElementById(id) || [...host.shadowRoot.querySelectorAll('h1, h2, h3, h4, h5, h6, a[name]')].find((n) => n.getAttribute('name') === id || slug(n.textContent) === slug(id))
    if (h) { h.scrollIntoView({ block: 'start', behavior: 'smooth' }); return }
  }
  toast($t('That section isn’t in this notebook.'))
}

// Pictures pasted into a cell are kept beside its words.
export const withPictures = (text, pictures) => (pictures ? text.replace(/\(attachment:([^)\s]+)([^)]*)\)/g, (all, n, rest) => { let k = n; try { k = decodeURIComponent(n) } catch {} const src = pictures[k] || pictures[n]; return src ? `(${src}${rest})` : all }) : text)

// Colors, as terminals ask for them, by name so they suit either theme.
const COLORS = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white']
function ansi (text) {
  const out = []
  let bold = false
  let color = null
  const parts = String(text || '').split(/\x1b\[([\d;]*)m/)
  parts.forEach((part, i) => {
    if (i % 2) {
      const codes = part.split(';').map(Number)
      for (let k = 0; k < codes.length; k++) {
        const n = codes[k]
        if (!n) { bold = false; color = null } else if (n === 1) bold = true
        else if (n === 22) bold = false
        else if (n === 39) color = null
        else if (n >= 30 && n < 38) color = COLORS[n - 30]
        else if (n >= 90 && n < 98) color = COLORS[n - 90]
        else if (n === 38 || n === 48) { if (n === 38 && codes[k + 1] === 5) color = codes[k + 2] < 16 ? COLORS[codes[k + 2] % 8] : null; k += codes[k + 1] === 5 ? 2 : 4 }
      }
      return
    }
    const s = part.replace(/\x1b\[[\d;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g, '')
    if (s) out.push(bold || color ? el('span', { class: [bold && 'ansi-bold', color && `ansi-${color}`].filter(Boolean).join(' ') }, s) : s)
  })
  return out
}

const STYLE = `
:host { display: block; color: var(--ink); }
:host(.nb-md) { font: 16.5px/1.62 var(--serif); }
div > :first-child { margin-top: 0; }
:host(.nb-html) { font: 13px/1.45 var(--ui); overflow-x: auto; }
h1, h2, h3, h4, h5, h6 { font-family: var(--serif); font-weight: 600; line-height: 1.25; margin: 1.3em 0 .45em; }
h1 { font: 400 2.1rem/1.15 var(--display); } h2 { font-size: 1.35rem; } h3 { font-size: 1.12rem; } h4, h5, h6 { font-size: 1rem; }
:host(.nb-md) p, ul, ol, pre, blockquote { margin: 0 0 .8em; }
a { color: var(--accent); }
code, pre { font: 13px/1.5 var(--mono); }
:not(pre) > code { background: var(--rule); padding: .1em .3em; border-radius: 3px; }
pre { overflow: auto; }
blockquote { border-left: 2px solid var(--rule); margin-left: 0; padding-left: 1em; color: var(--ink-soft); }
table { border: 0; border-collapse: collapse; margin: 4px 0 10px; font: 13px/1.4 var(--ui); font-variant-numeric: tabular-nums; }
th, td { padding: 5px 12px; text-align: right; border: 0; border-bottom: 1px solid var(--rule); vertical-align: top; }
:host(.nb-md) th, :host(.nb-md) td { text-align: left; }
thead th { border-bottom: 1px solid var(--rule-firm); font-weight: 600; }
tbody th { font-weight: 400; color: var(--ink-soft); }
img, svg { max-width: 100%; }
.katex-display { margin: .5em 0; text-align: left; overflow-x: auto; overflow-y: hidden; } .katex-display > .katex { text-align: left; }
.missing { display: inline-block; border: 1px dashed var(--rule-firm); color: var(--ink-soft); padding: 4px 10px; font: 12px var(--ui); }
`
