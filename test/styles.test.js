// A style name belongs to one part of the app. Two parts that happen to use
// the same one lay each other out wrongly, and neither looks wrong where it's
// written: the calendar's week was once drawn like a bar in a chart.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

// What decides how something is laid out; colors and type are changed on
// purpose by the look (styles.css, "light and austere").
const LAYOUT = new Set(['display', 'flex-direction', 'grid-template-columns', 'position', 'justify-content', 'justify-items', 'align-items', 'height', 'width'])
const FAR = 40 // lines apart: another part, not the same one going on
// Said again on purpose, by the look or by a shared rule for several at once.
const KNOWN = new Set(['.brand-mark', '.tiles', '.tile', '.nav-heading', '.pick-row', '.slides-app', '.menu-item', '.task-card', '.slide-thumb', '.pdf-page', '.thumb', '.tab-strip', '.paint-panel', '.side-panel', '.bar', '.toolbar', '.panel-head', '.field-inline', '.tile-meta'])

test('no style name is laid out by two parts of the app', () => {
  const css = fs.readFileSync(new URL('../apps/desktop/renderer/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  // (Leave out what's inside @media, @container and @keyframes.)
  let flat = ''
  for (let i = 0, depth = 0, at = false; i < css.length; i++) {
    if (css[i] === '@' && !depth) at = true
    if (css[i] === '{') depth++
    flat += at && css[i] !== '\n' ? ' ' : css[i]
    if (css[i] === '}' && --depth === 0) at = false
    if (css[i] === ';' && !depth) at = false
  }
  const seen = new Map()
  const found = []
  for (const m of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const line = flat.slice(0, m.index + m[1].search(/\S/)).split('\n').length
    const says = new Set([...m[2].matchAll(/(?:^|;)\s*([a-z-]+)\s*:/g)].map((p) => p[1]).filter((p) => LAYOUT.has(p)))
    for (const name of m[1].split(',').map((x) => x.trim()).filter((x) => /^\.[\w-]+$/.test(x))) {
      const before = seen.get(name) || []
      for (const b of before) if (line - b.line > FAR && [...says].some((p) => b.says.has(p)) && !KNOWN.has(name)) found.push(`${name}: lines ${b.line} and ${line}`)
      seen.set(name, [...before, { line, says }])
    }
  }
  assert.deepEqual(found, [])
})
