// Word files (.docx, .docm, .dotx), opened as a document and saved back
// into the same file. No DOM code, and nothing in a file is ever run.

import * as Y from 'yjs'
import { diffArrays } from 'diff'
import { updateYFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import { Package } from '@commonplace/formats/ooxml'
import { CONTENT_FIELD } from '../index.js'
import { DEFAULT_PAGE, DEFAULT_LOOK } from '../page.js'
import { schemaOf, toY } from '../schema.js'
import { Word, toNodes } from './read.js'
import { saveDocx as save } from './save.js'

export { saveDocx } from './save.js'

async function read (bytes) {
  const w = await Word.open(bytes)
  const nodes = toNodes(w.units)
  // (The editor always has an empty line to type on at the end.)
  if (!nodes.length || nodes.at(-1).type !== 'paragraph') nodes.push({ type: 'paragraph' })
  schemaOf().nodeFromJSON({ type: 'doc', content: nodes }).check()
  return { nodes, page: await w.page(), look: w.look, left: [...w.left] }
}

// Fills an empty document from a file. Returns { left }: what's in the
// file and not shown, in words.
export async function openDocx (ydoc, bytes) {
  const { nodes, page, look, left } = await read(bytes)
  ydoc.transact(() => {
    ydoc.getXmlFragment(CONTENT_FIELD).insert(0, toY(nodes))
    ydoc.getMap('page').set('setup', page)
    ydoc.getMap('page').set('look', look)
  })
  return { left }
}

// Makes a document say what a newer version of its file says, changing
// only what's different.
export async function updateFromDocx (ydoc, bytes) {
  const { nodes, page, look } = await read(bytes)
  const schema = schemaOf()
  const plain = (n) => JSON.stringify(n)
  ydoc.transact(() => {
    const frag = ydoc.getXmlFragment(CONTENT_FIELD)
    const next = schema.nodeFromJSON({ type: 'doc', content: nodes })
    const want = next.toJSON().content
    const have = schema.nodeFromJSON({ type: 'doc', content: yXmlFragmentToProsemirrorJSON(frag).content || [] }).toJSON().content || []
    const parts = diffArrays(have.map(plain), want.map(plain))
    const hunks = []
    let i = 0
    let j = 0
    let open = null
    for (const p of parts) {
      if (!p.added && !p.removed) { i += p.count; j += p.count; open = null; continue }
      if (!open) hunks.push(open = { at: i, gone: 0, from: j, come: 0 })
      if (p.removed) { open.gone += p.count; i += p.count } else { open.come += p.count; j += p.count }
    }
    for (const h of hunks.reverse()) {
      // One for one where they're the same kind of thing, words in place.
      const both = Math.min(h.gone, h.come)
      if (h.gone > both) frag.delete(h.at + both, h.gone - both)
      if (h.come > both) frag.insert(h.at + both, toY(want.slice(h.from + both, h.from + h.come)))
      for (let k = both - 1; k >= 0; k--) {
        const el = frag.get(h.at + k)
        const node = next.child(h.from + k)
        if (el.nodeName === node.type.name) updateYFragment(ydoc, el, node, { mapping: new Map(), isOMark: new Map() })
        else { frag.delete(h.at + k, 1); frag.insert(h.at + k, toY([want[h.from + k]])) }
      }
    }
    const map = ydoc.getMap('page')
    if (JSON.stringify(map.get('setup')) !== JSON.stringify(page)) map.set('setup', page)
    if (JSON.stringify(map.get('look')) !== JSON.stringify(look)) map.set('look', look)
  })
}

// A document (the editor's JSON) as a new Word file: its changes from an
// empty one.
export async function exportDocx (json, setup, { title = '', look = null } = {}) {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
  const pkg = await Package.make('word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml')
  pkg.setXml('word/document.xml', `<w:document ${W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`)
  const L = look || DEFAULT_LOOK
  const rPr = (l) => `<w:rPr><w:rFonts w:ascii="${l.font}" w:hAnsi="${l.font}" w:cs="${l.font}"/>${l.bold ? '<w:b/>' : ''}${l.italic ? '<w:i/>' : ''}${l.color ? `<w:color w:val="${l.color}"/>` : ''}<w:sz w:val="${l.size * 2}"/><w:szCs w:val="${l.size * 2}"/></w:rPr>`
  const space = (l) => `<w:spacing w:before="${Math.round(l.before * 20)}" w:after="${Math.round(l.after * 20)}" w:line="${Math.round(l.line * 240)}" w:lineRule="auto"/>`
  pkg.setXml('word/styles.xml', `<w:styles ${W}><w:docDefaults><w:rPrDefault>${rPr(L.p)}</w:rPrDefault><w:pPrDefault><w:pPr>${space(L.p)}</w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${[1, 2, 3].map((n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/>${space(L[`h${n}`])}<w:outlineLvl w:val="${n - 1}"/></w:pPr>${rPr(L[`h${n}`])}</w:style>`).join('')}</w:styles>`)
  await pkg.declare('word/styles.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml')
  await pkg.relate(pkg.main, 'styles', 'styles.xml')
  if (title) {
    const esc = title.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    pkg.setXml('docProps/core.xml', `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc}</dc:title><dc:creator>commonplace</dc:creator></cp:coreProperties>`)
    await pkg.declare('docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml')
    await pkg.relate('', 'metadata/core-properties', 'docProps/core.xml')
  }
  const bytes = await pkg.toBuffer()
  const base = new Y.Doc()
  await openDocx(base, bytes)
  const now = new Y.Doc()
  now.transact(() => {
    now.getXmlFragment(CONTENT_FIELD).insert(0, toY(json?.content?.length ? json.content : [{ type: 'paragraph' }]))
    now.getMap('page').set('setup', { ...DEFAULT_PAGE, ...setup })
  })
  return save(bytes, base, now)
}
