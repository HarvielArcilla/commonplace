// Models as files other programs take. Meshes are what build.js draws:
// parts of { positions, indices }, in millimeters. (STEP is the kernel's own.)

import JSZip from 'jszip'

const HEAD = 80

// .stl, for 3D printing: just the triangles.
export function stl (parts) {
  const count = parts.reduce((n, p) => n + p.indices.length / 3, 0)
  const out = new Uint8Array(HEAD + 4 + count * 50)
  out.set(new TextEncoder().encode('made with commonplace').slice(0, HEAD))
  const view = new DataView(out.buffer)
  view.setUint32(HEAD, count, true)
  let at = HEAD + 4
  for (const { positions: p, indices } of parts) {
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3]
      const [ux, uy, uz, vx, vy, vz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2], p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
      const l = Math.hypot(...n) || 1
      for (const v of [n[0] / l, n[1] / l, n[2] / l, p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]]) { view.setFloat32(at, v, true); at += 4 }
      at += 2
    }
  }
  return out
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// Corners in the same place as one: a printer wants to know the skin is
// closed, and each face came with corners of its own.
export function welded ({ positions, indices }) {
  const at = new Map()
  const points = []
  const to = new Uint32Array(positions.length / 3)
  for (let i = 0; i < to.length; i++) {
    const p = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]].map((n) => Math.round(n * 1e4) / 1e4)
    const key = p.join()
    if (!at.has(key)) { at.set(key, points.length); points.push(p) }
    to[i] = at.get(key)
  }
  const triangles = []
  for (let i = 0; i < indices.length; i += 3) { const t = [to[indices[i]], to[indices[i + 1]], to[indices[i + 2]]]; if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) triangles.push(t) }
  return { points, triangles }
}

// .3mf: what newer printers' programs like best. Bodies stay apart, with
// their names and colors. bodies: [{ name, color, parts }].
export async function threeMf (bodies) {
  const colors = [...new Set(bodies.map((b) => b.color || '#c9c6bd'))]
  const objects = bodies.map((b, i) => {
    let [verts, tris, n] = ['', '', 0]
    for (const part of b.parts) {
      const { points, triangles } = welded(part)
      verts += points.map((p) => `<vertex x="${p[0]}" y="${p[1]}" z="${p[2]}"/>`).join('')
      const from = n
      tris += triangles.map((t) => `<triangle v1="${t[0] + from}" v2="${t[1] + from}" v3="${t[2] + from}"/>`).join('')
      n += points.length
    }
    return `<object id="${i + 2}" type="model" name="${esc(b.name)}" pid="1" pindex="${colors.indexOf(b.color || '#c9c6bd')}"><mesh><vertices>${verts}</vertices><triangles>${tris}</triangles></mesh></object>`
  })
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>')
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')
  zip.file('3D/3dmodel.model', `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">${colors.map((c) => `<base name="${c}" displaycolor="${c.toUpperCase()}FF"/>`).join('')}</basematerials>${objects.join('')}</resources><build>${bodies.map((_, i) => `<item objectid="${i + 2}"/>`).join('')}</build></model>`)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

// .obj: for programs that draw pictures of things.
export function obj (bodies) {
  let [out, n] = ['# made with commonplace\n', 1]
  for (const b of bodies) {
    out += `o ${b.name.replace(/\s+/g, '_')}\n`
    for (const part of b.parts) {
      const { points, triangles } = welded(part)
      out += points.map((p) => `v ${p.join(' ')}\n`).join('') + triangles.map((t) => `f ${t.map((v) => v + n).join(' ')}\n`).join('')
      n += points.length
    }
  }
  return out
}
