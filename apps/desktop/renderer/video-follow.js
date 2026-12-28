// commonVideo: finding how a clip shakes, to steady it, and where a thing in
// it goes, for others to go along with. The pictures are read here (small),
// followed in a thread (follow-worker.js), and what's found is kept in the
// video's file (@commonplace/video/paths).

import { $t } from '@commonplace/words'
import { addPath } from '@commonplace/video/paths'
import { MOST_SECONDS, PER_SECOND, SIDE, addCutout } from '@commonplace/video/cutout'
import { SECOND } from '@commonplace/video/model'
import { subjectIn } from './subject.js'

const media = () => import('./video-media.js')
const STOPPED = () => Object.assign(new Error($t('Stopped.')), { stopped: true })

// Follows through pictures as they come: calls found(at, matrix in pixels of
// that size) for each, until there are no more or found says to stop.
async function through (pictures, box, found, signal) {
  const worker = new Worker('dist/follow-worker.js', { type: 'module' })
  const ask = (data, give) => new Promise((resolve, reject) => { worker.onmessage = (e) => resolve(e.data); worker.onerror = () => reject(new Error($t('The video couldn’t be analyzed.'))); worker.postMessage(data, give) })
  try {
    worker.postMessage({ begin: true, box })
    for await (const { at, rgba, w, h } of pictures) {
      if (signal.aborted) throw STOPPED()
      if (found(at, await ask({ rgba, w, h }, [rgba.buffer]), w, h) === false) break
    }
  } finally { worker.terminate() }
}

// From pixels to the picture's widths.
const inWidths = (m, w) => [m[0], m[1], m[2], m[3], m[4] / w, m[5] / w]

// How a clip shakes. Returns the path's id.
export async function findShake (v, clip, { tell, signal }) {
  const { smallPictures } = await media()
  const src = await v.url(clip.source)
  if (!src) throw new Error($t('This clip’s file isn’t on this computer.'))
  const steps = []
  let ratio = 1
  await through(smallPictures(src, { from: clip.in, to: clip.out, width: 480 }), null, (at, m, w, h) => {
    ratio = w / h
    steps.push({ at, m: inWidths(m, w) })
    tell((at - clip.in) / (clip.out - clip.in))
  }, signal)
  if (steps.length < 5) throw new Error($t('This clip is too short to stabilize.'))
  return addPath(v.ydoc, { kind: 'whole', source: clip.source, x: 0.5, y: 0.5 / ratio, ratio, steps })
}

// What a clip is of, without what's behind it, looked for in ten pictures a
// second. Returns the cutout's id.
export async function findSubject (v, clip, { tell, signal }) {
  const { picturesAt } = await media()
  const src = await v.url(clip.source)
  if (!src) throw new Error($t('This clip’s file isn’t on this computer.'))
  const long = clip.out - clip.in
  if (long > MOST_SECONDS * SECOND) throw new Error($t('The subject can be found in up to {most} seconds at a time. Split the clip first.', { most: MOST_SECONDS }))
  const n = Math.max(1, Math.ceil((long / SECOND) * PER_SECOND))
  const masks = []
  let [size, seen] = [null, 0]
  await picturesAt(src, Array.from({ length: n + 1 }, (_, i) => Math.round(clip.in + (long * i) / n)), async (picture, at) => {
    if (signal.aborted) throw STOPPED()
    const { mask, w, h, any } = await subjectIn(picture, SIDE)
    size ||= { w, h }
    if (any) seen++
    masks.push({ at, mask })
    tell((at - clip.in) / long)
  })
  if (seen < masks.length / 4) throw new Error($t('No clear subject was found in this clip.'))
  return addCutout(v.ydoc, { source: clip.source, ...size, masks })
}

// Where what's in a box (0..1 of the picture as taken) goes, from one moment
// of the clip's source to both of its ends, or to where it's lost. Returns
// { id, from, to }.
export async function followThing (v, clip, box, at, name, { tell, signal }) {
  const { smallPictures } = await media()
  const src = await v.url(clip.source)
  if (!src) throw new Error($t('This clip’s file isn’t on this computer.'))
  const width = 800
  const [before, after] = [[], []]
  let [ratio, done] = [1, 0]
  const all = clip.out - clip.in
  const go = async (list, back) => {
    const pictures = smallPictures(src, { from: back ? clip.in : at, to: back ? at : clip.out, width, back })
    // (Its first picture says how high it is.)
    const first = await pictures.next()
    if (first.done) return
    ratio = first.value.w / first.value.h
    const { w, h } = first.value
    async function * whole () { yield first.value; yield * pictures }
    const began = done
    await through(whole(), { x: box.x * w, y: box.y * h, w: box.w * w, h: box.h * h }, (t, m) => {
      if (!m) return false
      list.push({ at: t, m: inWidths(m, w) })
      done = began + Math.abs(t - at)
      tell(done / all)
      return true
    }, signal)
  }
  await go(after, false)
  if (at - clip.in > SECOND / 30) await go(before, true)
  const steps = [...before.reverse(), ...after].filter((s, i, list) => !i || s.at > list[i - 1].at)
  if (steps.length < 3) throw new Error($t('There isn’t enough detail in that area to track. Draw the box around something with visible edges.'))
  const id = addPath(v.ydoc, { kind: 'thing', name, source: clip.source, x: box.x + box.w / 2, y: (box.y + box.h / 2) / ratio, ratio, steps })
  return { id, from: steps[0].at, to: steps.at(-1).at }
}
