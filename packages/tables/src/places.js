// Places: { name, lat, lon }, or just { name } for one that isn't on the map
// yet. What people have to hand is read here: coordinates however they're
// written, and the links that Google Maps, Apple Maps and OpenStreetMap copy.
// Nothing is looked up online. No DOM code.

const NUM = '-?\\d{1,3}(?:\\.\\d+)?'
const PAIR = new RegExp(`^(${NUM})\\s*[,;\\s]\\s*(${NUM})$`)
const WITH_NAME = new RegExp(`^(.*\\S)\\s*[([]\\s*(${NUM})\\s*[,;]\\s*(${NUM})\\s*[)\\]]$`, 's')
const COMPASS = /^(\d{1,3})(?:[°d\s]+(\d{1,2}(?:\.\d+)?)?['’′\s]*(?:(\d{1,2}(?:\.\d+)?)["”″\s]*)?|(\.\d+)\s*°?\s*)([NS])[\s,;]+(\d{1,3})(?:[°d\s]+(\d{1,2}(?:\.\d+)?)?['’′\s]*(?:(\d{1,2}(?:\.\d+)?)["”″\s]*)?|(\.\d+)\s*°?\s*)([EW])$/i

const at = (lat, lon, name = '') => {
  const [a, b] = [Number(lat), Number(lon)]
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return null
  const [x, y] = [a, b].map((n) => Math.round(n * 1e6) / 1e6)
  return { ...(name ? { name: name.slice(0, 200) } : {}), lat: x, lon: y }
}

// A link to a map, or null.
function fromLink (s) {
  let url
  try { url = new URL(s) } catch { return null }
  if (url.protocol === 'geo:') { const m = PAIR.exec(url.pathname.split(';')[0]); const label = /\(([^)]+)\)/.exec(decodeURIComponent(url.search)); return m && at(m[1], m[2], label?.[1]) }
  if (!/^https?:$/.test(url.protocol) || !/(^|\.)(google\.[a-z.]+|apple\.com|openstreetmap\.org|osm\.org|bing\.com|waze\.com)$/i.test(url.hostname)) return null
  const q = url.searchParams
  // (The place itself, before the middle of the map it's on.)
  const name = decodeURIComponent((/\/maps\/place\/([^/@]+)/.exec(url.pathname)?.[1] || '').replace(/\+/g, ' ')) || (q.get('q') && !PAIR.test(q.get('q')) ? q.get('q') : '')
  const clean = PAIR.test(name) || COMPASS.test(name) ? '' : name
  const exact = /!3d(-?[\d.]+)!4d(-?[\d.]+)/.exec(s)
  if (exact) return at(exact[1], exact[2], clean)
  if (q.get('mlat')) return at(q.get('mlat'), q.get('mlon'), clean)
  for (const key of ['q', 'll', 'query', 'coordinate', 'sll', 'center']) { const m = PAIR.exec(q.get(key) || ''); if (m) return at(m[1], m[2], clean) }
  const seen = /@(-?[\d.]+),(-?[\d.]+)/.exec(url.pathname) || /#map=[\d.]+\/(-?[\d.]+)\/(-?[\d.]+)/.exec(url.hash)
  return seen ? at(seen[1], seen[2], clean) : null
}

// What was typed or pasted as a place; null for nothing.
export function placeFrom (text) {
  const s = String(text ?? '').trim()
  if (!s) return null
  let m
  if ((m = PAIR.exec(s))) { const p = at(m[1], m[2]); if (p) return p }
  if ((m = WITH_NAME.exec(s))) { const p = at(m[2], m[3], m[1]); if (p) return p }
  if ((m = COMPASS.exec(s))) {
    const deg = (d, min, sec, part, way) => (Number(d) + (part ? Number(part) : (Number(min) || 0) / 60 + (Number(sec) || 0) / 3600)) * (/[sw]/i.test(way) ? -1 : 1)
    const p = at(deg(...m.slice(1, 6)), deg(...m.slice(6, 11)))
    if (p) return p
  }
  return fromLink(s) || { name: s.slice(0, 200) }
}

export const isPlaced = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon)
const round = (n) => String(Math.round(n * 1e5) / 1e5)
export const coordinates = (p) => (isPlaced(p) ? `${round(p.lat)}, ${round(p.lon)}` : '')

// As it's shown; and as it's written down, so it reads back the same.
export const placeName = (p) => p?.name || coordinates(p)
export const placeText = (p) => (!p ? '' : !isPlaced(p) ? p.name || '' : p.name ? `${p.name} (${p.lat}, ${p.lon})` : `${p.lat}, ${p.lon}`)
