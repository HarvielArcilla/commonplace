// The keyboard shortcuts help (Ctrl+/ or ⌘/ anywhere). The list is written
// out here rather than gathered from the toolbars, so it can say which app
// each one is for; keep it in step when adding a shortcut.

import { $t } from '@commonplace/words'
import { el, dialog } from './ui.js'

const SECTIONS = [
  [$t('General'), [
    [$t('Mod K'), $t('Search files, their contents and commands (Mod O too)')],
    [$t('Mod J'), $t('Write a quick note: a task for your inbox, or a note')],
    [$t('Mod /'), $t('Show keyboard shortcuts')],
    [$t('Mod Shift Enter'), $t('Full screen (Esc to exit)')],
    [$t('Mod Z'), $t('Undo your last change')],
    [$t('Mod Shift Z'), $t('Redo')],
    [$t('Mod Alt M'), $t('Comment on the selection')]
  ]],
  [$t('Tabs'), [
    [$t('Mod W'), $t('Close tab')],
    [$t('Mod Shift T'), $t('Reopen closed tab')],
    [$t('Ctrl Tab'), $t('Next tab (Ctrl Shift Tab: previous)')],
    [$t('Mod 1 to 8'), $t('Go to a tab by position (Mod 9: last)')],
    ['Mod \\', $t('Split view on or off')],
    [$t('Mod click'), $t('Open a link in a background tab')],
    [$t('Shift click'), $t('Open a link to the side')]
  ]],
  ['commonDrive', [
    [$t('Space'), $t('Preview a file (press again to close)')],
    [$t('Arrows'), $t('Move between files, including while previewing')],
    [$t('Letters'), $t('Select a file by typing its name')],
    [$t('Mod click, Shift click'), $t('Select several files')],
    ['Mod A', $t('Select all files')],
    [$t('Enter'), $t('Open')],
    [$t('Delete'), $t('Move to the trash')]
  ]],
  ['commonDocs', [
    [$t('Mod B'), $t('Bold')],
    [$t('Mod I'), $t('Italic')],
    [$t('Mod U'), $t('Underline')],
    [$t('Mod E'), $t('Inline code (notes)')],
    [$t('Mod K'), $t('Link the selected text')],
    [$t('Mod F'), $t('Find and replace')],
    [$t('Mod Alt F'), $t('Footnote')],
    [$t('Mod Enter'), $t('Page break (paged documents)')],
    ['@', $t('Insert a person, file or date')]
  ]],
  ['commonSheets', [
    [$t('Enter or F2'), $t('Edit the cell')],
    [$t('Tab'), $t('Next cell (Shift Tab: previous)')],
    [$t('Delete'), $t('Clear the selected cells')],
    [$t('Space'), $t('Toggle a checkbox cell')],
    [$t('Mod Arrows'), $t('Jump to the edge of the data')],
    [$t('Mod D, Mod R'), $t('Fill down or to the right')],
    [$t('Mod Shift V'), $t('Paste values only')],
    ['Mod ;', $t('Today’s date')],
    [$t('Mod F, Mod H'), $t('Find, find and replace')],
    [$t('Mod A'), $t('Select the entire sheet')],
    [$t('Mod B / I / U'), $t('Bold, italic, underline')]
  ]],
  ['commonSlides', [
    ['↑ ↓', $t('Previous or next slide')],
    [$t('Arrows'), $t('Move the selection (Shift: larger steps)')],
    [$t('Enter'), $t('Edit the selected text box')],
    [$t('Mod D'), $t('Duplicate')],
    [$t('Mod G'), $t('Group (Shift: ungroup)')],
    [$t('Delete'), $t('Delete the selection')],
    [$t('→ or Space'), $t('While presenting: next (← back, Esc to stop)')]
  ]],
  ['commonBoard', [
    ['V H S R O T A L P', $t('Select, pan, sticky note, rectangle, ellipse, text, arrow, line, draw')],
    [$t('Space'), $t('Hold and drag to pan')],
    [$t('Mod D'), $t('Duplicate')],
    [$t('Mod C, Mod V'), $t('Copy and paste shapes')],
    [$t('Mod A'), $t('Select all')],
    [$t('Delete'), $t('Delete the selection')]
  ]],
  ['commonBooks', [
    ['← → Space', $t('Next page (Shift Space: previous)')],
    ['/', $t('Find in the book (Mod F too)')],
    ['B', $t('Bookmark this page')],
    [',', $t('Reading settings')],
    ['+ - 0', $t('Larger, smaller or default text size')],
    ['C', $t('Light or dark page')],
    ['V', $t('Start or stop reading aloud')],
    ['P', $t('Start or stop auto-scroll ( [ and ] change the speed)')],
    ['R', $t('Next reading ruler')],
    ['X', $t('Bionic reading on or off')],
    ['G', $t('Go to a position in the book')]
  ]],
  [$t('Comments'), [
    [$t('Mod Enter'), $t('Post a comment')],
    ['@', $t('Mention someone with access')]
  ]]
]

const mac = () => document.body.classList.contains('mac')
const keys = (combo) => combo.split(' ').map((k) => (k === 'Mod' ? (mac() ? '⌘' : $t('Ctrl')) : k === 'Alt' && mac() ? '⌥' : k === 'Shift' && mac() ? '⇧' : k))

export function showShortcuts () {
  if (document.querySelector('dialog[open] .shortcuts')) return
  const body = el('div', { class: 'shortcuts' }, ...SECTIONS.map(([title, rows]) => el('section', {},
    el('h3', {}, title),
    el('dl', {}, ...rows.flatMap(([combo, what]) => [el('dt', {}, ...keys(combo).map((k) => el('kbd', {}, k))), el('dd', {}, what)])))))
  dialog({ title: $t('Keyboard shortcuts'), body, confirm: $t('Done'), cancel: null, wide: true })
}

// (Unless what's being edited has its own use for it: in code, it comments out a line.)
document.addEventListener('keydown', (e) => {
  if (!e.defaultPrevented && (e.metaKey || e.ctrlKey) && !e.altKey && (e.key === '/' || e.key === '?')) { e.preventDefault(); showShortcuts() }
})
