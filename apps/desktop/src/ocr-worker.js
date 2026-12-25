// The words in a picture, or in the pages of a scan, read on this computer in
// a thread of its own (ocr.js asks). Tesseract (Apache 2.0), English and
// other languages written in Latin letters as far as English's go. The file
// is only looked at as a picture: nothing in it is run.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { parentPort } from 'node:worker_threads'
import { imageSize } from '@commonplace/formats/image-size'
import makeCore from 'tesseract.js-core/tesseract-core-simd-lstm.js'
import { pdfjs, withPdf } from './pdfjs.js'

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ocr')
const PAGES = 40 // of a scan
const SURE = 55 // of 100: below this it's guessing at what isn't words
const SMALLEST = 40 // pixels
const MOST_PIXELS = 40e6

let ready = null
async function reader () {
  const core = await makeCore({ wasmBinary: fs.readFileSync(path.join(HERE, 'tesseract.wasm')), print () {}, printErr () {} })
  core.FS.writeFile('eng.traineddata', zlib.gunzipSync(fs.readFileSync(path.join(HERE, 'eng.traineddata.gz'))))
  const api = new core.TessBaseAPI()
  if (api.Init(null, 'eng', 1)) throw new Error($t('Text recognition couldn’t start.'))
  api.SetVariable('user_defined_dpi', '200')
  return { core, api }
}

// Lines it's sure enough of, from a picture's bytes (PNG, JPEG, WebP, GIF, BMP, PNM).
async function wordsIn (bytes) {
  const { core, api } = await (ready ||= reader())
  core.FS.writeFile('/input', bytes)
  if (api.SetImageFile()) return ''
  api.SetPageSegMode(3)
  if (api.Recognize(null)) return ''
  return api.MeanTextConf() < SURE ? '' : sensible(api.GetUTF8Text())
}

// (A photo has specks that read as odd letters: a line is kept if most of
// it is letters and digits, and there's a word in it.)
export const sensible = (text) => String(text || '').split('\n').map((l) => l.trim()).filter((l) => {
  const good = (l.match(/[\p{L}\p{N}]/gu) || []).length
  return good >= 2 && good / l.replace(/\s/g, '').length > 0.6 && /[\p{L}]{2,}|\p{N}{2,}/u.test(l)
}).join('\n')

// (By the size it says it is, before anything opens it.)
function tooBig (b) {
  const size = imageSize(b)
  return size ? size.width * size.height > MOST_PIXELS || Math.min(size.width, size.height) < SMALLEST : b.length > 8 * 1024 * 1024
}

const pages = (bytes) => withPdf(bytes, async (doc) => {
  const { OPS } = await pdfjs()
  const out = []
  for (let n = 1; n <= Math.min(PAGES, doc.numPages); n++) {
    const page = await doc.getPage(n)
    // (A page with words of its own has them already.)
    if ((await page.getTextContent()).items.reduce((sum, i) => sum + i.str.trim().length, 0) > 30) continue
    const { fnArray, argsArray } = await page.getOperatorList()
    const names = new Set(fnArray.flatMap((fn, i) => (fn === OPS.paintImageXObject ? [argsArray[i][0]] : [])))
    for (const name of [...names].slice(0, 8)) {
      const img = await new Promise((resolve) => (name.startsWith('g_') ? page.commonObjs : page.objs).get(name, resolve))
      const plain = asPnm(img)
      if (plain) out.push(await wordsIn(plain))
    }
    page.cleanup()
  }
  return out.filter(Boolean).join('\n')
})

// A picture as pdf.js gives it (one bit a pixel: kind 1; three bytes: 2; four: 3) as PNM.
function asPnm (img) {
  if (!img?.data || img.width < SMALLEST || img.height < SMALLEST || img.width * img.height > MOST_PIXELS) return null
  const { width: w, height: h, kind } = img
  const data = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength)
  if (kind === 2) return Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), data])
  const gray = Buffer.alloc(w * h)
  if (kind === 1) { const row = (w + 7) >> 3; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) gray[y * w + x] = data[y * row + (x >> 3)] & (128 >> (x & 7)) ? 255 : 0 } else for (let i = 0; i < gray.length; i++) gray[i] = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10
  return Buffer.concat([Buffer.from(`P5\n${w} ${h}\n255\n`), gray])
}

parentPort?.on('message', async ({ id, bytes, name }) => {
  try {
    const b = Buffer.from(bytes)
    const text = /\.pdf$/i.test(name) ? await pages(b) : tooBig(b) ? '' : await wordsIn(b)
    parentPort.postMessage({ id, text })
  } catch (err) { parentPort.postMessage({ id, text: '', error: err.message }) }
})
