// An empty PowerPoint file in a deck's own font and colors, for exporting:
// a theme, a master and four layouts (a title, a title and text, a section
// header, a blank), and one slide, which the export replaces.

import { Package, esc } from '@commonplace/formats/ooxml'
import { LAYOUTS, theme as deckOf } from '../model.js'

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.'
const EMU = 12700 // a slide here is 960 x 540 points
const hex = (c) => String(c).replace('#', '').toUpperCase()

export async function blankPptx (ydoc, title) {
  const t = deckOf(ydoc)
  const face = esc(t.font.split(',')[0].trim().replace(/^["']|["']$/g, ''))
  const pkg = await Package.make('ppt/presentation.xml', `${TYPE}presentation.main+xml`)
  const color = (name, v) => `<a:${name}><a:srgbClr val="${hex(v)}"/></a:${name}>`
  const font = (which) => `<a:${which}Font><a:latin typeface="${face}"/><a:ea typeface=""/><a:cs typeface=""/></a:${which}Font>`
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  pkg.setXml('ppt/theme/theme1.xml', `<a:theme ${NS} name="commonplace"><a:themeElements><a:clrScheme name="commonplace">${color('dk1', t.fg)}${color('lt1', '#ffffff')}${color('dk2', t.title)}${color('lt2', '#f3f1ea')}${['#284b8c', '#2f6b4f', '#b4532a', '#8a5a14', '#6b4f8a', '#3b6f8f'].map((c, i) => color(`accent${i + 1}`, i ? c : t.accent)).join('')}${color('hlink', '#284b8c')}${color('folHlink', '#6b4f8a')}</a:clrScheme><a:fontScheme name="commonplace">${font('major')}${font('minor')}</a:fontScheme><a:fmtScheme name="commonplace"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${[6350, 12700, 19050].map((w) => `<a:ln w="${w}">${fill}</a:ln>`).join('')}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`)
  await pkg.declare('ppt/theme/theme1.xml', 'application/vnd.openxmlformats-officedocument.theme+xml')

  const start = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>'
  const place = (id, name, ph, e) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${e.x * EMU}" y="${e.y * EMU}"/><a:ext cx="${e.w * EMU}" cy="${e.h * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr anchor="${{ top: 't', middle: 'ctr', bottom: 'b' }[e.valign]}"/><a:lstStyle><a:lvl1pPr algn="${e.align === 'center' ? 'ctr' : 'l'}"${e.role === 'body' && !e.bullets ? ' marL="0" indent="0"' : ''}>${e.role === 'body' && !e.bullets ? '<a:buNone/>' : ''}<a:defRPr sz="${e.size * 100}"/></a:lvl1pPr></a:lstStyle><a:p><a:r><a:rPr lang="en-US"/><a:t>Click to add ${e.role === 'title' ? 'a title' : 'text'}</a:t></a:r></a:p></p:txBody></p:sp>`
  const [head, body] = LAYOUTS.content.elements
  const level = (n) => `<a:lvl${n + 1}pPr marL="${285750 + n * 457200}" indent="-285750" algn="l"><a:spcBef><a:spcPts val="600"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="${[2200, 2000, 1800, 1600, 1600][n]}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${n + 1}pPr>`
  const layouts = [
    ['title', 'Title slide', LAYOUTS.title.elements, ['type="ctrTitle"', 'type="subTitle" idx="1"']],
    ['obj', 'Title and text', LAYOUTS.content.elements, ['type="title"', 'idx="1"']],
    ['secHead', 'Section header', LAYOUTS.section.elements, ['type="title"']],
    ['blank', 'Blank', [], []]
  ]
  const master = 'ppt/slideMasters/slideMaster1.xml'
  pkg.setXml(master, `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${start}${place(2, 'Title', 'type="title"', head)}${place(3, 'Text', 'type="body" idx="1"', body)}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${layouts.map((_l, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:buNone/><a:defRPr sz="3400" b="1"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${[0, 1, 2, 3, 4].map(level).join('')}</p:bodyStyle><p:otherStyle><a:lvl1pPr algn="l"><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`)
  await pkg.declare(master, `${TYPE}slideMaster+xml`)
  await pkg.relate(master, 'theme', '../theme/theme1.xml')
  for (const [i, [type, name, els, phs]] of layouts.entries()) {
    const path = `ppt/slideLayouts/slideLayout${i + 1}.xml`
    pkg.setXml(path, `<p:sldLayout ${NS} type="${type}" preserve="1"><p:cSld name="${name}"><p:spTree>${start}${els.map((e, n) => place(n + 2, e.role === 'title' ? 'Title' : 'Text', phs[n], e)).join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`)
    await pkg.declare(path, `${TYPE}slideLayout+xml`)
    await pkg.relate(path, 'slideMaster', '../slideMasters/slideMaster1.xml')
    await pkg.relate(master, 'slideLayout', `../slideLayouts/slideLayout${i + 1}.xml`)
  }
  const slide = 'ppt/slides/blank.xml'
  pkg.setXml(slide, `<p:sld ${NS}><p:cSld><p:spTree>${start}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`)
  await pkg.declare(slide, `${TYPE}slide+xml`)
  await pkg.relate(slide, 'slideLayout', '../slideLayouts/slideLayout4.xml')
  const m = await pkg.relate(pkg.main, 'slideMaster', 'slideMasters/slideMaster1.xml')
  const s = await pkg.relate(pkg.main, 'slide', 'slides/blank.xml')
  await pkg.relate(pkg.main, 'theme', 'theme/theme1.xml')
  pkg.setXml(pkg.main, `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${m}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${s}"/></p:sldIdLst><p:sldSz cx="${960 * EMU}" cy="${540 * EMU}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`)
  if (title) {
    pkg.setXml('docProps/core.xml', `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title><dc:creator>commonplace</dc:creator></cp:coreProperties>`)
    await pkg.declare('docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml')
    await pkg.relate('', 'metadata/core-properties', 'docProps/core.xml')
  }
  return pkg.toBuffer()
}
