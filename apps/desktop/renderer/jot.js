// Jotting something down without leaving what I'm doing: a task for my
// inbox, or a note under today's date in the page “Quick notes”. It belongs to
// the shell, so it's the same over the Drive and over any file.

import { $t } from '@commonplace/words'
import { readQuick } from '@commonplace/tasks/quick'
import { el, cleanError, toast } from './ui.js'
import { cp } from './state.js'

export const JOT_KEY = cp.platform === 'darwin' ? '⌘J' : $t('Ctrl J')
const KIND = 'commonplace.jot'

let box = null
export function openJot ({ open = () => {} } = {}) {
  if (box) { box.querySelector('textarea').focus(); return }
  let kind = 'task'
  try { if (localStorage.getItem(KIND) === 'note') kind = 'note' } catch {}
  const before = document.activeElement
  const area = el('textarea', { class: 'jot-text', rows: '2', 'aria-label': $t('Note text'), oninput: () => { area.style.height = 'auto'; area.style.height = `${Math.min(260, area.scrollHeight)}px` } })
  const hint = el('p', { class: 'jot-hint' })
  const seg = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': $t('Save as') })
  const draw = () => {
    seg.replaceChildren(...[['task', $t('Task')], ['note', $t('Note')]].map(([id, name]) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(kind === id), 'aria-pressed': String(kind === id), onclick: () => { kind = id; try { localStorage.setItem(KIND, id) } catch {} draw(); area.focus() } }, name)))
    area.placeholder = kind === 'task' ? $t('Call the framer tomorrow !high') : $t('Write a note')
    hint.textContent = kind === 'task' ? $t('Saved as a task in your inbox. You can include #label, !high or a day.') : $t('Saved under today’s date on your “Quick notes” page. Press Shift+Enter for a new line.')
  }
  const save = async () => {
    const text = area.value.trim()
    if (!text) { d.close(); return }
    try {
      if (kind === 'note') { const id = await cp.jotNote(text); d.close(); toast($t('Note saved'), { label: $t('Open'), run: () => open(id) }); return }
      const { title, fields } = readQuick(text.replace(/\s*\n\s*/g, ' '), {})
      if (!title) return
      const id = await cp.work('jot', title, fields)
      d.close()
      toast($t('Added to your inbox'), { label: $t('Open'), run: () => open(id) })
    } catch (err) { toast(cleanError(err)) }
  }
  const d = box = el('dialog', { class: 'jot', 'aria-label': $t('Write a quick note') },
    el('form', { method: 'dialog', onsubmit: (e) => { e.preventDefault(); save() } }, area,
      el('div', { class: 'jot-foot' }, seg, hint, el('button', { type: 'submit', class: 'btn btn-primary btn-small' }, $t('Save')))))
  area.addEventListener('keydown', (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save() }
  })
  d.addEventListener('mousedown', (e) => { if (e.target === d && !area.value.trim()) d.close() })
  d.addEventListener('close', () => { box = null; d.remove(); before?.focus?.({ preventScroll: true }) })
  document.body.append(d)
  draw()
  d.showModal()
  area.focus()
}
