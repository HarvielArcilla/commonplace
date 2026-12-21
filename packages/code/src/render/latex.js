// A LaTeX file as a page: its words, structure and maths, not a typeset
// PDF. Titles, sections, lists, quotes, code, simple tables, theorems and
// figure captions become HTML; maths comes out as \( \) and \[ \] for the
// page to draw. Commands it doesn't know keep their words.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const MATH_ENVS = new Set(['equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'multline', 'multline*', 'eqnarray', 'eqnarray*', 'displaymath', 'math', 'flalign', 'flalign*', 'alignat', 'alignat*'])
const THEOREMS = new Set(['theorem', 'lemma', 'corollary', 'proposition', 'definition', 'example', 'remark', 'proof', 'claim', 'conjecture', 'exercise', 'note'])
const SECTIONS = { part: 1, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, subparagraph: 6 }
const SYMBOLS = { LaTeX: 'LaTeX', TeX: 'TeX', ldots: '…', dots: '…', textellipsis: '…', S: '§', P: '¶', copyright: '©', textregistered: '®', texttrademark: '™', pounds: '£', euro: '€', textendash: '–', textemdash: '—', textbullet: '•', ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', o: 'ø', O: 'Ø', aa: 'å', AA: 'Å', i: 'ı', today: '', quad: '\u2003', qquad: '\u2003\u2003', noindent: '', centering: '', newpage: '', clearpage: '', maketitle: '', tableofcontents: '', medskip: '', bigskip: '', smallskip: '', hfill: '', vfill: '', par: '\n\n', item: '' }
const STYLE = { textbf: 'strong', bf: 'strong', textit: 'em', emph: 'em', it: 'em', textsl: 'em', texttt: 'code', underline: 'u', textsc: 'span class="sc"', textsuperscript: 'sup', textsubscript: 'sub', textsf: 'span', textrm: 'span', textup: 'span', textnormal: 'span', mbox: 'span', text: 'span' }

// The group after position i ({…} or […]), as [inside, end].
function group (s, i, open = '{', close = '}') {
  while (s[i] === ' ' || s[i] === '\n') i++
  if (s[i] !== open) return [null, i]
  let depth = 0
  for (let j = i; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue }
    if (s[j] === open) depth++
    else if (s[j] === close && --depth === 0) return [s.slice(i + 1, j), j + 1]
  }
  return [s.slice(i + 1), s.length]
}

export function latexToHtml (source) {
  let s = String(source || '').replace(/\r\n?/g, '\n')
  s = s.replace(/(^|[^\\])%.*$/gm, '$1') // comments

  // The document's own parts: its title, author and date, and its body.
  const meta = {}
  for (const k of ['title', 'author', 'date']) {
    const at = s.search(new RegExp(`\\\\${k}\\s*(\\[|\\{)`))
    if (at >= 0) { let j = at + k.length + 1; if (s[j] === '[') j = group(s, j, '[', ']')[1]; meta[k] = group(s, j)[0] }
  }
  const begin = s.indexOf('\\begin{document}')
  if (begin >= 0) {
    const end = s.indexOf('\\end{document}')
    s = s.slice(begin + '\\begin{document}'.length, end >= 0 ? end : undefined)
  }

  // Set aside what mustn't be read as LaTeX: code, then maths.
  const keep = []
  const hold = (html) => `\u0000${keep.push(html) - 1}\u0000`
  s = s.replace(/\\begin\{(verbatim\*?|lstlisting|minted|Verbatim|alltt)\}(\[[^\]]*\])?(\{[^}]*\})?([\s\S]*?)\\end\{\1\}/g, (_, env, o, lang, code) => hold(`<pre><code>${esc(code.replace(/^\n/, ''))}</code></pre>`))
  s = s.replace(/\\verb(.)(.*?)\1/g, (_, d, code) => hold(`<code>${esc(code)}</code>`))
  s = s.replace(/\\begin\{([a-zA-Z]+\*?)\}([\s\S]*?)\\end\{\1\}/g, (all, env, body) => {
    if (!MATH_ENVS.has(env)) return all
    const bare = env.replace('*', '')
    const tex = /^(align|eqnarray|flalign|alignat)$/.test(bare) ? `\\begin{aligned}${body.replace(/^\{\d+\}/, '')}\\end{aligned}` : bare === 'gather' ? `\\begin{gathered}${body}\\end{gathered}` : bare === 'multline' ? `\\begin{gathered}${body}\\end{gathered}` : body
    return hold(`<div class="math">\\[${esc(tex.replace(/\\label\{[^}]*\}/g, '').replace(/\\(nonumber|notag)\b/g, ''))}\\]</div>`)
  })
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => hold(`<div class="math">\\[${esc(m)}\\]</div>`))
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => hold(`<div class="math">\\[${esc(m)}\\]</div>`))
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => hold(`\\(${esc(m)}\\)`))
  s = s.replace(/(^|[^\\])\$((?:\\.|[^$\\])+?)\$/g, (_, before, m) => before + hold(`\\(${esc(m)}\\)`))

  let html = body(s)
  if (meta.title || meta.author) {
    const people = meta.author ? meta.author.split(/\\and\b/).map((a) => `<span>${text(a)}</span>`).join('') : ''
    html = `<header class="doc-title">${meta.title ? `<h1>${text(meta.title)}</h1>` : ''}${people ? `<p class="authors">${people}</p>` : ''}${meta.date && meta.date.trim() && !/\\today/.test(meta.date) ? `<p class="date">${text(meta.date)}</p>` : ''}</header>\n${html}`
  }
  for (let n = 0; n < 3 && /\u0000\d+\u0000/.test(html); n++) html = html.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)])
  return html

  // Blocks: environments, sections, paragraphs.
  function body (src) {
    const out = []
    let para = ''
    const flush = () => { const t = text(para).trim(); if (t) out.push(`<p>${t}</p>`); para = '' }
    let i = 0
    while (i < src.length) {
      const rest = src.slice(i)
      const env = /^\\begin\{([a-zA-Z]+\*?)\}/.exec(rest)
      if (env) {
        flush()
        const [inner, end] = environment(src, i, env[1])
        out.push(block(env[1], inner))
        i = end
        continue
      }
      const sec = /^\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\s*(\[[^\]]*\])?\s*\{/.exec(rest)
      if (sec) {
        flush()
        const [title, end] = group(src, i + sec[0].length - 1)
        const level = SECTIONS[sec[1]]
        out.push(sec[1] === 'paragraph' || sec[1] === 'subparagraph' ? `<p><strong>${text(title)}</strong></p>` : `<h${level}>${text(title)}</h${level}>`)
        i = end
        continue
      }
      if (/^\n\s*\n/.test(rest)) { flush(); i += /^\n\s*\n/.exec(rest)[0].length; continue }
      if (/^\u0000\d+\u0000/.test(rest) && /<(div|pre)/.test(keep[Number(/^\u0000(\d+)/.exec(rest)[1])])) {
        flush(); const m = /^\u0000\d+\u0000/.exec(rest)[0]; out.push(m); i += m.length; continue
      }
      para += src[i++]
    }
    flush()
    return out.join('\n')
  }

  // From \begin{env} at i: what's inside, and where \end{env} stops.
  function environment (src, i, name) {
    const open = `\\begin{${name}}`
    const close = `\\end{${name}}`
    let depth = 0
    let j = i
    while (j < src.length) {
      if (src.startsWith(open, j)) { depth++; j += open.length; continue }
      if (src.startsWith(close, j)) { if (--depth === 0) return [src.slice(i + open.length, j), j + close.length]; j += close.length; continue }
      j++
    }
    return [src.slice(i + open.length), src.length]
  }

  function block (name, inner) {
    const bare = name.replace('*', '')
    inner = inner.replace(/^\s*(\[[^\]]*\])?(\{[^}]*\})?/, (m) => (/^(tabular|tabularx|longtable|thebibliography|figure|table|minipage)\*?$/.test(name) ? '' : m))
    if (name === 'itemize' || name === 'enumerate' || name === 'description') {
      const items = splitItems(inner)
      if (name === 'description') return `<dl>${items.map(([label, t]) => `<dt>${text(label || '')}</dt><dd>${body(t)}</dd>`).join('')}</dl>`
      const tag = name === 'itemize' ? 'ul' : 'ol'
      return `<${tag}>${items.map(([label, t]) => `<li>${label ? `<strong>${text(label)}</strong> ` : ''}${body(t).replace(/^<p>([\s\S]*?)<\/p>$/, '$1')}</li>`).join('')}</${tag}>`
    }
    if (name === 'quote' || name === 'quotation' || name === 'verse') return `<blockquote>${body(inner)}</blockquote>`
    if (name === 'abstract') return `<section class="abstract"><h2>Abstract</h2>${body(inner)}</section>`
    if (name === 'center' || name === 'flushleft' || name === 'flushright' || name === 'minipage') return `<div class="${name}">${body(inner)}</div>`
    if (name === 'figure' || name === 'figure*' || name === 'table' || name === 'table*') {
      const at = inner.search(/\\caption\s*\{/)
      const caption = at >= 0 ? group(inner, inner.indexOf('{', at))[0] : ''
      const rest = at >= 0 ? inner.slice(0, at) + inner.slice(group(inner, inner.indexOf('{', at))[1]) : inner
      const shown = /\\begin\{tabular/.test(rest) ? body(rest) : ''
      return `<figure>${shown}${caption ? `<figcaption>${text(caption)}</figcaption>` : ''}</figure>`
    }
    if (name === 'tabular' || name === 'tabular*' || name === 'tabularx' || name === 'longtable') {
      const rows = inner.replace(/\\(hline|toprule|midrule|bottomrule|cline\{[^}]*\})/g, '').split(/\\\\/).map((r) => r.trim()).filter(Boolean)
      return `<table>${rows.map((r) => `<tr>${r.split(/(?<!\\)&/).map((c) => `<td>${text(c.trim())}</td>`).join('')}</tr>`).join('')}</table>`
    }
    if (THEOREMS.has(bare)) {
      const [label, after] = /^\s*\[/.test(inner) ? group(inner, inner.indexOf('['), '[', ']') : [null, 0]
      const words = bare[0].toUpperCase() + bare.slice(1)
      return `<div class="theorem theorem-${bare}"><p><strong>${words}${label ? ` (${text(label)})` : ''}.</strong></p>${body(inner.slice(after))}${bare === 'proof' ? '<p class="qed">∎</p>' : ''}</div>`
    }
    if (name === 'thebibliography') {
      const items = inner.split(/\\bibitem/).slice(1).map((t) => t.replace(/^(\[[^\]]*\])?\{[^}]*\}/, ''))
      return `<section class="bibliography"><h2>References</h2><ol>${items.map((t) => `<li>${text(t)}</li>`).join('')}</ol></section>`
    }
    if (name === 'document') return body(inner)
    return body(inner) // (any other: its contents)
  }

  function splitItems (src) {
    const items = []
    let depth = 0
    let at = -1
    let label = null
    for (let j = 0; j < src.length; j++) {
      if (src.startsWith('\\begin{', j)) depth++
      else if (src.startsWith('\\end{', j)) depth--
      else if (depth === 0 && /^\\item\b/.test(src.slice(j, j + 6))) {
        if (at >= 0) items.push([label, src.slice(at, j)])
        j += 5
        label = null
        if (/^\s*\[/.test(src.slice(j))) { const [l, end] = group(src, src.indexOf('[', j), '[', ']'); label = l; j = end }
        at = j
        j--
      }
    }
    if (at >= 0) items.push([label, src.slice(at)])
    return items
  }

  // Words, with their inline marks.
  function text (src) {
    let out = ''
    let i = 0
    src = String(src || '')
    while (i < src.length) {
      const c = src[i]
      if (c === '\\') {
        const m = /^\\([a-zA-Z]+\*?|.)/.exec(src.slice(i))
        if (!m) { i++; continue }
        const cmd = m[1]
        i += m[0].length
        if (cmd.length === 1 && !/[a-zA-Z]/.test(cmd)) {
          if (cmd === '\\') { out += '<br>'; if (src[i] === '[') i = group(src, i, '[', ']')[1]; continue }
          out += cmd === ',' || cmd === ';' || cmd === ' ' ? '\u2009' : cmd === '-' ? '' : esc(cmd)
          continue
        }
        const name = cmd.replace('*', '')
        if (STYLE[name]) {
          const [arg, end] = group(src, i)
          if (arg === null) continue // (the old {\bf …} form: what follows is what it styles)
          const tag = STYLE[name]
          out += `<${tag}>${text(arg)}</${tag.split(' ')[0]}>`
          i = end
          continue
        }
        if (name === 'href') { const [url, e1] = group(src, i); const [t, e2] = group(src, e1); out += /^(https?:|mailto:)/.test(url || '') ? `<a href="${esc(url)}">${text(t)}</a>` : text(t); i = e2; continue }
        if (name === 'url') { const [url, end] = group(src, i); out += /^(https?:|mailto:)/.test(url || '') ? `<a href="${esc(url)}">${esc(url)}</a>` : esc(url || ''); i = end; continue }
        if (name === 'footnote') { const [t, end] = group(src, i); out += `<span class="footnote">(${text(t)})</span>`; i = end; continue }
        if (name === 'cite' || name === 'citep' || name === 'citet' || name === 'ref' || name === 'eqref' || name === 'autoref' || name === 'cref' || name === 'Cref' || name === 'pageref') {
          if (src[i] === '[') i = group(src, i, '[', ']')[1]
          const [k, end] = group(src, i)
          out += name.startsWith('cite') ? `[${esc(k || '')}]` : `<span class="ref">${esc(k || '')}</span>`
          i = end
          continue
        }
        if (/^(label|includegraphics|usepackage|documentclass|bibliographystyle|bibliography|vspace|hspace|setlength|newcommand|renewcommand|providecommand|DeclareMathOperator|addbibresource|input|include|thispagestyle|pagestyle|setcounter|addtocounter|newtheorem|graphicspath|hypersetup|geometry|caption|index|nocite)$/.test(name)) {
          while (src[i] === '[' || src[i] === '{' || src[i] === '*') i = src[i] === '*' ? i + 1 : group(src, i, src[i], src[i] === '[' ? ']' : '}')[1]
          continue
        }
        if (name in SYMBOLS) { out += SYMBOLS[name]; if (src[i] === '{' && src[i + 1] === '}') i += 2; continue }
        // Any other: its words.
        while (src[i] === '[') i = group(src, i, '[', ']')[1]
        if (src[i] === '{') { const [arg, end] = group(src, i); out += text(arg); i = end }
        continue
      }
      if (c === '{' || c === '}') { i++; continue }
      if (c === '~') { out += '\u00a0'; i++; continue }
      if (src.startsWith('---', i)) { out += '—'; i += 3; continue }
      if (src.startsWith('--', i)) { out += '–'; i += 2; continue }
      if (src.startsWith('``', i)) { out += '“'; i += 2; continue }
      if (src.startsWith("''", i)) { out += '”'; i += 2; continue }
      if (c === '`') { out += '‘'; i++; continue }
      if (c === '\u0000') { const m = /^\u0000\d+\u0000/.exec(src.slice(i)); if (m) { out += m[0]; i += m[0].length; continue } }
      out += esc(c)
      i++
    }
    return out.replace(/\s*\n\s*/g, ' ')
  }
}
