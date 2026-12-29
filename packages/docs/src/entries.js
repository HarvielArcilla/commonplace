// What the numbers in references.js and the list of works keep, for reading
// and writing files without the editor. No DOM code.

// A caption's number: its series ("Figure") and its own id.
export const numberRef = (series, id) => `${series.replace(/\|/g, ' ').trim()}|${id}`
export const partsOf = (ref) => { const s = String(ref || ''); const at = s.lastIndexOf('|'); return { series: s.slice(0, Math.max(0, at)), id: s.slice(at + 1) } }

export const entriesOf = (attrs) => { try { const a = JSON.parse(attrs?.entries || '[]'); return Array.isArray(a) ? a.map(String) : [] } catch { return [] } }
// An entry's words: [{ text, italic }].
export const leaning = (line) => line.split(/(\*[^*]+\*)/).filter(Boolean).map((t) => (/^\*[^*]+\*$/.test(t) ? { text: t.slice(1, -1), italic: true } : { text: t, italic: false }))
