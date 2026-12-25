// Opens a PDF with pdf.js, with what it needs for every one: what characters
// Chinese, Japanese and Korean fonts mean, the typefaces a PDF may leave
// out, and the readers of scans packed as JBIG2 and JPEG 2000. The window
// can't fetch files of the app's own, so they come from the background.

import * as pdfjs from 'pdfjs-dist'
import { cp } from './state.js'

pdfjs.GlobalWorkerOptions.workerSrc = 'dist/pdf.worker.js'

const DIRS = { cMapUrl: 'cmaps', standardFontDataUrl: 'fonts', wasmUrl: 'wasm' }

class Parts {
  async fetch ({ kind, filename }) { return new Uint8Array(await cp.pdfPart(DIRS[kind], filename)) }
}

export { pdfjs }
// source: { url } or { data }.
export const openPdf = (source, more = {}) => pdfjs.getDocument({ ...source, BinaryDataFactory: Parts, useWorkerFetch: false, isEvalSupported: false, enableXfa: false, ...more })
// (One that streams from disk as its pages are looked at.)
export const openPdfAt = (url) => openPdf({ url }, { disableAutoFetch: true, rangeChunkSize: 256 * 1024 })
