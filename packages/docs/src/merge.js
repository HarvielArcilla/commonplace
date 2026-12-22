// Mail merge: a letter with {{Name}} where each person's own words go,
// filled in from the rows of a table. Works on the editor's JSON, so the
// letter's fonts, tables and pictures come along. No DOM code.

const FIELD = /\{\{\s*([^{}\n]{1,80}?)\s*\}\}/g
const keyOf = (name) => name.toLowerCase().replace(/\s+/g, ' ').trim()

// The fields a letter uses, each once, as first written.
export function fieldsIn (json) {
  const found = new Map()
  const walk = (node) => {
    if (node.content?.some((n) => n.type === 'text')) for (const m of textOf(node).matchAll(FIELD)) if (!found.has(keyOf(m[1]))) found.set(keyOf(m[1]), m[1])
    node.content?.forEach(walk)
  }
  walk(json)
  return [...found.values()]
}

// (Anything else among the words is one letter wide, so places still count.)
const textOf = (block) => block.content.map((n) => (n.type === 'text' ? n.text : '\uFFFC')).join('')

// One letter: values are { column: text }. A field no column has stays as
// it's written, to be seen.
export function fill (json, values) {
  const by = new Map(Object.entries(values).map(([k, v]) => [keyOf(k), String(v ?? '')]))
  const block = (node) => {
    if (!node.content) return node
    if (!node.content.some((n) => n.type === 'text')) return { ...node, content: node.content.map(block) }
    const text = textOf(node)
    const fields = [...text.matchAll(FIELD)].filter((m) => by.has(keyOf(m[1]))).map((m) => ({ from: m.index, to: m.index + m[0].length, value: by.get(keyOf(m[1])) }))
    if (!fields.length) return node
    const out = []
    let at = 0
    for (const n of node.content) {
      const end = at + (n.type === 'text' ? n.text.length : 1)
      if (n.type !== 'text') out.push(n)
      else {
        // (A field written partly in bold is as its first letter is.)
        let said = ''
        for (let i = at; i < end;) {
          const f = fields.find((x) => i >= x.from && i < x.to)
          if (!f) { said += n.text[i - at]; i++; continue }
          if (i === f.from) said += f.value
          i = f.to
        }
        if (said) out.push({ ...n, text: said })
      }
      at = end
    }
    return { ...node, content: out }
  }
  return block(json)
}

// Every letter in one document, each on a new page.
export const together = (letters) => ({ type: 'doc', content: letters.flatMap((l, i) => [...(i ? [{ type: 'pageBreak' }] : []), ...l.content]) })
