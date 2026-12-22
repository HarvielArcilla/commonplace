// Equations in OpenDocument files are MathML, each in a little file of its
// own: read as LaTeX, and written from it.

import katex from 'katex'
import { parseXml, kids, attr, textOf, find } from '@commonplace/formats/odf'

const NAMES = { '×': '\\times ', '÷': '\\div ', '±': '\\pm ', '∓': '\\mp ', '⋅': '\\cdot ', '·': '\\cdot ', '∗': '*', '−': '-', '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '≈': '\\approx ', '≡': '\\equiv ', '∞': '\\infty ', '∂': '\\partial ', '∇': '\\nabla ', '∈': '\\in ', '∉': '\\notin ', '⊂': '\\subset ', '⊆': '\\subseteq ', '∪': '\\cup ', '∩': '\\cap ', '∅': '\\emptyset ', '∀': '\\forall ', '∃': '\\exists ', '¬': '\\neg ', '∧': '\\wedge ', '∨': '\\vee ', '→': '\\to ', '←': '\\leftarrow ', '↔': '\\leftrightarrow ', '⇒': '\\Rightarrow ', '⇔': '\\Leftrightarrow ', '∑': '\\sum ', '∏': '\\prod ', '∫': '\\int ', '∬': '\\iint ', '∮': '\\oint ', '…': '\\dots ', '⋯': '\\cdots ', '⋮': '\\vdots ', '⋱': '\\ddots ', '∼': '\\sim ', '∝': '\\propto ', '⟨': '\\langle ', '⟩': '\\rangle ', '‖': '\\|', '{': '\\{', '}': '\\}', '%': '\\%', '#': '\\#', '&': '\\&', _: '\\_', $: '\\$', 'ℝ': '\\mathbb{R}', 'ℕ': '\\mathbb{N}', 'ℤ': '\\mathbb{Z}', 'ℚ': '\\mathbb{Q}', 'ℂ': '\\mathbb{C}', '′': "'", '\u2061': '', '\u2062': '', '\u2063': '', '\u200b': '', '\u00a0': '\\ ' }
'α alpha β beta γ gamma δ delta ε varepsilon ϵ epsilon ζ zeta η eta θ theta ϑ vartheta ι iota κ kappa λ lambda μ mu ν nu ξ xi π pi ρ rho σ sigma ς varsigma τ tau υ upsilon φ varphi ϕ phi χ chi ψ psi ω omega Γ Gamma Δ Delta Θ Theta Λ Lambda Ξ Xi Π Pi Σ Sigma Υ Upsilon Φ Phi Ψ Psi Ω Omega'.split(' ').forEach((x, i, all) => { if (i % 2 === 0) NAMES[x] = `\\${all[i + 1]} ` })
const FUNCTIONS = new Set('sin cos tan cot sec csc sinh cosh tanh arcsin arccos arctan ln log exp lim max min sup inf det dim ker gcd arg deg'.split(' '))
const ACCENTS = { '^': 'hat', '˜': 'tilde', '~': 'tilde', '¯': 'bar', '‾': 'overline', '→': 'vec', '⃗': 'vec', '˙': 'dot', '¨': 'ddot', '\u0302': 'hat', '\u0303': 'tilde', '\u0305': 'bar' }
const said = (s) => [...s].map((c) => NAMES[c] ?? c).join('')

function tex (n) {
  const c = kids(n)
  const all = () => c.map(tex).join('')
  const arg = (i) => (c[i] ? tex(c[i]) : '').trim()
  const t = () => textOf(n).trim()
  switch (n.name.replace(/^.*:/, '')) {
    case 'annotation': case 'annotation-xml': return ''
    case 'mi': { const s = t(); return s.length > 1 && !/[^\x20-\x7e]/.test(s) ? (FUNCTIONS.has(s) ? `\\${s} ` : `\\mathrm{${s}}`) : said(s) }
    case 'mn': return said(t())
    case 'mo': return said(t())
    case 'mtext': return t() ? `\\text{${textOf(n).replace(/[\\{}$%#&_]/g, '\\$&')}}` : ''
    case 'mspace': return '\\ '
    case 'mfrac': return `\\frac{${arg(0)}}{${arg(1)}}`
    case 'msqrt': return `\\sqrt{${all().trim()}}`
    case 'mroot': return `\\sqrt[${arg(1)}]{${arg(0)}}`
    case 'msup': return `${one(arg(0))}^{${arg(1)}}`
    case 'msub': return `${one(arg(0))}_{${arg(1)}}`
    case 'msubsup': case 'munderover': return `${one(arg(0))}_{${arg(1)}}^{${arg(2)}}`
    case 'munder': return `${one(arg(0))}_{${arg(1)}}`
    case 'mover': { const a = ACCENTS[textOf(c[1] || n).trim()]; return a ? `\\${a}{${arg(0)}}` : `${one(arg(0))}^{${arg(1)}}` }
    case 'mtable': return `\\begin{matrix}${c.map((r) => kids(r).map((x) => tex(x).trim()).join(' & ')).join(' \\\\ ')}\\end{matrix}`
    case 'mfenced': { const [a, b] = [attr(n, 'open') ?? '(', attr(n, 'close') ?? ')']; return `\\left${said(a) || '.'}${c.map((x) => tex(x)).join(attr(n, 'separators') ?? ',')}\\right${said(b) || '.'}` }
    case 'mphantom': return ''
    default: return all()
  }
}
const one = (s) => (/^(\\?\w|\\[a-zA-Z]+ ?)$/.test(s) ? s : s ? `{${s}}` : '{}')

// MathML as LaTeX, or null if it can't be shown.
export function toLatex (xml) {
  try {
    const root = parseXml(xml)
    const note = find(root, 'annotation') || find(root, 'math:annotation')
    const latex = attr(note, 'encoding') === 'application/x-tex' ? textOf(note).trim() : tex(root).replace(/ +/g, ' ').trim()
    if (!latex) return null
    katex.renderToString(latex, { output: 'mathml', throwOnError: true })
    return latex
  } catch { return null }
}

export function toMathML (latex, display) {
  try { return /<math[\s\S]*<\/math>/.exec(katex.renderToString(latex, { output: 'mathml', throwOnError: true, displayMode: display }))[0] } catch { return null }
}
