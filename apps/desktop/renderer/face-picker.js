// Choosing a typeface: the ones commonplace comes with, by kind, then (once
// asked for) those installed on this computer.

import { $t } from '@commonplace/words'
import { el } from './ui.js'
import { faceNamed, facesByKind, installedFaces } from './typefaces.js'

const MORE = '\u0000more'
export function facePicker (now, onPick, attrs = {}) {
  const ours = facesByKind().map(([kind, faces]) => el('optgroup', { label: kind }, ...faces.map(([name]) => el('option', { value: name }, name))))
  const own = el('optgroup', { label: $t('On this computer') }, faceNamed(now) ? null : el('option', { value: now }, now), el('option', { value: MORE }, $t('Show items…')))
  const pick = el('select', { 'aria-label': $t('Typeface'), ...attrs, onchange: async () => {
    if (pick.value !== MORE) { onPick(pick.value); return }
    const list = await installedFaces()
    own.replaceChildren(...list.map((name) => el('option', { value: name }, name)))
    if (!faceNamed(now) && !list.includes(now)) own.prepend(el('option', { value: now }, now))
    pick.value = now
    pick.showPicker?.()
  } }, ...ours, own)
  pick.value = now
  return pick
}

// The same as a row of an editor's panel.
export const faceChoice = (now, onPick, ro) => el('label', { class: 'photo-slider photo-choice' }, el('span', {}, $t('Typeface')), facePicker(now, onPick, { disabled: ro || null, class: 'tool-select' }))
