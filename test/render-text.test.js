import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rstToHtml } from '@commonplace/code/render/rst'
import { latexToHtml } from '@commonplace/code/render/latex'

test('reStructuredText: titles, lists, notes, code and maths', () => {
  const html = rstToHtml('=====\nNotes\n=====\n\nBeds\n----\n\nWe *rotate* the **beds** (`guide <https://example.org>`_).\n\n- seeds\n- tap\n\n.. note:: March.\n\nCode::\n\n   x = 1\n\nThe yield is :math:`y^2`.\n')
  assert.match(html, /<h1>Notes<\/h1>/)
  assert.match(html, /<h2>Beds<\/h2>/)
  assert.match(html, /<em>rotate<\/em>.*<strong>beds<\/strong>/)
  assert.match(html, /<a href="https:\/\/example.org">guide<\/a>/)
  assert.match(html, /<ul><li>seeds<\/li><li>tap<\/li><\/ul>/)
  assert.match(html, /<aside class="note note-note"><strong>Note<\/strong><p>March.<\/p>/)
  assert.match(html, /<p>Code:<\/p>\n<pre><code>x = 1<\/code><\/pre>/)
  assert.match(html, /\\\(y\^2\\\)/)
})

test('reStructuredText: what it shows is never markup from the file', () => {
  const html = rstToHtml('<script>alert(1)</script>\n\n`x <javascript:alert(1)>`_\n')
  assert.doesNotMatch(html, /<script/)
  assert.doesNotMatch(html, /href="javascript/)
})

test('LaTeX: title, sections, lists, maths, tables, theorems', () => {
  const html = latexToHtml(String.raw`\documentclass{article}
\title{Soil}\author{Ana \and Ben}
\begin{document}\maketitle
\section{Water} 5\% is lost --- $r=\frac{1}{2}$ % a comment
\begin{equation}E=mc^2\label{e}\end{equation}
\begin{enumerate}\item one \item two\end{enumerate}
\begin{theorem}[Growth] Seeds grow.\end{theorem}
\begin{tabular}{ll}\hline a & b \\ c & d \\\end{tabular}
\href{javascript:x}{bad} \url{https://example.org}
\end{document}`)
  assert.match(html, /<h1>Soil<\/h1>/)
  assert.match(html, /<span>Ana <\/span><span> Ben<\/span>/)
  assert.match(html, /<h2>Water<\/h2>/)
  assert.match(html, /5% is lost —/)
  assert.doesNotMatch(html, /a comment/)
  assert.match(html, /\\\(r=\\frac\{1\}\{2\}\\\)/)
  assert.match(html, /<div class="math">\\\[E=mc\^2\\\]<\/div>/)
  assert.match(html, /<ol><li>one<\/li><li>two<\/li><\/ol>/)
  assert.match(html, /<strong>Theorem \(Growth\)\.<\/strong>/)
  assert.match(html, /<tr><td>a<\/td><td>b<\/td><\/tr><tr><td>c<\/td><td>d<\/td><\/tr>/)
  assert.doesNotMatch(html, /javascript/)
  assert.match(html, /<a href="https:\/\/example.org">/)
})
