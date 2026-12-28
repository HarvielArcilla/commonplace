// The comments in a Word file, as threads (core/threads.js), and changed
// ones put back. A thread is a comment and the replies to it, which Word
// keeps as comments too, with a list beside them (commentsExtended.xml) of
// which answers which and what's resolved. People in a file are only names,
// so someone's userId here is 'name:Maya Lin'.

import { parseXml, kids, attr, textOf, xmlOf, openTag, withAttrs, splice, esc } from '@commonplace/formats/ooxml'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml'
const W15 = 'http://schemas.microsoft.com/office/word/2012/wordml'
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'

export const personOf = (name) => `name:${name || 'Someone'}`
export const authorOf = (userId) => (String(userId || '').startsWith('name:') ? userId.slice(5) : 'Someone')
// (Word writes the time it was where someone was, and calls it UTC.)
export const timeOf = (date) => { const t = Date.parse(String(date || '').replace(/(Z|[+-]\d\d:\d\d)$/, '')); return Number.isFinite(t) ? t : 0 }
export const dateOf = (at) => { const d = new Date(at || 0); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().replace(/\.\d+Z$/, 'Z') }

const said = (p) => { const walk = (n) => kids(n).map((k) => (k.name === 'w:t' ? textOf(k) : k.name === 'w:tab' ? '\t' : k.name === 'w:br' || k.name === 'w:cr' ? '\n' : ['w:pPr', 'w:rPr', 'w:del'].includes(k.name) ? '' : walk(k))).join(''); return walk(p) }

// { threads, root: Map comment id -> its thread's id, part, extended }
export async function readComments (pkg, rels) {
  const target = (type) => [...rels.values()].find((r) => r.type === type)?.target
  const part = target('comments')
  const xml = part && await pkg.text(part)
  const out = { threads: [], root: new Map(), part: xml ? part : null, extended: target('commentsExtended') || null }
  if (!xml) return out
  const extended = out.extended && await pkg.text(out.extended)
  if (!extended) out.extended = null
  const more = new Map(kids(extended ? parseXml(extended) : null, 'w15:commentEx').map((n) => [attr(n, 'w15:paraId'), { up: attr(n, 'w15:paraIdParent'), done: attr(n, 'w15:done') === '1' }]))
  const list = kids(parseXml(xml), 'w:comment').map((node) => {
    const paras = kids(node, 'w:p')
    return { node, id: attr(node, 'w:id'), para: attr(paras.at(-1), 'w14:paraId'), userId: personOf(attr(node, 'w:author')), at: timeOf(attr(node, 'w:date')), text: paras.map(said).join('\n').trim() }
  })
  const byPara = new Map(list.filter((c) => c.para).map((c) => [c.para, c]))
  const rootOf = (c) => { const seen = new Set(); while (!seen.has(c)) { seen.add(c); const up = byPara.get(more.get(c.para)?.up); if (!up) return c; c = up } return c }
  const threads = new Map()
  for (const c of list) {
    const r = rootOf(c)
    if (!threads.has(r)) threads.set(r, { id: `c${r.id}`, userId: r.userId, at: r.at, resolved: Boolean(more.get(r.para)?.done), messages: [] })
    out.root.set(c.id, `c${r.id}`)
    const m = { id: `c${c.id}`, userId: c.userId, text: c.text, at: c.at }
    if (c === r) threads.get(r).messages.unshift(m); else threads.get(r).messages.push(m)
  }
  out.threads = [...threads.values()]
  return out
}

// What a document says of its threads, in short, to tell if any changed.
export const threadKey = (t) => JSON.stringify([t.resolved, t.messages.map((m) => [m.id, m.text])])

const paraXml = (text, id, first) => text.split('\n').map((l, i, all) => `<w:p${i === all.length - 1 ? ` w14:paraId="${id}" w14:textId="77777777"` : ''}>${first && !i ? '<w:r><w:annotationRef/></w:r>' : ''}${l ? `<w:r><w:t xml:space="preserve">${esc(l)}</w:t></w:r>` : ''}</w:p>`).join('')
const initials = (name) => name.split(/\s+/).map((w) => w[0] || '').join('').slice(0, 3).toUpperCase()

// Makes sure a part can use a name from Word's later versions.
function knowing (xml, names) {
  return xml.replace(/<w:comments\b[^>]*>|<w15:commentsEx\b[^>]*>/, (tag) => {
    const end = tag.endsWith('/>') ? '/>' : '>'
    let open = tag.slice(0, -end.length)
    for (const [prefix, uri] of [['mc', MC], ...names]) if (!open.includes(`xmlns:${prefix}=`)) open += ` xmlns:${prefix}="${uri}"`
    const ignored = /mc:Ignorable="([^"]*)"/.exec(open)
    const want = names.map(([p]) => p).filter((p) => !(ignored?.[1] || '').split(' ').includes(p))
    if (want.length) open = ignored ? open.replace(ignored[0], `mc:Ignorable="${`${ignored[1]} ${want.join(' ')}`.trim()}"`) : `${open} mc:Ignorable="${want.join(' ')}"`
    return open + end
  })
}

// Puts changed threads back. was, is: threads (readThreads) as they were
// and are. Returns what the document itself needs: { gone: comment ids to
// take out, ids: thread id -> its comment's id, replies: [[id, after]] }.
export async function saveComments (pkg, c, was, is) {
  const old = new Map(was.map((t) => [t.id, t]))
  const out = { gone: [], ids: new Map(), replies: [] }
  if (was.length === is.length && is.every((t) => old.has(t.id) && threadKey(old.get(t.id)) === threadKey(t))) return out
  let xml = c.part ? await pkg.text(c.part) : `<w:comments xmlns:w="${W}"></w:comments>`
  let ext = c.extended ? await pkg.text(c.extended) : `<w15:commentsEx xmlns:w15="${W15}"></w15:commentsEx>`
  const root = parseXml(xml)
  const nodes = new Map(kids(root, 'w:comment').map((n) => [`c${attr(n, 'w:id')}`, n]))
  let top = Math.max(0, ...[...nodes.values()].map((n) => Number(attr(n, 'w:id')) || 0))
  const edits = []
  const adds = []
  const paraIds = new Set([...xml.matchAll(/w14:paraId="([^"]*)"/g)].map((m) => m[1]))
  const newPara = (seed) => { let n = 0x10000000 + (seed * 2654435761 % 0x60000000); let id; do id = Math.floor(n++).toString(16).toUpperCase().padStart(8, '0'); while (paraIds.has(id)); paraIds.add(id); return id }
  const exts = parseXml(ext)
  const lines = new Map(kids(exts, 'w15:commentEx').map((n) => [attr(n, 'w15:paraId'), n]))
  const extEdits = []
  const extAdds = []
  const kept = new Set(is.flatMap((t) => t.messages.map((m) => m.id)))
  for (const [id, n] of nodes) {
    if (kept.has(id) || !was.some((t) => t.messages.some((m) => m.id === id))) continue
    edits.push({ from: n.start, to: n.end, text: '' })
    out.gone.push(attr(n, 'w:id'))
    const line = lines.get(attr(kids(n, 'w:p').at(-1), 'w14:paraId'))
    if (line) extEdits.push({ from: line.start, to: line.end, text: '' })
  }
  let more = false // (is the second list needed?)
  for (const t of is) {
    const before = old.get(t.id)
    if (before && threadKey(before) === threadKey(t)) continue
    const texts = new Map((before?.messages || []).map((m) => [m.id, m.text]))
    let first = null
    for (const m of t.messages) {
      const n = nodes.get(m.id)
      let para = n && attr(kids(n, 'w:p').at(-1), 'w14:paraId')
      if (n) {
        const reworded = texts.get(m.id) !== m.text
        const later = !para && (t.messages.length > 1 || t.resolved)
        if (reworded || later) {
          para ||= newPara(Number(attr(n, 'w:id')) + 1)
          const last = kids(n, 'w:p').at(-1)
          edits.push(reworded || !last ? { from: n.start, to: n.end, text: `${openTag(n)}${paraXml(m.text, para, true)}</w:comment>` } : { from: last.start, to: last.empty ? last.end : last.from, text: withAttrs(last.empty ? xmlOf(last) : n.src.slice(last.start, last.from), { 'w14:paraId': para }) })
        }
        if (!first) out.ids.set(t.id, attr(n, 'w:id'))
      } else {
        const id = String(++top)
        para = newPara(top + 7)
        const name = m.guest || authorOf(m.userId)
        adds.push(`<w:comment w:id="${id}" w:author="${esc(name)}"${m.at ? ` w:date="${dateOf(m.at)}"` : ''} w:initials="${esc(initials(name))}">${paraXml(m.text, para, true)}</w:comment>`)
        if (!first) out.ids.set(t.id, id); else out.replies.push([id, first.id])
      }
      const id = n ? attr(n, 'w:id') : String(top)
      const line = lines.get(para)
      const done = t.resolved ? 1 : 0
      if (line) { if (!first && (attr(line, 'w15:done') === '1' ? 1 : 0) !== done) extEdits.push({ from: line.start, to: line.end, text: withAttrs(xmlOf(line), { 'w15:done': done }) }) } else if (para) extAdds.push(`<w15:commentEx w15:paraId="${para}"${first ? ` w15:paraIdParent="${first.para}"` : ''} w15:done="${done}"/>`)
      if (first || done) more = true
      first ||= { id, para }
    }
  }
  if (edits.length || adds.length) {
    xml = splice(xml, edits)
    xml = knowing(adds.length ? xml.replace(/<w:comments\b([^>]*)\/>/, '<w:comments$1></w:comments>').replace('</w:comments>', () => `${adds.join('')}</w:comments>`) : xml, [['w14', W14]])
    if (c.part) pkg.set(c.part, xml)
    else {
      c.part = 'word/comments.xml'
      pkg.setXml(c.part, xml)
      await pkg.declare(c.part, `${TYPE}comments+xml`)
      await pkg.relate(pkg.main, 'comments', 'comments.xml')
    }
  }
  if (extEdits.length || (extAdds.length && (more || c.extended))) {
    ext = splice(ext, extEdits)
    if (extAdds.length) ext = ext.replace(/<w15:commentsEx\b([^>]*)\/>/, '<w15:commentsEx$1></w15:commentsEx>').replace('</w15:commentsEx>', () => `${extAdds.join('')}</w15:commentsEx>`)
    if (c.extended) pkg.set(c.extended, ext)
    else {
      c.extended = 'word/commentsExtended.xml'
      pkg.setXml(c.extended, knowing(ext, [['w15', W15]]))
      await pkg.declare(c.extended, `${TYPE}commentsExtended+xml`)
      await pkg.relate(pkg.main, 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended', 'commentsExtended.xml')
    }
  }
  return out
}

const REF = (id) => `<w:r><w:commentReference w:id="${id}"/></w:r>`
export const rangeStart = (id) => `<w:commentRangeStart w:id="${id}"/>`
export const rangeEnd = (id) => `<w:commentRangeEnd w:id="${id}"/>${REF(id)}`

// The document's own marks for comments that are gone, and for replies
// (which go wherever what they answer does).
// moved: ones with new marks, whose old ones may still be about.
export function markReplies (xml, { gone, replies, moved }) {
  for (const id of moved) {
    const only = (tag, last) => { const all = [...xml.matchAll(new RegExp(`<w:${tag}\\b[^>]*?w:id="${id}"[^>]*?/>`, 'g'))]; const keep = last ? all.length - 1 : 0; xml = splice(xml, all.filter((_m, i) => i !== keep).map((m) => ({ from: m.index, to: m.index + m[0].length, text: '' }))) }
    only('commentRangeStart')
    only('commentRangeEnd', true)
    only('commentReference', true)
  }

  for (const id of gone) {
    const at = `\\b[^>]*?w:id="${id}"[^>]*?`
    xml = xml.replace(new RegExp(`<w:commentRange(?:Start|End)${at}/>`, 'g'), '')
      .replace(new RegExp(`<w:r(?:\\s[^>]*)?>(?:<w:rPr>(?:(?!</w:rPr>)[\\s\\S])*</w:rPr>)?<w:commentReference${at}/></w:r>`, 'g'), '')
      .replace(new RegExp(`<w:commentReference${at}/>`, 'g'), '')
  }
  for (const [id, after] of replies) {
    xml = xml.replace(new RegExp(`<w:commentRangeStart\\b[^>]*?w:id="${after}"[^>]*?/>`), (m) => m + rangeStart(id))
      .replace(new RegExp(`<w:commentReference\\b[^>]*?w:id="${after}"[^>]*?/>(?:(?!</w:r>)[\\s\\S])*</w:r>`), (m) => m + rangeEnd(id))
  }
  return xml
}

