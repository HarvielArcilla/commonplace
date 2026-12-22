// Opens and saves files that are more than text (see local-packs.js), in a
// thread of its own, so a big workbook never holds up the window.

import { parentPort } from 'node:worker_threads'
import * as Y from 'yjs'
import { openDocx, saveDocx, updateFromDocx } from '@commonplace/docs/docx'
import { openPptx, savePptx, updateFromPptx } from '@commonplace/slides/pptx'
import { openXlsx, saveXlsx, updateFromXlsx } from '@commonplace/sheets/xlsx'
import { openOdt, saveOdt, updateFromOdt } from '@commonplace/docs/odt'
import { openOdp, saveOdp, updateFromOdp } from '@commonplace/slides/odp'
import { openIcs, saveIcs, updateFromIcs } from '@commonplace/calendar/ics'
import { openVcf, saveVcf, updateFromVcf } from '@commonplace/contacts/vcard'
import { openExcalidraw, saveExcalidraw, updateFromExcalidraw } from '@commonplace/whiteboard/excalidraw'
import { openDrawio, saveDrawio, updateFromDrawio } from '@commonplace/whiteboard/drawio'
import { openIpynb, saveIpynb, updateFromIpynb } from '@commonplace/notebook/ipynb'
import { openRmd, saveRmd, updateFromRmd } from '@commonplace/notebook/rmd'
import { openOds, saveOds, updateFromOds } from '@commonplace/sheets/ods'

const FORMATS = {
  docx: { open: openDocx, save: saveDocx, update: updateFromDocx },
  pptx: { open: openPptx, save: savePptx, update: updateFromPptx },
  xlsx: { open: openXlsx, save: saveXlsx, update: updateFromXlsx },
  odt: { open: openOdt, save: saveOdt, update: updateFromOdt },
  odp: { open: openOdp, save: saveOdp, update: updateFromOdp },
  ods: { open: openOds, save: saveOds, update: updateFromOds },
  ics: { open: openIcs, save: saveIcs, update: updateFromIcs },
  vcf: { open: openVcf, save: saveVcf, update: updateFromVcf },
  ipynb: { open: openIpynb, save: saveIpynb, update: updateFromIpynb },
  rmd: { open: openRmd, save: saveRmd, update: updateFromRmd },
  excalidraw: { open: openExcalidraw, save: saveExcalidraw, update: updateFromExcalidraw },
  drawio: { open: openDrawio, save: saveDrawio, update: updateFromDrawio }
}
const docOf = (state) => { const d = new Y.Doc(); if (state) Y.applyUpdate(d, state); return d }
const buffer = (b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength)

async function run ({ what, format, bytes, base, now }) {
  const f = FORMATS[format]
  if (what === 'open') {
    const d = docOf(base)
    const { left } = await f.open(d, buffer(bytes))
    return { state: Y.encodeStateAsUpdate(d), left }
  }
  if (what === 'save') return f.save(buffer(bytes), docOf(base), docOf(now))
  const d = docOf(base)
  const sv = Y.encodeStateVector(d)
  await f.update(d, buffer(bytes))
  return { state: Y.encodeStateAsUpdate(d), update: Y.encodeStateAsUpdate(d, sv) }
}

parentPort.on('message', async ({ id, ...task }) => {
  try { parentPort.postMessage({ id, result: await run(task) }) } catch (err) { parentPort.postMessage({ id, error: err?.message || String(err) }) }
})
