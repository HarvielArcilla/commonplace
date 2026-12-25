// The keyboard shortcuts help (Ctrl+/ or ⌘/ anywhere). The list is written
// out here rather than gathered from the toolbars, so it can say which app
// each one is for; keep it in step when adding a shortcut.

import { el, dialog } from './ui.js'

const SECTIONS = [
  ['Everywhere', [
    ['Mod K', 'Go to anything: a file, a word in one, something to do (Mod O too)'],
    ['Mod J', 'Jot something down: a task for your inbox, or a note'],
    ['Mod /', 'Show these shortcuts'],
    ['Mod Shift Enter', 'The file on the whole screen (Esc to leave)'],
    ['Mod Z', 'Undo your last change'],
    ['Mod Shift Z', 'Redo'],
    ['Mod Alt M', 'Comment on what’s selected']
  ]],
  ['Tabs', [
    ['Mod W', 'Close this one'],
    ['Mod Shift T', 'Open the last one closed'],
    ['Ctrl Tab', 'The next one (Ctrl Shift Tab: the one before)'],
    ['Mod 1 to 8', 'Go to a file by its place (Mod 9: the last one)'],
    ['Mod \\', 'Two side by side, or one again'],
    ['Mod click', 'Open a link behind what you’re looking at'],
    ['Shift click', 'Open a link beside it']
  ]],
  ['commonDrive', [
    ['Space', 'Look at a file without opening it (again to put it away)'],
    ['Arrows', 'Move between files; while looking, on to the next'],
    ['Letters', 'Go to a file by how its name starts'],
    ['Enter', 'Open it'],
    ['Delete', 'Move it to the trash']
  ]],
  ['commonDocs', [
    ['Mod B', 'Bold'],
    ['Mod I', 'Italic'],
    ['Mod U', 'Underline'],
    ['Mod E', 'Inline code (notes)'],
    ['Mod K', 'Link the words you’ve selected'],
    ['Mod F', 'Find and replace'],
    ['Mod Alt F', 'Footnote'],
    ['Mod Enter', 'Page break (paged documents)'],
    ['@', 'Insert a person, file or date']
  ]],
  ['commonSheets', [
    ['Enter or F2', 'Edit the cell'],
    ['Tab', 'Next cell (Shift Tab: previous)'],
    ['Delete', 'Clear the selected cells'],
    ['Space', 'Tick or untick a checkbox cell'],
    ['Mod A', 'Select the whole sheet'],
    ['Mod B / I / U', 'Bold, italic, underline']
  ]],
  ['commonSlides', [
    ['↑ ↓', 'Previous or next slide'],
    ['Arrows', 'Nudge what’s selected (Shift: further)'],
    ['Enter', 'Edit the selected text box'],
    ['Delete', 'Delete what’s selected'],
    ['→ or Space', 'While presenting: next (← back, Esc to stop)']
  ]],
  ['commonBoard', [
    ['V H S R O T A L P', 'Select, move around, sticky note, rectangle, ellipse, text, arrow, line, draw'],
    ['Space', 'Hold and drag to move around'],
    ['Mod D', 'Duplicate'],
    ['Mod C, Mod V', 'Copy and paste shapes'],
    ['Mod A', 'Select everything'],
    ['Delete', 'Delete what’s selected']
  ]],
  ['commonBooks', [
    ['← → Space', 'Turn the page (Shift Space: back)'],
    ['/', 'Find in the book (Mod F too)'],
    ['B', 'Bookmark this page'],
    [',', 'How it reads'],
    ['+ - 0', 'Larger, smaller, or the usual size'],
    ['C', 'Day or night'],
    ['V', 'Read aloud, or stop'],
    ['P', 'Turn by itself, or stop ( [ and ] change how fast)'],
    ['R', 'The next reading ruler'],
    ['X', 'Dim the ends of words'],
    ['G', 'Go to how far through']
  ]],
  ['Comments', [
    ['Mod Enter', 'Post a comment'],
    ['@', 'Mention someone with access']
  ]]
]

const mac = () => document.body.classList.contains('mac')
const keys = (combo) => combo.split(' ').map((k) => (k === 'Mod' ? (mac() ? '⌘' : 'Ctrl') : k === 'Alt' && mac() ? '⌥' : k === 'Shift' && mac() ? '⇧' : k))

export function showShortcuts () {
  if (document.querySelector('dialog[open] .shortcuts')) return
  const body = el('div', { class: 'shortcuts' }, ...SECTIONS.map(([title, rows]) => el('section', {},
    el('h3', {}, title),
    el('dl', {}, ...rows.flatMap(([combo, what]) => [el('dt', {}, ...keys(combo).map((k) => el('kbd', {}, k))), el('dd', {}, what)])))))
  dialog({ title: 'Keyboard shortcuts', body, confirm: 'Done', cancel: null, wide: true })
}

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === '/' || e.key === '?')) { e.preventDefault(); showShortcuts() }
})
