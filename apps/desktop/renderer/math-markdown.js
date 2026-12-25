// Markdown with maths in it, the way notebooks and R Markdown write it:
// $x$, $$x$$, \(x\), \[x\] and \begin{align}…\end{align}. Maths is set
// aside before the Markdown is read (its _ and * mean something else
// there), drawn, and put back.

import { marked } from 'marked'
import { readSafely } from '@commonplace/docs/markdown-safe'
import katex from 'katex'

export const drawMaths = (tex, displayMode = false) => katex.renderToString(tex, { displayMode, throwOnError: false, output: 'htmlAndMathml', trust: false, strict: 'ignore' })

const CODE = /(^|\n)( {0,3})(`{3,}|~{3,})[\s\S]*?(?:\n {0,3}\3[`~]*[ \t]*(?=\n|$)|$)|(`+)(?!`)[\s\S]*?[^`]\4(?!`)/g
const MATHS = /\\begin\{(equation|align|gather|multline|eqnarray|alignat)(\*?)\}[\s\S]+?\\end\{\1\2\}|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$\w])\$(?![\s$])((?:\\.|[^$\\])*?[^\s\\$]|[^\s$\\])\$(?![\d$])/g

export function mathMarkdown (text) {
  const kept = []
  const aside = (html) => `\u0002${kept.push(html) - 1}\u0003`
  const some = (s) => s.replace(MATHS, (all, env, star, display, display2, inline2, inline) => {
    if (env) return aside(drawMaths(all.replace(/eqnarray/g, 'align').replace(/multline/g, 'gather'), true))
    return aside(drawMaths(display ?? display2 ?? inline2 ?? inline, display != null || display2 != null))
  })
  let out = ''
  let at = 0
  for (const m of text.matchAll(CODE)) { out += some(text.slice(at, m.index)) + m[0]; at = m.index + m[0].length }
  out += some(text.slice(at))
  return readSafely(out, (md) => marked.parse(md, { async: false }))
    .replace(/<input ([^>]*)type="checkbox"[^>]*>/g, (_, on) => (/checked/.test(on) ? '☑' : '☐'))
    .replace(/\u0002(\d+)\u0003/g, (_, i) => kept[i] ?? '')
}
