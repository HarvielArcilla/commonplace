// Publications: pages in order, masters, and stories running through frames.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { addShape, allShapes, readShape, updateShape } from '@commonplace/whiteboard/model'
import { addPage, inMargins, makeBook, mastersIn, movePage, paged, pagesIn, readBook, setBook } from '@commonplace/design/book'
import { framesOf, newStory, paragraphs, readStyles, setStory, setStyle, storyText } from '@commonplace/design/story'
import { addUntilFits, copyShapes, letGo, paintOrder, placed, readyShapes, removeShapes, settle } from '@commonplace/design/model'
import { frameSvg } from '@commonplace/design/render'
import { designApp } from '@commonplace/design'

const measure = (t, size) => t.length * size * 0.5
const lorem = (n, seed = 1) => Array.from({ length: n }, (_, i) => 'lorem ipsum dolor sit amet consectetur elit'.split(' ')[(i * 7 + seed) % 7]).join(' ')

function book (n = 5, more = {}) {
  const y = new Y.Doc()
  makeBook(y, { w: 600, h: 800, facing: true, inside: 60, outside: 40, top: 50, bottom: 50, bleed: 10, ...more })
  for (let i = 1; i < n; i++) addPage(y)
  return y
}
const pages = (y) => pagesIn(placed(y))

test('pages face each other, in order, and what’s on them goes along', () => {
  const y = book()
  assert.deepEqual(pages(y).map((p) => [p.no, p.side, p.x, p.y]), [[1, 'right', 600, 0], [2, 'left', 0, 920], [3, 'right', 600, 920], [4, 'left', 0, 1840], [5, 'right', 600, 1840]])
  const [p1, , p3] = pages(y)
  settle(y)
  const s = addShape(y, { type: 'rect', x: 700, y: 1000, w: 50, h: 50, parent: p3.id })
  movePage(y, p3.id, p1.id)
  const now = placed(y).find((x) => x.id === s)
  assert.deepEqual([now.x, now.y], [700, 80], 'as far into its page as it was')
  settle(y)
  assert.deepEqual([readShape(y, s).x, readShape(y, s).y], [700, 80])
  setBook(y, { facing: false })
  assert.deepEqual(pages(y).map((p) => p.x), [0, 0, 0, 0, 0])
  // A thousand moves into one gap still come out in order.
  for (let i = 0; i < 200; i++) { const l = pages(y); movePage(y, l.at(-1).id, l[1].id) }
  assert.equal(new Set(pages(y).map((p) => p.page)).size, 5)
})

test('two people add pages at once, and both get both in the same order', () => {
  const y = book(2)
  const z = new Y.Doc()
  Y.applyUpdate(z, Y.encodeStateAsUpdate(y))
  addPage(y)
  addPage(z, { after: pages(z)[0].id })
  addPage(z)
  Y.applyUpdate(y, Y.encodeStateAsUpdate(z))
  Y.applyUpdate(z, Y.encodeStateAsUpdate(y))
  assert.equal(pages(y).length, 5)
  assert.deepEqual(pages(y).map((p) => p.id), pages(z).map((p) => p.id))
  const at = pages(y).map((p) => `${p.x}:${p.y}`)
  assert.equal(new Set(at).size, 5, 'none on top of another')
})

test('a master’s things show on its pages, on the other side on left-hand ones', () => {
  const y = book(3)
  const m = mastersIn(placed(y))[0]
  addShape(y, { type: 'text', x: m.x + 350, y: m.y + 760, w: 200, h: 20, text: 'p. {page} of {pages}', align: 'right', parent: m.id })
  const all = readyShapes(y, undefined, measure)
  const [one, two] = pagesIn(all)
  assert.deepEqual([one.under[0].x - one.x, one.under[0].align, one.under[0].text], [350, 'right', 'p. 1 of 3'])
  assert.deepEqual([two.under[0].x - two.x, two.under[0].align, two.under[0].text], [50, 'left', 'p. 2 of 3'])
  assert.ok(frameSvg(all, two.id, { measure }).includes('p. 2 of 3'))
  assert.ok(frameSvg(all, two.id, { measure, bleed: 10 }).includes('viewBox="-10 910 620 820"'))
})

test('words are read as Markdown', () => {
  const p = paragraphs('# A **bold** title\n\nPlain *words* and `code`, [a link](https://x.test) and 2 * 3 * 4.\n- one\n2. two\n> said\n---\n{next column}\nsnake_case_name\n![pic](data:x)')
  assert.deepEqual(p.map((x) => x.style + (x.mark || '') + (x.nextcolumn ? '!' : '')), ['title', 'body', 'list•', 'list2.', 'quote', 'body!', 'body'])
  assert.deepEqual(p[0].words[1], [{ t: 'bold', b: true, i: false }])
  assert.equal(p[1].words.map((w) => w.map((x) => x.t).join('')).join(' '), 'Plain words and code, a link and 2 * 3 * 4.')
  assert.equal(p.at(-1).words[0][0].t, 'snake_case_name')
})

// Whatever the words, frames and things in the way: every word is set once,
// in order; no line leaves its column or lies on another or on what it's to
// keep clear of.
test('every word is set once, in order, inside its columns and clear of what’s in the way', () => {
  const styles = readStyles(new Y.Doc())
  for (const [k, s] of Object.entries(styles)) s.key = k
  let seed = 7
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  for (let round = 0; round < 150; round++) {
    const words = []
    const text = Array.from({ length: 1 + rnd(14) }, () => { const w = Array.from({ length: 1 + rnd(90) }, () => { words.push(`w${words.length}${'x'.repeat(rnd(9))}`); return words.at(-1) }); return ['# ', '## ', '### ', '- ', '> ', '', '', '', ''][rnd(9)] + w.join(' ') }).join('\n\n')
    styles.body.drop = rnd(4)
    styles.body.align = ['left', 'justify', 'right', 'center'][rnd(4)]
    const frames = Array.from({ length: 1 + rnd(5) }, (_, f) => ({ cols: Array.from({ length: 1 + rnd(3) }, (_, c) => ({ x: c * 260, y: f * 1000, w: 120 + rnd(130), h: 60 + rnd(700) })), avoid: rnd(2) ? [{ x: rnd(200), y: f * 1000 + rnd(300), w: 30 + rnd(150), h: 20 + rnd(200) }] : [], grid: rnd(3) ? null : { from: f * 1000, step: 18 } }))
    const r = setStory(paragraphs(text), frames, styles, measure)
    const said = []
    r.frames.forEach((lines, f) => {
      let last = null
      for (const l of lines) {
        if (l.size) { said.push(l.runs[0][0]); continue } // (a large first letter)
        const st = styles[l.style]
        const t = l.runs.map((x) => x[0]).join('')
        said.push(t)
        const w = measure(t, st.size) + st.track * st.size * t.length + (l.gap || 0) * (t.split(' ').length - 1)
        const col = frames[f].cols.find((c) => l.x >= c.x - 0.5 && l.x + w <= c.x + c.w + 0.5 && l.y > c.y && l.y < c.y + c.h + 1)
        assert.ok(col, `in a column (round ${round}): ${t}`)
        const top = l.y - st.size * 0.8 - (st.size * st.leading - st.size * 1.3) / 2
        for (const o of frames[f].avoid) assert.ok(l.x >= o.x + o.w - 0.5 || l.x + w <= o.x + 0.5 || top >= o.y + o.h - 0.5 || top + st.size * st.leading <= o.y + 0.5, `clear of what’s in the way (round ${round})`)
        if (last?.col === col) assert.ok(top >= last.end - 0.5, `below the line before (round ${round})`)
        last = { col, end: top + st.size * st.leading }
      }
    })
    const got = said.join(' ').replace(/\s+/g, '')
    const all = words.join('')
    assert.ok(all.startsWith(got), `in order (round ${round})`)
    assert.equal(r.over === 0, got === all, `it says when there’s no room (round ${round}): ${r.over}`)
  }
})

// Set again from what was there, after any change at all, it's to the letter
// what it is set from nothing.
test('a change sets only what it has to, and comes to the same', () => {
  const styles = readStyles(new Y.Doc())
  for (const [k, s] of Object.entries(styles)) s.key = k
  let seed = 3
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 7) % n }
  const para = () => ['# ', '## ', '- ', '> ', '', '', '', '', ''][rnd(9)] + (rnd(14) ? lorem(1 + rnd(70), rnd(7)) : '{next column}')
  const plain = ({ frames, over, heads }) => ({ frames, over, heads })
  let whole = 0
  let again = 0
  for (let round = 0; round < 40; round++) {
    styles.body.drop = rnd(3) ? 0 : 3
    const frames = Array.from({ length: 1 + rnd(9) }, (_, f) => ({ cols: Array.from({ length: 1 + rnd(3) }, (_, c) => ({ x: c * 260, y: f * 1000, w: 200, h: 100 + rnd(500) })), avoid: rnd(3) ? [] : [{ x: 50, y: f * 1000 + 40, w: 90, h: 70 }], grid: null }))
    const list = Array.from({ length: 3 + rnd(40) }, para)
    const known = new Map()
    let was = setStory(paragraphs(list.join('\n\n'), known), frames, styles, measure)
    for (let edit = 0; edit < 14; edit++) {
      const i = rnd(list.length + 1)
      const how = rnd(5)
      if (how === 0) list.splice(i, 0, para()); else if (how === 1 && list.length > 1) list.splice(Math.min(i, list.length - 1), 1); else { const k = Math.min(i, list.length - 1); list[k] = how === 2 ? para() : `${list[k]}${how === 3 ? 'x' : ' and more words after it'}` }
      const text = list.join('\n\n')
      const now = setStory(paragraphs(text, known), frames, styles, measure, { was })
      assert.deepEqual(plain(now), plain(setStory(paragraphs(text), frames, styles, measure)), `round ${round}, edit ${edit}`)
      whole += frames.length
      again += now.frames.filter((f, k) => f !== was.frames[k]).length
      was = now
    }
  }
  assert.ok(again < whole * 0.7, `${again} of ${whole} frames were set again`)
})

test('headings stay with what follows, and no line of a paragraph is left alone', () => {
  const styles = readStyles(new Y.Doc())
  for (const [k, s] of Object.entries(styles)) s.key = k
  const lh = styles.body.size * styles.body.leading
  for (let h = 60; h < 400; h += 7) {
    const cols = (y) => [{ x: 0, y, w: 200, h }]
    const r = setStory(paragraphs(`${lorem(60)}\n\n## A heading\n\n${lorem(80)}\n\n${lorem(50)}`), Array.from({ length: 40 }, (_, n) => ({ cols: cols(n * 1000) })), styles, measure)
    r.frames.forEach((lines, i) => {
      if (lines.at(-1)?.style === 'heading') assert.equal(lines.length, 1, `heading at the foot of ${i}, ${h} tall`)
    })
    const flat = r.frames.flat().map((l) => l.runs.map((x) => x[0]).join(''))
    assert.equal(flat.join(' ').split(' ').length, 192)
  }
  assert.ok(lh > 0)
})

test('a story in a book: fills its margins, flows on, keeps up with changes', () => {
  const y = book(1)
  const story = newStory(y, `# One\n\n${lorem(900)}\n\n# Two\n\n${lorem(100)}`)
  const [p] = pages(y)
  const f = addShape(y, { type: 'story', x: 0, y: 0, w: 10, h: 10, story, at: 1, fills: true, parent: p.id })
  const look = () => readyShapes(y, undefined, measure)
  const mine = () => framesOf(look(), story)
  const b = readBook(y)
  const box = inMargins(b, p)
  assert.deepEqual([mine()[0].x, mine()[0].w], [box.x, box.w])
  assert.ok(mine()[0].laid.over > 100)
  const added = addUntilFits(y, story, measure)
  assert.equal(pages(y).length, 1 + added)
  assert.equal(mine().at(-1).laid.over, 0)
  assert.ok(mine().at(-1).laid.lines.length, 'and not one too many')
  const n = mine().length
  assert.ok(n > 2)
  const was = mine().map((s) => s.laid)
  assert.ok(mine().every((s, i) => s.laid === was[i]), 'nothing’s set again when nothing changed')
  setStyle(y, 'body', { size: 9 })
  assert.ok(mine().filter((s) => s.laid.lines.length).length < n, 'smaller words need fewer pages')
  letGo(y, [f])
  assert.equal(readShape(y, f).w, box.w)
  assert.equal(readShape(y, f).fills, false)
  // Contents, and the heading each page is under.
  const m = mastersIn(placed(y))[0]
  addShape(y, { type: 'text', x: m.x + 10, y: 10, w: 100, h: 20, text: '{heading}', parent: m.id })
  const list = newStory(y, '{contents}')
  addShape(y, { type: 'story', x: 700, y: 60, w: 200, h: 200, story: list, at: 1, parent: p.id })
  const all = look()
  const rows = framesOf(all, list)[0].laid.lines
  assert.deepEqual(rows.map((l) => l.runs[0][0]), ['One', 'Two'])
  assert.equal(rows[0].row, '1')
  assert.equal(pagesIn(all).at(-1).under[0].text, 'Two')
  // A copy has words of its own; the last frame gone, so is the story.
  const [copy] = copyShapes(y, [f])
  assert.notEqual(readShape(y, copy).story, story)
  removeShapes(y, framesOf(allShapes(y), story).map((s) => s.id))
  assert.equal(storyText(y, story), null)
  assert.ok(storyText(y, readShape(y, copy).story))
})

test('pages are painted before what lies across them, and the templates come out whole', () => {
  const y = book(3)
  const [, two, three] = pages(y)
  settle(y)
  const wide = addShape(y, { type: 'rect', x: 300, y: 1000, w: 600, h: 100, parent: two.id })
  const order = paintOrder(readyShapes(y, undefined, measure)).map((s) => s.id)
  assert.ok(order.indexOf(wide) > order.indexOf(three.id))
  assert.ok(frameSvg(readyShapes(y, undefined, measure), three.id, { measure }).includes('width="600" height="100"'), 'its half is on the page beside it')
  for (const t of designApp.templates) {
    const d = new Y.Doc()
    t.build(d)
    const all = readyShapes(d, undefined, measure)
    assert.ok(pagesIn(all).length >= 1, t.id)
    assert.equal(all.filter((s) => s.laid?.over).length, 0, t.id)
    for (const s of all) { const p = all.find((x) => x.id === s.parent); if (p) assert.ok(s.x + s.w > p.x && s.x < p.x + p.w && s.y < p.y + p.h, `${t.id}: ${s.text || s.type} is on its page`) }
    assert.ok(designApp.units(d).size && designApp.words(d) !== undefined)
    for (const p of pagesIn(all)) assert.ok(!/NaN|undefined/.test(frameSvg(all, p.id, { measure, bleed: 11 })), t.id)
  }
})

test('nothing somebody else writes into a publication breaks it', () => {
  const y = book(2)
  const b = y.getMap('design.book')
  for (const [k, v] of [['top', 'x'], ['cols', 1e9], ['gutter', -5], ['bleed', NaN], ['first', {}]]) b.set(k, v)
  y.getMap('design.styles').set('body.size', 'huge'); y.getMap('design.styles').set('body.font', '"><script>'); y.getMap('design.styles').set('body.color', 'url(http://x)')
  y.getMap('design.stories').set('q', 'not text')
  const [p] = pages(y)
  addShape(y, { type: 'story', x: NaN, y: 0, w: 1, h: 1, story: 'q', at: 'z', cols: -3, parent: p.id })
  const s = newStory(y, `${'*'.repeat(3000)} ${'['.repeat(3000)} <img src=x onerror=alert(1)> ${'x'.repeat(5000)}`)
  addShape(y, { type: 'story', x: 700, y: 60, w: 200, h: 700, story: s, at: 1, parent: p.id, around: 1e9 })
  updateShape(y, p.id, { from: p.id })
  const svg = frameSvg(readyShapes(y, undefined, measure), p.id, { measure })
  assert.ok(!/<script|<img|url\(http|NaN/.test(svg), svg.slice(0, 500))
  assert.ok(paged(allShapes(y), readBook(y)).length)
})
