// OpenDocument text files (.odt, .ott), opened as a document and saved
// back into the same file. No DOM code, and nothing in a file is ever run.

import * as Y from 'yjs'
import { blankOdf, esc } from '@commonplace/formats/odf'
import { CONTENT_FIELD } from '../index.js'
import { DEFAULT_PAGE, DEFAULT_LOOK, pageInches } from '../page.js'
import { toY } from '../schema.js'
import { inAndOut } from '../in-and-out.js'
import { toNodes } from '../units.js'
import { Text } from './read.js'
import { saveOdt, unfoldBreaks } from './save.js'

export { saveOdt }

async function read (bytes) {
  const w = await Text.open(bytes)
  return { nodes: toNodes(unfoldBreaks(w.units)), page: w.setup, look: w.look, left: [...w.left] }
}

export const { open: openOdt, update: updateFromOdt } = inAndOut(read)

// A document (the editor's JSON) as a new OpenDocument file: its changes
// from an empty one.
export async function exportOdt (json, setup, { title = '', look = null } = {}) {
  const L = look || DEFAULT_LOOK
  const { width, height } = pageInches(DEFAULT_PAGE)
  const text = (l) => `<style:text-properties fo:font-family="${esc(`'${l.font}'`)}" fo:font-size="${l.size}pt"${l.bold ? ' fo:font-weight="bold"' : ''}${l.italic ? ' fo:font-style="italic"' : ''}${l.color ? ` fo:color="#${l.color.toLowerCase()}"` : ''}/>`
  const space = (l, more = '') => `<style:paragraph-properties fo:margin-top="${l.before}pt" fo:margin-bottom="${l.after}pt" fo:line-height="${Math.round(l.line * 100)}%"${more}/>`
  const styles = `<office:styles><style:style style:name="Standard" style:family="paragraph" style:class="text">${space(L.p)}${text(L.p)}</style:style>${[1, 2, 3].map((n) => `<style:style style:name="Heading_20_${n}" style:display-name="Heading ${n}" style:family="paragraph" style:parent-style-name="Standard" style:next-style-name="Standard" style:default-outline-level="${n}">${space(L[`h${n}`], ' fo:keep-with-next="always"')}${text(L[`h${n}`])}</style:style>`).join('')}</office:styles><office:automatic-styles><style:page-layout style:name="PL"><style:page-layout-properties fo:page-width="${width}in" fo:page-height="${height}in" style:print-orientation="portrait" fo:margin-top="1in" fo:margin-bottom="1in" fo:margin-left="1in" fo:margin-right="1in"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="PL"/></office:master-styles>`
  const bytes = await blankOdf('odt', { title, styles, content: '<office:automatic-styles></office:automatic-styles><office:body><office:text></office:text></office:body>' })
  const base = new Y.Doc()
  await openOdt(base, bytes)
  const now = new Y.Doc()
  now.transact(() => {
    now.getXmlFragment(CONTENT_FIELD).insert(0, toY(json?.content?.length ? json.content : [{ type: 'paragraph' }]))
    now.getMap('page').set('setup', { ...DEFAULT_PAGE, ...setup })
  })
  return saveOdt(bytes, base, now)
}
