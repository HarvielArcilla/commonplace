// A notebook as plain HTML, for a page to read (reading-view.js): its words,
// its code, and what each cell gave back as it was last saved. Charts that
// are kept as what to draw are drawn, and go in as pictures.

import { $t } from '@commonplace/words'
import { el } from './ui.js'
import { clean } from './rendered.js'
import { drawMaths, mathMarkdown } from './math-markdown.js'
import { withPictures } from './notebook-outputs.js'
import { chartIn, plotly, vegaChart } from './notebook-charts.js'

const WIDTH = 720 // of a chart

const picture = (svg) => `data:image/svg+xml;base64,${btoa(String.fromCodePoint(...new TextEncoder().encode(new XMLSerializer().serializeToString(svg))))}`
const note = (text) => el('blockquote', {}, text)

function made (html) {
  const box = el('div')
  box.innerHTML = clean(html)
  // (Browsers draw the MathML; the rest is KaTeX's own drawing of it, which
  // needs its styles.)
  for (const n of box.querySelectorAll('style, .katex-html')) n.remove()
  for (const svg of box.querySelectorAll('svg')) { svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); svg.replaceWith(el('img', { src: picture(svg), alt: '' })) }
  return box
}

// Drawn out of sight, then kept as a picture.
async function chart (o) {
  const box = el('div', { style: `position:fixed;left:-9999px;top:0;width:${WIDTH}px` })
  document.body.append(box)
  let stop = null
  try {
    stop = await (o.kind === 'plotly' ? plotly : vegaChart)(box, o)
    const svgs = [...box.querySelectorAll('svg.main-svg')]
    if (svgs.length) {
      // (Plotly draws in layers, one over another.)
      const [first, ...over] = svgs
      const all = first.cloneNode(true)
      for (const s of over) all.append(...s.cloneNode(true).childNodes)
      return el('img', { src: picture(all), alt: $t('Chart') })
    }
    const svg = box.querySelector('svg')
    return svg ? el('img', { src: picture(svg), alt: $t('Chart') }) : note($t('This chart couldn’t be displayed.'))
  } catch { return note($t('This chart couldn’t be displayed.')) } finally { stop?.(); box.remove() }
}

async function output (o) {
  if (o.kind === 'plotly' || o.kind === 'vega') return chart(o)
  if (o.kind === 'image') return el('img', { src: o.src, alt: '', width: o.width })
  if (o.kind === 'markdown') return made(mathMarkdown(o.text))
  if (o.kind === 'latex') return made(drawMaths(o.text.trim().replace(/^\$\\displaystyle\s*/, '$').replace(/^(\${1,2}|\\\[)|(\${1,2}|\\\])$/g, ''), true))
  if (o.kind === 'html') {
    const found = chartIn(o.text)
    if (found) return chart(found)
    const box = made(o.text)
    return box.textContent.trim() || box.querySelector('img, table') ? box : o.plain ? el('pre', {}, plain(o.plain)) : null
  }
  if (o.kind === 'error') return el('pre', { style: 'color:#a2331f' }, plain([o.value ? `${o.name}: ${o.value}` : o.name, o.trace].filter(Boolean).join('\n\n')))
  return o.text ? el('pre', { style: 'background-color:transparent' }, plain(o.text)) : null
}

// (Without the codes a terminal colors words by.)
const plain = (text) => text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')  

// nb: { cells: [{ type, source, outputs, pictures, hidden, folded }] }.
export async function notebookBox (nb) {
  const box = el('div')
  for (const c of nb.cells) {
    if (c.type === 'markdown') { box.append(made(mathMarkdown(withPictures(c.source, c.pictures)))); continue }
    if (c.source.trim() && !c.hidden) box.append(el('pre', {}, c.source))
    if (c.folded) continue
    for (const o of c.outputs) { const n = await output(o); if (n) box.append(n) }
  }
  return box
}
