// .odp export for commonSlides (runs in the background process): each slide
// as a page of text boxes, shapes and pictures, with its background and
// speaker notes. Slides are 960 x 540 units, written as 13.333 x 7.5 inches
// (so one unit is one point and font sizes carry over as they are).

import { writeOdf, escapeXml, NS } from '@commonplace/core/odf'
import { slideIds, readSlide, paragraphs, theme, WIDTH, HEIGHT } from './model.js'

const IN = 13.333 / WIDTH
const inch = (v) => `${(v * IN).toFixed(3)}in`
const firstFont = (stack) => String(stack).split(',')[0].trim().replace(/^["']|["']$/g, '')

export async function exportOdp (ydoc, { title = 'Presentation' } = {}) {
  const t = theme(ydoc)
  const ctx = { styles: new Map(), pictures: {} }
  const style = (family, props) => {
    const key = `${family}|${props}`
    if (!ctx.styles.has(key)) ctx.styles.set(key, { name: `${family[0]}${ctx.styles.size + 1}`, family, props })
    return ctx.styles.get(key).name
  }
  const pages = slideIds(ydoc).map((id, n) => {
    const s = readSlide(ydoc, id)
    const bg = style('drawing-page', `<style:drawing-page-properties draw:fill="solid" draw:fill-color="${s.bg || '#ffffff'}" presentation:background-visible="true"/>`)
    const shapes = s.elements.map((el) => elementXml(el, t, style, ctx)).join('')
    const notes = s.notes ? `<presentation:notes><draw:page-thumbnail draw:page-number="${n + 1}" svg:x="1in" svg:y="0.8in" svg:width="6in" svg:height="3.4in"/><draw:frame presentation:class="notes" svg:x="1in" svg:y="4.6in" svg:width="6.5in" svg:height="5in"><draw:text-box>${s.notes.split('\n').map((l) => `<text:p>${escapeXml(l)}</text:p>`).join('')}</draw:text-box></draw:frame></presentation:notes>` : ''
    return `<draw:page draw:name="Slide ${n + 1}" draw:style-name="${bg}" draw:master-page-name="Default">${shapes}${notes}</draw:page>`
  })
  const auto = [...ctx.styles.values()].map((s) => `<style:style style:name="${s.name}" style:family="${s.family}">${s.props}</style:style>`).join('')
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3"><office:automatic-styles>${auto}${LISTS}</office:automatic-styles><office:body><office:presentation>${pages.join('') || '<draw:page draw:name="Slide 1" draw:master-page-name="Default"/>'}</office:presentation></office:body></office:document-content>`
  const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS} office:version="1.3"><office:styles><style:default-style style:family="graphic"><style:text-properties fo:font-family="'${escapeXml(firstFont(t.font))}'" fo:color="${t.fg || '#1f2430'}"/></style:default-style></office:styles><office:automatic-styles><style:page-layout style:name="PM"><style:page-layout-properties fo:margin-top="0in" fo:margin-bottom="0in" fo:margin-left="0in" fo:margin-right="0in" fo:page-width="${inch(WIDTH)}" fo:page-height="${inch(HEIGHT)}" style:print-orientation="landscape"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Default" style:page-layout-name="PM"/></office:master-styles></office:document-styles>`
  return writeOdf('odp', { content, styles, files: ctx.pictures, title })
}

const LISTS = '<text:list-style style:name="LB"><text:list-level-style-bullet text:level="1" text:bullet-char="•"><style:list-level-properties text:space-before="0in" text:min-label-width="0.25in"/></text:list-level-style-bullet></text:list-style><text:list-style style:name="LN"><text:list-level-style-number text:level="1" style:num-suffix="." style:num-format="1"><style:list-level-properties text:space-before="0in" text:min-label-width="0.3in"/></text:list-level-style-number></text:list-style>'

function elementXml (el, t, style, ctx) {
  const at = `svg:x="${inch(el.x)}" svg:y="${inch(el.y)}" svg:width="${inch(el.w)}" svg:height="${inch(el.h)}"`
  if (el.type === 'kept' && !el.src) return ''
  if (el.type === 'image' || el.type === 'kept') {
    // (Pictures are data URLs of the kinds the slide editor takes.)
    const m = /^data:image\/(png|jpeg|gif|webp);base64,(.+)$/s.exec(el.src || '')
    if (!m) return ''
    const name = `Pictures/${Object.keys(ctx.pictures).length + 1}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`
    ctx.pictures[name] = Buffer.from(m[2], 'base64')
    return `<draw:frame ${at}><draw:image xlink:href="${name}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${el.alt ? `<svg:title>${escapeXml(el.alt)}</svg:title>` : ''}</draw:frame>`
  }
  const valign = el.valign === 'middle' ? 'middle' : el.valign === 'bottom' ? 'bottom' : 'top'
  const fg = el.color || (el.role === 'title' ? t.title : t.fg) || '#1f2430'
  const text = textXml(el, fg, style)
  if (el.type === 'shape') {
    const gr = style('graphic', `<style:graphic-properties draw:fill="${el.fill ? 'solid' : 'none'}"${el.fill ? ` draw:fill-color="${el.fill}"` : ''} draw:stroke="${el.stroke ? 'solid' : 'none'}"${el.stroke ? ` svg:stroke-color="${el.stroke}"` : ''} draw:textarea-vertical-align="${valign}" fo:padding="0.08in"/>`)
    const kind = el.shape === 'ellipse' ? 'ellipse' : el.shape === 'round' ? 'round-rectangle' : 'rectangle'
    return `<draw:custom-shape draw:style-name="${gr}" ${at}>${text}<draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:type="${kind}"/></draw:custom-shape>`
  }
  const gr = style('graphic', `<style:graphic-properties draw:fill="none" draw:stroke="none" draw:textarea-vertical-align="${valign}" fo:padding="0.08in" draw:auto-grow-height="false"/>`)
  return `<draw:frame draw:style-name="${gr}"${el.role === 'title' ? ' presentation:class="title"' : ''} ${at}><draw:text-box>${text}</draw:text-box></draw:frame>`
}

function textXml (el, fg, style) {
  const align = { left: 'start', center: 'center', right: 'end' }[el.align] || 'start'
  const para = style('paragraph', `<style:paragraph-properties fo:text-align="${align}"/><style:text-properties fo:font-size="${el.size || 20}pt" fo:color="${fg}"${el.bold ? ' fo:font-weight="bold"' : ''}/>`)
  let out = ''
  let list = null
  for (const p of paragraphs(el.text)) {
    const runs = p.runs.map((r) => {
      const props = [r.bold && 'fo:font-weight="bold"', r.italic && 'fo:font-style="italic"', r.underline && 'style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"', r.color && `fo:color="${r.color}"`, r.size && `fo:font-size="${r.size}pt"`].filter(Boolean).join(' ')
      const body = escapeXml(r.text).replace(/\n/g, '<text:line-break/>')
      return props ? `<text:span text:style-name="${style('text', `<style:text-properties ${props}/>`)}">${body}</text:span>` : body
    }).join('')
    const line = `<text:p text:style-name="${para}">${runs}</text:p>`
    const kind = p.bullet === 'number' ? 'LN' : p.bullet ? 'LB' : null
    if (kind !== list) { if (list) out += '</text:list>'; if (kind) out += `<text:list text:style-name="${kind}">`; list = kind }
    out += kind ? `<text:list-item>${line}</text:list-item>` : line
  }
  if (list) out += '</text:list>'
  return out || `<text:p text:style-name="${para}"/>`
}
