// The words in an uploaded file (words-worker.js), and those in a picture or
// a scan (ocr-worker.js), which take a lot longer.

import { asking } from './asking.js'

const written = asking('./words-worker.bundle.js', { limit: 20000, memory: 1024 })
const pictured = asking('./ocr-worker.bundle.js', { limit: 180000, memory: 1024 })

export const wordsOf = async (bytes, name) => (await written({ bytes, name }))?.text || ''

// Which files may have words only a picture shows.
export const mayShowWords = (name) => /\.(png|jpe?g|webp|gif|bmp|pdf)$/i.test(name)
export const wordsShown = async (bytes, name) => (await pictured({ bytes, name }))?.text || ''
