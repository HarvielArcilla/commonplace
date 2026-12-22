// Opens and saves files that are more than text (see local-packs.js), in a
// thread of its own, so a big workbook never holds up the window.

import { parentPort } from 'node:worker_threads'
import * as Y from 'yjs'
import { openDocx, saveDocx, updateFromDocx } from '@commonplace/docs/docx'
import { openPptx, savePptx, updateFromPptx } from '@commonplace/slides/pptx'
import { openXlsx, saveXlsx, updateFromXlsx } from '@commonplace/sheets/xlsx'

const KINDS = {
  slides: { open: async (ydoc, bytes) => (await openPptx(ydoc, bytes)).left, save: savePptx, update: updateFromPptx },
  paged: { open: async (ydoc, bytes) => (await openDocx(ydoc, bytes)).left, save: saveDocx, update: updateFromDocx },
  sheet: { open: async (ydoc, bytes) => (await openXlsx(ydoc, bytes)).left, save: saveXlsx, update: updateFromXlsx }
}
const docOf = (state) => { const d = new Y.Doc(); if (state) Y.applyUpdate(d, state); return d }
const buffer = (b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength)

async function run ({ what, kind, bytes, base, now }) {
  const k = KINDS[kind]
  if (what === 'open') {
    const d = docOf(base)
    const left = await k.open(d, buffer(bytes))
    return { state: Y.encodeStateAsUpdate(d), left }
  }
  if (what === 'save') return k.save(buffer(bytes), docOf(base), docOf(now))
  const d = docOf(base)
  const sv = Y.encodeStateVector(d)
  await k.update(d, buffer(bytes))
  return { state: Y.encodeStateAsUpdate(d), update: Y.encodeStateAsUpdate(d, sv) }
}

parentPort.on('message', async ({ id, ...task }) => {
  try { parentPort.postMessage({ id, result: await run(task) }) } catch (err) { parentPort.postMessage({ id, error: err?.message || String(err) }) }
})
