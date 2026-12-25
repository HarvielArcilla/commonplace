// commonSolids' own thread: OpenCascade (occt-wasm) and the builder
// (@commonplace/solids/build), so working a model out never holds the window
// up. Asked one thing at a time: { n, ask, ... } in, { n, got } or
// { n, error } out.

import { $t } from '@commonplace/words'
import { OcctKernel } from 'occt-wasm'
import { createBuilder } from '@commonplace/solids/build'
import { stl, threeMf, obj } from '@commonplace/solids/save'

let builder = null
let last = null // what was built last
const files = new Map()

const drawn = new WeakMap()
const partsOf = (body) => { if (!drawn.has(body)) drawn.set(body, builder.drawn(body)); return drawn.get(body) }
const pick = (ids) => (ids || [...last.bodies.keys()]).map((id) => [id, last.bodies.get(id)]).filter(([, b]) => b)

const ASK = {
  async start ({ wasm }) { builder = createBuilder(await OcctKernel.init({ wasm })) },
  file ({ id, bytes }) { files.set(id, bytes) },

  // have: the bodies the window has the triangles of already.
  build ({ plan, upTo = null, have = [], side = false }) {
    const made = builder.build(plan, { upTo, files })
    if (!side) last = made
    const had = new Set(have)
    return {
      steps: made.steps, values: { ...made.values }, wrong: { ...made.wrong },
      bodies: [...made.bodies].map(([id, b]) => ({ id, ver: b.ver, box: builder.box(b), parts: had.has(b.ver) ? null : partsOf(b) })),
      planes: Object.fromEntries(made.planes),
      sketches: Object.fromEntries([...made.sketches].map(([id, s]) => [id, { frame: s.frame, ok: s.ok, wrong: s.wrong, idle: s.idle, free: s.free, held: [...s.held], all: [...s.all], regions: s.regions }]))
    }
  },
  facts: ({ ids }) => pick(ids).map(([id, b]) => ({ id, ...builder.facts(b) })),
  clashes: () => builder.clashes(last.bodies),
  apart: ({ a, b }) => builder.apart(last.bodies, a, b),
  seen: ({ views }) => views.map((v) => builder.seen(pick(v.bodies).map(([, b]) => b), v.sight, { cut: v.cut })),
  save ({ format, ids, names }) {
    const bodies = pick(ids)
    if (!bodies.length) throw new Error($t('There’s nothing to save yet.'))
    const k = builder.kernel
    if (format === 'step' || format === 'brep') {
      const mark = k.checkpoint()
      try {
        if (format === 'brep') return new TextEncoder().encode(k.toBREP(k.makeCompound(bodies.map(([, b]) => builder.together(b.solids)))))
        // (With the bodies' names and colors.)
        const doc = k.createXCAFDocument()
        for (const [id, b] of bodies) doc.addShape(builder.together(b.solids), { name: names[id]?.name || $t('Body'), ...(names[id]?.color ? { color: [1, 3, 5].map((i) => (parseInt(names[id].color.slice(i, i + 2), 16) / 255) ** 2.2) } : {}) })
        const text = doc.exportSTEP()
        doc.close?.()
        return new TextEncoder().encode(text)
      } finally { builder.sweepUp(mark) }
    }
    const list = bodies.map(([id, b]) => ({ name: names[id]?.name || $t('Body'), color: names[id]?.color || null, parts: partsOf(b) }))
    if (format === 'stl') return stl(list.flatMap((b) => b.parts))
    if (format === '3mf') return threeMf(list)
    return new TextEncoder().encode(obj(list))
  }
}

self.onmessage = async ({ data: { n, ask, ...rest } }) => {
  try { self.postMessage({ n, got: await ASK[ask](rest) }) } catch (err) { self.postMessage({ n, error: err?.message || String(err), broken: err instanceof WebAssembly.RuntimeError }) }
}
