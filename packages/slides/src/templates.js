// Ready-made decks for "New from a template".

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { addSlide, slideMap, DECK, NEW_DECK_FONT } from './model.js'

// Puts text into a slide's placeholder: one line per paragraph, or bullets.
function say (ydoc, slideId, role, lines) {
  const els = slideMap(ydoc, slideId).get('elements')
  const box = [...els.values()].find((m) => m.get('role') === role)
  const frag = box?.get('text')
  if (!frag) return
  const para = (s) => { const p = new Y.XmlElement('paragraph'); const t = new Y.XmlText(); if (s) t.insert(0, s); p.insert(0, [t]); return p }
  frag.delete(0, frag.length)
  if (box.get('role') === 'body' && Array.isArray(lines) && lines.length > 1) {
    const list = new Y.XmlElement('bulletList')
    list.insert(0, lines.map((s) => { const li = new Y.XmlElement('listItem'); li.insert(0, [para(s)]); return li }))
    frag.insert(0, [list])
  } else {
    frag.insert(0, [].concat(lines).map(para))
  }
}

function deck (ydoc, slides, theme = {}) {
  ydoc.transact(() => {
    const d = ydoc.getMap(DECK)
    d.set('font', theme.font || NEW_DECK_FONT)
    if (theme.accent) d.set('accent', theme.accent)
    for (const s of slides) {
      const id = addSlide(ydoc, { layout: s.layout, bg: s.bg || '#ffffff' })
      if (s.title != null) say(ydoc, id, 'title', s.title)
      if (s.body != null) say(ydoc, id, 'body', s.body)
      if (s.notes) slideMap(ydoc, id).get('notes').insert(0, s.notes)
    }
  })
}

export const slideTemplates = [
  {
    id: 'slides.update',
    name: $t('Project update'),
    description: $t('Where things stand, what’s next and what you need'),
    build: (ydoc) => deck(ydoc, [
      { layout: 'title', title: $t('Project update'), body: $t('Team name · Date') },
      { layout: 'content', title: $t('Where we are'), body: [$t('What shipped since last time'), $t('What’s in progress'), $t('How we’re doing against the plan')] },
      { layout: 'content', title: $t('What’s next'), body: [$t('The next milestone and its date'), $t('Who is doing what'), $t('What could slow us down')] },
      { layout: 'content', title: $t('What we need'), body: [$t('Decisions'), $t('Help from other teams')] },
      { layout: 'section', title: $t('Questions?'), bg: '#f3f5fa' }
    ])
  },
  {
    id: 'slides.pitch',
    name: $t('Pitch'),
    description: $t('Problem, idea, how it works and the ask'),
    build: (ydoc) => deck(ydoc, [
      { layout: 'title', title: $t('The idea, in a few words'), body: $t('Your name'), bg: '#f7f3ea' },
      { layout: 'content', title: $t('The problem'), body: [$t('Who has it'), $t('What it costs them today')], notes: $t('Tell one person’s story.') },
      { layout: 'content', title: $t('Our answer'), body: [$t('What it is'), $t('Why it works now')] },
      { layout: 'content', title: $t('How it works'), body: [$t('Step one'), $t('Step two'), $t('Step three')] },
      { layout: 'content', title: $t('The ask'), body: [$t('What we need'), $t('What happens next')] }
    ], { accent: '#9a3d2e' })
  }
]
