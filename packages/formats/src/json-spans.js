// Where things are in a JSON text, to change one of them and leave the rest
// of the file, spaces, number styles and all, as it was written.

// The value at `at`: { from, to }, and for what's in it, down to `depth`,
// { keys: Map(name -> value) } or { items: [value] }.
import { $t } from '@commonplace/words'

export function jsonSpans (src, depth = 3, at = 0) {
  let i = at
  const space = () => { while (i < src.length && src.charCodeAt(i) <= 32) i++ }
  const string = () => {
    i++
    for (;;) {
      const q = src.indexOf('"', i)
      if (q < 0) throw new Error($t('This file is damaged.'))
      let slashes = 0
      while (src[q - 1 - slashes] === '\\') slashes++
      i = q + 1
      if (slashes % 2 === 0) return
    }
  }
  const skip = () => { // (all of an object or list, without looking inside)
    let open = 0
    do {
      const c = src[i]
      if (c === undefined) throw new Error($t('This file is damaged.'))
      if (c === '"') { string(); continue }
      if (c === '{' || c === '[') open++; else if (c === '}' || c === ']') open--
      i++
    } while (open)
  }
  const value = (left) => {
    space()
    const from = i
    const c = src[i]
    if (c === '"') string()
    else if (c !== '{' && c !== '[') while (i < src.length && !/[,\]}\s]/.test(src[i])) i++
    else if (!left) skip()
    else {
      const end = c === '{' ? '}' : ']'
      const [keys, items] = [new Map(), []]
      i++
      space()
      while (src[i] !== end) {
        if (i >= src.length) throw new Error($t('This file is damaged.'))
        if (c === '{') {
          const k = i
          string()
          const name = JSON.parse(src.slice(k, i))
          space()
          i++ // the colon
          keys.set(name, { ...value(left - 1), key: k })
        } else items.push(value(left - 1))
        space()
        if (src[i] === ',') { i++; space() }
      }
      i++
      return c === '{' ? { from, to: i, keys } : { from, to: i, items }
    }
    return { from, to: i }
  }
  return value(depth)
}

// How a JSON file is written: its indent, and whether it spells letters
// beyond ASCII out. write(value, depth) says a value the same way.
export function jsonStyle (src) {
  const indent = /^\s*[{[]\r?\n([ \t]+)/.exec(src)?.[1] || ''
  const spelled = !/[^\x00-\x7f]/.test(src) && /(?:^|[^\\])(?:\\\\)*\\u(?!00[01])[0-9a-fA-F]{4}/.test(src)
  return {
    indent,
    write (value, depth = 0) {
      const s = JSON.stringify(value, null, indent).replace(/\n/g, `\n${indent.repeat(depth)}`)
      return spelled ? s.replace(/[\x7f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`) : s
    }
  }
}
