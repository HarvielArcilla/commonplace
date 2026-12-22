// OpenDocument presentations (.odp, .otp), opened as a presentation and
// saved back into the same file.

import { orDamaged } from '@commonplace/formats/damaged'
import * as Y from 'yjs'
import { blankOdf, esc, fromPx } from '@commonplace/formats/odf'
import { WIDTH, HEIGHT, theme } from '../model.js'
import { fill } from '../fill.js'
import { Odp } from './read.js'
import { saveOdp } from './save.js'

export { saveOdp }

// Fills an empty presentation from a file. Returns { slides, left }: what
// has been left out of sight, in words.
export const openOdp = orDamaged(async (ydoc, bytes) => {
  const d = await Odp.open(bytes)
  fill(ydoc, d)
  return { slides: d.slides.length, left: [...d.left] }
})

export async function updateFromOdp (ydoc, bytes) { fill(ydoc, await Odp.open(bytes)) }

// A presentation as a new OpenDocument file: its changes from an empty one.
export async function exportOdp (ydoc, { title = '' } = {}) {
  const t = theme(ydoc)
  const font = String(t.font).split(',')[0].trim().replace(/^["']|["']$/g, '')
  const text = `<style:text-properties fo:font-family="${esc(`'${font}'`)}" fo:font-size="18pt" fo:color="${t.fg}"/>`
  // (One unit here is a point there, so sizes carry over as they are.)
  const styles = `<office:styles><style:default-style style:family="graphic">${text}</style:default-style><style:style style:name="standard" style:family="graphic"><style:graphic-properties draw:fill="none" draw:stroke="none"/>${text}</style:style><style:style style:name="Default-title" style:family="presentation"><style:graphic-properties draw:fill="none" draw:stroke="none"/>${text}</style:style><style:style style:name="Default-outline1" style:family="presentation"><style:graphic-properties draw:fill="none" draw:stroke="none"/>${text}</style:style></office:styles><office:automatic-styles><style:page-layout style:name="PM"><style:page-layout-properties fo:margin-top="0in" fo:margin-bottom="0in" fo:margin-left="0in" fo:margin-right="0in" fo:page-width="${fromPx(WIDTH * 96 / 72)}" fo:page-height="${fromPx(HEIGHT * 96 / 72)}" style:print-orientation="landscape"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Default" style:page-layout-name="PM"/></office:master-styles>`
  const bytes = await blankOdf('odp', { title, styles, content: '<office:automatic-styles></office:automatic-styles><office:body><office:presentation><draw:page draw:name="empty" draw:master-page-name="Default"></draw:page></office:presentation></office:body>' })
  const base = new Y.Doc()
  await openOdp(base, bytes)
  return saveOdp(bytes, base, ydoc)
}
