// Files that are more than text (Word, Excel, PowerPoint and OpenDocument),
// or a list of things as text (calendars, contacts, notebooks, diagrams), edited where
// they are:
// how to open one as a document, how to save the document's changes back
// into the same file, leaving the rest of it as it was, and how to take in
// a change made to the file by something else. Documents go in and out as
// their saved state; the work is done in a thread of its own
// (pack-worker.js).
//
//   open(bytes, base)         { state, left }: the document, added to base;
//                             left is what's in the file but not shown
//   save(bytes, base, now)    the file's new bytes: base is the document
//                             as those bytes gave it
//   update(base, bytes)       { state, update }: base, made to say what
//                             newer bytes say, and what that changed

import { $t } from '@commonplace/words'
import { Worker } from 'node:worker_threads'

// Each format, what it's edited as, and the endings that are it.
const PACKS = new Map([
  ['docx', 'paged', 'docx docm dotx dotm'], ['odt', 'paged', 'odt ott'],
  ['pptx', 'slides', 'pptx pptm potx ppsx ppsm'], ['odp', 'slides', 'odp otp'],
  ['xlsx', 'sheet', 'xlsx xlsm xltx xltm'], ['ods', 'sheet', 'ods ots'],
  ['ics', 'calendar', 'ics ical ifb'], ['vcf', 'contacts', 'vcf vcard'],
  ['ipynb', 'notebook', 'ipynb'], ['rmd', 'notebook', 'rmd qmd'],
  ['excalidraw', 'whiteboard', 'excalidraw'], ['drawio', 'whiteboard', 'drawio dio']
].flatMap(([format, kind, endings]) => endings.split(' ').map((ext) => [ext, { format, kind }])))
export const MAX_PACK_BYTES = 60 * 1024 * 1024
const TIME_LIMIT = 120000

let worker = null
let last = 0
const waiting = new Map() // id -> { resolve, reject, timer }

function start () {
  // (Built for the app into one file; as it is, in tests.)
  const file = import.meta.url.endsWith('.bundle.js') ? './pack-worker.bundle.js' : './pack-worker.js'
  const w = new Worker(new URL(file, import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 4096 } })
  const lost = (message) => {
    if (worker !== w) return
    worker = null
    for (const { reject, timer } of waiting.values()) { clearTimeout(timer); reject(new Error(message)) }
    waiting.clear()
    w.terminate()
  }
  w.on('message', ({ id, result, error }) => {
    const t = waiting.get(id)
    if (!t) return
    waiting.delete(id)
    clearTimeout(t.timer)
    if (!waiting.size) w.unref()
    if (error) t.reject(new Error(error)); else t.resolve(result)
  })
  w.on('error', (err) => lost(err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? $t('There isn’t enough memory to open this file.') : $t('This file couldn’t be read. It may be damaged.')))
  w.on('exit', () => lost($t('This file couldn’t be read. It may be damaged.')))
  w.lost = lost
  return w
}

function ask (task) {
  worker ||= start()
  const w = worker
  w.ref()
  return new Promise((resolve, reject) => {
    const id = ++last
    waiting.set(id, { resolve, reject, timer: setTimeout(() => w.lost($t('This file is taking too long to open. It may be damaged or too large.')), TIME_LIMIT) })
    w.postMessage({ id, ...task })
  })
}

export function packFor (ext) {
  const { format, kind } = PACKS.get(ext) || {}
  return format && {
    kind,
    open: (bytes, base) => ask({ what: 'open', format, bytes, base }),
    save: async (bytes, base, now) => { const out = await ask({ what: 'save', format, bytes, base, now }); return Buffer.from(out.buffer, out.byteOffset, out.byteLength) },
    update: (base, bytes) => ask({ what: 'update', format, base, bytes })
  }
}
