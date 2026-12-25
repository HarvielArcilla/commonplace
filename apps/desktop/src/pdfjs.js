// pdf.js in a background thread, with what it needs for every PDF: what
// characters Chinese, Japanese and Korean fonts mean, the typefaces a PDF
// may leave out, and the readers of scans packed as JBIG2 and JPEG 2000
// (build.mjs puts them in src/pdf; the window has the same, pdf-open.js).

import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PARTS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pdf')
const at = (dir) => `${path.join(PARTS, dir)}${path.sep}`

let loaded = null
export async function pdfjs () {
  if (!loaded) {
    globalThis.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    loaded = await import('pdfjs-dist/legacy/build/pdf.mjs')
  }
  return loaded
}

// use(doc), and the PDF is let go of after.
export async function withPdf (bytes, use) {
  const { getDocument } = await pdfjs()
  const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, isOffscreenCanvasSupported: false, cMapUrl: at('cmaps'), standardFontDataUrl: at('fonts'), wasmUrl: at('wasm'), verbosity: 0 })
  try { return await use(await task.promise) } finally { await task.destroy() }
}
