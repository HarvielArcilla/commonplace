// Equations: Word's own kind (OMML) to LaTeX, to show and edit; and LaTeX
// to Word's, so an equation written here is one there too.

import katex from 'katex'
import { parseXml, kids, kid, attr, textOf, esc } from '@commonplace/formats/ooxml'

// ---- Word to LaTeX ------------------------------------------------------------------

const NARY = { '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap', '⋁': '\\bigvee', '⋀': '\\bigwedge' }
const ACCENT = { '\u0302': '\\hat', '\u0303': '\\tilde', '\u0304': '\\bar', '\u0305': '\\overline', '\u0307': '\\dot', '\u0308': '\\ddot', '\u20d7': '\\vec', '\u030c': '\\check', '\u0306': '\\breve' }
const FUNCTIONS = new Set('sin cos tan cot sec csc sinh cosh tanh arcsin arccos arctan log ln lg exp lim max min sup inf det dim ker gcd arg deg'.split(' '))
const FENCE = { '{': '\\{', '}': '\\}', '|': '|', '‖': '\\|', '⟨': '\\langle ', '⟩': '\\rangle ', '⌊': '\\lfloor ', '⌋': '\\rfloor ', '⌈': '\\lceil ', '⌉': '\\rceil ', '': '.' }
const letters = (s) => s.replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' ').replace(/[\\{}$%&#_^~]/g, (c) => ({ '\\': '\\backslash ', '~': '\\sim ', '^': '\\hat{}' }[c] || `\\${c}`))

// The equation's LaTeX, or null if it has something LaTeX hasn't.
export function toLatex (node) {
  try { const s = inside(node).trim(); if (!s) return null; katex.renderToString(s, { throwOnError: true, strict: 'ignore' }); return s } catch { return null }
}

const inside = (node) => (node ? kids(node).map(part).join('') : '')
const group = (node) => `{${inside(node)}}`
const val = (node, ...path) => attr(kid(node, ...path), 'm:val')

function part (n) {
  // (A single letter needs no braces.)
  const e = () => { const s = inside(kid(n, 'm:e')); return s.length === 1 && n.name.startsWith('m:sS') ? s : `{${s}}` }
  switch (n.name) {
    case 'm:r': {
      const t = kids(n, 'm:t').map(textOf).join('')
      if (kid(n, 'm:rPr', 'm:nor')) return `\\text{${letters(t)}}`
      if (FUNCTIONS.has(t.trim())) return `\\${t.trim()} `
      if (val(n, 'm:rPr', 'm:sty') === 'p' && /^[A-Za-z]{2,}$/.test(t)) return `\\mathrm{${t}}`
      return letters(t)
    }
    case 'm:oMath': case 'm:box': case 'm:e': return inside(n.name === 'm:box' ? kid(n, 'm:e') : n)
    case 'm:f': return val(n, 'm:fPr', 'm:type') === 'noBar' ? `\\genfrac{}{}{0pt}{}${group(kid(n, 'm:num'))}${group(kid(n, 'm:den'))}` : `\\frac${group(kid(n, 'm:num'))}${group(kid(n, 'm:den'))}`
    case 'm:sSup': return `${e()}^${group(kid(n, 'm:sup'))}`
    case 'm:sSub': return `${e()}_${group(kid(n, 'm:sub'))}`
    case 'm:sSubSup': return `${e()}_${group(kid(n, 'm:sub'))}^${group(kid(n, 'm:sup'))}`
    case 'm:sPre': return `{}_${group(kid(n, 'm:sub'))}^${group(kid(n, 'm:sup'))}${e()}`
    case 'm:rad': { const deg = inside(kid(n, 'm:deg')); return `\\sqrt${deg ? `[${deg}]` : ''}${e()}` }
    case 'm:nary': {
      const sub = inside(kid(n, 'm:sub'))
      const sup = inside(kid(n, 'm:sup'))
      return `${NARY[val(n, 'm:naryPr', 'm:chr') ?? '∫'] || '\\int'}${sub ? `_{${sub}}` : ''}${sup ? `^{${sup}}` : ''} ${inside(kid(n, 'm:e'))}`
    }
    case 'm:d': {
      const side = (name, or) => { const v = val(n, 'm:dPr', name) ?? or; return FENCE[v] ?? v }
      return `\\left${side('m:begChr', '(')}${kids(n, 'm:e').map(inside).join('\\middle|')}\\right${side('m:endChr', ')')}`
    }
    case 'm:func': return `${inside(kid(n, 'm:fName'))}${e()}`
    case 'm:limLow': return `\\underset${group(kid(n, 'm:lim'))}${e()}`
    case 'm:limUpp': return `\\overset${group(kid(n, 'm:lim'))}${e()}`
    case 'm:acc': return `${ACCENT[val(n, 'm:accPr', 'm:chr') ?? '\u0302'] || '\\hat'}${e()}`
    case 'm:bar': return `${val(n, 'm:barPr', 'm:pos') === 'top' ? '\\overline' : '\\underline'}${e()}`
    case 'm:groupChr': return `${val(n, 'm:groupChrPr', 'm:pos') === 'top' ? '\\overbrace' : '\\underbrace'}${e()}`
    case 'm:borderBox': return `\\boxed${e()}`
    case 'm:phant': return `\\phantom${e()}`
    case 'm:m': return `\\begin{matrix}${kids(n, 'm:mr').map((r) => kids(r, 'm:e').map(inside).join(' & ')).join(' \\\\ ')}\\end{matrix}`
    case 'm:eqArr': return `\\begin{aligned}${kids(n, 'm:e').map((x) => inside(x).replace(/\\&/g, '&')).join(' \\\\ ')}\\end{aligned}`
    default:
      if (/Pr$/.test(n.name) || !n.name.startsWith('m:')) return ''
      throw new Error(n.name)
  }
}

// ---- LaTeX to Word ------------------------------------------------------------------

const FONT = '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr>'
const words = (t, sty) => (t ? `<m:r>${sty ? `<m:rPr><m:sty m:val="${sty}"/></m:rPr>` : ''}${FONT}<m:t xml:space="preserve">${esc(t)}</m:t></m:r>` : '')
const BIG = new Set(Object.keys(NARY))
const MARKS = { '^': '\u0302', 'ˆ': '\u0302', '~': '\u0303', '˜': '\u0303', 'ˉ': '\u0304', '¯': '\u0304', '˙': '\u0307', '¨': '\u0308', '⃗': '\u20d7', '→': '\u20d7', 'ˇ': '\u030c', '˘': '\u0306' }

export function toOmml (latex) {
  try {
    const html = katex.renderToString(latex, { output: 'mathml', throwOnError: true, strict: 'ignore', displayMode: true })
    const root = parseXml(html)
    const math = root.name === 'math' ? root : root.kids.find((k) => k.name === 'math')
    const body = kid(math, 'semantics')?.kids.find((k) => k.name !== 'annotation' && k.name !== '#text') || math
    const out = all([body])
    return out ? `<m:oMath>${out}</m:oMath>` : null
  } catch { return null }
}

const said = (n) => textOf(n).replace(/[\u200b\u2061-\u2064]/g, '')
const isFence = (n) => n?.name === 'mo' && attr(n, 'fence') === 'true'
const arg = (tag, n) => `<m:${tag}>${n ? all([n]) : ''}</m:${tag}>`

function all (nodes) {
  // (A row that only holds others is those.)
  const list = nodes.flatMap(function open (n) { return n.name === 'mrow' || n.name === 'mstyle' || n.name === 'mpadded' || n.name === 'mpadding' ? [fenced(n) || kids(n).flatMap(open)].flat() : [n] })
  let out = ''
  for (let i = 0; i < list.length; i++) {
    const n = list[i]
    const [base, a, b] = kids(n)
    if (/^m(sub|sup|subsup|under|over|underover)$/.test(n.name) && BIG.has(said(base))) {
      // A sum or an integral is over what comes next.
      const low = n.name === 'msub' || n.name === 'munder' ? a : n.name === 'msup' || n.name === 'mover' ? null : a
      const high = n.name === 'msup' || n.name === 'mover' ? a : b
      out += `<m:nary><m:naryPr><m:chr m:val="${said(base)}"/><m:limLoc m:val="${/under|over/.test(n.name) ? 'undOvr' : 'subSup'}"/>${low ? '' : '<m:subHide m:val="1"/>'}${high ? '' : '<m:supHide m:val="1"/>'}</m:naryPr>${arg('sub', low)}${arg('sup', high)}<m:e>${list[i + 1] ? all([list[++i]]) : ''}</m:e></m:nary>`
      continue
    }
    out += one(n)
  }
  return out
}

function fenced (row) {
  const k = kids(row)
  return k.length > 1 && isFence(k[0]) && isFence(k[k.length - 1]) ? { name: '#fence', kids: k.slice(1, -1), open: said(k[0]), close: said(k[k.length - 1]) } : null
}

function one (n) {
  const [base, a, b] = kids(n)
  switch (n.name) {
    case '#fence': return `<m:d><m:dPr><m:begChr m:val="${esc(n.open)}"/><m:endChr m:val="${esc(n.close)}"/></m:dPr><m:e>${all(n.kids)}</m:e></m:d>`
    case 'mi': { const t = said(n); return words(t, attr(n, 'mathvariant') === 'normal' || t.length > 1 ? 'p' : null) }
    case 'mn': case 'mo': return words(said(n))
    case 'mtext': return said(n) ? `<m:r><m:rPr><m:nor/></m:rPr>${FONT}<m:t xml:space="preserve">${esc(said(n).replace(/\u00a0/g, ' '))}</m:t></m:r>` : ''
    case 'mspace': return parseFloat(attr(n, 'width')) > 0.1 ? words(' ') : ''
    case 'mfrac': return `<m:f>${attr(n, 'linethickness') === '0px' ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ''}${arg('num', base)}${arg('den', a)}</m:f>`
    case 'msup': return `<m:sSup>${arg('e', base)}${arg('sup', a)}</m:sSup>`
    case 'msub': return `<m:sSub>${arg('e', base)}${arg('sub', a)}</m:sSub>`
    case 'msubsup': return `<m:sSubSup>${arg('e', base)}${arg('sub', a)}${arg('sup', b)}</m:sSubSup>`
    case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${all(kids(n))}</m:e></m:rad>`
    case 'mroot': return `<m:rad>${arg('deg', a)}${arg('e', base)}</m:rad>`
    case 'mover': {
      const t = said(a)
      if (t === '‾' || t === '―') return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${arg('e', base)}</m:bar>`
      if (MARKS[t]) return `<m:acc><m:accPr><m:chr m:val="${MARKS[t]}"/></m:accPr>${arg('e', base)}</m:acc>`
      return `<m:limUpp>${arg('e', base)}${arg('lim', a)}</m:limUpp>`
    }
    case 'munder': return `<m:limLow>${arg('e', base)}${arg('lim', a)}</m:limLow>`
    case 'munderover': return `<m:limUpp><m:e><m:limLow>${arg('e', base)}${arg('lim', a)}</m:limLow></m:e>${arg('lim', b)}</m:limUpp>`
    case 'mtable': return `<m:m>${kids(n, 'mtr').map((r) => `<m:mr>${kids(r, 'mtd').map((c) => `<m:e>${all(kids(c))}</m:e>`).join('')}</m:mr>`).join('')}</m:m>`
    case 'menclose': return `<m:borderBox><m:e>${all(kids(n))}</m:e></m:borderBox>`
    case 'mphantom': return ''
    default: return n.kids?.length ? all(kids(n)) : ''
  }
}
