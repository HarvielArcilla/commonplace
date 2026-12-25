// The kernel (occt-wasm: OpenCascade), with names for what it makes: every
// face says what made it, carried through each operation by the kernel's own
// record of what became of what, and an edge is named by the faces it's
// between. (build.js)

import { from } from './space.js'

export const [FUSE, CUT, COMMON] = [0, 1, 2]
export const ANY = 2 ** 31 - 1

// A short name for a long one. (Two 32-bit halves: one chance in 10^13 that
// two of a million are the same.)
export function short (text) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (b >>> 0).toString(36) + (a >>> 0).toString(36)
}

export function names (k) {
  const pinned = new Set() // handles that something kept still needs

  // ---- the kernel, with names --------------------------------------------------

  const hashes = (s) => k.subShapeHashes(s, 'face', ANY)
  const all = (shapes) => shapes.flatMap((s) => hashes(s))
  const pin = (...hs) => { for (const h of hs) pinned.add(h); return hs[0] }

  // What an operation left, as solids with their faces named. inputs:
  // [{ shape, names, marks? }], in the order the kernel was given them;
  // marks(): what each edge going in is called, where a face may come of one.
  function track (ev, inputs, step, more = {}) {
    const result = ev.result
    const names = new Array(k.subShapeCount(result, 'face')).fill(null)
    inputs.forEach((inp, i) => { if (inp.names) k.subShapesIndexed(result, inp.shape, 'face').forEach((pos, f) => { if (pos >= 0) names[pos] ??= inp.names[f] }) })
    const runs = (list, put) => { for (let i = 0; i < list.length;) { const [n, f, many] = [list[i], list[i + 1], list[i + 2]]; i += 3; for (let j = 0; j < many; j++, i += 2) if (list[i] === 4) put(n, f, list[i + 1]) } }
    runs(ev.modifiedIndexed, (n, f, pos) => { names[pos] ??= inputs[n]?.names?.[f] ?? null })
    const label = (n) => (more.plain ? n : `${step}.${n}`)
    for (const pos of ev.firstShapeIndexed) names[pos] ??= label('start')
    for (const pos of ev.lastShapeIndexed) names[pos] ??= label('end')
    runs(ev.edgeGeneratedIndexed, (n, e, pos) => { const by = inputs[n]?.marks?.()[e]; if (by) names[pos] ??= label(by) })
    runs(ev.generatedIndexed, (n, f, pos) => { const by = inputs[n]?.names?.[f]; if (by) names[pos] ??= label(`in-${short(by)}`) })
    return solidsOf(result, names, step)
  }
  function solidsOf (result, names, step) {
    const out = []
    let n = 0
    const solids = k.getSubShapes(result, 'solid')
    for (const shape of solids) {
      const where = k.subShapesIndexed(result, shape, 'face')
      out.push({ shape: pin(shape), names: where.map((pos) => names[pos] ?? `${step}.${n++}`) })
    }
    return out
  }
  const plainly = (shape, step, name = null) => solidsOf(shape, name ? new Array(k.subShapeCount(shape, 'face')).fill(name) : [], step)

  function boolean (op, args, tools, step) {
    const inputs = [...args, ...tools]
    const ev = k.booleanOp(op, args.map((a) => a.shape), tools.map((t) => t.shape), { inputFaceHashes: all(inputs.map((i) => i.shape)), hashUpperBound: ANY, simplifyAngularTolerance: 1e-4 })
    const out = track(ev, inputs, step)
    // Whether it did anything: a face of the tools is in what's left, or one
    // of what was there is changed.
    out.touched = tools.some((t) => k.subShapesIndexed(ev.result, t.shape, 'face').some((n) => n >= 0)) || ev.modifiedIndexed.length > 0 || inPairs(ev.deletedIndexed, args.length)
    return out
  }
  const inPairs = (list, n) => { for (let i = 0; i < list.length; i += 2) if (list[i] < n) return true; return false }

  // A solid's edges: [{ h, name, mid }], and its faces: [{ h, name, mid }].
  function edgesOf (s) {
    if (s.edges) return s.edges
    const list = k.getSubShapes(s.shape, 'edge')
    const { offsets, values } = k.ancestorsIndexed(s.shape, 'edge', 'face')
    s.edges = list.map((h, i) => ({ h: pin(h), i, name: [...new Set(Array.from(values.slice(offsets[i], offsets[i + 1]), (f) => s.names[f]))].sort().join('|') }))
    return s.edges
  }
  const middleOf = (e) => (e.mid ??= (() => { const { first, last } = ends(e.h); return from(k.curvePointAtParam(e.h, (first + last) / 2)) })())
  function ends (h) { const p = k.curveParameters(h); return { first: p.first ?? p.start ?? p.uMin, last: p.last ?? p.end ?? p.uMax } }
  function facesOf (s) {
    s.faces ??= k.getSubShapes(s.shape, 'face').map((h, i) => ({ h: pin(h), i, name: s.names[i] }))
    return s.faces
  }
  // (A flat face's true middle. For a round or bent one, the middle of how it's
  // laid out: near enough to know it by, and a hundred times quicker.)
  const kindOf = (f) => (f.kind ??= k.surfaceType(f.h))
  const centerOf = (f) => (f.mid ??= kindOf(f) === 'plane' ? from(k.getSurfaceCenterOfMass(f.h)) : (() => { const uv = k.uvBounds(f.h); return from(k.pointOnSurface(f.h, (uv.uMin + uv.uMax) / 2, (uv.vMin + uv.vMax) / 2)) })())

  const boxOf = (s) => (s.box ??= (() => { const b = k.getBoundingBox(s.shape, { precise: false }); return [b.xmin, b.ymin, b.zmin, b.xmax, b.ymax, b.zmax] })())
  const near = (a, b, slack = 1e-4) => [0, 1, 2].every((i) => a[i] <= b[i + 3] + slack && b[i] <= a[i + 3] + slack)
  const boundsOf = (solids) => solids.map(boxOf).reduce((a, b) => [0, 1, 2, 3, 4, 5].map((i) => (i < 3 ? Math.min : Math.max)(a[i], b[i])), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity])
  function sweepUp (mark) { const now = k.checkpoint(); for (let h = mark; h < now; h++) if (!pinned.has(h)) try { k.release(h) } catch {} }

  return { pinned, hashes, pin, track, solidsOf, plainly, boolean, edgesOf, middleOf, ends, facesOf, kindOf, centerOf, boxOf, near, boundsOf, sweepUp }
}
