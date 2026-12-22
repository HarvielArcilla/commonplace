// What TeX said about a document, as a list to act on: each mistake with
// its file and line, and what couldn't be found.

import path from 'node:path'

const LATER = /^(?:LaTeX|Package (\S+)|Class (\S+)) Warning: ([\s\S]*?)(?:\n\n|\n(?=\S*[(.])|$)/gm

// { mistakes: [{ file, line, says }], warnings: [{ line, says }] }. file is
// as TeX names it (from the document's folder), or null for the document.
export function readLog (log, root) {
  // (Lines are cut at 79 letters: put back together.)
  const text = log.replace(/\r\n/g, '\n').replace(/^(.{79})\n/gm, '$1')
  const mistakes = []
  const seen = new Set()
  const mine = (f) => { const p = path.posix.normalize(String(f).replace(/\\/g, '/').replace(/^"|"$/g, '')); return p === path.posix.normalize(root.replace(/\\/g, '/')) || path.posix.basename(p) === root ? null : p }
  const add = (file, line, says) => { const key = `${file} ${line} ${says}`; if (!seen.has(key) && mistakes.length < 100) { seen.add(key); mistakes.push({ file, line, says }) } }
  for (const m of text.matchAll(/^((?:[A-Za-z]:)?[^:\n]+\.[A-Za-z]{2,5}):(\d+): (.+)$((?:\n(?!l\.\d)[^\n]*){0,6}\nl\.\d+ ([^\n]*))?/gm)) {
    if (/^\s*==> Fatal/.test(m[3])) continue
    add(mine(m[1]), Number(m[2]), plainly(m[3], m[5]))
  }
  // Tectonic's and biber's own way of saying it, and what has no line.
  for (const m of text.matchAll(/^error: (?:([^:\n]+\.\w+):(\d+): )?(.+)$/gm)) if (!/^halted on potentially-recoverable/.test(m[3])) add(m[1] ? mine(m[1]) : null, m[2] ? Number(m[2]) : null, plainly(m[3]))
  // (A file that isn't there is said without its place; TeX then stops.)
  for (const m of text.matchAll(/^! (LaTeX Error: File .+ not found\.)$(?:[\s\S]{0,900}?^(?:l\.(\d+) |[^\n]*?:(\d+): (?:Emergency|\s*==>)))?/gm)) add(null, Number(m[2] || m[3]) || null, plainly(m[1]))
  const stops = /^The document stops in the middle/
  if (mistakes.some((m) => !stops.test(m.says))) for (let i = mistakes.length - 1; i >= 0; i--) if (stops.test(mistakes[i].says)) mistakes.splice(i, 1)
  if (!mistakes.length) for (const m of text.matchAll(/^! (.+)$(?:[\s\S]{0,600}?^l\.(\d+) ([^\n]*))?/gm)) add(null, m[2] ? Number(m[2]) : null, plainly(m[1], m[3]))
  const warnings = []
  for (const m of text.matchAll(LATER)) {
    const says = m[3].replace(/\n\(\S+\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
    const line = Number(/on input line (\d+)/.exec(says)?.[1]) || null
    const what = /^(Citation|Reference) [`'‘](.+?)['’](?: on page \S+)? undefined/.exec(says)
    if (what) { if (!warnings.some((w) => w.says.includes(`“${what[2]}”`))) warnings.push({ line, says: what[1] === 'Citation' ? `Nothing in the bibliography is called “${what[2]}”.` : `Nothing is labelled “${what[2]}”.` }) }
  }
  return { mistakes, warnings: warnings.slice(0, 100) }
}

// TeX's words, in plainer ones where there are any.
function plainly (says, near = '') {
  const last = /(\\[A-Za-z@]+|\S+)\s*$/.exec(near || '')?.[1]
  const s = says.replace(/^(LaTeX|Package \S+|Class \S+) Error: /, '').trim()
  const file = /^File [`'‘](.+?)['’] not found/.exec(s)?.[1]
  if (file) return /\.(sty|cls|def|fd)$/.test(file) ? `The package ${file} isn’t installed with your TeX.` : `There’s no file called ${file}.`
  if (/^Undefined control sequence/.test(s)) return last ? `TeX doesn’t know the command ${last}.` : 'TeX doesn’t know a command here.'
  if (/^Missing \$ inserted/.test(s)) return 'Maths outside of maths: a $ is missing.'
  if (/^Environment (\S+) undefined/.test(s)) return `There’s no environment called ${/^Environment (\S+)/.exec(s)[1]}.`
  const ends = /^\\begin\{(.+?)\}.*ended by \\end\{(.+?)\}/.exec(s)
  if (ends) return ends[1] === 'document' ? `\\end{${ends[2]}} without a \\begin{${ends[2]}}.` : `\\begin{${ends[1]}} is closed by \\end{${ends[2]}}.`
  if (/^Emergency stop|^File ended while scanning/.test(s)) return 'The document stops in the middle of something: a } or an \\end is missing.'
  if (/^Too many \}'s/.test(s)) return 'One } too many.'
  return s.replace(/\.?$/, '.')
}
