// Writing down what's said: the model it listens with, downloaded once when
// it's first wanted (60 MB, too big to bring along for everyone), and
// asking the thread that listens (speech-worker.js). No sound leaves this
// computer.

import { $t } from '@commonplace/words'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { RATE, sensible } from '@commonplace/formats/speech'
import { asking } from './asking.js'

// Whisper "base", 99 languages, from whisper.cpp's own page. Whatever comes
// is only kept if it's exactly this file.
export const MODEL = {
  file: 'ggml-base-q5_1.bin',
  size: 59707625,
  sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',
  from: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin'
}

export class Speech {
  constructor ({ dir, model = MODEL, fetch: get = fetch, onChange = () => {} }) {
    this.model = model
    this.path = path.join(dir, model.file)
    this.dir = dir
    this.fetch = get
    this.onChange = onChange
    this.getting = null // { done (0..1), stop }
    this.ask = asking('./speech-worker.bundle.js', { limit: 15 * 60e3, memory: 1024 })
  }

  state () {
    let have = false
    try { have = fs.statSync(this.path).size === this.model.size } catch {}
    return { have, size: this.model.size, from: new URL(this.model.from).hostname, getting: this.getting ? this.getting.done : null }
  }

  async get () {
    if (this.getting || this.state().have) return this.state()
    const stop = new AbortController()
    this.getting = { done: 0, stop }
    this.onChange(this.state())
    try {
      const r = await this.fetch(this.model.from, { redirect: 'follow', signal: stop.signal })
      if (!r.ok || !r.body) throw new Error($t('The download from {hostname} failed ({status}). Try again later.', { hostname: new URL(this.model.from).hostname, status: r.status }))
      await this._keep(r.body, stop.signal)
    } catch (err) {
      if (stop.signal.aborted) return this.state()
      throw err.cause?.code || err.name === 'TypeError' ? new Error($t('The download failed. Check this computer’s internet connection.')) : err
    } finally { this.getting = null; this.onChange(this.state()) }
    return this.state()
  }

  stop () { this.getting?.stop.abort() }

  // One someone already has (on a computer that isn't online).
  async take (file) {
    if (fs.statSync(file).size !== this.model.size) throw new Error($t('This isn’t the right file. Choose {file}, from {from}.', { file: this.model.file, from: this.model.from }))
    await this._keep(fs.createReadStream(file))
    this.onChange(this.state())
    return this.state()
  }

  async _keep (from, signal) {
    fs.mkdirSync(this.dir, { recursive: true })
    const part = `${this.path}.part`
    const hash = createHash('sha256')
    const { size } = this.model
    let [n, told] = [0, 0]
    const count = new Transform({
      transform: (chunk, _e, next) => {
        n += chunk.length
        if (n > size) return next(new Error($t('The downloaded file isn’t the speech model, so it was deleted.')))
        hash.update(chunk)
        if (this.getting && n / size - told > 0.01) { this.getting.done = told = n / size; this.onChange(this.state()) }
        next(null, chunk)
      }
    })
    try {
      await pipeline(from, count, fs.createWriteStream(part), { signal })
      if (n !== size || hash.digest('hex') !== this.model.sha256) throw new Error($t('The downloaded file isn’t the speech model, so it was deleted.'))
      fs.renameSync(part, this.path)
    } catch (err) { fs.rmSync(part, { force: true }); throw err }
  }

  forget () { fs.rmSync(this.path, { force: true }); this.onChange(this.state()); return this.state() }

  // What's said in a piece of sound of up to 30 seconds: { language, lines }.
  async hear (sound, language = 'auto') {
    if (!this.state().have) throw new Error($t('The speech model isn’t on this computer yet.'))
    if (!(sound instanceof Float32Array) || sound.length > RATE * 31) throw new Error($t('This recording is too long to transcribe at once.'))
    const got = await this.ask({ model: this.path, sound, language: /^[a-z]{2,3}$/.test(language) ? language : 'auto' })
    if (!got || got.error) throw new Error(got?.error || $t('Transcription took too long.'))
    return { language: got.language, lines: sensible(got.lines) }
  }
}
