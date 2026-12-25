// A call, written down as it's said, on a page beside the file or in the
// folder it's about. One person's computer listens (to each voice on its
// own, so it knows who's talking) and everyone in the call is told.
// Nobody's sound is kept.

import { paragraphs } from '@commonplace/formats/speech'
import { canListen, hearStream } from './speech.js'
import { cp } from './state.js'
import { cleanError, toast } from './ui.js'

const EVERY = 4000 // lines go to the page this often, so it isn't always moving

// voices(): Map of an id to { who, stream } of everyone in the call now.
export async function takeNotes ({ title, beside, people, voices, onChange }) {
  if (!(await canListen())) return null
  const { docId, shared } = await cp.speechPage({ title, beside, people, call: true })
  const ctx = new AudioContext({ sampleRate: 16000 })
  const ears = new Map() // id -> what listens to them, once it does
  const heard = new Map() // ...those that do
  let ready = []
  let told = false
  let ended = false

  const write = async () => {
    // (In the order it was said: a line waits for whoever began before it.)
    const upTo = ended ? Infinity : Math.min(...[...heard.values()].map((e) => e.since), Infinity)
    const some = ready.filter((l) => l.at < upTo)
    if (!some.length) return
    ready = ready.filter((l) => l.at >= upTo)
    const lines = paragraphs(some.sort((a, b) => a.at - b.at))
    try { await cp.speechAdd(docId, lines) } catch (err) { if (!ended) { toast(cleanError(err)); stop() } }
  }
  const timer = setInterval(write, EVERY)

  // Whoever has come or gone since.
  function look () {
    const now = voices()
    for (const [id, ear] of ears) if (!now.has(id)) { ears.delete(id); ear.then((e) => e?.stop()).then(() => heard.delete(id)) }
    for (const [id, { who, stream }] of now) {
      if (ears.has(id) || !stream.getAudioTracks().length) continue
      ears.set(id, hearStream(ctx, stream, {
        onLines: (lines) => { for (const l of lines) ready.push({ who, at: l.start, end: l.end, text: l.text }) },
        onError: (err) => { if (!told) { told = true; toast(cleanError(err)) } }
      }).then((ear) => { heard.set(id, ear); return ear }, (err) => { toast(cleanError(err)); return null }))
    }
  }

  async function stop () {
    if (ended) return
    ended = true
    clearInterval(timer)
    onChange()
    // (What was said last is still being listened to.)
    await Promise.all([...ears.values()].map(async (ear) => (await ear)?.stop()))
    await write()
    ctx.close()
  }

  look()
  return { docId, shared, look, stop, get on () { return !ended } }
}
