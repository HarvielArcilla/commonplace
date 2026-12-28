// A video or a sound, played as it comes where the browser can (Media Source
// Extensions), or once it's all here.

import { el } from './dom.js'
import { words } from './words.js'

const KINDS = /^(video|audio)\/(mp4|webm|mpeg|ogg)(; codecs="[\w., -]+")?$/

// head: { mime, seconds, size, sound, title }. Returns { node, take(bytes,
// last), stop() }.
export function startMedia (head) {
  if (!KINDS.test(head.mime)) throw new Error('not a kind of video')
  const player = el(head.sound ? 'audio' : 'video', { controls: true, playsinline: true, preload: 'auto' })
  const says = el('p', { class: 'media-says', role: 'status' })
  const node = el('div', { class: 'media-box' }, head.sound ? el('h1', {}, head.title) : null, player, says)
  const pieces = []
  let got = 0
  let url = null
  const Source = window.ManagedMediaSource || window.MediaSource
  const stream = head.flows && Source?.isTypeSupported(head.mime) ? new Source() : null
  let buffer = null
  let full = false // more than the browser keeps at once: the rest once it's all here
  let ready = Promise.resolve()
  const at = (src) => { if (url) URL.revokeObjectURL(url); url = src; player.src = url }

  if (stream) {
    player.disableRemotePlayback = true
    ready = new Promise((resolve) => stream.addEventListener('sourceopen', () => {
      buffer = stream.addSourceBuffer(head.mime)
      if (head.seconds > 0) stream.duration = head.seconds
      resolve()
    }, { once: true }))
    at(URL.createObjectURL(stream))
  }
  player.addEventListener('error', () => { if (whole) says.textContent = words.cantPlay })
  let whole = false

  // All of it, as one: from where it's being watched.
  function together () {
    const [t, on] = [player.currentTime, !player.paused]
    whole = true
    at(URL.createObjectURL(new Blob(pieces, { type: head.mime.split(';')[0] })))
    player.addEventListener('loadedmetadata', () => { player.currentTime = t; if (on) player.play().catch(() => {}) }, { once: true })
  }

  return {
    node,
    stop () { player.pause(); player.removeAttribute('src'); player.load(); if (url) URL.revokeObjectURL(url) },
    async take (bytes, last) {
      pieces.push(bytes)
      got += bytes.length
      if (stream && !full) {
        await ready
        try {
          buffer.appendBuffer(bytes)
          await new Promise((resolve, reject) => { buffer.onupdateend = resolve; buffer.onerror = reject })
          if (last) stream.endOfStream()
        } catch { full = true }
      }
      if (last && (!stream || full)) together()
      says.textContent = last || (stream && !full) ? '' : `${words.loading} ${head.size ? `${Math.min(99, Math.round((got / head.size) * 100))}%` : ''}`
    }
  }
}
