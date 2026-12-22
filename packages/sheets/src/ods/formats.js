// Number formats: OpenDocument spells them out as tags; here (and in Excel)
// they're a code like "#,##0.00".

import { attr, kid, kids, textOf, esc } from '@commonplace/formats/odf'
import { formatCode, look } from '../xlsx/styles.js'

const quote = (s) => (/^[ $€£¥%/:.,()-]*$/.test(s) ? s.replace(/([/:.,])/g, '$1') : `"${s.replace(/"/g, '')}"`)
const long = (n) => attr(n, 'number:style') === 'long'

// (No more than a number has: a damaged file can ask for a hundred million.)
const zeros = (n) => '0'.repeat(Math.max(0, Math.min(30, Math.floor(n) || 0)))
// A <number:...-style> as a code, or null if it's general.
export function codeOf (node, all) {
  if (!node) return null
  let out = ''
  let general = true
  for (const n of kids(node)) {
    switch (n.name) {
      case 'number:number': {
        const places = attr(n, 'number:decimal-places')
        if (places == null && attr(n, 'number:min-decimal-places') == null && !attr(n, 'number:grouping')) { out += 'General'; break }
        general = false
        const least = Number(attr(n, 'number:min-decimal-places') ?? places) || 0
        const most = Math.max(least, Number(places) || 0)
        const whole = Math.max(0, Number(attr(n, 'number:min-integer-digits') ?? 1))
        out += (attr(n, 'number:grouping') === 'true' ? `#,##${zeros(Math.max(1, whole))}` : zeros(whole) || '#') + (most ? `.${zeros(least)}${'#'.repeat(Math.max(0, Math.min(30, most) - Math.min(30, least)))}` : '')
        break
      }
      case 'number:scientific-number': general = false; out += `0${Number(attr(n, 'number:decimal-places')) ? `.${zeros(Number(attr(n, 'number:decimal-places')))}` : ''}E+00`; break
      case 'number:fraction': general = false; out += '# ?/?'; break
      case 'number:text': out += quote(textOf(n)); general = general && !textOf(n).trim(); break
      case 'number:currency-symbol': general = false; out += `"${textOf(n) || '$'}"`; break
      case 'number:text-content': return '@'
      case 'number:day': general = false; out += long(n) ? 'dd' : 'd'; break
      case 'number:day-of-week': general = false; out += long(n) ? 'dddd' : 'ddd'; break
      case 'number:month': general = false; out += attr(n, 'number:textual') === 'true' ? (long(n) ? 'mmmm' : 'mmm') : long(n) ? 'mm' : 'm'; break
      case 'number:year': general = false; out += long(n) ? 'yyyy' : 'yy'; break
      case 'number:hours': general = false; out += attr(node, 'number:truncate-on-overflow') === 'false' ? '[h]' : long(n) ? 'hh' : 'h'; break
      case 'number:minutes': general = false; out += long(n) ? 'mm' : 'm'; break
      case 'number:seconds': general = false; out += long(n) ? 'ss' : 's'; if (Number(attr(n, 'number:decimal-places'))) out += `.${zeros(Number(attr(n, 'number:decimal-places')))}`; break
      case 'number:am-pm': out += 'AM/PM'; break
    }
  }
  if (node.name === 'number:percentage-style' && !out.includes('%')) out += '%'
  if (general) return null
  // (One for numbers below nothing, or above: a second part to the code.)
  const map = kid(node, 'style:map')
  const other = map && all && codeOf(all.get(attr(map, 'style:apply-style-name')))
  if (other && /value\(\)\s*>=?\s*0/.test(attr(map, 'style:condition') || '')) return `${other.split(';')[0]};${out}`
  return out
}

export const lookOfCode = (code) => (code ? look(code) : {})

// A code as a style: its XML, named. (What can't be said is said plainly.)
export function styleOfCode (name, st) {
  const code = formatCode(st).split(';')[0]
  if (code === 'General') return null
  if (code === '@') return `<number:text-style style:name="${name}"><number:text-content/></number:text-style>`
  const parts = code.match(/"[^"]*"|\\.|\[[^\]]*\]|General|AM\/PM|y+|m+|d+|h+|s+(?:\.0+)?|[#0,]*[#0](?:\.[0#]+)?(?:E\+0+)?|./gi) || []
  const text = (t) => (t ? `<number:text>${esc(t)}</number:text>` : '')
  const date = parts.some((p) => /^(y+|d+|m+|h+|s+(\.0+)?)$/i.test(p))
  let time = false
  const body = parts.map((p, i) => {
    if (p[0] === '"') return !date && /^"[$€£¥]"$/.test(p) ? `<number:currency-symbol>${esc(p.slice(1, -1))}</number:currency-symbol>` : text(p.slice(1, -1))
    if (p[0] === '\\') return text(p[1])
    if (p[0] === '[') { const s = /^\[\$([^\]-]+)/.exec(p); if (/^\[h+\]$/i.test(p)) { time = true; return '<number:hours/>' } return s ? `<number:currency-symbol>${esc(s[1])}</number:currency-symbol>` : '' }
    if (date) {
      const is = (n) => (p.length > n ? ' number:style="long"' : '')
      if (/^y/i.test(p)) return `<number:year${is(2)}/>`
      if (/^d/i.test(p)) return p.length > 2 ? `<number:day-of-week${is(3)}/>` : `<number:day${is(1)}/>`
      if (/^h/i.test(p)) { time = true; return `<number:hours${is(1)}/>` }
      if (/^s/i.test(p)) { time = false; const d = p.split('.')[1]?.length; return `<number:seconds number:style="long"${d ? ` number:decimal-places="${d}"` : ''}/>` }
      if (/^am/i.test(p)) return '<number:am-pm/>'
      if (/^m/i.test(p)) { if (time || /^s/i.test(parts.slice(i + 1).find((x) => /^[a-z]/i.test(x)) || '')) return `<number:minutes${is(1)}/>`; return p.length > 2 ? `<number:month number:textual="true"${is(3)}/>` : `<number:month${is(1)}/>` }
      return text(p)
    }
    if (/^[#0,]*[#0]/.test(p)) {
      const [whole, places = ''] = p.replace(/E.*$/i, '').split('.')
      const n = `number:decimal-places="${places.length}"${places.includes('#') ? ` number:min-decimal-places="${places.replace(/#/g, '').length}"` : ''} number:min-integer-digits="${whole.replace(/[^0]/g, '').length}"`
      return /E/i.test(p) ? `<number:scientific-number ${n} number:min-exponent-digits="2"/>` : `<number:number ${n}${whole.includes(',') ? ' number:grouping="true"' : ''}/>`
    }
    return p === '_' || p === '*' ? '' : text(p)
  }).join('')
  const kind = date ? (/number:(year|month|day)/.test(body) ? 'date' : 'time') : /%/.test(code) ? 'percentage' : /currency-symbol/.test(body) ? 'currency' : 'number'
  return `<number:${kind}-style style:name="${name}">${body}</number:${kind}-style>`
}
