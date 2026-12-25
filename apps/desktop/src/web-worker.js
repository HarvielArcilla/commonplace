// A browser's Worker on top of Node's, as much of it as the speech reader's
// own threads need (whisper.cpp built for browsers; speech-worker.js).

import { Worker as NodeWorker } from 'node:worker_threads'

const BEGIN = `
const { parentPort, workerData } = require('node:worker_threads')
globalThis.self = globalThis
globalThis.name = workerData.name
globalThis.WorkerGlobalScope = Object
globalThis.postMessage = (data, transfer) => parentPort.postMessage(data, transfer)
import(workerData.url).then(() => parentPort.on('message', (data) => globalThis.onmessage?.({ data })))
`

export class Worker {
  constructor (url, { name = '' } = {}) {
    this.at = new NodeWorker(BEGIN, { eval: true, workerData: { url: String(url), name } })
    this.at.on('message', (data) => this.onmessage?.({ data }))
    this.at.on('error', (err) => this.onerror?.(err))
  }

  postMessage (data, transfer) { this.at.postMessage(data, transfer) }
  terminate () { this.at.terminate() }
}
