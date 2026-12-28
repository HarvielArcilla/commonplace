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
import { Marked } from 'marked'
import { APPS, APP_GROUPS, GUIDES, GUIDE_GROUPS } from './pages.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.dirname(here)
const REPO = 'https://github.com/HarvielArcilla/commonplace'
const GET = `${REPO}/releases/latest`
const FONTS = { 'instrument-serif-latin-400-normal.woff2': 'node_modules/@fontsource/instrument-serif/files', 'instrument-serif-latin-400-italic.woff2': 'node_modules/@fontsource/instrument-serif/files', 'SourceSerif4Variable-Roman.ttf.woff2': 'apps/desktop/renderer/fonts', 'SourceSerif4Variable-Italic.ttf.woff2': 'apps/desktop/renderer/fonts' }

const first = GUIDES.filter((g) => g.group === GUIDE_GROUPS[0])
const inGroups = (groups, pages) => groups.map((g) => [g, pages.filter((p) => p.group === g)])
const SHELVES = [[GUIDE_GROUPS[0], first], ...inGroups(APP_GROUPS, APPS), ...inGroups(GUIDE_GROUPS.slice(1), GUIDES)]
const ORDER = SHELVES.flatMap(([, pages]) => pages)
const byDoc = new Map(ORDER.map((p) => [p.doc, p]))

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const plain = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")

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

// A page's words: its name, the first paragraph, its picture, and the rest.
function wordsOf (doc) {
  const seen = new Map()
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
        return `<h${depth} id="${id}"><a class="here" href="#${id}">${words}</a></h${depth}>\n`
      },
      table (token) {
        const row = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('')}</tr>`
        const head = token.header.some((c) => c.text.trim()) ? `<thead>${row(token.header, 'th')}</thead>` : ''
        return `<div class="table"><table>${head}<tbody>${token.rows.map((r) => row(r, 'td')).join('')}</tbody></table></div>\n`
      },
      // (Pages are ours, but a stray tag is shown, not run.)
      html ({ text }) { return /^<(br|sub|sup|kbd)\b|^<\/(sub|sup|kbd)>/.test(text) ? text : esc(text) }
    }
  })
  const html = md.parse(read(doc)).replace(/^<h1[\s\S]*?<\/h1>\s*/, '').replace(/<p>(<img class="shot"[^>]*>)<\/p>/g, '$1')
  const lead = /^<p>([\s\S]*?)<\/p>/.exec(html)
  return lead ? { lead: lead[1], rest: html.slice(lead[0].length) } : { lead: '', rest: html }
}

const MARK = read('site/mark.svg').trim()

function shell (up, { title, line, body }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(line)}">
  <meta name="color-scheme" content="light dark">
  <link rel="icon" type="image/png" href="${up}icon.png">
  <link rel="stylesheet" href="${up}site.css">
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="top">
    <a class="brand" href="${up}index.html" aria-label="commonplace">${MARK}<span>commonplace</span></a>
    <nav aria-label="Main">
      <a href="${up}index.html#apps">Apps</a>
      <a href="${up}index.html#guides">Guides</a>
      <a href="${REPO}">GitHub</a>
      <a class="pill" href="${GET}">Download</a>
    </nav>
  </header>
${body}
  <footer class="foot">
    <p>commonplace is free and open source, under the MIT license.</p>
    <p>Made by <a href="https://harvielarcilla.github.io">Harviel Arcilla</a></p>
  </footer>
  <script src="${up}site.js" defer></script>
</body>
</html>
`
}

const tint = (p) => (p.color ? ` style="--c:${p.color}"` : '')

function pageOf (p) {
  const i = ORDER.indexOf(p)
  const { lead, rest } = wordsOf(p.doc)
  const turn = [[ORDER[i - 1], 'Previous', 'prev'], [ORDER[i + 1], 'Next', 'next']].filter(([to]) => to).map(([to, label, cls]) => `<a class="${cls}" href="../${to.path}.html"><small>${label}</small>${esc(to.name)}</a>`).join('')
  const side = SHELVES.map(([g, pages]) => `<section><h2>${esc(g)}</h2><ul>${pages.map((x) => `<li><a href="../${x.path}.html"${x === p ? ' aria-current="page"' : ''}${tint(x)}>${x.icon || ''}${esc(x.name)}</a></li>`).join('')}</ul></section>`).join('')
  return shell('../', {
    title: `${p.name} · commonplace`,
    line: `${p.name}: ${p.line}.`,
    body: `  <div class="frame"${tint(p)}>
    <details class="side" open><summary>All pages</summary>
      <label class="find"><span class="sr">Find a page</span><input type="search" placeholder="Go to…" autocomplete="off"></label>
      <nav aria-label="Pages">${side}</nav>
      <p class="none" hidden>No pages match.</p>
    </details>
    <main id="main">
      <h1>${p.icon ? `<i class="spine">${p.icon}</i>` : ''}${esc(p.name)}</h1>
      <p class="lead">${lead}</p>
      <div class="words">${rest}</div>
      <p class="edit"><a href="${REPO}/edit/main/${p.doc}">Suggest a change to this page</a></p>
      <nav class="turn" aria-label="Previous and next">${turn}</nav>
    </main>
  </div>`
  })
}

function home () {
  const shelves = inGroups(APP_GROUPS, APPS).map(([g, list]) => `<section class="shelf"><h3>${esc(g)}</h3><ul>${list.map((a) => `<li><a class="book"${tint(a)} href="${a.path}.html">${a.icon}<b>${esc(a.name)}</b><span>${esc(a.line)}</span></a></li>`).join('')}</ul></section>`).join('')
  const guides = inGroups(GUIDE_GROUPS, GUIDES).map(([g, list]) => `<section><h3>${esc(g)}</h3><ul>${list.map((x) => `<li><a href="${x.path}.html"><b>${esc(x.name)}</b><span>${esc(x.line)}</span></a></li>`).join('')}</ul></section>`).join('')
  const line = 'A free, open-source office suite with no accounts and no central servers. Documents, sheets, slides, projects, photos, video, code and more in one shared drive.'
  return shell('', {
    title: 'commonplace: a free, open-source office suite',
    line,
    body: `  <main id="main" class="home">
    <section class="hero">
      <h1>One shared drive for everything you make together</h1>
      <p class="lead">commonplace is a free, open-source office suite with no accounts and no central servers. Files sync directly between the people who use them.</p>
      <p class="go"><a class="pill" href="${GET}">Download</a><a class="quiet" href="guide/getting-started.html">Getting started</a></p>
      <img class="shot" src="img/drive.webp" alt="A folder in commonDrive with photos, a map, a presentation and a poster, shown as tiles" width="1920" height="1200">
    </section>
    <ul class="facts">
      <li><b>Real-time collaboration</b>Live cursors, comments, suggested edits, calls and version history.</li>
      <li><b>Private by design</b>Files stay on your computers and those of the people you share them with.</li>
      <li><b>Works offline</b>Edits are saved locally first and merge when you reconnect.</li>
      <li><b>Standard file formats</b>Word, Excel, PowerPoint and OpenDocument files are edited in place.</li>
    </ul>
    <section id="apps"><h2>Apps</h2>${shelves}</section>
    <section id="guides"><h2>Guides</h2><div class="guides">${guides}</div></section>
  </main>`
  })
}

// Every file of the site: where it goes -> what's in it, or where it's from.
export function build () {
  const out = new Map([['index.html', home()], ...ORDER.map((p) => [`${p.path}.html`, pageOf(p)])])
  for (const f of ['site.css', 'site.js', 'icon.png']) out.set(f, { from: `site/${f}` })
  for (const [f, dir] of Object.entries(FONTS)) out.set(`fonts/${f}`, { from: `${dir}/${f}` })
  for (const f of fs.readdirSync(path.join(root, 'docs/images')).filter((n) => n.endsWith('.webp'))) out.set(`img/${f}`, { from: `docs/images/${f}` })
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
