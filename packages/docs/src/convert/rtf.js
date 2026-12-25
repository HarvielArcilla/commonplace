// Rich Text Format (.rtf, what WordPad and TextEdit save) into a document:
// paragraphs, headings by size, bold, italic, underline, strikethrough,
// and the characters in between, in any of RTF's ways of writing them.
// Pictures, tables and fonts aren't brought over (the count of what was
// left out is returned, to say so).

import { $t } from '@commonplace/words'

const DESTINATIONS = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'footnote', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'mmathPr', 'pgdsctbl', 'revtbl', 'fldinst', 'bkmkstart', 'bkmkend', 'shp', 'shpinst', 'nonshppict'])
// Windows-1252's characters 128–159 (the rest of \'hh is Latin-1).
const CP1252 = { 128: '€', 130: '‚', 131: 'ƒ', 132: '„', 133: '…', 134: '†', 135: '‡', 136: 'ˆ', 137: '‰', 138: 'Š', 139: '‹', 140: 'Œ', 142: 'Ž', 145: '‘', 146: '’', 147: '“', 148: '”', 149: '•', 150: '–', 151: '—', 152: '˜', 153: '™', 154: 'š', 155: '›', 156: 'œ', 158: 'ž', 159: 'Ÿ' }
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function importRtf (input) {
  const src = typeof input === 'string' ? input : Buffer.from(input).toString('latin1')
  if (!/^\s*\{\\rtf/.test(src)) throw new Error($t('This isn’t an RTF file.'))
  let i = 0
  let st = { b: false, i: false, u: false, s: false, fs: 24, skip: false, uc: 1 }
  const stack = []
  const paras = [] // [{ runs: [{ text, b, i, u, s, fs }] }]
  let runs = []
  let left = 0 // characters to skip after \uN
  let warnings = 0

  const emit = (text) => {
    if (st.skip || !text) return
    if (left > 0) { const n = Math.min(left, text.length); left -= n; text = text.slice(n); if (!text) return }
    const last = runs[runs.length - 1]
    if (last && last.b === st.b && last.i === st.i && last.u === st.u && last.s === st.s && last.fs === st.fs) last.text += text
    else runs.push({ text, b: st.b, i: st.i, u: st.u, s: st.s, fs: st.fs })
  }
  const paragraph = () => { paras.push({ runs }); runs = [] }

  while (i < src.length) {
    const c = src[i]
    if (c === '{') { stack.push(st); st = { ...st }; i++; continue }
    if (c === '}') { st = stack.pop() || st; i++; continue }
    if (c === '\r' || c === '\n') { i++; continue }
    if (c !== '\\') {
      let j = i
      while (j < src.length && !'\\{}\r\n'.includes(src[j])) j++
      emit(src.slice(i, j))
      i = j
      continue
    }
    // A control: \word[-n][ ], \'hh, or \<symbol>.
    const n = src[i + 1]
    if (n === "'") {
      const code = parseInt(src.slice(i + 2, i + 4), 16)
      emit(CP1252[code] || String.fromCharCode(code))
      i += 4
      continue
    }
    if (!/[a-zA-Z]/.test(n || '')) {
      if (n === '*') { st.skip = true; i += 2; continue } // (an optional part we don't know)
      if (n === '~') emit('\u00a0')
      else if (n === '-' || n === '_') emit(n === '_' ? '\u2011' : '')
      else if (n === '\\' || n === '{' || n === '}') emit(n)
      else if (n === '\n' || n === '\r') paragraph()
      i += 2
      continue
    }
    const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(src.slice(i, i + 40))
    i += m[0].length
    const word = m[1]
    const arg = m[2] == null ? null : Number(m[2])
    const on = arg !== 0
    if (DESTINATIONS.has(word)) { if (word === 'pict' || word === 'object' || word === 'shp') warnings++; st.skip = true; continue }
    switch (word) {
      case 'par': case 'sect': case 'page': paragraph(); break
      case 'line': emit('\n'); break
      case 'tab': emit('\t'); break
      case 'b': st.b = on; break
      case 'i': st.i = on; break
      case 'ul': st.u = on; break
      case 'ulnone': st.u = false; break
      case 'strike': st.s = on; break
      case 'plain': Object.assign(st, { b: false, i: false, u: false, s: false, fs: 24 }); break
      case 'fs': st.fs = arg || 24; break
      case 'uc': st.uc = arg ?? 1; break
      case 'u': emit(String.fromCharCode(arg < 0 ? arg + 65536 : arg)); left = st.uc; break
      case 'emdash': emit('—'); break
      case 'endash': emit('–'); break
      case 'bullet': emit('•'); break
      case 'lquote': emit('‘'); break
      case 'rquote': emit('’'); break
      case 'ldblquote': emit('“'); break
      case 'rdblquote': emit('”'); break
      case 'trowd': warnings += st.skip ? 0 : 1; break // (tables: their text comes in, as paragraphs)
      case 'cell': emit('\t'); break
      case 'row': paragraph(); break
    }
  }
  if (runs.length) paragraph()

  // Sizes say what's a heading: well above the body's usual size.
  const sizes = paras.flatMap((p) => p.runs.filter((r) => r.text.trim()).map((r) => r.fs))
  const body = mode(sizes) || 24
  const html = paras.map(({ runs }) => {
    const text = runs.map((r) => r.text).join('')
    if (!text.trim()) return ''
    const big = Math.min(...runs.filter((r) => r.text.trim()).map((r) => r.fs))
    const level = big >= body * 1.75 ? 1 : big >= body * 1.4 ? 2 : big >= body * 1.15 && runs.every((r) => !r.text.trim() || r.b) ? 3 : 0
    const inner = runs.map((r) => {
      let h = esc(r.text).replace(/\n/g, '<br>')
      if (level === 0 && r.b) h = `<strong>${h}</strong>`
      if (r.i) h = `<em>${h}</em>`
      if (r.u) h = `<u>${h}</u>`
      if (r.s) h = `<s>${h}</s>`
      return h
    }).join('')
    return level ? `<h${level}>${inner}</h${level}>` : `<p>${inner}</p>`
  }).join('')
  return { html: html || '<p></p>', warnings }
}

function mode (list) {
  const n = new Map()
  for (const x of list) n.set(x, (n.get(x) || 0) + 1)
  let best = null
  for (const [x, c] of n) if (best == null || c > n.get(best)) best = x
  return best
}
