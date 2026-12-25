// Turns speech into words, on this computer, in a thread of its own
// (speech.js asks): whisper.cpp, compiled to WebAssembly, with a model
// that's downloaded when it's first wanted. Asked with { model (a path),
// sound (Float32Array: 16,000 a second), language ('auto': find out) }.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parentPort } from 'node:worker_threads'
import { Worker } from './web-worker.js'

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'speech')
const RATE = 16000
// It takes in 50 steps a second, and time grows with them: only as many as
// there's sound for, with some to spare (with too few it repeats itself).
const steps = (samples) => Math.min(1500, Math.max(400, Math.ceil((samples / RATE) * 50) + 128))
// Half the processors, so the computer (and the call) stay quick.
const THREADS = Math.max(1, Math.min(8, Math.floor(os.availableParallelism() / 2)))

let engine = null
async function begin (model) {
  globalThis.Worker = Worker
  globalThis.self = globalThis
  globalThis.WorkerGlobalScope = Object
  const { default: create } = await import(new URL('./speech/whisper-node.threads.js', import.meta.url))
  const wasm = await create({
    instantiateWasm (imports, ready) { WebAssembly.instantiate(fs.readFileSync(path.join(HERE, 'whisper-node.threads.wasm')), imports).then((r) => ready(r.instance, r.module)); return {} },
    print () {},
    printErr () {}
  })
  wasm.FS.writeFile('/model.bin', fs.readFileSync(model))
  const begun = await wasm.__wasm_init_whisper('/model.bin', false, false, '', -1)
  wasm.FS.unlink('/model.bin')
  if (!begun?.ok) throw new Error($t('The speech model couldn’t be read. Remove it in Settings and download it again.'))
  return { wasm, id: begun.id }
}

parentPort.on('message', async ({ id, model, sound, language = 'auto' }) => {
  try {
    const { wasm, id: ctx } = await (engine ||= begin(model).catch((err) => { engine = null; throw err }))
    const got = await wasm.__wasm_transcribe(ctx, sound, { language, maxThreads: THREADS, audioCtx: steps(sound.length), includeTokens: true, tokenTimestamps: true, temperature: 0, temperatureInc: 0.2, bestOf: 2, beamSize: 1, suppressBlank: true, suppressNst: true, maxContext: 0 })
    if (!got?.ok) throw new Error(got?.error || $t('The audio couldn’t be transcribed.'))
    parentPort.postMessage({
      id,
      language: got.language || null,
      lines: got.segments.map((s) => ({ text: s.text, start: s.t0 / 1000, end: s.t1 / 1000, noise: s.noSpeechProb ?? 0, words: wordsOf(s.tokens || []) }))
    })
  } catch (err) { parentPort.postMessage({ id, error: String(err?.message || err).slice(0, 300) }) }
})

// Pieces of words, made whole: one starts where there's a space.
function wordsOf (tokens) {
  const words = []
  for (const t of tokens) {
    if (!t.text) continue
    if (!words.length || /^\s/.test(t.text)) words.push({ text: t.text.trim(), start: t.t0 / 1000, end: t.t1 / 1000 })
    else { words.at(-1).text += t.text; words.at(-1).end = t.t1 / 1000 }
  }
  return words.filter((w) => w.text)
}
