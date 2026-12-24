// Something from one file shown in another: a chart from a spreadsheet in a
// document, a slide in a report. It's a copy, and it knows where it's from,
// so anyone who has the file reads it, and whoever also has the one it's
// from can bring it up to date. Nothing changes by itself: a new version of
// a file only ever reaches the readers of another because someone chose to
// send it there. No DOM code.
//
//   from = { file,          the id of the file it's from
//            name,          what that was called then
//            part,          which part of it: { type, … } (embed-sources.js)
//            what,          the same in words: 'Chart “Costs”'
//            sig,           a mark of how it was, to tell whether it's changed
//            at, by }       when it was brought here or last up to date, and
//                           the name of whoever did
//
// It's kept on whatever shows it: `from` on a document's picture or table,
// and on a slide's box.

const FILE = /^[0-9a-f]{32}$/
const words = (v, most) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, most)

// As kept, or null if it isn't one (it can come from the clipboard).
export function cleanFrom (x) {
  if (typeof x === 'string') { try { x = JSON.parse(x) } catch { return null } }
  if (!x || !FILE.test(x.file) || typeof x.part?.type !== 'string' || JSON.stringify(x.part).length > 1000) return null
  return { file: x.file, name: words(x.name, 200), part: x.part, what: words(x.what, 200), sig: words(x.sig, 40), at: Number(x.at) || 0, by: words(x.by, 100) }
}

// The same thing written the same way, whatever order its keys are in.
export const steady = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x))

// A short mark of a value (four 32-bit FNV-1a hashes: for telling things
// apart, not for keeping secrets).
export function markOf (value) {
  const text = steady(value) ?? ''
  return [0x811c9dc5, 0x01000193, 0x9e3779b9].map((h) => {
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
    return ((h ^ (h >>> 13)) >>> 0).toString(16).padStart(8, '0')
  }).join('')
}

// Two that come from the same place.
export const placeOf = (from) => `${from.file} ${steady(from.part)}`
