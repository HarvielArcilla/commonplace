// One photo's edits on others: its light, color, curve and look, and its
// crop when asked. In the Drive the others get them as edits of their own
// (the pictures don't change); on this computer each is saved as a new
// picture next to it.

import * as Y from 'yjs'
import { copyEdits, pasteEdits } from '@commonplace/photos/model'
import { el, toast, cleanError, dialog, plural } from './ui.js'
import { cp } from './state.js'

const KINDS = /\.(jpe?g|png|webp|avif|bmp)$/i

// makePicture(src, name, ydoc): that picture with those edits, { name, bytes }.
export async function useOnOthers (v, makePicture) {
  let others
  try { others = (await v.near()).filter((p) => KINDS.test(p.name)) } catch (err) { toast(cleanError(err)); return }
  if (!others.length) { toast('There are no other photos in this folder.'); return }
  const boxes = others.map((p) => el('input', { type: 'checkbox', 'aria-label': p.name }))
  const items = others.map((p, i) => {
    const img = el('img', { alt: '', loading: 'lazy' })
    v.srcOf(p.source).then((src) => { if (src) img.src = src }).catch(() => {})
    return el('label', { class: 'photo-other' }, img, el('span', {}, p.name), boxes[i])
  })
  const all = el('button', { type: 'button', class: 'link-button', onclick: () => { const on = boxes.some((b) => !b.checked); boxes.forEach((b) => { b.checked = on }) } }, 'All of them')
  const crop = el('input', { type: 'checkbox' })
  const res = await dialog({
    title: 'Use these edits on other photos',
    body: el('div', { class: 'photo-others' },
      el('p', { class: 'fineprint-plain' }, v.local ? 'Each is saved as a new picture next to it.' : 'They take the place of the edits those photos have. The pictures themselves don’t change.'),
      all, el('div', { class: 'photo-other-list' }, ...items),
      el('label', { class: 'check' }, crop, 'The crop and turns too')),
    confirm: 'Use them',
    validate: () => (boxes.some((b) => b.checked) ? null : 'Choose the photos first.')
  })
  if (!res) return
  const chosen = others.filter((_, i) => boxes[i].checked)
  const edits = copyEdits(v.ydoc, { crop: crop.checked })
  try {
    if (!v.local) {
      await cp.editPhotos(chosen.map((p) => p.source), edits)
      toast(`${plural(chosen.length, 'photo')} edited the same way`)
      return
    }
    const ydoc = new Y.Doc()
    pasteEdits(ydoc, edits)
    const failed = []
    for (const [i, p] of chosen.entries()) {
      if (v.gone) return
      toast(`Making picture ${i + 1} of ${chosen.length}…`)
      try {
        const { name, bytes } = await makePicture(await v.srcOf(p.source), p.name, ydoc)
        await cp.savePhoto(p.id, name, bytes, 'beside')
      } catch { failed.push(p.name) }
    }
    ydoc.destroy()
    toast(failed.length === chosen.length ? 'Couldn’t make any of them.' : failed.length ? `Couldn’t do ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? ` and ${failed.length - 3} more` : ''}. The rest are saved.` : `Saved ${plural(chosen.length, 'new picture')}`)
  } catch (err) { toast(cleanError(err)) }
}
