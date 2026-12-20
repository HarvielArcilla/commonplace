// commonWiki (packages/docs/src/wiki.js): properties and front matter,
// links between pages, and lists of pages.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { readProps, setProp, removeProp, frontMatter, parseFrontMatter, linksIn, linkContext, parseWhere, queryPages } from '@commonplace/docs/wiki'
import { toMarkdown } from '@commonplace/docs/markdown-out'
import { markdownApp } from '@commonplace/docs'

test('properties, and front matter both ways', () => {
  const d = new Y.Doc()
  setProp(d, 'status', 'draft')
  setProp(d, 'Due date', '2027-01-15')
  setProp(d, 'title note', 'Plan: v2 # not a comment')
  setProp(d, 'done', 'yes')
  assert.throws(() => setProp(d, '', 'x'), /name/)
  const fm = frontMatter(readProps(d))
  assert.equal(fm, '---\nstatus: draft\n"Due date": 2027-01-15\n"title note": "Plan: v2 # not a comment"\ndone: "yes"\n---\n\n')
  const back = parseFrontMatter(`${fm}# Hello\n`)
  assert.deepEqual(back.props, readProps(d))
  assert.equal(back.body, '\n# Hello\n')
  assert.deepEqual(parseFrontMatter('# No front matter').props, {})
  assert.deepEqual(parseFrontMatter("---\nowner: 'Lee'\ntags: [a, b]\n---\nx").props, { owner: 'Lee', tags: '[a, b]' })
  removeProp(d, 'done')
  assert.equal(readProps(d).done, undefined)
  assert.equal(frontMatter({}), '')
})

test('links between pages, and the words around them', () => {
  const d = new Y.Doc()
  const frag = d.getXmlFragment('content')
  const p = new Y.XmlElement('paragraph')
  frag.insert(0, [p])
  const before = new Y.XmlText('See ')
  const chip = new Y.XmlElement('chip')
  const after = new Y.XmlText(' for the plan.')
  p.insert(0, [before, chip, after])
  chip.setAttribute('kind', 'page')
  chip.setAttribute('ref', 'abc123')
  chip.setAttribute('label', 'Roadmap')
  assert.deepEqual([...linksIn(d)], ['abc123'])
  assert.equal(linkContext(d, 'abc123'), 'See [[Roadmap]] for the plan.')
  assert.match(toMarkdown(frag), /See \[\[Roadmap\]\] for the plan\./)
  setProp(d, 'status', 'live')
  assert.match(markdownApp.disk.read(d), /^---\nstatus: live\n---\n\nSee \[\[Roadmap\]\]/, 'the Markdown copy in an Open folder')
})

test('lists of pages by their properties', () => {
  const pages = [
    { docId: '1', title: 'Kickoff notes', props: { type: 'meeting', date: '2027-01-04', owner: 'Maya' } },
    { docId: '2', title: 'Design review', props: { type: 'meeting', date: '2027-01-18', owner: 'Lee' } },
    { docId: '3', title: 'Roadmap', props: { type: 'plan', status: 'draft' } },
    { docId: '4', title: 'Retro', props: { type: 'Meeting', date: '2027-01-11', points: '9' } },
    { docId: '5', title: 'Budget', props: { points: '10' } }
  ]
  const titles = (rule) => queryPages(pages, rule).map((p) => p.title)
  assert.deepEqual(titles({ where: 'type = meeting', sort: 'date' }), ['Kickoff notes', 'Retro', 'Design review'], 'case doesn’t matter')
  assert.deepEqual(titles({ where: 'type = meeting and owner != Lee', sort: '-date' }), ['Retro', 'Kickoff notes'])
  assert.deepEqual(titles({ where: 'date < 2027-01-12' }), ['Kickoff notes', 'Retro'])
  assert.deepEqual(titles({ where: 'points > 9' }), ['Budget'], 'numbers as numbers')
  assert.deepEqual(titles({ where: 'title contains re' }), ['Design review', 'Retro'])
  assert.deepEqual(titles({ where: 'status has' }), ['Roadmap'])
  assert.deepEqual(titles({ where: 'owner is empty', sort: 'title' }), ['Budget', 'Retro', 'Roadmap'])
  assert.deepEqual(titles({ where: 'nonsense' }), [], 'words it doesn’t understand match nothing')
  assert.equal(titles({}).length, 5)
  assert.ok(parseWhere('')({}))
})
