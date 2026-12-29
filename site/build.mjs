// The documentation site: every page in docs/ that pages.mjs lists, as HTML
// that needs nothing from anywhere else.
//
//   npm run site            writes site/out (open site/out/index.html)
//
// GitHub Actions publishes it (.github/workflows/site.yml). A link to a file
// or heading that isn't there stops it.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { Marked } from 'marked'
import { APPS, SECTIONS } from './pages.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.dirname(here)
const REPO = 'https://github.com/HarvielArcilla/commonplace'
const GET = `${REPO}/releases/latest`
const FONTS = { 'instrument-serif-latin-400-normal.woff2': 'node_modules/@fontsource/instrument-serif/files', 'instrument-serif-latin-400-italic.woff2': 'node_modules/@fontsource/instrument-serif/files' }

const ORDER = SECTIONS.flatMap((s) => s.shelves.flatMap(([, pages]) => pages))
const sectionOf = (p) => SECTIONS.find((s) => s.groups.includes(p.group))
const byDoc = new Map(ORDER.map((p) => [p.doc, p]))

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const plain = (html) => html.replace(/<button[\s\S]*?<\/button>/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")

// A heading's address, as GitHub makes it, so a link works in both places.
const slug = (words) => words.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '').replace(/ /g, '-')
const headings = new Map()
function headingsOf (file) {
  if (!headings.has(file)) {
    const found = new Set()
    let code = false
    for (const line of read(file).split('\n')) {
      if (/^\s*```/.test(line)) code = !code
      const m = !code && /^#{1,6} (.+)$/.exec(line)
      if (!m) continue
      const base = slug(plain(new Marked().parseInline(m[1])))
      let id = base
      for (let n = 1; found.has(id); n++) id = `${base}-${n}`
      found.add(id)
    }
    headings.set(file, found)
  }
  return headings.get(file)
}

// Where a link in docs/ goes on the site: another page, a picture, or the
// file on GitHub.
function linkFrom (doc, href) {
  if (/^[a-z]+:/i.test(href)) return href
  const [to, at = ''] = href.split('#')
  const file = to ? path.posix.join(path.posix.dirname(doc), to) : doc
  if (!fs.existsSync(path.join(root, file))) throw new Error(`${doc} links to ${href}, which isn’t there`)
  if (at && file.endsWith('.md') && !headingsOf(file).has(at)) throw new Error(`${doc} links to ${href}, and there’s no such heading`)
  const page = byDoc.get(file)
  const hash = at ? `#${at}` : ''
  if (page) return to ? `../${page.path}.html${hash}` : hash
  if (file.startsWith('docs/images/')) return `../img/${path.basename(file)}`
  return `${REPO}/blob/main/${file}${hash}`
}

// Color for the few languages shown: strings, numbers and comments.
const HASH = new Set(['sh', 'python', 'powershell'])
function colored (code, lang) {
  if (!lang || lang === 'flowchart') return esc(code)
  const parts = [/("(?:[^"\\\n]|\\.)*")(\s*:)?/, HASH.has(lang) ? /((?<=^|\s)#.*)/m : /((?!))/, /((?<![\w-])\d[\d.]*(?![\w-])|\b(?:true|false|null)\b)/]
  const re = new RegExp(parts.map((p) => p.source).join('|'), 'gm')
  let out = ''
  let from = 0
  for (const m of code.matchAll(re)) {
    const kind = m[1] ? (m[2] ? 'name' : 'str') : m[3] ? 'note' : 'num'
    const word = m[1] || m[3] || m[4]
    out += `${esc(code.slice(from, m.index))}<i class="${kind}">${esc(word)}</i>`
    from = m.index + word.length
  }
  return out + esc(code.slice(from))
}

// "Mod" is Ctrl, or ⌘ on a Mac: site.js changes it there.
const mod = (html) => html.replace(/\bMod(?=\+)/g, '<span class="mod">Ctrl</span>')
const keys = (html) => (html.startsWith('<kbd>') ? html : html.split(/(, then | then |, | or | and | to )/).map((x, i) => (i % 2 || !x ? x : `<kbd>${x.replace(/<\/?code>/g, '')}</kbd>`)).join(''))
const NOTES = { NOTE: 'Note', IMPORTANT: 'Important', WARNING: 'Warning' }

// A page's words: the first paragraph, the rest, and its headings.
function wordsOf (doc) {
  const seen = new Map()
  const heads = []
  const md = new Marked({
    renderer: {
      link ({ href, tokens }) { return `<a href="${esc(linkFrom(doc, href))}">${this.parser.parseInline(tokens)}</a>` },
      image ({ href, text }) { return `<img class="shot" src="${esc(linkFrom(doc, href))}" alt="${esc(text)}" loading="lazy">` },
      heading ({ tokens, depth }) {
        const words = this.parser.parseInline(tokens)
        const base = slug(plain(words))
        const n = seen.get(base) || 0
        seen.set(base, n + 1)
        const id = n ? `${base}-${n}` : base
        if (depth > 1) heads.push({ id, depth, words: plain(words) })
        return `<h${depth} id="${id}"><a class="here" href="#${id}">${words}</a></h${depth}>\n`
      },
      text (token) { return mod(token.tokens ? this.parser.parseInline(token.tokens) : token.escaped ? token.text : esc(token.text)) },
      table (token) {
        const isKeys = token.header.map((c) => /^Keys?$/.test(c.text.trim()))
        const row = (cells, tag) => `<tr>${cells.map((c, i) => { const words = this.parser.parseInline(c.tokens); return `<${tag}>${tag === 'td' && isKeys[i] ? keys(words) : words}</${tag}>` }).join('')}</tr>`
        const head = token.header.some((c) => c.text.trim()) ? `<thead>${row(token.header, 'th')}</thead>` : ''
        return `<div class="table"><table>${head}<tbody>${token.rows.map((r) => row(r, 'td')).join('')}</tbody></table></div>\n`
      },
      code ({ text, lang }) { return `<div class="code">${lang ? '<button type="button" class="copy">Copy</button>' : ''}<pre tabindex="0"><code>${colored(text, lang)}</code></pre></div>\n` },
      blockquote ({ tokens }) {
        const inside = this.parser.parse(tokens)
        const m = /^<p>\[!(\w+)\]\s*/.exec(inside)
        return m && NOTES[m[1]] ? `<aside class="callout ${m[1].toLowerCase()}"><b>${NOTES[m[1]]}</b><p>${inside.slice(m[0].length)}</aside>\n` : `<blockquote>${inside}</blockquote>\n`
      },
      // (Pages are ours, but a stray tag is shown, not run. Comments are for
      // scripts/docs.mjs.)
      html ({ text }) { return /^<!--[\s\S]*-->\s*$/.test(text) ? '' : /^<(br|sub|sup|kbd)\b|^<\/(sub|sup|kbd)>/.test(text) ? text : esc(text) }
    }
  })
  const html = md.parse(read(doc)).replace(/^<h1[\s\S]*?<\/h1>\s*/, '').replace(/<p>(<img class="shot"[^>]*>)<\/p>/g, '$1')
  const lead = /^<p>([\s\S]*?)<\/p>/.exec(html)
  return { lead: lead ? lead[1] : '', rest: lead ? html.slice(lead[0].length) : html, heads }
}
const known = new Map()
const words = (p) => { if (!known.has(p)) known.set(p, wordsOf(p.doc)); return known.get(p) }

// What the search looks through: each page, then each part of it.
function searchable () {
  const text = (html) => plain(html.replace(/<\/(p|li|td|th|h\d|div|pre)>/g, ' $&')).replace(/\s+/g, ' ').trim()
  const out = []
  for (const p of ORDER) {
    const { lead, rest, heads } = words(p)
    const parts = rest.split(/(?=<h[2-6] id=")/)
    out.push([p.path, p.name, '', '', `${p.line}. ${text(lead)} ${/^<h[2-6] id/.test(parts[0]) ? '' : text(parts[0])}`])
    for (const part of parts) {
      const at = /^<h[2-6] id="([^"]+)"/.exec(part)?.[1]
      if (at) out.push([p.path, p.name, at, heads.find((h) => h.id === at)?.words || '', text(part.replace(/^<h[\s\S]*?<\/h\d>/, ''))])
    }
  }
  return `window.commonplaceIndex=${JSON.stringify(out)}\n`
}

const MARK = read('site/mark.svg').trim()

function shell (up, { title, line, body, at = null, doc = null }) {
  const markdown = doc ? `\n  <link rel="alternate" type="text/markdown" href="${doc}">` : ''
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(line)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(line)}">
  <meta name="color-scheme" content="light dark">${markdown}
  <link rel="icon" type="image/png" href="${up}icon.png">
  <link rel="stylesheet" href="${up}site.css">
</head>
<body data-up="${up}">
  <a class="skip" href="#main">Skip to content</a>
  <header class="top">
    <a class="brand" href="${up}index.html" aria-label="commonplace">${MARK}<span>commonplace</span></a>
    <nav class="parts" aria-label="Documentation">${SECTIONS.map((s) => `<a href="${up}${s.id}/index.html"${s === at ? ' aria-current="true"' : ''}>${s.name}</a>`).join('')}</nav>
    <div class="tools">
      <button type="button" class="ask" aria-label="Search">${LENS}<span>Search</span><kbd><span class="mod">Ctrl</span> K</kbd></button>
      <a class="github" href="${REPO}">GitHub</a>
      <a class="pill" href="${GET}">Download</a>
    </div>
  </header>
${body}
  <footer class="foot">
    <p>commonplace is free and open source, under the MIT license.</p>
    <p><a href="${REPO}/issues">Report a problem</a> <a href="${up}llms.txt">Text for AI tools</a> Made by <a href="https://harvielarcilla.github.io">Harviel Arcilla</a></p>
  </footer>
  <dialog class="search" aria-label="Search the documentation">
    <label><span class="sr">Search</span>${LENS}<input type="search" placeholder="Search the documentation" autocomplete="off" spellcheck="false"></label>
    <div class="hits" role="listbox" aria-label="Results"></div>
  </dialog>
  <script src="${up}site.js" defer></script>
</body>
</html>
`
}
const LENS = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.500 3.500"/></svg>'

const tint = (p) => (p.color ? ` style="--c:${p.color}"` : '')

function pageOf (p) {
  const at = sectionOf(p)
  const near = at.shelves.flatMap(([, pages]) => pages)
  const i = near.indexOf(p)
  const { lead, rest, heads } = words(p)
  const turn = [[near[i - 1], 'Previous', 'prev'], [near[i + 1], 'Next', 'next']].filter(([to]) => to).map(([to, label, cls]) => `<a class="${cls}" href="../${to.path}.html"><small>${label}</small>${esc(to.name)}</a>`).join('')
  const side = at.shelves.map(([g, pages]) => `<section><h2>${esc(g)}</h2><ul>${pages.map((x) => `<li><a href="../${x.path}.html"${x === p ? ' aria-current="page"' : ''}${tint(x)}>${x.icon || ''}${esc(x.name)}</a></li>`).join('')}</ul></section>`).join('')
  const toc = heads.filter((h) => h.depth <= 3)
  return shell('../', {
    title: `${p.name} · commonplace`,
    line: `${p.name}: ${p.line}.`,
    at,
    doc: `${path.posix.basename(p.path)}.md`,
    body: `  <div class="frame"${tint(p)}>
    <details class="side" open><summary>${at.name}: all pages</summary><nav aria-label="Pages">${side}</nav></details>
    <main id="main">
      <p class="crumbs"><a href="../${at.id}/index.html">${at.name}</a><span aria-hidden="true">/</span>${esc(p.group)}</p>
      <h1>${p.icon ? `<i class="spine">${p.icon}</i>` : ''}${esc(p.name)}</h1>
      <p class="lead">${lead}</p>
      <div class="words">${rest}</div>
      <p class="edit"><a href="${REPO}/edit/main/${p.doc}">Suggest a change to this page</a><a href="${path.posix.basename(p.path)}.md">View as Markdown</a></p>
      <nav class="turn" aria-label="Previous and next">${turn}</nav>
    </main>
    ${toc.length > 1 ? `<nav class="toc" aria-label="On this page"><h2>On this page</h2><ul>${toc.map((h) => `<li${h.depth > 2 ? ' class="sub"' : ''}><a href="#${h.id}">${esc(h.words)}</a></li>`).join('')}</ul></nav>` : ''}
  </div>`
  })
}

const books = (up, list) => `<ul class="shelf">${list.map((a) => `<li><a class="book"${tint(a)} href="${up}${a.path}.html">${a.icon}<b>${esc(a.name)}</b><span>${esc(a.line)}</span></a></li>`).join('')}</ul>`
const entries = (up, list) => `<ul class="entries">${list.map((x) => `<li><a href="${up}${x.path}.html"><b>${esc(x.name)}</b><span>${esc(x.line)}</span></a></li>`).join('')}</ul>`

// What's in one part of the site.
const sectionPage = (s) => shell('../', {
  title: `${s.name} · commonplace`,
  line: s.line,
  at: s,
  body: `  <main id="main" class="home part">
    <h1>${s.name}</h1>
    <p class="lead">${esc(s.line)}</p>
    ${s.shelves.map(([g, list]) => `<section><h2>${esc(g)}</h2>${(s.id === 'apps' ? books : entries)('../', list)}</section>`).join('\n    ')}
  </main>`
})

// A film, which loads nothing but its picture until it's played. site.js puts
// a button over it; without that it has the browser's own controls.
const film = (name, words) => `<div class="film shot"><video src="films/${name}.mp4" poster="films/${name}.webp" width="1920" height="1080" preload="none" controls playsinline aria-label="${esc(words)}"></video></div>`

const page = (at) => { const p = ORDER.find((x) => x.path === at); if (!p) throw new Error(`There’s no page at ${at}`); return p }
const START = ['guide/getting-started', 'guide/sharing', 'guide/import', 'guide/recovery', 'guide/ai-tools', 'developers/overview'].map(page)

function home () {
  const line = 'A free, open-source office suite with no accounts and no central servers. Documents, sheets, slides, projects, photos, video, code and more in one shared drive.'
  return shell('', {
    title: 'commonplace: a free, open-source office suite',
    line,
    body: `  <main id="main" class="home">
    <section class="hero">
      <h1>One shared drive for everything you make together</h1>
      <p class="lead">commonplace is a free, open-source office suite with no accounts and no central servers. Files sync directly between the people who use them.</p>
      <p class="go"><a class="pill" href="${GET}">Download</a><a class="quiet" href="guide/getting-started.html">Getting started</a></p>
      ${film('tour', 'A tour of commonplace in one minute, with music and no speech: its apps one after another, then two people editing together')}
    </section>
    <ul class="facts">
      <li><b>Real-time collaboration</b>Live cursors, comments, suggested edits, calls and version history.</li>
      <li><b>Private by design</b>Files stay on your computers and those of the people you share them with.</li>
      <li><b>Works offline</b>Edits are saved locally first and merge when you reconnect.</li>
      <li><b>Standard file formats</b>Word, Excel, PowerPoint and OpenDocument files are edited in place.</li>
    </ul>
    <section id="how" class="how">
      <div><h2>How it works without a company in the middle</h2>
      <p>Your files stay on your computer and go straight to the people you choose, encrypted all the way. If you’re rarely online at the same time, any spare computer can pass your changes along without being able to read them.</p>
      <p class="more"><a href="guide/home-server.html">Home server</a><a href="guide/always-on.html">Relays and servers</a><a href="guide/privacy.html">Privacy</a></p></div>
      ${film('how-it-works', 'How commonplace works in one minute, with music and no speech: files go directly between two computers, wait on one that stays on, and open from a link in a browser')}
    </section>
    <section id="start"><h2>Start with a guide</h2>${entries('', START)}<p class="more"><a href="guide/index.html">All guides</a><a href="reference/index.html">Reference</a></p></section>
    <section id="apps"><h2>${APPS.length} apps, one drive</h2>${SECTIONS.find((s) => s.id === 'apps').shelves.map(([g, list]) => `<h3>${esc(g)}</h3>${books('', list)}`).join('')}</section>
  </main>`
  })
}

// The pages for programs that read: what there is, and each as Markdown
// with links that work from anywhere.
const SITE = 'https://harvielarcilla.github.io/commonplace'
const llms = () => `# commonplace

> A free, open-source office suite with no accounts and no central servers. Files sync directly between the computers of the people who use them.

${SECTIONS.map((s) => `## ${s.name}\n\n${s.shelves.flatMap(([, list]) => list).map((p) => `- [${p.name}](${SITE}/${p.path}.md): ${p.line}`).join('\n')}`).join('\n\n')}

## For AI tools

- [All pages in one file](${SITE}/llms-full.txt)
- [Instructions for working with commonplace files](${SITE}/skill.md)
`
const markdown = (p) => read(p.doc).replace(/<!-- (from the code: [^>]*|end) -->\n*/g, '').replace(/\]\(([^)\s]+)\)/g, (all, href) => {
  if (/^([a-z]+:|#)/i.test(href)) return all
  const to = linkFrom(p.doc, href)
  return `](${/^https:/.test(to) ? to : `${SITE}/${to.replace(/^\.\.\//, '').replace(/\.html(?=#|$)/, '.md')}`})`
})

// The page browser links open (packages/weblink), which stands by itself.
// introducers: where else its script may connect (for testing).
export function openPage ({ introducers = '' } = {}) {
  const js = buildSync({ entryPoints: [path.join(root, 'packages/weblink/page/open.js')], bundle: true, write: false, minify: true, format: 'iife', platform: 'browser', target: ['chrome110', 'firefox110', 'safari16'], legalComments: 'none' }).outputFiles[0].text
  return [['open/index.html', read('packages/weblink/page/open.html').replace('connect-src wss:', `connect-src wss: ${introducers}`.trim())], ['open/open.js', js], ['open/open.css', read('packages/weblink/page/open.css')]]
}

const everything = () => ORDER.map((p) => `<!-- ${SITE}/${p.path}.html -->\n\n${markdown(p).trim()}\n`).join('\n---\n\n')

// Every file of the site: where it goes -> what's in it, or where it's from.
export function build () {
  const out = new Map([['index.html', home()], ...SECTIONS.map((s) => [`${s.id}/index.html`, sectionPage(s)]), ...ORDER.map((p) => [`${p.path}.html`, pageOf(p)]), ...ORDER.map((p) => [`${p.path}.md`, markdown(p)]), ['search.js', searchable()], ['llms.txt', llms()], ['llms-full.txt', everything()], ['skill.md', read('site/skill.md')], ...openPage()])
  for (const f of ['site.css', 'site.js', 'icon.png']) out.set(f, { from: `site/${f}` })
  for (const [f, dir] of Object.entries(FONTS)) out.set(`fonts/${f}`, { from: `${dir}/${f}` })
  for (const f of fs.readdirSync(path.join(root, 'docs/images')).filter((n) => n.endsWith('.webp'))) out.set(`img/${f}`, { from: `docs/images/${f}` })
  for (const f of fs.readdirSync(path.join(root, 'site/films'))) out.set(`films/${f}`, { from: `site/films/${f}` })
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = path.join(here, 'out')
  fs.rmSync(dir, { recursive: true, force: true })
  const files = build()
  for (const [name, what] of files) {
    const to = path.join(dir, name)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    if (typeof what === 'string') fs.writeFileSync(to, what)
    else fs.copyFileSync(path.join(root, what.from), to)
  }
  console.log(`${files.size} files, ${ORDER.length + 1} pages, in ${path.relative(process.cwd(), dir)}`)
}
