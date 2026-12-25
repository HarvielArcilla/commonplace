// Writing down what's said, for a file with sound in it or a call: the
// question the first time (what it listens with is a download), and sound on
// its way to the background, a piece at a time (@commonplace/formats/speech).

import { $t } from '@commonplace/words'
import { Input, UrlSource, ALL_FORMATS, AudioBufferSink } from 'mediabunny'
import { RATE, cutter } from '@commonplace/formats/speech'
import { cp, formatBytes } from './state.js'
import { cleanError, el } from './ui.js'

// Resolves true once this computer can listen; false if they'd rather not.
export async function canListen () {
  const now = await cp.speech()
  return now.have || offer(now)
}

function offer (now) {
  return new Promise((resolve) => {
    const d = el('dialog', { class: 'dialog', 'aria-label': $t('Transcribe') })
    const wrong = el('p', { class: 'file-warn', role: 'alert', hidden: '' })
    const bar = el('span', {})
    const progress = el('div', { class: 'file-progress', role: 'progressbar', 'aria-label': $t('Downloading'), 'aria-valuemin': '0', 'aria-valuemax': '100', hidden: '' }, bar)
    const go = el('button', { type: 'button', class: 'btn btn-primary', onclick: () => run(() => cp.speechGet()) }, $t('Download ({formatBytes})', { formatBytes: formatBytes(now.size) }))
    const have = el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => run(() => cp.speechChoose()) }, $t('I have the file…'))
    const done = (ok) => { off(); if (!ok) cp.speechStop(); d.close(); d.remove(); resolve(ok) }
    const show = (s) => {
      const on = s.getting !== null
      progress.hidden = !on
      bar.style.width = `${(s.getting || 0) * 100}%`
      progress.setAttribute('aria-valuenow', String(Math.round((s.getting || 0) * 100)))
      go.disabled = have.disabled = on
    }
    const run = async (fn) => {
      wrong.hidden = true
      try { if ((await fn()).have && d.isConnected) done(true) } catch (err) { wrong.hidden = false; wrong.textContent = cleanError(err) }
    }
    const off = cp.onSpeech(show) || (() => {})
    d.append(
      el('h2', {}, $t('Transcribe')),
      el('p', {}, $t('Transcription requires a speech model, downloaded once from {from}. After that it works offline, in 99 languages.', { from: now.from })),
      el('p', { class: 'fineprint-plain' }, $t('Transcription runs entirely on this computer, and no audio is sent anywhere. It uses OpenAI’s Whisper model, which is free. It makes mistakes, especially with names.')),
      progress, wrong,
      el('div', { class: 'dialog-actions' }, have, el('button', { type: 'button', class: 'btn', onclick: () => done(false) }, $t('Cancel')), go))
    d.addEventListener('cancel', () => done(false))
    document.body.append(d)
    show(now)
    d.showModal()
    go.focus()
  })
}

// Sends pieces off one at a time, in order, and gives the lines heard in
// each back with their place in the whole. One speaker, one language: once
// enough has been heard to tell which, it isn't asked again.
export function listener ({ onLines, onError = () => {} }) {
  let turn = Promise.resolve()
  let language = 'auto'
  const waiting = [] // when each piece not heard yet began
  let over = false
  const hear = async ({ start, sound }) => {
    try {
      if (over) return
      const got = await cp.speechHear(sound, language)
      if (language === 'auto' && got.language && sound.length > RATE * 4 && got.lines.length) language = got.language
      const at = (l) => ({ ...l, start: l.start + start, end: Math.min(l.end, sound.length / RATE) + start })
      if (!over && got.lines.length) await onLines(got.lines.map((l) => ({ ...at(l), words: l.words.map(at) })))
    } catch (err) { if (!over) onError(err) } finally { waiting.shift() }
  }
  return {
    piece (p) { waiting.push(p.start); turn = turn.then(() => hear(p)) },
    get waiting () { return waiting.length },
    get since () { return waiting[0] ?? Infinity },
    async idle () { await turn },
    stop () { over = true }
  }
}

// Everything said in a file with sound in it. tell(how far, 0..1).
export async function hearFile (src, { tell = () => {}, onLines = () => {}, stopped = () => false } = {}) {
  const input = new Input({ source: new UrlSource(src, { getRetryDelay: () => null }), formats: ALL_FORMATS })
  const lines = []
  let wrong = null
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track) throw new Error($t('This file has no audio.'))
    if (!(await track.canDecode())) throw new Error($t('This audio format can’t be transcribed.'))
    const length = await input.computeDuration()
    let heard = 0
    const ear = listener({ onLines: async (more) => { lines.push(...more); heard = more.at(-1).end; await onLines(more); tell(Math.min(1, heard / length)) }, onError: (err) => { wrong ||= err } })
    const cut = cutter((p) => ear.piece(p))
    let block = [] // ten seconds of it, made 16 kHz together so there's no seam within
    let begun = 0
    let gathered = 0
    const flush = async () => {
      if (!block.length) return
      const rate = block[0].buffer.sampleRate
      const total = block.reduce((n, b) => n + b.buffer.length, 0)
      const ctx = new OfflineAudioContext(1, Math.max(1, Math.round((total / rate) * RATE)), RATE)
      let at = 0
      for (const { buffer } of block) { const node = new AudioBufferSourceNode(ctx, { buffer }); node.connect(ctx.destination); node.start(at); at += buffer.duration }
      cut.push((await ctx.startRendering()).getChannelData(0))
      begun += total / rate
      block = []
      gathered = 0
    }
    for await (const one of new AudioBufferSink(track).buffers()) {
      if (stopped() || wrong) break
      // (Sound that starts late, or has a hole in it, keeps its place.)
      const gap = one.timestamp - begun - gathered
      if (gap > 0.1) { await flush(); cut.push(new Float32Array(Math.min(3600, Math.round(gap)) * RATE)); begun += Math.min(3600, Math.round(gap)) }
      block.push(one)
      gathered += one.buffer.duration
      if (gathered >= 10) await flush()
      while (ear.waiting > 3 && !stopped() && !wrong) await new Promise((resolve) => setTimeout(resolve, 100))
    }
    await flush()
    cut.end()
    while (ear.waiting && !stopped() && !wrong) await new Promise((resolve) => setTimeout(resolve, 100))
    ear.stop()
  } finally { input.dispose() }
  if (wrong) throw wrong
  return lines
}

// Listens to one person in a call until stop(): onLines(lines), in seconds
// since it began.
export async function hearStream (ctx, stream, { onLines, onError }) {
  await (ctx.capture ||= ctx.audioWorklet.addModule('./dist/music-capture.js'))
  const from = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()))
  const node = new AudioWorkletNode(ctx, 'capture', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' })
  const ear = listener({ onLines, onError })
  const cut = cutter((p) => ear.piece({ ...p, start: p.start + begun }))
  const begun = ctx.currentTime
  node.port.onmessage = ({ data }) => { for (const [one] of data.pieces || []) cut.push(one) }
  from.connect(node)
  return {
    // Everything said before this has been heard.
    get since () { return Math.min(ear.since, cut.since + begun) },
    async stop () {
      node.port.postMessage('stop')
      await new Promise((resolve) => setTimeout(resolve, 300))
      from.disconnect()
      node.disconnect()
      cut.end()
      await ear.idle()
    }
  }
}
