// Files of the apps here in the formats other programs read, for those that
// can be made without the window's help; and any file in the format it's
// most usually kept in, for a .zip of several.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import JSZip from 'jszip'
import { exportIcs } from '@commonplace/calendar/ics'
import { allContacts } from '@commonplace/contacts/model'
import { toVcf } from '@commonplace/contacts/vcard'
import { exportDocx, exportOdt, jsonOf } from '@commonplace/docs/convert'
import { DEFAULT_PAGE, readLook, readPage } from '@commonplace/docs/page'
import { NO_TAKING, safeFileName } from '@commonplace/drive'
import { geojson, gpx, kml } from '@commonplace/maps/write'
import { exportIpynb } from '@commonplace/notebook/ipynb'
import { exportOds } from '@commonplace/sheets/ods'
import { exportXlsx } from '@commonplace/sheets/xlsx'
import { exportOdp } from '@commonplace/slides/odp'
import { exportPptx } from '@commonplace/slides/pptx'
import { tableCsv } from '@commonplace/tables/csv'
import { readTables } from '@commonplace/tables/model'
import { exportDrawio } from '@commonplace/whiteboard/drawio'
import { exportExcalidraw } from '@commonplace/whiteboard/excalidraw'
import { tablesOf } from './table-words.js'

const BOM = '\uFEFF' // (so that Excel reads a .csv as UTF-8)
const pageOf = (ydoc, file) => (file.kind === 'paged' ? readPage(ydoc) : { ...DEFAULT_PAGE, footer: '' })

// ext -> { label, make(ydoc, file, given) }. given: what the window made of
// it (a document's content as it's shown, suggestions and all).
export const FORMS = {
  docx: { label: $t('Word document'), make: (ydoc, file, given) => exportDocx(given.json || jsonOf(ydoc), pageOf(ydoc, file), { title: file.title, look: readLook(ydoc), review: given.review || null }) },
  odt: { label: $t('OpenDocument text'), make: (ydoc, file, given) => exportOdt(given.json || jsonOf(ydoc), pageOf(ydoc, file), { title: file.title, look: readLook(ydoc) }) },
  xlsx: { label: $t('Excel workbook'), make: (ydoc) => exportXlsx(ydoc) },
  ods: { label: $t('OpenDocument spreadsheet'), make: (ydoc, file) => exportOds(ydoc, { title: file.title }) },
  pptx: { label: $t('PowerPoint presentation'), make: (ydoc, file) => exportPptx(ydoc, { title: file.title }) },
  odp: { label: $t('OpenDocument presentation'), make: (ydoc, file) => exportOdp(ydoc, { title: file.title }) },
  ipynb: { label: $t('Jupyter notebook'), make: (ydoc) => exportIpynb(ydoc) },
  ics: { label: $t('Calendar'), make: (ydoc, file) => exportIcs(ydoc, file.title) },
  vcf: { label: $t('Contacts (vCard)'), make: (ydoc) => toVcf(allContacts(ydoc)) },
  drawio: { label: $t('draw.io diagram'), make: (ydoc, file) => exportDrawio(ydoc, { title: file.title }) },
  excalidraw: { label: $t('Excalidraw drawing'), make: (ydoc) => exportExcalidraw(ydoc) },
  gpx: { label: 'GPX', make: (ydoc, file) => gpx(ydoc, file.title) },
  kml: { label: 'KML', make: (ydoc, file) => kml(ydoc, file.title) },
  geojson: { label: 'GeoJSON', make: (ydoc) => geojson(ydoc) }
}
const USUAL = { paged: 'docx', sheet: 'xlsx', slides: 'pptx', notebook: 'ipynb', calendar: 'ics', contacts: 'vcf', whiteboard: 'drawio', map: 'geojson' }

// A file in its usual format: [{ name, size?, bytes | stream() }], several
// for a table file with several tables; null when only its app can make one.
async function usual (drive, docId) {
  const file = drive.describe(docId)
  if (file?.kind === 'file') {
    if (!file.upload?.ready) return null
    const read = () => drive.uploads.range(docId)
    return [{ name: file.upload.name, size: file.upload.size, stream: () => Readable.from(read().chunks(), { objectMode: false }), whole: true }]
  }
  const ydoc = file && drive.getDoc(docId)?.ydoc
  if (!ydoc) return null
  const name = file.title || $t('Untitled')
  const ext = USUAL[file.kind]
  if (ext) return [{ name: `${name}.${ext}`, bytes: Buffer.from(await FORMS[ext].make(ydoc, file, {})) }]
  if (file.kind === 'table') {
    const tables = readTables(ydoc)
    return tables.map((t) => ({ name: `${tables.length > 1 ? `${name}, ${t.name}` : name}.csv`, bytes: Buffer.from(BOM + tableCsv(ydoc, t.id, null, tablesOf(drive, docId) || undefined)) }))
  }
  const { disk } = drive.appsByType.get(file.type) || {}
  return disk ? [{ name: disk.ext ? `${name}.${disk.ext}` : name, bytes: Buffer.from(disk.read(ydoc)) }] : null
}

const MOST_BYTES = 0xf0000000 // (a plain .zip counts in 32 bits)

// Files into one .zip: list is [{ docId, dir: ['Folder', …] }]. Resolves to
// { done, left: [title] }: what's left out can't be saved this way.
export async function zipFiles (drive, list, to, { progress = () => {} } = {}) {
  const zip = new JSZip()
  const taken = new Set()
  const left = []
  let total = 0
  let done = 0
  const place = (dir, name) => {
    const at = [...dir, name].map((s) => safeFileName(s)).join('/')
    const ext = path.posix.extname(at)
    let free = at
    for (let i = 2; taken.has(free.toLowerCase()); i++) free = `${at.slice(0, at.length - ext.length)} (${i})${ext}`
    taken.add(free.toLowerCase())
    return free
  }
  for (const [i, { docId, dir }] of list.entries()) {
    progress(i, list.length)
    const file = drive.describe(docId)
    const parts = file && file.mayTake !== false ? await usual(drive, docId) : null
    if (!parts) { left.push(file?.title || $t('Untitled')); continue }
    for (const p of parts) {
      total += p.size ?? p.bytes.length
      if (total > MOST_BYTES) throw new Error($t('These files are over 4 GB together, which is too large for one .zip file. Select fewer files.'))
      // (What people upload is mostly compressed already.)
      zip.file(place(dir, p.name), p.bytes || p.stream(), { binary: true, compression: p.whole ? 'STORE' : 'DEFLATE' })
    }
    done++
  }
  if (!done) throw new Error($t('None of these files can be saved this way. Open each one and choose Export.'))
  const partly = `${to}.part`
  try {
    await pipeline(zip.generateNodeStream({ streamFiles: true }), fs.createWriteStream(partly))
    await fs.promises.rename(partly, to)
  } finally { await fs.promises.rm(partly, { force: true }) }
  return { done, left }
}

export const checkTaking = (drive, docId) => { if (!drive.mayTake(docId)) throw new Error(NO_TAKING) }
