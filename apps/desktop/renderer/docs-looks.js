// How a document's text looks: the styles of its normal text and headings
// (paged documents), line spacing, and copying formatting from one place to
// another.

import { $t } from '@commonplace/words'
import { activeFormats, DEFAULT_LOOK, LOOK_KINDS, LOOKS, readLook, setLook } from '@commonplace/docs/editor'
import { closeMenu, dialog, el, openMenu, toast } from './ui.js'

export const KIND_NAMES = { p: $t('Normal text'), h1: $t('Heading 1'), h2: $t('Heading 2'), h3: $t('Heading 3') }

// ---- styles ------------------------------------------------------------------------

// fonts, sizes: what the toolbar offers.
export async function stylesDialog (o, { fonts, sizes }) {
  const look = structuredClone(readLook(o.ydoc) || DEFAULT_LOOK)
  const sample = el('div', { class: 'look-sample', 'aria-hidden': 'true' })
  const rows = {}
  const words = { p: $t('Body text continues on the lines below the heading, set in the normal style.'), h1: $t('Heading 1'), h2: $t('Heading 2'), h3: $t('Heading 3') }
  const show = () => {
    sample.replaceChildren(...['h1', 'p', 'h2', 'p', 'h3'].map((k) => {
      const l = look[k]
      return el('p', { style: `font-family:"${l.font}",Georgia,serif;font-size:${l.size}pt;line-height:${l.line * 1.2};margin:${l.before / 2}pt 0 ${l.after}pt;color:${l.color ? `#${l.color}` : 'inherit'};font-weight:${l.bold ? 700 : 400};font-style:${l.italic ? 'italic' : 'normal'}` }, words[k])
    }))
    for (const k of LOOK_KINDS) rows[k].fill(look[k])
    presets.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(JSON.stringify(LOOKS[i].look) === JSON.stringify(look))))
  }
  const row = (k) => {
    const set = (name, read) => (e) => { look[k][name] = read(e.target); show() }
    const number = (name, label, step, max) => el('input', { type: 'number', min: '0', max: String(max), step: String(step), 'aria-label': `${KIND_NAMES[k]}: ${label}`, title: label, onchange: set(name, (t) => Math.min(max, Math.max(name === 'line' ? 0.5 : name === 'size' ? 1 : 0, Number(t.value) || (name === 'line' ? 1 : name === 'size' ? 12 : 0)))) })
    const font = el('select', { 'aria-label': `${KIND_NAMES[k]}: ${$t('Font')}`, onchange: set('font', (t) => t.value) }, ...fonts.map((f) => el('option', { value: f }, f)))
    const size = number('size', $t('Font size'), 0.5, 200)
    const color = el('input', { type: 'color', 'aria-label': `${KIND_NAMES[k]}: ${$t('Text color')}`, title: $t('Text color'), oninput: set('color', (t) => t.value.slice(1).toUpperCase()) })
    const toggle = (name, label, sign) => el('button', { type: 'button', class: 'look-toggle', 'aria-label': `${KIND_NAMES[k]}: ${label}`, title: label, onclick: () => { look[k][name] = !look[k][name]; show() } }, sign)
    const [bold, italic] = [toggle('bold', $t('Bold'), el('b', {}, 'B')), toggle('italic', $t('Italic'), el('i', {}, 'I'))]
    const [line, before, after] = [number('line', $t('Line spacing'), 0.05, 5), number('before', $t('Space before (pt)'), 1, 200), number('after', $t('Space after (pt)'), 1, 200)]
    rows[k] = {
      fill (l) {
        if (![...font.options].some((x) => x.value === l.font)) font.append(el('option', { value: l.font }, l.font))
        font.value = l.font
        for (const [n, box] of [['size', size], ['line', line], ['before', before], ['after', after]]) if (document.activeElement !== box) box.value = l[n]
        color.value = `#${(l.color || '1F2430').toLowerCase()}`
        bold.setAttribute('aria-pressed', String(l.bold))
        italic.setAttribute('aria-pressed', String(l.italic))
      }
    }
    return el('tr', {}, el('th', { scope: 'row' }, KIND_NAMES[k]), ...[font, size, el('span', { class: 'look-marks' }, bold, italic, color), line, before, after].map((x) => el('td', {}, x)))
  }
  const table = el('table', { class: 'look-table' },
    el('thead', {}, el('tr', {}, ...['', $t('Font'), $t('Size'), '', $t('text|Lines'), $t('Before'), $t('After')].map((h) => el('th', { scope: 'col' }, h)))),
    el('tbody', {}, ...LOOK_KINDS.map(row)))
  const presets = el('div', { class: 'look-presets', role: 'group', 'aria-label': $t('Style sets') },
    ...LOOKS.map((x) => el('button', { type: 'button', class: 'btn btn-small look-preset', onclick: () => { Object.assign(look, structuredClone(x.look)); show() } }, x.name)))
  show()
  const res = await dialog({
    title: $t('Document styles'),
    wide: true,
    body: $t('Changes apply to all text with these styles, except where it was formatted individually.'),
    fields: [presets, table, sample],
    confirm: $t('Apply')
  })
  if (res?.action === 'confirm') setLook(o.ydoc, look)
}

// The style of the paragraph the cursor is in takes on how the selected
// words look, and the words go back to being as the style says.
export function updateStyle (o) {
  const e = o.editor
  const f = activeFormats(e)
  if (!KIND_NAMES[f.block]) return
  const look = structuredClone(readLook(o.ydoc) || DEFAULT_LOOK)
  const l = look[f.block]
  if (f.font !== 'mixed') l.font = f.font
  if (f.size !== 'mixed') l.size = f.size
  if (/^#[0-9a-f]{6}$/i.test(f.color)) l.color = f.color.slice(1).toUpperCase()
  if (f.bold) l.bold = true
  if (f.italic) l.italic = true
  if (f.lineSpacing) l.line = f.lineSpacing
  setLook(o.ydoc, look)
  const { $from } = e.state.selection
  e.chain().focus().setTextSelection({ from: $from.start(), to: $from.end() }).unsetMark('textStyle').command(({ commands }) => (f.bold ? commands.unsetBold() : true)).command(({ commands }) => (f.italic ? commands.unsetItalic() : true)).setLineSpacing(null).setTextSelection($from.pos).run()
  toast($t('“{style}” now matches the selected text.', { style: KIND_NAMES[f.block] }))
}

// ---- line spacing --------------------------------------------------------------------

export function spacingItems (e) {
  const now = activeFormats(e).lineSpacing
  return [
    { heading: $t('Line spacing') },
    { label: $t('As in the style'), checked: now == null, onSelect: () => e.chain().focus().setLineSpacing(null).run() },
    ...[[1, $t('Single')], [1.15, (1.15).toLocaleString()], [1.5, (1.5).toLocaleString()], [2, $t('Double')]].map(([n, label]) => ({ label, checked: now === n, onSelect: () => e.chain().focus().setLineSpacing(n).run() }))
  ]
}

// ---- copying formatting -----------------------------------------------------------------

// (A link or a comment is about its words, not how they look.)
const LOOKING = new Set(['bold', 'italic', 'underline', 'strike', 'code', 'textStyle', 'highlight', 'superscript', 'subscript'])
const SETTING = ['textAlign', 'indent', 'firstLine', 'lineSpacing']

// Takes how the text at the cursor looks and puts it on what's selected
// next: words dragged over, or with a click the whole paragraph, set the
// same way too.
export function brush (o, changed) {
  if (o.brush) { o.brush.end(); return }
  const e = o.editor
  const { $from, empty, from } = e.state.selection
  const at = empty ? $from : e.state.doc.resolve(from + 1)
  const marks = (e.state.storedMarks || at.marks()).filter((m) => LOOKING.has(m.type.name))
  const block = $from.parent
  const dom = e.view.dom
  const end = () => { dom.removeEventListener('mouseup', put); document.removeEventListener('keydown', key, true); dom.classList.remove('brushing'); o.brush = null; changed() }
  const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); end() } }
  // (After the editor has made out what was selected.)
  const put = () => setTimeout(() => {
    if (!e.isEditable || e.isDestroyed) { end(); return }
    const s = e.state.selection
    const para = s.empty && s.$from.parent.isTextblock
    const [a, b] = para ? [s.$from.start(), s.$from.end()] : [s.from, s.to]
    e.chain().focus().command(({ tr, state }) => {
      for (const name of LOOKING) if (state.schema.marks[name]) tr.removeMark(a, b, state.schema.marks[name])
      for (const m of marks) tr.addMark(a, b, m)
      if (para && s.$from.parent.type.name !== 'codeBlock' && ['paragraph', 'heading'].includes(block.type.name)) {
        const attrs = { ...s.$from.parent.attrs, ...Object.fromEntries(SETTING.filter((k) => k in block.attrs).map((k) => [k, block.attrs[k]])), ...(block.attrs.level ? { level: block.attrs.level } : {}) }
        // (In a list or a table it stays what it is there.)
        const type = s.$from.depth === 1 ? block.type : s.$from.parent.type
        tr.setNodeMarkup(s.$from.before(), type, attrs)
      }
      return true
    }).run()
    end()
  })
  dom.addEventListener('mouseup', put)
  document.addEventListener('keydown', key, true)
  dom.classList.add('brushing')
  o.brush = { end }
  changed()
  toast($t('Select the text to format, or click a paragraph.'))
}

export function styleMenu (o, anchor, how) {
  const f = activeFormats(o.editor)
  closeMenu()
  openMenu(anchor, [
    KIND_NAMES[f.block] ? { label: $t('Update “{style}” to match the selection', { style: KIND_NAMES[f.block] }), onSelect: () => updateStyle(o) } : null,
    { label: $t('Document styles…'), hint: $t('Fonts, sizes and spacing for text and headings'), onSelect: () => stylesDialog(o, how) }
  ], { label: $t('Styles') })
}
