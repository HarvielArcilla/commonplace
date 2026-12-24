// The words in an uploaded file, read in a thread of its own so a big or a
// damaged one holds nothing up (drive/words.js asks). Only words: a line for
// each paragraph, page or cell. Nothing in a file is ever run.

import { parentPort } from 'node:worker_threads'
import JSZip from 'jszip'
import { looksLikeText, decodeText } from '@commonplace/code'

const MOST = 400e3
const PAGES = 400

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '’', nbsp: ' ' }
const plain = (s) => s.replace(/<[^>]*>/g, '').replace(/&(#x?[\da-f]+|\w+);/gi, (all, e) => { try { return e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITY[e.toLowerCase()] ?? all } catch { return all } })
const lines = (s) => s.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
const web = (html) => lines(plain(html.replace(/\s+/g, ' ').replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '').replace(/<\/(p|div|li|h[1-6]|tr|blockquote|section|td|th)>|<br\s*\/?>/gi, '\n')))

// Which parts of a zipped document hold its words, and what ends a line in them.
const PARTS = {
  word: [/^word\/(document|footnotes|endnotes|header\d*|footer\d*)\.xml$/, /<\/w:p>|<w:tab\/>|<w:br\/>/g],
  excel: [/^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/, /<\/si>|<\/is>/g],
  slides: [/^ppt\/(slides|notesSlides)\/\w+\.xml$/, /<\/a:p>/g],
  open: [/^content\.xml$/, /<\/text:(p|h)>/g]
}
const ZIPPED = { docx: 'word', docm: 'word', dotx: 'word', dotm: 'word', xlsx: 'excel', xlsm: 'excel', xltx: 'excel', xltm: 'excel', pptx: 'slides', pptm: 'slides', ppsx: 'slides', potx: 'slides', potm: 'slides', odt: 'open', ott: 'open', ods: 'open', ots: 'open', odp: 'open', otp: 'open' }

async function zipped (bytes, kind) {
  const zip = await JSZip.loadAsync(bytes)
  const [parts, ends] = PARTS[kind]
  const out = []
  let length = 0
  for (const name of Object.keys(zip.files).filter((n) => parts.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    let xml = await zip.file(name).async('string')
    // (A sheet's own numbers aren't words; its words are in the shared ones.)
    if (kind === 'excel' && name.includes('worksheets')) xml = (xml.match(/<is>[\s\S]*?<\/is>/g) || []).join('')
    const text = lines(plain(xml.replace(ends, '\n')))
    out.push(text)
    length += text.length
    if (length > MOST) break
  }
  return out.filter(Boolean).join('\n')
}

async function book (bytes) {
  const zip = await JSZip.loadAsync(bytes)
  const out = []
  let length = 0
  for (const name of Object.keys(zip.files).filter((n) => /\.x?html?$/i.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const text = web(await zip.file(name).async('string'))
    out.push(text)
    length += text.length
    if (length > MOST) break
  }
  return out.join('\n')
}

let pdfjs = null
async function pdf (bytes) {
  if (!pdfjs) {
    globalThis.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 })
  const doc = await task.promise
  const out = []
  let length = 0
  for (let n = 1; n <= Math.min(PAGES, doc.numPages) && length < MOST; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent()
    const text = lines(items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join(''))
    out.push(text)
    length += text.length
  }
  await task.destroy()
  return out.join('\n')
}

// A letter: who, what about, and its words; not what's attached.
function letter (bytes) {
  const raw = Buffer.from(bytes).toString('utf8').slice(0, 4 * MOST)
  const head = raw.split(/\r?\n\r?\n/, 1)[0].replace(/\r?\n[ \t]+/g, ' ')
  const says = (name) => new RegExp(`^${name}: *(.*)$`, 'im').exec(head)?.[1] || ''
  const body = raw.slice(head.length).split(/\r?\n/).filter((l) => !/^[A-Za-z0-9+/=]{60,}$/.test(l) && !/^(--|Content-|MIME-)/.test(l)).join('\n').replace(/=\n/g, '').replace(/(=[\dA-F]{2})+/g, (all) => Buffer.from(all.replace(/=/g, ''), 'hex').toString('utf8'))
  return lines([says('Subject'), says('From'), says('To'), /<\w+[^>]*>/.test(body) ? web(body) : body].join('\n'))
}

async function read (bytes, name) {
  const ext = /\.([a-z0-9]{1,12})$/i.exec(name)?.[1]?.toLowerCase() || ''
  if (ZIPPED[ext]) return zipped(bytes, ZIPPED[ext])
  if (ext === 'epub') return book(bytes)
  if (ext === 'pdf') return pdf(bytes)
  if (ext === 'eml' || ext === 'emlx') return letter(bytes)
  if (!looksLikeText(bytes)) return ''
  const text = decodeText(Buffer.from(bytes))
  return /^x?html?$/.test(ext) ? web(text) : text
}

parentPort.on('message', async ({ id, bytes, name }) => {
  try { parentPort.postMessage({ id, text: (await read(bytes, name)).slice(0, MOST) }) } catch { parentPort.postMessage({ id, text: '' }) }
})
