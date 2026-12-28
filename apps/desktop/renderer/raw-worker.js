// Develops RAW photos, in a thread of its own: LibRaw reads what the sensor
// measured, and @commonplace/photos/develop gives it the camera's tones.

import init from 'libraw-wasm-nothread/dist/libraw.js'
import { colorIn, colorOf, colorToKeep, lightIn, toneTable, tonesIn } from '@commonplace/photos/develop'

let raw = null
let open = null // the file read last: { bytes, tones, color }
let how = null // its tones and color, the same at every size: { table, keep }

async function start (wasm) {
  raw = await init({ instantiateWasm: (imports, done) => { WebAssembly.instantiate(wasm, imports).then(({ instance }) => done(instance)); return {} } })
}

async function read ({ bytes, look }) {
  how = null
  open = { bytes, tones: null, color: 0 }
  if (!look) return
  const c = new OffscreenCanvas(480, 320).getContext('2d', { willReadFrequently: true })
  c.drawImage(look, 0, 0, 480, 320)
  look.close()
  const { data } = c.getImageData(0, 0, 480, 320)
  open.tones = tonesIn(data)
  open.color = colorIn(data)
}

// half: at half the size, from each four points of the sensor, which is
// several times faster.
async function develop ({ half }) {
  const one = new raw.LibRaw()
  try {
    // (Light as measured, with the camera's white, and blown parts blended.)
    one.open(open.bytes, { outputBps: 16, gamm: [1, 1], noAutoBright: true, useCameraWb: true, outputColor: 1, highlight: 2, userQual: 3, halfSize: half })
    const { width, height, colors, data } = one.imageData()
    if (colors !== 3 || data.length < width * height * 3) throw new Error('colors')
    if (!how) {
      const step = Math.max(1, Math.round((width * height) / 1e6))
      const table = toneTable(lightIn(data, step), open.tones)
      how = { table, keep: open.tones ? colorToKeep(open.color, colorOf(data, table, step)) : 1 }
    }
    const { table, keep } = how
    const deep = new Float16Array(width * height * 4)
    const seen = new ImageData(width, height)
    const flat = seen.data
    for (let i = 0, k = 0; k < deep.length; i += 3, k += 4) {
      const [r, g, b] = [table[data[i]], table[data[i + 1]], table[data[i + 2]]]
      const gray = (r * 0.2126 + g * 0.7152 + b * 0.0722) * (1 - keep)
      flat[k] = (deep[k] = Math.max(0, gray + r * keep)) * 255
      flat[k + 1] = (deep[k + 1] = Math.max(0, gray + g * keep)) * 255
      flat[k + 2] = (deep[k + 2] = Math.max(0, gray + b * keep)) * 255
      deep[k + 3] = 1
      flat[k + 3] = 255
    }
    return { image: await createImageBitmap(seen), deep: new Uint16Array(deep.buffer) }
  } finally { one.delete?.() }
}

self.onmessage = async ({ data }) => {
  try {
    const got = await (data.start ? start(data.start) : data.bytes ? read(data) : develop(data))
    self.postMessage({ got }, got ? [got.image, got.deep.buffer] : [])
  } catch (err) { self.postMessage({ error: String(err?.message || err) }) }
}
