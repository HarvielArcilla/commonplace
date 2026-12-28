// Pictures on a sheet: put in from a file or the clipboard, each on a cell
// like a chart (sheet-charts.js draws them in the same layer).

import { $t } from '@commonplace/words'
import { addPicture, allPictures, deletePicture, MAX_PICTURE, picturesOn, updatePicture } from '@commonplace/sheets/merges'
import { readPicture } from './clip.js'
import { embedsMenu, pickPicture, pictureEmbeds, watchEmbeds } from './embed.js'
import { cleanError, el, promptText, toast } from './ui.js'

const MOST = 1600 // pixels across; bigger ones are made smaller
const WIDE = 420 // how wide one is to begin with, at most

export function insertPicture (v) {
  const pick = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp,image/bmp', multiple: true, onchange: () => placePictures(v, [...pick.files]) })
  pick.click()
}

// From another file: a chart, a slide, a map…, which knows where it's from.
export async function insertFrom (v) {
  try {
    const p = await pickPicture(v.o.docId)
    if (!p) return
    const k = Math.min(1, WIDE * 1.5 / p.w)
    const id = addPicture(v.ydoc, v.sheet, { r: v.sel.r2, c: v.sel.c2, w: p.w * k, h: p.h * k, src: p.src, alt: p.alt, from: p.from })
    if (!id) throw new Error($t('That image is too large for a spreadsheet.'))
    v.o.lookAtEmbeds()
  } catch (err) { toast(cleanError(err)) }
}
export function wireFrom (v) {
  v.o.embeds = pictureEmbeds({ all: () => allPictures(v.ydoc), set: (id, fields) => updatePicture(v.ydoc, id, fields), editable: () => v.writable })
  watchEmbeds(v.o)
}
export const fromMenu = (v) => embedsMenu(v.o)

export async function placePictures (v, files) {
  let { r2: r, c2: c } = v.sel
  for (const f of files) {
    try {
      const { src, w, h } = await fitted(f)
      const k = Math.min(1, WIDE / w)
      const id = addPicture(v.ydoc, v.sheet, { r, c, w: w * k, h: h * k, src, alt: f.name && !/^image\.\w+$/.test(f.name) ? f.name.replace(/\.\w+$/, '') : '' })
      if (!id) throw new Error($t('That image is too large for a spreadsheet.'))
      r += 1; c += 1
    } catch (err) { toast(cleanError(err)) }
  }
}

async function fitted (file) {
  const src = await readPicture(file)
  const img = new Image()
  img.src = src
  try { await img.decode() } catch { throw new Error($t('That file isn’t a supported image.')) }
  const [w, h] = [img.naturalWidth || 300, img.naturalHeight || 200]
  if (w <= MOST && h <= MOST && src.length < MAX_PICTURE / 4) return { src, w, h }
  const k = Math.min(1, MOST / Math.max(w, h))
  const canvas = el('canvas', { width: Math.round(w * k), height: Math.round(h * k) })
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  // (A photo; or something with clear parts or few colors.)
  return { src: canvas.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp', 0.88), w, h }
}

// What the layer needs to know of each one: see sheet-charts.js.
export const pictureThings = (v) => picturesOn(v.ydoc, v.sheetId).map((p) => ({
  ...p,
  draw (art) {
    const img = art.querySelector('img') || art.appendChild(el('img', { draggable: 'false' }))
    if (img.src !== p.src) img.src = p.src
    img.alt = p.alt || $t('Image')
  },
  says: p.alt ? $t('Image: {alt}', { alt: p.alt }) : $t('Image'),
  ratio: p.w / p.h,
  least: [8, 8],
  update: (patch) => updatePicture(v.ydoc, p.id, patch),
  remove: () => deletePicture(v.ydoc, p.id),
  edit: async () => { const alt = await promptText({ title: $t('Alternative text'), label: $t('Description'), value: p.alt || '', body: $t('For people who use a screen reader.') }); if (alt != null) updatePicture(v.ydoc, p.id, { alt }) },
  menu: [{ label: $t('Alternative text…'), edit: true }],
  name: 'picture'
}))
