// What a photo is of. subjectOf(image): a mask of it as a data: URL, solid
// where the subject is, or null when nothing stands out. withoutBackground
// (src): the same picture with only that. All of it on this computer.

import { $t } from '@commonplace/words'
import { cp } from './state.js'
import { cleanError, toast } from './ui.js'

const IDLE = 60e3 // how long the thread is kept for another (it takes 150 MB)
let worker = null
let going = Promise.resolve()
let timer = 0

const send = (data, give = []) => new Promise((resolve, reject) => {
  worker.onmessage = ({ data: { got, error } }) => (error ? reject(new Error(error)) : resolve(got))
  worker.onerror = () => reject(new Error($t('The subject couldn’t be found in this image.')))
  worker.postMessage(data, give)
})

async function look (image, more = {}) {
  // (One at a time.)
  const next = going.then(async () => {
    clearTimeout(timer)
    const copy = await createImageBitmap(image)
    try {
      if (!worker) { worker = new Worker('dist/subject/worker.js', { type: 'module' }); await send({ start: await cp.subjectReader() }) }
      return await send({ image: copy, ...more }, [copy])
    } catch (err) { worker?.terminate(); worker = null; throw err } finally { timer = setTimeout(() => { worker?.terminate(); worker = null }, IDLE) }
  })
  going = next.catch(() => {})
  return next
}

export async function subjectOf (image) { const bytes = await look(image); return bytes && `data:image/webp;base64,${bytes.toBase64()}` }

// The same for a picture of a video: { mask (0..255 a pixel), w, h, any }.
export const subjectIn = (image, side) => look(image, { raw: side })

// Looks for one, saying so meanwhile, and what went wrong if something did.
// find: either of the others. none: what to do when nothing stands out.
export async function lookFor (find, none = () => toast($t('No clear subject was found in this image.'))) {
  const done = toast($t('Finding the subject…'), null, { timeout: 60e3 })
  try {
    const got = await find()
    done()
    return got || none() || null
  } catch (err) { toast(cleanError(err)); return null }
}

export async function withoutBackground (src, type = 'image/webp') {
  const read = async (from) => { const img = new Image(); img.src = from; await img.decode(); return img }
  const img = await read(src)
  const mask = await subjectOf(img)
  if (!mask) return null
  const canvas = new OffscreenCanvas(img.naturalWidth, img.naturalHeight)
  const c = canvas.getContext('2d')
  c.drawImage(img, 0, 0)
  c.globalCompositeOperation = 'destination-in'
  c.imageSmoothingQuality = 'high'
  c.drawImage(await read(mask), 0, 0, canvas.width, canvas.height)
  const blob = await canvas.convertToBlob({ type, quality: 0.9 })
  return `data:${type};base64,${new Uint8Array(await blob.arrayBuffer()).toBase64()}`
}
