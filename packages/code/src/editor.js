// The commonCode editor, for the window: CodeMirror on the file's Y.Text,
// with everyone's cursors and selections, and the language worked out from
// the file's name (over a hundred, each loaded when first needed).

import { $t } from '@commonplace/words'
import { EditorView, keymap, drawSelection, highlightSpecialChars, placeholder } from '@codemirror/view'
import { EditorState, Compartment, Prec } from '@codemirror/state'
import { basicSetup } from 'codemirror'
import { indentWithTab, defaultKeymap } from '@codemirror/commands'
import { closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap } from '@codemirror/autocomplete'
import { LanguageDescription, indentUnit, indentOnInput, bracketMatching, HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { tags as t } from '@lezer/highlight'
import { yCollab } from 'y-codemirror.next'
import { changeGutter, watchChanges } from './changed-lines.js'
import { phrases } from './phrases.js'

// What language a file name is, or null (plain text).
export function languageFor (fileName) {
  // (R Markdown and Quarto are Markdown, with code in it.)
  return LanguageDescription.matchFilename(languages, String(fileName || '').replace(/\.[rq]md$/i, '.md')) || null
}

// The name to show for a file's language.
export const languageName = (fileName) => languageFor(fileName)?.name || $t('Plain text')

// Colors from the app's own (light and dark) variables.
const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'var(--paper)', color: 'var(--ink)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.55' },
  '.cm-content': { caretColor: 'var(--ink)', padding: '10px 0' },
  '.cm-gutters': { backgroundColor: 'var(--paper)', color: 'var(--ink-faint)', borderRight: '1px solid var(--rule)' },
  '.cm-changed-lines .cm-gutterElement': { width: '4px', padding: 0 },
  '.cm-changed-lines .cm-gutterElement span': { display: 'block', height: '100%', width: '4px' },
  '.cm-was-new span': { backgroundColor: 'light-dark(#7fb396, #4d7d62)' },
  '.cm-was-changed span': { backgroundColor: 'light-dark(#d6b26a, #8f7335)' },
  '.cm-was-gone': { boxShadow: 'inset 0 -2px 0 light-dark(#c4574a, #b05a4e)' },
  '.cm-activeLine': { backgroundColor: 'var(--select)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--select)', color: 'var(--ink-soft)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'color-mix(in srgb, var(--accent) 22%, transparent) !important' },
  '.cm-cursor': { borderLeftColor: 'var(--ink)' },
  '.cm-panels': { backgroundColor: 'var(--paper-raised)', color: 'var(--ink)', borderTop: '1px solid var(--rule)' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--warn) 25%, transparent)' },
  '.cm-tooltip': { backgroundColor: 'var(--paper-raised)', border: '1px solid var(--rule)' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--desk)', border: 'none', color: 'var(--ink-soft)' },
  '.cm-ySelectionInfo': { fontFamily: 'var(--ui)', fontSize: '11px', padding: '1px 4px', opacity: 1 }
})

// Quiet colors that hold up in both themes.
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword], color: 'light-dark(#7b3fa0, #c79be0)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'light-dark(#2f6b4f, #8fcfa9)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'light-dark(#9a5a12, #e0b170)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--ink-faint)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: 'light-dark(#284b8c, #8fb0ec)' },
  { tag: [t.typeName, t.className, t.namespace], color: 'light-dark(#8a3b3b, #e39a9a)' },
  { tag: [t.propertyName, t.attributeName], color: 'light-dark(#3d5a7a, #a9c3e0)' },
  { tag: [t.tagName, t.heading], color: 'light-dark(#8a3b3b, #e39a9a)', fontWeight: '600' },
  { tag: [t.meta, t.processingInstruction, t.annotation], color: 'var(--ink-soft)' },
  { tag: t.link, color: 'var(--accent)', textDecoration: 'underline' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.invalid, color: 'var(--danger)' }
])

// One of a notebook's cells: as tall as its text, with nothing down the
// side, and no search or folding of its own.
const cellSetup = [
  highlightSpecialChars(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(), autocompletion(),
  EditorState.allowMultipleSelections.of(true),
  keymap.of([...closeBracketsKeymap, ...completionKeymap, ...defaultKeymap]),
  EditorView.theme({ '&': { height: 'auto', backgroundColor: 'transparent' }, '.cm-content': { padding: '9px 8px' }, '.cm-scroller': { overflow: 'visible' } })
]

// Mounts an editor of a Y.Text on `parent`. onState({ line, col, selected,
// lines }) whenever the cursor or text changes. cell: { keys, empty } for a
// notebook's cell: keys it answers itself, and what it says when empty.
export function createCodeEditor ({ parent, ytext, awareness, undoManager, fileName, readOnly = false, cell = null, onState = () => {} }) {
  const lang = new Compartment()
  const editable = new Compartment()
  const tabs = new Compartment()
  let current = null
  let gone = false
  let lines = null
  const report = (state) => {
    const head = state.selection.main.head
    const line = state.doc.lineAt(head)
    onState({ line: line.number, col: head - line.from + 1, selected: state.selection.ranges.reduce((n, r) => n + r.to - r.from, 0), lines: state.doc.lines })
  }
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: ytext.toString(),
      extensions: [
        cell ? [Prec.highest(keymap.of(cell.keys)), cellSetup, placeholder(cell.empty || '')] : [basicSetup, changeGutter],
        keymap.of([indentWithTab]),
        theme,
        syntaxHighlighting(highlight),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': cell ? $t('Cell') : $t('The file’s text') }),
        lang.of([]),
        tabs.of(indentUnit.of('  ')),
        editable.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
        yCollab(ytext, awareness, { undoManager }),
        EditorView.updateListener.of((u) => { if (u.docChanged || u.selectionSet) report(u.state); if (u.docChanged) lines?.changed() })
      ]
    })
  })
  if (!cell) lines = watchChanges(view)
  report(view.state)

  // Indentation as the file already does it: tabs, or the most common
  // number of leading spaces.
  const detectIndent = () => {
    const lines = view.state.doc.toString().split('\n', 2000)
    let tabbed = 0
    const counts = new Map()
    let prev = 0
    for (const l of lines) {
      if (l.startsWith('\t')) { tabbed++; continue }
      const n = /^ */.exec(l)[0].length
      if (n && n !== prev && l.trim()) counts.set(Math.abs(n - prev), (counts.get(Math.abs(n - prev)) || 0) + 1)
      prev = l.trim() ? n : prev
    }
    const best = [...counts.entries()].filter(([n]) => n >= 2 && n <= 8).sort((a, b) => b[1] - a[1])[0]?.[0]
    return tabbed > (best ? counts.get(best) : 0) ? '\t' : ' '.repeat(best || 2)
  }

  const setFileName = async (name) => {
    const desc = languageFor(name)
    current = desc
    view.dispatch({ effects: tabs.reconfigure(indentUnit.of(detectIndent())) })
    if (!desc) { view.dispatch({ effects: lang.reconfigure([]) }); return }
    const support = await desc.load().catch(() => null)
    if (current === desc && support && !gone) view.dispatch({ effects: lang.reconfigure(support) })
  }
  setFileName(fileName)

  return {
    view,
    setFileName,
    setReadOnly (ro) { view.dispatch({ effects: editable.reconfigure([EditorState.readOnly.of(ro), EditorView.editable.of(!ro)]) }) },
    indent () { const u = view.state.facet(indentUnit); return u === '\t' ? $t('Tabs') : $t('{n, plural, one {# space} other {# spaces}}', { n: u.length }) },
    focus () { view.focus() },
    goTo (line) {
      const l = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)))
      view.dispatch({ selection: { anchor: l.from }, scrollIntoView: true })
      view.focus()
    },
    find: (text) => find(view, text),
    // What the file was at its last commit, to mark what's changed since.
    since: (text) => lines?.base(text),
    destroy () { gone = true; lines?.stop(); view.destroy() }
  }
}

// Selects the first of these words, in the middle of the window.
function find (view, text) {
  const at = view.state.doc.toString().toLowerCase().indexOf(text.toLowerCase())
  if (at < 0) return
  view.dispatch({ selection: { anchor: at, head: at + text.length }, effects: EditorView.scrollIntoView(at, { y: 'center' }) })
  view.focus()
}

// A read-only, highlighted view of some text (an old version, or an
// uploaded text file).
export function createCodeViewer ({ parent, text, fileName }) {
  const lang = new Compartment()
  const view = new EditorView({
    parent,
    state: EditorState.create({ doc: text, extensions: [phrases, basicSetup, theme, syntaxHighlighting(highlight), EditorView.lineWrapping, EditorView.contentAttributes.of({ 'aria-label': $t('The file’s text') }), lang.of([]), EditorState.readOnly.of(true), EditorView.editable.of(false)] })
  })
  let gone = false
  languageFor(fileName)?.load().then((support) => { if (!gone) view.dispatch({ effects: lang.reconfigure(support) }) }).catch(() => {})
  return { view, find: (text) => find(view, text), destroy () { gone = true; view.destroy() } }
}
