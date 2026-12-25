// Marks down the side of a file kept with Git: lines that are new or changed
// since the last commit, and where some were taken out. Resting on one shows
// what was there.

import { $t } from '@commonplace/words'
import { gutter, GutterMarker } from '@codemirror/view'
import { StateEffect, StateField, RangeSet } from '@codemirror/state'
import { diffLines } from 'diff'

const MOST_LINES = 30000
const setMarks = StateEffect.define()

class Mark extends GutterMarker {
  constructor (what, was) { super(); this.what = what; this.was = was; this.elementClass = `cm-was-${what}` }
  eq (other) { return other.what === this.what && other.was === this.was }
  toDOM () { const n = document.createElement('span'); n.title = this.was ? $t('Was:\n{was}', { was: this.was }) : $t('New since the last commit'); return n }
}

const marks = StateField.define({
  create: () => RangeSet.empty,
  update (value, tr) { for (const e of tr.effects) if (e.is(setMarks)) return e.value; return value.map(tr.changes) }
})

// Which lines differ: [{ line, what: 'new' | 'changed' | 'gone', was }].
export function changedLines (base, now) {
  const out = []
  let line = 1
  let taken = null
  for (const p of diffLines(base, now)) {
    if (p.removed) { taken = p; continue }
    if (p.added) for (let i = 0; i < p.count; i++) out.push({ line: line + i, what: taken ? 'changed' : 'new', was: taken ? taken.value.replace(/\n$/, '').slice(0, 1500) : '' })
    else if (taken) out.push({ line: Math.max(1, line - 1), what: 'gone', was: taken.value.replace(/\n$/, '').slice(0, 1500) })
    taken = null
    line += p.count
  }
  if (taken) out.push({ line: Math.max(1, line - 1), what: 'gone', was: taken.value.replace(/\n$/, '').slice(0, 1500) })
  return out
}

export const changeGutter = [marks, gutter({ class: 'cm-changed-lines', markers: (view) => view.state.field(marks) })]

// Draws them for an editor against `base` (null: none), again a moment after
// each edit. Returns { base(text), changed(), stop() }.
export function watchChanges (view) {
  let base = null
  let timer = 0
  const draw = () => {
    const { doc } = view.state
    const list = base == null || doc.lines > MOST_LINES ? [] : changedLines(base, doc.toString() + (base.endsWith('\n') && !doc.toString().endsWith('\n') ? '\n' : ''))
    const at = new Map()
    for (const m of list) if (m.line <= doc.lines && (!at.has(m.line) || m.what !== 'gone')) at.set(m.line, m)
    view.dispatch({ effects: setMarks.of(RangeSet.of([...at.values()].map((m) => new Mark(m.what, m.was).range(doc.line(m.line).from)), true)) })
  }
  return {
    base (text) { base = text; draw() },
    changed () { if (base == null) return; clearTimeout(timer); timer = setTimeout(draw, 300) },
    stop () { clearTimeout(timer) }
  }
}
