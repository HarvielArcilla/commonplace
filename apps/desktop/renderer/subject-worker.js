// Finds what a photo is of, in a thread of its own: given a picture, a mask of
// it as a picture (black, as solid as it's sure). The sums before and after
// are in @commonplace/photos/subject.

import * as ort from 'onnxruntime-web/wasm'
import { FINE, LOOKS_AT, found, refine, toInput } from '@commonplace/photos/subject'

let net = null
const bytesOf = (image, w, h) => {
  const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  c.imageSmoothingQuality = 'high'
  c.drawImage(image, 0, 0, w, h)
  return c.getImageData(0, 0, w, h)
}

async function start ({ wasm, model }) {
  ort.env.wasm.numThreads = 1
  ort.env.wasm.wasmBinary = wasm
  net = await ort.InferenceSession.create(model)
}

async function find ({ image }) {
  const input = new ort.Tensor('float32', toInput(bytesOf(image, LOOKS_AT, LOOKS_AT).data), [1, 3, LOOKS_AT, LOOKS_AT])
  const { subject } = await net.run({ picture: input })
  if (!found(subject.data)) return null
  const k = Math.min(1, FINE / Math.max(image.width, image.height))
  const [w, h] = [Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k))]
  const picture = bytesOf(image, w, h)
  image.close()
  const mask = refine(subject.data, picture.data, w, h)
  for (let i = 0; i < mask.length; i++) { picture.data.fill(0, i * 4, i * 4 + 3); picture.data[i * 4 + 3] = mask[i] }
  const out = new OffscreenCanvas(w, h)
  out.getContext('2d').putImageData(picture, 0, 0)
  return new Uint8Array(await (await out.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer())
}

self.onmessage = async ({ data }) => {
  try { self.postMessage({ got: await (data.start ? start(data.start) : find(data)) }) } catch (err) { self.postMessage({ error: String(err?.message || err) }) }
}
