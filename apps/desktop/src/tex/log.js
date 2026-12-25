// What TeX said about a document, as a list to act on: each mistake with
// its file and line, and what couldn't be found.

import { $t } from '@commonplace/words'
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
  if (mistakes.some((m) => m.says !== UNFINISHED)) for (let i = mistakes.length - 1; i >= 0; i--) if (mistakes[i].says === UNFINISHED) mistakes.splice(i, 1)
  if (!mistakes.length) for (const m of text.matchAll(/^! (.+)$(?:[\s\S]{0,600}?^l\.(\d+) ([^\n]*))?/gm)) add(null, m[2] ? Number(m[2]) : null, plainly(m[1], m[3]))
  const warnings = []
  for (const m of text.matchAll(LATER)) {
    const says = m[3].replace(/\n\(\S+\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
    const line = Number(/on input line (\d+)/.exec(says)?.[1]) || null
    const what = /^(Citation|Reference) [`'‘](.+?)['’](?: on page \S+)? undefined/.exec(says)
    if (what) { if (!warnings.some((w) => w.says.includes(`“${what[2]}”`))) warnings.push({ line, says: what[1] === 'Citation' ? $t('No bibliography entry is named “{name}”.', { name: what[2] }) : $t('No label is named “{name}”.', { name: what[2] }) }) }
  }
  return { mistakes, warnings: warnings.slice(0, 100) }
}

const UNFINISHED = $t('The document ends unexpectedly. A closing brace or an \\end is missing.')
// TeX's words, in plainer ones where there are any.
function plainly (says, near = '') {
  const last = /(\\[A-Za-z@]+|\S+)\s*$/.exec(near || '')?.[1]
  const s = says.replace(/^(LaTeX|Package \S+|Class \S+) Error: /, '').trim()
  const file = /^File [`'‘](.+?)['’] not found/.exec(s)?.[1]
  if (file) return /\.(sty|cls|def|fd)$/.test(file) ? $t('The package {file} isn’t installed.', { file }) : $t('The file {file} doesn’t exist.', { file })
  if (/^Undefined control sequence/.test(s)) return last ? $t('Unknown command: {name}.', { name: last }) : $t('This line contains an unknown command.')
  if (/^Missing \$ inserted/.test(s)) return $t('Math symbols are used outside math mode. A $ is missing.')
  if (/^Environment (\S+) undefined/.test(s)) return $t('Unknown environment: {name}.', { name: /^Environment (\S+)/.exec(s)[1] })
  const ends = /^\\begin\{(.+?)\}.*ended by \\end\{(.+?)\}/.exec(s)
  if (ends) return ends[1] === 'document' ? $t('{end} has no matching {begin}.', { end: `\\end{${ends[2]}}`, begin: `\\begin{${ends[2]}}` }) : $t('{begin} is closed by {end}.', { begin: `\\begin{${ends[1]}}`, end: `\\end{${ends[2]}}` })
  if (/^Emergency stop|^File ended while scanning/.test(s)) return UNFINISHED
  if (/^Too many \}'s/.test(s)) return $t('There is an extra closing brace.')
  return s.replace(/\.?$/, '.')
}
