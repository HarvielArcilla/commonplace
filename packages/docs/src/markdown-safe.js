// Markdown on its way to the library that reads it, which looks through
// everything after each mark for the one that closes it: thousands in one
// paragraph, with nothing closing them, take it minutes. Past more than
// anybody writes in one paragraph, marks are taken as the letters they are.
// Everything else is left exactly as it was. No DOM code.

const MARKS = 800 // in a paragraph (a ~ counts for four: it takes the longest)
const weigh = (c) => (c === '~' ? 4 : 1)
const DEEP = 40 // quotes in quotes
const LONG = 2000 // letters without a space, where an @ makes it look for an address
const MARK = /[*_~[\]|]/g
// What begins something of its own, where the counting starts again.
const BEGINS = /^\s*(?:$|[-*+]\s|\d{1,9}[.)]\s|#{1,6}\s|\||>)/
const FENCE = /^\s*(?:>\s*)*(?:[-*+]\s+|\d{1,9}[.)]\s+)?(`{3,}|~{3,})/

// (Already escaped: an odd number of backslashes before it.)
const escaped = (s, at) => { let n = 0; while (s[at - 1 - n] === '\\') n++; return n % 2 === 1 }
// (As a letter nobody uses while it's read, put back after: thousands of
// backslashes are as slow as the marks.)
const AWAY = 0xe000
const aside = (c) => String.fromCharCode(AWAY + c.charCodeAt(0))
const plain = (line, from = 0) => line.replace(MARK, (c, at) => (at < from || escaped(line, at) ? c : aside(c)))
const back = (s) => s.replace(/[\ue02a\ue040\ue05b\ue05d\ue05f\ue07c\ue07e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - AWAY))

// parse(text): the library's reading of it, as JSON or as text (HTML).
export function readSafely (text, parse) {
  const safe = readable(text)
  const got = parse(safe)
  return safe === text ? got : typeof got === 'string' ? back(got) : JSON.parse(back(JSON.stringify(got)))
}

function readable (text) {
  // (Nearly every file is fine as it is.)
  if (text.length < MARKS) return text
  let fence = null
  let marks = 0
  return text.split('\n').map((line) => {
    const f = FENCE.exec(line)?.[1]
    if (fence) { if (f && f[0] === fence[0] && f.length >= fence.length && !line.trim().slice(f.length).trim()) fence = null; return line }
    if (f && !(f[0] === '`' && line.slice(line.indexOf(f) + f.length).includes('`'))) { fence = f; marks = 0; return line }
    if (BEGINS.test(line)) marks = 0
    const quotes = /^(?:\s{0,3}>){41,}/.exec(line)
    if (quotes) line = `${'> '.repeat(DEEP)}${line.slice(quotes[0].length)}`
    if (line.length > LONG && line.includes('@')) line = line.replace(/\S{2000,}/g, (w) => w.replace(/@/g, (c, at) => (escaped(w, at) ? c : aside(c))))
    const here = (line.match(MARK) || []).reduce((n, c) => n + weigh(c), 0)
    if (marks + here <= MARKS) { marks += here; return line }
    // Up to where it's too many, as it was.
    let from = 0
    for (const m of line.matchAll(MARK)) if ((marks += weigh(m[0])) > MARKS) { from = m.index; break }
    return plain(line, from)
  }).join('\n')
}
