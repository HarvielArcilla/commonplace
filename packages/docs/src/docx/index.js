// Word files (.docx, .docm, .dotx), opened as a document and saved back
// into the same file. No DOM code, and nothing in a file is ever run.

import * as Y from 'yjs'
import { Package } from '@commonplace/formats/ooxml'
import { CONTENT_FIELD } from '../index.js'
import { DEFAULT_PAGE, DEFAULT_LOOK } from '../page.js'
import { toY } from '../schema.js'
import { inAndOut, putReview } from '../in-and-out.js'
import { toNodes } from '../units.js'
import { Word } from './read.js'
import { saveDocx as save } from './save.js'

export { saveDocx } from './save.js'

async function read (bytes) {
  const w = await Word.open(bytes)
  return { nodes: toNodes(w.units), page: await w.page(), look: w.look, left: [...w.left], review: { threads: w.comments.threads, suggestions: Object.fromEntries(w.changes) } }
}

export const { open: openDocx, update: updateFromDocx } = inAndOut(read)

// A document (the editor's JSON) as a new Word file: its changes from an
// empty one. review: the comments and suggestions in it (see in-and-out.js).
export async function exportDocx (json, setup, { title = '', look = null, review = null } = {}) {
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
    if (review) putReview(now, review)
  })
  return save(bytes, base, now)
}
