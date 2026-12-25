// A dashboard, on top of its Y.Doc. No DOM code.
//
//   ydoc.getMap('dash')         width of its page and the like: { wide }
//   ydoc.getMap('dash.tiles')   '<tile>.<field>': value (core/fields.js):
//                                 kind    'chart' | 'number' | 'table' | 'words' | 'filter'
//                                 x, y, w, h   where it was put (grid.js)
//                                 title
//                                 from    { file, name, part }: what it reads (rows.js)
//                                 ask     what it asks of it (query.js)
//                                 look    how a chart is drawn: { type, stack }
//                                 words   a 'words' tile's Markdown
//                                 column  the name of the column a 'filter' sets
//   ydoc.getMap('dash.shown')   tile -> { sig, at, answer, trend }: what it came to,
//                               for people who don't have the file it reads.
//                               Written by whoever can change the dashboard and
//                               sees something else; the last one counts.
//
// What's chosen in a filter is each person's own, and isn't kept here.

import { $t } from '@commonplace/words'
import { gather, put, drop } from '@commonplace/core/fields'
import { newId } from '@commonplace/core/ids'
import { STEPS } from './query.js'
import { roomFor, fitted } from './grid.js'

export const DASH = 'dash'
export const TILES = 'dash.tiles'
export const SHOWN = 'dash.shown'
export const ROOTS = [DASH, TILES]

export const KINDS = { chart: $t('Chart'), number: $t('Number'), table: $t('Table'), words: 'Words', filter: $t('Filter') }
const SIZES = { chart: [6, 6], number: [3, 4], table: [6, 6], words: [6, 3], filter: [3, 3] }
export const MOST_TILES = 100

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const text = (v, most) => String(v ?? '').slice(0, most)

// [{ id, kind, x, y, w, h, title, from, ask, look, words, column }]
export function readTiles (ydoc) {
  const out = []
  for (const [id, t] of gather(ydoc.getMap(TILES), 'kind')) {
    if (!KINDS[t.kind]) continue
    out.push({ id, kind: t.kind, ...fitted(t), title: text(t.title, 200), from: isObject(t.from) && typeof t.from.file === 'string' ? t.from : null, ask: isObject(t.ask) ? t.ask : {}, look: isObject(t.look) ? t.look : {}, words: text(t.words, 20000), column: text(t.column, 200) })
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1)).slice(0, MOST_TILES)
}

export function addTile (ydoc, kind, fields = {}) {
  const id = newId()
  const [w, h] = SIZES[kind]
  ydoc.transact(() => put(ydoc.getMap(TILES), id, { ...roomFor(readTiles(ydoc), w, h), w, h, ...fields, kind }))
  return id
}

export const updateTile = (ydoc, id, patch) => ydoc.transact(() => put(ydoc.getMap(TILES), id, patch))

export function deleteTile (ydoc, id) {
  ydoc.transact(() => { drop(ydoc.getMap(TILES), id); ydoc.getMap(SHOWN).delete(id) })
}

export function copyTile (ydoc, id) {
  const t = readTiles(ydoc).find((x) => x.id === id)
  if (!t) return null
  const { id: _, kind, ...rest } = t
  return addTile(ydoc, kind, { ...rest, ...roomFor(readTiles(ydoc), t.w, t.h) })
}

// ---- what each came to, for those without its file ------------------------------------

const MOST_KEPT = 200e3 // letters

// (Somebody else's computer may have written it, so only what's understood is
// read.) { sig, at, answer, trend }
export function readShown (ydoc, id) {
  const s = ydoc.getMap(SHOWN).get(id)
  if (!isObject(s) || !isObject(s.answer)) return null
  const answer = cleanAnswer(s.answer)
  return answer && { sig: text(s.sig, 200), at: Number(s.at) || 0, answer, trend: cleanTrend(s.trend) }
}
const list = (v, most = 500) => (Array.isArray(v) ? v.slice(0, most) : [])
const plain = (v) => (typeof v === 'string' ? v.slice(0, 2000) : typeof v === 'boolean' || Number.isFinite(v) ? v : null)
const number = (v) => (Number.isFinite(v) ? v : null)
const styled = (s) => (isObject(s) ? Object.fromEntries(['nf', 'dp', 'cur', 'fmt'].filter((k) => ['string', 'number'].includes(typeof s[k])).map((k) => [k, s[k]])) : null)
function cleanAnswer (a) {
  if (Array.isArray(a.rows)) {
    const cols = list(a.cols, 20).filter(isObject).map((c) => ({ name: text(c.name, 200), kind: text(c.kind, 10), style: styled(c.style) }))
    return { cols, rows: list(a.rows, 200).map((r) => cols.map((_, i) => plain(r?.[i]))), more: number(a.more) || 0 }
  }
  if (!Array.isArray(a.total)) return null
  const labels = list(a.labels).map((l) => text(l, 200))
  return {
    keys: list(a.keys).map((k) => text(k, 200)),
    labels,
    series: list(a.series, 6).filter(isObject).map((s) => ({ key: text(s.key, 200), name: text(s.name, 200), values: labels.map((_, i) => number(s.values?.[i])), style: styled(s.style) })),
    total: list(a.total, 4).map(plain),
    totals: list(a.total, 4).map((_, i) => ({ name: text(a.totals?.[i]?.name, 200), style: styled(a.totals?.[i]?.style) })),
    by: text(a.by, 200),
    step: STEPS[a.step] ? a.step : null
  }
}
const cleanTrend = (t) => (isObject(t) && STEPS[t.step] ? { now: number(t.now), before: number(t.before), line: list(t.line, 60).map(number), step: t.step } : null)


// Returns true if it was kept (it's different, and not too big).
export function keepShown (ydoc, id, sig, { answer, trend = null }) {
  if (readShown(ydoc, id)?.sig === sig || !ydoc.getMap(TILES).has(`${id}.kind`)) return false
  if (JSON.stringify([answer, trend]).length > MOST_KEPT) return false
  ydoc.transact(() => ydoc.getMap(SHOWN).set(id, { sig, at: Date.now(), answer, trend }))
  return true
}

export const wide = (ydoc) => ydoc.getMap(DASH).get('wide') === true
export const setWide = (ydoc, on) => ydoc.getMap(DASH).set('wide', Boolean(on))

// ---- for the Drive -----------------------------------------------------------------------

export const preview = (ydoc) => readTiles(ydoc).map((t) => t.title || (t.kind === 'words' ? t.words : '')).filter(Boolean).join(' · ').slice(0, 300)
// All it says, as words: for finding it, and for an AI that's asked about it.
export function words (ydoc) {
  return readTiles(ydoc).map((t) => {
    if (t.kind === 'words') return t.words
    if (t.kind === 'filter') return null
    const a = readShown(ydoc, t.id)?.answer
    const lines = !a ? [] : a.rows ? [a.cols?.map((c) => c.name), ...a.rows.slice(0, 50)] : a.labels?.length ? [[a.by, ...a.series.map((s) => s.name)], ...a.labels.slice(0, 50).map((l, i) => [l, ...a.series.map((s) => s.values[i])])] : (a.totals || []).map((x, i) => [x.name, a.total[i]])
    return [t.title || t.from?.what || KINDS[t.kind], ...lines.map((l) => l.map((x) => x ?? '').join('\t'))].join('\n')
  }).filter(Boolean).join('\n\n')
}

export const thumbnail = (ydoc) => ({ tiles: readTiles(ydoc).slice(0, 24).map(({ kind, x, y, w, h, look }) => ({ kind, x, y, w, h, ...(kind === 'chart' ? { type: look.type || 'column' } : {}) })) })
