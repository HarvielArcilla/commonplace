// reStructuredText as a page: the parts people write (titles, paragraphs,
// lists, quotes, code, notes, definitions, fields, links, maths) as HTML.
// Tables and anything rarer are kept as written, in a code block. Maths
// comes out as \( \) and \[ \] for the page to draw.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const ADORN = /^([=\-~^"'`#*+:._])\1{2,}\s*$/
const indentOf = (line) => line.match(/^ */)[0].length
const blank = (line) => !line.trim()
const BULLET = /^([-*+•])\s+/
const ENUM = /^(\d+|#|[a-zA-Z])[.)]\s+|^\((\d+|#|[a-zA-Z])\)\s+/
const ADMONITIONS = new Set('note tip hint important warning caution danger error attention seealso'.split(' '))

export function rstToHtml (text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\t/g, '        ').split('\n')
  const styles = [] // the title adornments, in the order they first appear
  return blocks(lines, styles)
}

// The lines indented past `min`, from i, and where they stop.
function indented (lines, i, min) {
  const out = []
  while (i < lines.length && (blank(lines[i]) || indentOf(lines[i]) > min)) out.push(lines[i++])
  while (out.length && blank(out[out.length - 1])) { out.pop(); i-- }
  return [out, i]
}

function dedent (lines) {
  const n = Math.min(...lines.filter((l) => !blank(l)).map(indentOf))
  return lines.map((l) => l.slice(Number.isFinite(n) ? n : 0))
}

function blocks (lines, styles) {
  const out = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (blank(line)) { i++; continue }
    const next = lines[i + 1] ?? ''

    // A title: underlined (and maybe overlined) with punctuation.
    if (ADORN.test(line) && lines[i + 2] !== undefined && ADORN.test(lines[i + 2]) && !blank(next)) {
      out.push(heading(next.trim(), 'o' + line.trim()[0], styles)); i += 3; continue
    }
    if (!blank(line) && ADORN.test(next) && next.trim().length >= line.trim().length && indentOf(line) === 0) {
      out.push(heading(line.trim(), next.trim()[0], styles)); i += 2; continue
    }
    if (ADORN.test(line) && line.trim().length >= 4 && (blank(next))) { out.push('<hr>'); i++; continue } // (a transition)

    // A directive, or a comment.
    const dir = /^\.\.\s+([\w-]+)::\s*(.*)$/.exec(line)
    if (dir) {
      const [body, end] = indented(lines, i + 1, 0)
      out.push(directive(dir[1].toLowerCase(), dir[2].trim(), dedent(body), styles)); i = end; continue
    }
    if (/^\.\.(\s|$)/.test(line)) { i = indented(lines, i + 1, 0)[1]; continue } // (comments and link targets aren't shown)

    // An indented block: a quote.
    if (indentOf(line) > 0) {
      const [body, end] = indented(lines, i, indentOf(line) - 1)
      out.push(`<blockquote>${blocks(dedent(body), styles)}</blockquote>`); i = end; continue
    }

    // Lists.
    if (BULLET.test(line) || ENUM.test(line)) {
      const ordered = !BULLET.test(line)
      const items = []
      while (i < lines.length && !blank(lines[i]) && indentOf(lines[i]) === 0 && (ordered ? ENUM.test(lines[i]) : BULLET.test(lines[i]))) {
        const marker = (ordered ? ENUM : BULLET).exec(lines[i])[0].length
        const [rest, end] = indented(lines, i + 1, marker - 1)
        items.push(blocks([lines[i].slice(marker), ...dedent(rest.length ? rest : []).map((l) => l)], styles))
        i = end
        while (i < lines.length && blank(lines[i]) && lines[i + 1] !== undefined && indentOf(lines[i + 1]) === 0 && (ordered ? ENUM.test(lines[i + 1]) : BULLET.test(lines[i + 1]))) i++
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map((x) => `<li>${x.replace(/^<p>([\s\S]*)<\/p>$/, '$1')}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`)
      continue
    }

    // Fields (":Author: Ana").
    if (/^:[^:]+:(\s|$)/.test(line)) {
      const rows = []
      while (i < lines.length && /^:[^:]+:(\s|$)/.test(lines[i])) {
        const m = /^:([^:]+):\s*(.*)$/.exec(lines[i])
        rows.push(`<dt>${inline(m[1])}</dt><dd>${inline(m[2])}</dd>`); i++
      }
      out.push(`<dl class="fields">${rows.join('')}</dl>`); continue
    }

    // Tables: kept as written.
    if (/^\+[-=+]+\+\s*$/.test(line) || /^=+(\s+=+)+\s*$/.test(line)) {
      const rows = []
      while (i < lines.length && !blank(lines[i])) rows.push(lines[i++])
      out.push(`<pre class="table">${esc(rows.join('\n'))}</pre>`); continue
    }

    // A term and its definition.
    if (indentOf(next) > 0 && !blank(next)) {
      const items = []
      while (i < lines.length && !blank(lines[i]) && indentOf(lines[i]) === 0 && lines[i + 1] !== undefined && !blank(lines[i + 1]) && indentOf(lines[i + 1]) > 0) {
        const [body, end] = indented(lines, i + 1, 0)
        items.push(`<dt>${inline(lines[i].trim())}</dt><dd>${blocks(dedent(body), styles)}</dd>`)
        i = end
        while (i < lines.length && blank(lines[i])) i++
      }
      out.push(`<dl>${items.join('')}</dl>`); continue
    }

    // A paragraph (and, after "::", the code under it).
    const para = []
    while (i < lines.length && !blank(lines[i]) && indentOf(lines[i]) === 0) para.push(lines[i++])
    let words = para.join(' ')
    if (/::\s*$/.test(words)) {
      words = words.replace(/\s*::\s*$/, /\s::\s*$/.test(words) || /^::/.test(words.trim()) ? '' : ':')
      while (i < lines.length && blank(lines[i])) i++
      const [code, end] = indented(lines, i - 1, 0)
      if (words.trim()) out.push(`<p>${inline(words)}</p>`)
      if (code.length) out.push(`<pre><code>${esc(dedent(code).join('\n').replace(/^\n+/, ''))}</code></pre>`)
      i = end
      continue
    }
    out.push(`<p>${inline(words)}</p>`)
  }
  return out.join('\n')
}

function heading (title, style, styles) {
  if (!styles.includes(style)) styles.push(style)
  const level = Math.min(6, styles.indexOf(style) + 1)
  return `<h${level}>${inline(title)}</h${level}>`
}

function directive (name, arg, body, styles) {
  const opts = []
  while (body.length && /^:[\w-]+:/.test(body[0])) opts.push(body.shift())
  const text = body.join('\n').replace(/^\n+/, '')
  if (name === 'code-block' || name === 'code' || name === 'sourcecode' || name === 'literalinclude') {
    return name === 'literalinclude' ? `<p class="aside">Included from ${esc(arg)}</p>` : `<pre><code${arg ? ` data-lang="${esc(arg)}"` : ''}>${esc(text)}</code></pre>`
  }
  if (name === 'math') return `<div class="math">\\[${esc(arg + (arg && text ? '\n' : '') + text)}\\]</div>`
  if (ADMONITIONS.has(name) || name === 'admonition') {
    const title = name === 'admonition' ? arg : name === 'seealso' ? 'See also' : name[0].toUpperCase() + name.slice(1)
    const inner = name === 'admonition' ? text : [arg, text].filter(Boolean).join('\n')
    return `<aside class="note note-${esc(name)}"><strong>${inline(title)}</strong>${blocks(inner.split('\n'), styles)}</aside>`
  }
  if (name === 'image' || name === 'figure') {
    const alt = opts.map((o) => /^:alt:\s*(.*)$/.exec(o)?.[1]).find(Boolean) || ''
    return `<figure><img src="${esc(arg)}" alt="${esc(alt)}">${name === 'figure' && text ? `<figcaption>${inline(text)}</figcaption>` : ''}</figure>`
  }
  if (name === 'topic' || name === 'sidebar' || name === 'rubric') return `<aside class="topic"><strong>${inline(arg)}</strong>${blocks(body, styles)}</aside>`
  if (name === 'contents' || name === 'toctree' || name === 'index' || name === 'meta' || name === 'highlight') return ''
  return `<pre class="directive">${esc(`.. ${name}:: ${arg}\n${text}`)}</pre>`
}

// Inline marks: ``code``, **strong**, *emphasis*, links, :roles:`…`.
export function inline (s) {
  const keep = []
  const hold = (html) => `\u0000${keep.push(html) - 1}\u0000`
  s = String(s)
    .replace(/``(.+?)``/g, (_, c) => hold(`<code>${esc(c)}</code>`))
    .replace(/:math:`([^`]+)`/g, (_, m) => hold(`\\(${esc(m)}\\)`))
    .replace(/:(?:code|literal|file|command|kbd|samp):`([^`]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`))
    .replace(/:[\w:-]+:`([^`<]*?)\s*(?:<[^>]*>)?`/g, (_, t) => hold(esc(t))) // (:ref:, :doc: and the like: their words)
    .replace(/`([^`<]+?)\s*<([^>]+)>`__?/g, (_, t, u) => hold(/^(https?:|mailto:)/.test(u) ? `<a href="${esc(u)}">${esc(t)}</a>` : esc(t)))
    .replace(/`([^`]+)`__?/g, (_, t) => hold(esc(t)))
    .replace(/`([^`]+)`/g, (_, t) => hold(`<em>${esc(t)}</em>`))
  s = esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=$|[\s).,;:!?])/g, '$1<em>$2</em>')
    .replace(/(^|\s)(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '$1<a href="$2">$2</a>')
    .replace(/\|([^|\s][^|]*)\|/g, '$1')
    .replace(/\\(.)/g, '$1')
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => keep[Number(n)])
}
