// Lighter copies of heavy videos (4K, or a great many bits a second), to
// edit with: small enough to play and jump about in smoothly on any
// computer. They're made once, in the background, and kept on this computer
// (light-copies.js); the picture is told how big the original is, and what's
// saved is always made from the original.

import { cp } from './state.js'
import { cleanError, toast } from './ui.js'

const KEY = 'commonplace.video.light'
const wanted = () => { try { return localStorage.getItem(KEY) === 'on' } catch { return false } }

// url(source): the original's address. media(): video-media.js.
// onChange(source | null): one is ready, or how it's going has changed.
export function createLight ({ url, media, onChange }) {
  let on = wanted()
  let gone = false
  let busy = null // { source, done, stop } being made
  const known = new Map() // source -> { heavy, width, height, copy (its address), failed }

  async function look (source) {
    if (known.has(source)) return
    const k = { heavy: false }
    known.set(source, k)
    try {
      const src = await url(source)
      if (!src) { known.delete(source); return }
      Object.assign(k, await (await media()).weigh(src))
      if (k.heavy) k.copy = await cp.lightFind(src)
    } catch { return }
    if (gone) return
    if (k.heavy) onChange(on && k.copy ? source : null)
    next()
  }

  async function next () {
    if (busy || !on || gone) return
    const [source, k] = [...known].find(([, x]) => x.heavy && !x.copy && !x.failed) || []
    if (!k) return
    const stop = new AbortController()
    busy = { source, done: 0, stop }
    onChange(null)
    let id = null
    try {
      const src = await url(source)
      const m = await media()
      const plan = await m.planLight(src)
      id = await cp.lightBegin(src, plan.bytes)
      await m.makeLight(plan, { signal: stop.signal, write: (at, bytes) => cp.lightWrite(id, at, bytes), tell: (done) => { if (busy && done - busy.done > 0.01) { busy.done = done; onChange(null) } } })
      k.copy = await cp.lightFinish(id)
      id = null
    } catch (err) {
      if (!stop.signal.aborted) { k.failed = true; toast(cleanError(err)) }
    } finally {
      if (id) cp.lightCancel(id).catch(() => {})
      busy = null
      if (!gone) { onChange(k.copy ? source : null); next() }
    }
  }

  return {
    // The sources in the video now ('' is the video itself).
    of (sources) { for (const s of new Set(sources)) look(s) },
    async url (source) { const k = known.get(source); return on && k?.copy ? k.copy : url(source) },
    // How big it really is, while its copy is what's playing.
    sizeOf (source) { const k = known.get(source); return on && k?.copy ? { width: k.width, height: k.height } : null },
    get useful () { return [...known.values()].some((k) => k.heavy && !k.failed) },
    get on () { return on },
    get making () { return busy?.done ?? null },
    toggle () {
      on = !on
      try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch {}
      if (!on) busy?.stop.abort()
      for (const [source, k] of known) if (k.copy) onChange(source)
      onChange(null)
      next()
    },
    destroy () { gone = true; busy?.stop.abort() }
  }
}
