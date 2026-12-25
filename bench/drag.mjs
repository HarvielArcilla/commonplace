// What dragging a slider costs: every step is a change, and nearly all of
// them are replaced by the next. How many are written and sent, how many
// bytes, and how long this computer works on it.
//
//   node bench/drag.mjs [steps]

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import * as Y from 'yjs'
import { FileStore } from '../packages/core/src/store.js'
import { setAdjust } from '../packages/photos/src/model.js'
import { Batch } from '../packages/core/src/batch.js'

const steps = Number(process.argv[2]) || 600
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-drag-'))
const store = new FileStore(dir, { key: crypto.randomBytes(32) })

function run (name, batched) {
  const id = name.replace(/\W/g, '')
  const [window, main] = [new Y.Doc(), new Y.Doc()]
  store.load(id, main)
  let writes = 0
  let bytes = 0
  let work = 0
  const send = (update) => {
    const t = performance.now()
    Y.applyUpdate(main, update)
    store.append(id, update)
    work += performance.now() - t
    writes++
    bytes += update.length
  }
  const batch = new Batch()
  window.on('update', (u) => (batched ? batch.add(u) : send(u)))
  // (120 steps a second, sent every 40 ms: five in each.)
  for (let i = 0; i < steps; i++) {
    setAdjust(window, 'exposure', (i % 60) / 20 - 1.5)
    if (batched && i % 5 === 4) send(batch.take())
  }
  if (batched && batch.size) send(batch.take())
  const same = JSON.stringify(window.getMap('photo.adjust').toJSON()) === JSON.stringify(main.getMap('photo.adjust').toJSON())
  console.log(`${name.padEnd(14)} ${String(writes).padStart(4)} written, ${String(bytes).padStart(6)} bytes, ${work.toFixed(1).padStart(6)} ms${same ? '' : '  NOT THE SAME'}`)
}
run('each one', false)
run('in batches', true)
fs.rmSync(dir, { recursive: true, force: true })
