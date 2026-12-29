// The works a document cites, and how each style writes them. No DOM code.
//
//   ydoc.getMap('sources')          source id -> { type, title, authors, year,
//                                   container, volume, issue, pages, publisher,
//                                   url, doi } (all words)
//   ydoc.getMap('page').get('cites')  which style: a key of STYLES
//
// Authors are written "Smith, Jane; Lee, Kim", an organisation as just its
// name. What a style puts between things ("and", "vol.") is part of the
// style, so it isn't translated.

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'

export const TYPES = { article: $t('Article'), book: $t('Book'), chapter: $t('Chapter in a book'), web: $t('Web page'), report: $t('Report') }
export const STYLES = { apa: 'APA', mla: 'MLA', chicago: 'Chicago', ieee: 'IEEE' }
export const FIELDS = ['type', 'title', 'authors', 'year', 'container', 'volume', 'issue', 'pages', 'publisher', 'url', 'doi']
const MOST = 2000 // sources in a document
const say = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 600)
export const cleanSource = (s) => { const out = Object.fromEntries(FIELDS.map((k) => [k, say(s?.[k])])); return { ...out, type: Object.hasOwn(TYPES, out.type) ? out.type : 'article' } }

export const readSources = (ydoc) => [...ydoc.getMap('sources')].map(([id, s]) => ({ id, ...cleanSource(s) })).sort((a, b) => nameOf(a).localeCompare(nameOf(b)) || a.year.localeCompare(b.year))
export function putSource (ydoc, source, id = null) {
  const map = ydoc.getMap('sources')
  if (!id && map.size >= MOST) throw new Error($t('This document has as many sources as it can hold.'))
  const at = id || newId()
  map.set(at, cleanSource(source))
  return at
}
export const deleteSource = (ydoc, id) => ydoc.getMap('sources').delete(id)
export const citeStyle = (ydoc) => { const s = ydoc.getMap('page').get('cites'); return Object.hasOwn(STYLES, s) ? s : 'apa' }

// ---- names -----------------------------------------------------------------------------

export function namesIn (authors) {
  return authors.split(/\s*;\s*/).filter(Boolean).map((a) => { const [last, ...first] = a.split(/\s*,\s*/); return { last, first: first.join(' ') } })
}
const nameOf = (s) => namesIn(s.authors)[0]?.last || s.title
const initials = (n) => n.split(/[\s.]+/).filter(Boolean).map((x) => x.split('-').map((y) => `${[...y][0].toUpperCase()}.`).join('-')).join(' ')
const list = (all, and, two = ` ${and} `) => (all.length < 2 ? all.join('') : all.length === 2 ? all.join(two) : `${all.slice(0, -1).join(', ')}, ${and} ${all.at(-1)}`)
// Who a citation in the words names.
function short (s, and, most = 2) {
  const names = namesIn(s.authors).map((n) => n.last)
  if (!names.length) return s.title ? `“${s.title.length > 40 ? `${s.title.slice(0, 40).replace(/\s+\S*$/, '')}…` : s.title}”` : '?'
  return names.length > most ? `${names[0]} et al.` : list(names, and)
}

// ---- in the words -------------------------------------------------------------------------

// cites: [{ source (or null: it's gone), n (its number in the list), page }].
export function citation (style, cites) {
  const page = (p, one, many) => (p ? `${/[-–,]/.test(p) ? many : one}${p}` : '')
  if (style === 'ieee') return cites.map(({ n, page: p, source }) => `[${source ? n : '?'}${p ? `, ${page(p, 'p. ', 'pp. ')}` : ''}]`).join(', ')
  return `(${cites.map(({ source: s, page: p }) => {
    if (!s) return '?'
    if (style === 'mla') return [short(s, 'and'), p].filter(Boolean).join(' ')
    if (style === 'chicago') return [`${short(s, 'and', 3)} ${s.year || 'n.d.'}`, p].filter(Boolean).join(', ')
    return [short(s, '&'), s.year || 'n.d.', page(p, 'p. ', 'pp. ')].filter(Boolean).join(', ')
  }).join('; ')})`
}

// ---- in the list ----------------------------------------------------------------------------

const link = (s) => (s.doi ? `https://doi.org/${s.doi.replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)/i, '')}` : s.url)
const span = (p) => p.replace(/\s*(--?|–)\s*/g, '–')
const end = (t) => (/[.?!…]$/.test(t) ? t : `${t}.`)
const it = (t) => (t ? `*${t.replace(/\*/g, '')}*` : '')
const whole = (s) => ['book', 'report', 'web'].includes(s.type) // (a work of its own: its title leans)

// A source as a line of the list, *what leans* between stars.
export function entry (style, s, n = 1) {
  const names = namesIn(s.authors)
  const at = link(s)
  const pages = span(s.pages)
  const title = s.title || $t('Untitled')
  if (style === 'ieee') {
    const who = names.map((x) => [initials(x.first), x.last].filter(Boolean).join(' '))
    const by = who.length > 6 ? `${who[0]} et al.` : list(who, 'and')
    const rest = [
      whole(s) ? it(title) : `“${title},” ${s.type === 'chapter' && s.container ? 'in ' : ''}${it(s.container)}`.trim(),
      whole(s) && s.type === 'web' ? s.container : '', s.volume && `vol. ${s.volume}`, s.issue && `no. ${s.issue}`, s.type !== 'article' && s.publisher, pages && `pp. ${pages}`, s.year || 'n.d.', s.doi ? `doi: ${at.replace('https://doi.org/', '')}` : ''
    ].filter(Boolean)
    return `[${n}] ${[by, ...rest].filter(Boolean).join(', ').replace(/,” (\*[^*]+\*|in \*[^*]+\*)?,?/, (m) => m)}.${!s.doi && s.url ? ` [Online]. Available: ${s.url}` : ''}`
  }
  if (style === 'apa') {
    const who = names.map((x) => [x.last, initials(x.first)].filter(Boolean).join(', '))
    const by = who.length > 20 ? `${who.slice(0, 19).join(', ')}, … ${who.at(-1)}` : list(who, '&', ', & ')
    const year = `(${s.year || 'n.d.'}).`
    const inside = s.type === 'chapter' ? [s.container && `In ${it(s.container)}${pages ? ` (pp. ${pages})` : ''}.`, s.publisher && end(s.publisher)]
      : s.type === 'article' ? [s.container && `${it(s.container)}${s.volume ? `, ${it(s.volume)}` : ''}${s.issue ? `(${s.issue})` : ''}${pages ? `, ${pages}` : ''}.`]
        : [s.type === 'web' ? s.container && end(s.container) : s.publisher && end(s.publisher)]
    const what = whole(s) ? end(it(title)).replace(/([.?!…])\*\.$/, '$1*') : end(title)
    return [...(by ? [end(by), year, what] : [what, year]), ...inside, at].filter(Boolean).join(' ')
  }
  // MLA and Chicago turn round the first name only.
  const turned = names.map((x, i) => (i ? [x.first, x.last].filter(Boolean).join(' ') : [x.last, x.first].filter(Boolean).join(', ')))
  const by = turned.length > (style === 'mla' ? 2 : 10) ? `${style === 'mla' ? turned[0] : turned.slice(0, 7).join(', ')}, et al` : list(turned, 'and', ', and ')
  const what = whole(s) ? end(it(title)).replace(/([.?!…])\*\.$/, '$1*') : `“${end(title)}”`
  if (style === 'mla') {
    const rest = [whole(s) && s.type !== 'web' ? '' : it(s.container), s.volume && `vol. ${s.volume}`, s.issue && `no. ${s.issue}`, s.publisher, s.year, pages && `pp. ${pages}`, at].filter(Boolean)
    return [by && end(by), what, rest.length ? end(rest.join(', ')) : ''].filter(Boolean).join(' ')
  }
  const year = end(s.year || 'n.d.')
  const inside = s.type === 'article' ? s.container && `${it(s.container)}${s.volume ? ` ${s.volume}` : ''}${s.issue ? ` (${s.issue})` : ''}${pages ? `: ${pages}` : ''}.`
    : s.type === 'chapter' ? s.container && `In ${it(s.container)}${pages ? `, ${pages}` : ''}.` : s.type === 'web' ? s.container && end(s.container) : ''
  return [...(by ? [end(by), year, what] : [what, year]), inside, s.type !== 'article' && s.publisher && end(s.publisher), at && end(at)].filter(Boolean).join(' ')
}

// ---- lists from elsewhere ----------------------------------------------------------------------

const BIB_TYPES = { book: 'book', incollection: 'chapter', inbook: 'chapter', inproceedings: 'chapter', conference: 'chapter', techreport: 'report', report: 'report', online: 'web', electronic: 'web', misc: 'web', phdthesis: 'report', mastersthesis: 'report', thesis: 'report' }
const ACCENTS = { '`': '\u0300', "'": '\u0301', '^': '\u0302', '~': '\u0303', '"': '\u0308', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030c', H: '\u030b', c: '\u0327', k: '\u0328', r: '\u030a' }
const LETTERS = { ss: 'ß', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', i: 'ı' }
const plain = (t) => t
  .replace(/\\([`'^~"=.])\s*\{?\\?([a-zA-Z])\}?/g, (_, a, x) => (x + ACCENTS[a]).normalize('NFC'))
  .replace(/\\([uvHckr])(?:\s+|\{)\\?([a-zA-Z])\}?/g, (_, a, x) => (x + ACCENTS[a]).normalize('NFC'))
  .replace(/\\(ss|ae|AE|oe|OE|aa|AA|o|O|l|L|i)\b\s*/g, (_, x) => LETTERS[x])
  .replace(/\\([&%$#_{}])/g, '$1').replace(/\\[a-zA-Z]+\s*/g, '').replace(/[{}]/g, '').replace(/---/g, '—').replace(/--/g, '–').replace(/~/g, ' ')

function fromBibtex (text) {
  const out = []
  const head = /@(\w+)\s*[{(]\s*([^,\s{}()]*)\s*,/g
  for (let m; (m = head.exec(text));) {
    if (/^(comment|string|preamble)$/i.test(m[1])) continue
    const f = {}
    let i = head.lastIndex
    while (i < text.length) {
      const name = /^[\s,]*([\w-]+)\s*=\s*/.exec(text.slice(i, i + 200))
      if (!name) break
      i += name[0].length
      // (Words in braces, however deep, in quotes, or bare; joined with #.)
      let said = ''
      for (;;) {
        const c = text[i]
        if (c === '{' || c === '"') {
          let deep = c === '{' ? 1 : 0
          const from = ++i
          for (; i < text.length; i++) { const x = text[i]; if (x === '\\') { i++; continue } if (x === '{') deep++; else if (x === '}') { if (!--deep && c === '{') break } else if (x === '"' && c === '"' && !deep) break }
          said += text.slice(from, i++)
        } else { const bare = /^[^\s,#})]*/.exec(text.slice(i, i + 500))[0]; said += bare; i += bare.length }
        const more = /^\s*#\s*/.exec(text.slice(i, i + 50))
        if (!more) break
        i += more[0].length
      }
      f[name[1].toLowerCase()] = plain(said)
    }
    head.lastIndex = Math.max(i, head.lastIndex)
    const people = (f.author || f.editor || '').split(/\s+and\s+/i).filter(Boolean).map((p) => { if (p.includes(',')) return p; const w = p.trim().split(/\s+/); return w.length > 1 && !/^\{/.test((/author\s*=\s*[{"]\s*(\{)?/i.exec(text.slice(m.index)) || [])[1] || '') ? `${w.at(-1)}, ${w.slice(0, -1).join(' ')}` : p })
    out.push(cleanSource({ type: BIB_TYPES[m[1].toLowerCase()] || 'article', title: f.title, authors: people.join('; '), year: f.year || /\d{4}/.exec(f.date || '')?.[0], container: f.journal || f.journaltitle || f.booktitle || f.howpublished?.replace(/^\\?url.*/, ''), volume: f.volume, issue: f.number || f.issue, pages: f.pages, publisher: f.publisher || f.institution || f.school, url: f.url, doi: f.doi }))
  }
  return out
}

const RIS_TYPES = { BOOK: 'book', CHAP: 'chapter', CONF: 'chapter', CPAPER: 'chapter', RPRT: 'report', THES: 'report', ELEC: 'web', WEB: 'web' }
function fromRis (text) {
  const out = []
  let f = null
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/.exec(line)
    if (!m) continue
    const [, k, v] = m
    if (k === 'TY') f = { TY: v.trim() }
    else if (k === 'ER' && f) {
      const one = (...keys) => keys.map((x) => f[x]?.[0]).find(Boolean)
      out.push(cleanSource({ type: RIS_TYPES[f.TY] || 'article', title: one('TI', 'T1'), authors: [...(f.AU || []), ...(f.A1 || [])].join('; '), year: /\d{4}/.exec(one('PY', 'Y1', 'DA') || '')?.[0], container: one('JO', 'JF', 'T2', 'BT', 'JA'), volume: one('VL'), issue: one('IS'), pages: [one('SP'), one('EP')].filter(Boolean).join('–'), publisher: one('PB'), url: one('UR'), doi: one('DO') }))
      f = null
    } else if (f) (f[k] ||= []).push(v.trim())
  }
  return out
}

// Sources written as BibTeX or RIS, what reference managers and journals
// give out. Those with nothing to call them by are left out.
export const sourcesIn = (text) => (/^\s*TY\s{1,2}-/m.test(text) ? fromRis(text) : fromBibtex(String(text).slice(0, 5e6))).filter((s) => s.title || s.authors).slice(0, MOST)
