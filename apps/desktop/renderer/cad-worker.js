// Runs OpenCascade (occt-import-js) on one CAD file, off the window's own
// thread: { reader: its WebAssembly, bytes, read: which kind } in, the
// triangles out.

/* global importScripts, occtimportjs */
importScripts('occt-import-js.js')

self.onmessage = async ({ data: { reader, bytes, read } }) => {
  const occt = await occtimportjs({ wasmBinary: reader })
  const got = occt[read](bytes, { linearUnit: 'millimeter' })
  const meshes = (got.meshes || []).map((m) => ({
    color: m.color || null,
    position: new Float32Array(m.attributes.position.array),
    normal: m.attributes.normal ? new Float32Array(m.attributes.normal.array) : null,
    index: new Uint32Array(m.index.array)
  }))
  self.postMessage({ success: got.success, meshes }, meshes.flatMap((m) => [m.position.buffer, m.index.buffer]))
}
