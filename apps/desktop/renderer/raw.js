// A camera's RAW photo, developed on this computer (raw-worker.js).
// openRaw(source): { look, develop, close }. look: the finished picture the
// camera kept in the file, or null. develop({ half }): { image, deep }, the
// picture and the same with everything the camera caught (render.js).

import { $t } from '@commonplace/words'
import { cp } from './state.js'
import { turned } from './viewers.js'

async function lookOf (source) {
  const p = await cp.viewPicture(source).catch(() => null)
  if (!p) return null
  const img = new Image()
  img.src = p.src
  await img.decode()
  return createImageBitmap(p.turn > 1 ? await turned(img, p.turn) : img)
}

export async function openRaw (source) {
  const look = await lookOf(source)
  let worker = null
  let ready = null
  let going = Promise.resolve()
  const send = (data, give = []) => new Promise((resolve, reject) => {
    worker.onmessage = ({ data: { got, error } }) => (error ? reject(new Error($t('This RAW file couldn’t be developed. The camera may not be supported yet.'))) : resolve(got))
    worker.onerror = () => reject(new Error($t('This RAW file couldn’t be developed. The camera may not be supported yet.')))
    worker.postMessage(data, give)
  })
  const start = async () => {
    worker = new Worker('dist/raw/worker.js', { type: 'module' })
    const [wasm, bytes] = await Promise.all([cp.rawReader(), cp.viewBytes(source)])
    const copy = look && await createImageBitmap(look)
    await send({ start: wasm })
    await send({ bytes: new Uint8Array(bytes), look: copy }, copy ? [copy] : [])
  }
  return {
    look,
    // (One at a time.)
    develop ({ half = false } = {}) {
      const next = going.then(() => (ready ||= start())).then(() => send({ half }))
      going = next.catch(() => {})
      return next
    },
    close () { worker?.terminate(); worker = null }
  }
}
