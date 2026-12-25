// Ready-made documents for "New from a template". Each builds the content
// tree (ProseMirror nodes as Yjs XML) into an empty file.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { DEFAULT_PAGE } from './page.js'
import { CONTENT_FIELD } from './index.js'
import { setProp } from './wiki.js'

// Inline content: 'plain', or ['text', { bold: {} }] for marks.
const run = (part) => {
  const t = new Y.XmlText()
  const [s, marks] = Array.isArray(part) ? part : [part, undefined]
  if (s) t.insert(0, s, marks)
  return t
}
const node = (name, attrs = {}, children = []) => {
  const n = new Y.XmlElement(name)
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v)
  n.insert(0, children)
  return n
}
const p = (...parts) => node('paragraph', {}, parts.map(run))
const h = (level, s) => node('heading', { level }, [run(s)])
const ul = (items) => node('bulletList', {}, items.map((i) => node('listItem', {}, [p(i)])))
const ol = (items) => node('orderedList', { start: 1 }, items.map((i) => node('listItem', {}, [p(i)])))
const table = (head, rows) => node('table', {}, [
  node('tableRow', {}, head.map((c) => node('tableHeader', { colspan: 1, rowspan: 1 }, [p(c)]))),
  ...rows.map((r) => node('tableRow', {}, r.map((c) => node('tableCell', { colspan: 1, rowspan: 1 }, [p(c)]))))
])
const quote = (s) => node('blockquote', {}, [p([s, I])])
// The pages of a kind that are in the same folder (wiki.js).
const pages = (where, sort, columns) => node('pageList', { where, sort, columns })
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const B = { bold: {} }
const I = { italic: {} }

function fill (ydoc, blocks, { paged = false, props = {} } = {}) {
  ydoc.transact(() => {
    for (const [k, v] of Object.entries(props)) setProp(ydoc, k, v)
    if (paged) ydoc.getMap('page').set('setup', { ...DEFAULT_PAGE, margins: { ...DEFAULT_PAGE.margins } })
    ydoc.getXmlFragment(CONTENT_FIELD).insert(0, blocks)
  })
}

export const pagedTemplates = [
  {
    id: 'paged.meeting',
    name: $t('Meeting notes'),
    description: $t('Agenda, notes, decisions and action items'),
    build: (ydoc) => fill(ydoc, [
      h(1, $t('Meeting notes')),
      p([$t('Date:') + ' ', B], $t('Thursday'), [' ' + $t('Attendees:') + ' ', B], $t('Names of attendees')),
      h(2, $t('Agenda')),
      ol([$t('Status'), $t('Blockers'), $t('Next steps')]),
      h(2, $t('Notes')),
      p(''),
      h(2, $t('Decisions')),
      ul(['']),
      h(2, $t('Action items')),
      table([$t('Task'), $t('Owner'), $t('Due')], [['', '', ''], ['', '', ''], ['', '', '']])
    ], { paged: true })
  },
  {
    id: 'paged.brief',
    name: $t('Project brief'),
    description: $t('Purpose, scope, timeline and risks on one page'),
    build: (ydoc) => fill(ydoc, [
      h(1, $t('Project brief')),
      p([$t('Describe the project and who it’s for in one sentence.'), I]),
      h(2, $t('Background')),
      p(''),
      h(2, $t('Goals')),
      ul(['', '']),
      h(2, $t('Scope')),
      table([$t('In scope'), $t('Out of scope')], [['', ''], ['', '']]),
      h(2, $t('Milestones')),
      table([$t('Milestone'), $t('Date'), $t('Owner')], [['', '', ''], ['', '', ''], ['', '', '']]),
      h(2, $t('Risks')),
      ul([''])
    ], { paged: true })
  },
  {
    id: 'paged.letter',
    name: $t('Letter'),
    description: $t('A simple formal letter'),
    build: (ydoc) => fill(ydoc, [
      p($t('Your name')),
      p($t('Street and number')),
      p($t('Town and postcode')),
      p(''),
      p($t('Date')),
      p(''),
      p($t('Dear …,')),
      p(''),
      p(''),
      p($t('Kind regards,')),
      p(''),
      p($t('Your name'))
    ], { paged: true })
  }
]

export const markdownTemplates = [
  {
    id: 'markdown.home',
    name: $t('Team home page'),
    description: $t('The purpose, latest updates and decisions of a folder'),
    build: (ydoc) => fill(ydoc, [
      p([$t('Describe the purpose of this team or folder in a sentence or two.'), I]),
      h(2, $t('Latest')),
      pages('kind = update', '-date', 'date'),
      h(2, $t('Decisions')),
      pages('kind = decision', '-date', 'status, approval, date'),
      h(2, $t('How we work')),
      pages('kind = how-to', 'title', 'owner'),
      h(2, $t('Contacts')),
      ul([''])
    ])
  },
  {
    id: 'markdown.update',
    kind: 'update',
    name: $t('Team update'),
    description: $t('Progress, next steps and support needed'),
    build: (ydoc) => fill(ydoc, [
      p([$t('Summarize the main point in one sentence.'), I]),
      h(2, $t('Progress')),
      ul(['']),
      h(2, $t('Next steps')),
      ul(['']),
      h(2, $t('Support needed')),
      ul([''])
    ], { props: { kind: 'update', date: today() } })
  },
  {
    id: 'markdown.decision',
    kind: 'decision',
    name: $t('Decision'),
    description: $t('The decision, its rationale and the alternatives considered'),
    build: (ydoc) => fill(ydoc, [
      h(2, $t('Decision to make')),
      p(''),
      h(2, $t('Proposal')),
      p(''),
      h(2, $t('Rationale')),
      ul(['']),
      h(2, $t('Alternatives considered')),
      table([$t('Option'), $t('Advantages'), $t('Disadvantages')], [['', '', ''], ['', '', '']]),
      quote($t('When this is ready, choose “Request approval or confirmation…” from the ••• menu. Responses are recorded here.'))
    ], { props: { kind: 'decision', status: 'proposed', date: today() } })
  },
  {
    id: 'markdown.howto',
    kind: 'how-to',
    name: $t('How-to'),
    description: $t('A step-by-step procedure with an owner'),
    build: (ydoc) => fill(ydoc, [
      h(2, $t('When to use this')),
      p(''),
      h(2, $t('Steps')),
      ol(['', '', '']),
      h(2, $t('Troubleshooting')),
      p('')
    ], { props: { kind: 'how-to', owner: '' } })
  },
  {
    id: 'markdown.weekly',
    name: $t('Weekly notes'),
    description: $t('Priorities, notes and items to carry over'),
    build: (ydoc) => fill(ydoc, [
      h(1, $t('This week')),
      h(2, $t('Priorities')),
      ol(['', '', '']),
      h(2, $t('Notes')),
      p(''),
      h(2, $t('Carry over to next week')),
      ul([''])
    ])
  },
  {
    id: 'markdown.reading',
    name: $t('Reading notes'),
    description: $t('Summary, quotes and questions for a book or article'),
    build: (ydoc) => fill(ydoc, [
      h(1, $t('Title, author')),
      h(2, $t('Summary')),
      p(''),
      h(2, $t('Key passages')),
      ul(['']),
      h(2, $t('Open questions')),
      ul([''])
    ])
  }
]
