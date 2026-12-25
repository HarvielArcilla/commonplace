// The world's towns and cities by name, without asking anyone: 23,000 places
// of 15,000 people or more, from GeoNames (geonames.org, CC BY 4.0), read
// only when a place is first looked for.

import { locale } from '@commonplace/words'

let all = null
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

export async function loadCities () {
  if (all) return all
  const country = new Intl.DisplayNames(locale(), { type: 'region' })
  const { cities } = (await import('./data/cities.json')).default
  all = cities.split('\n').map((line) => {
    const [name, code, st, lat, lon] = line.split('|')
    const where = [st, country.of(code)].filter(Boolean).join(', ')
    return { id: line, name, where, key: plain(name), by: plain(`${st} ${code} ${country.of(code)}`), lat: Number(lat), lon: Number(lon) }
  })
  return all
}

export const cityOf = (id) => all.find((c) => c.id === id)

// Largest first, those that begin with it before those that only have it.
// "Paris, Texas" looks for the Paris in Texas.
export function findCities (words, most = 40) {
  const [name, ...rest] = plain(words).split(/\s*,\s*/)
  if (!all || !name) return []
  const where = rest.join(' ').split(/\s+/).filter(Boolean)
  const fits = (c) => where.every((w) => ` ${c.by}`.includes(` ${STATES[w] || w}`))
  const first = []
  const later = []
  for (const c of all) {
    if (c.key.startsWith(name)) { if (fits(c)) first.push(c) } else if (later.length < most && c.key.includes(name) && fits(c)) later.push(c)
    if (first.length >= most) break
  }
  // (Exactly that name, before longer ones that begin with it.)
  return [...first.filter((c) => c.key === name), ...first.filter((c) => c.key !== name), ...later].slice(0, most)
}

// The one place a name must mean, or null: the only one of that name, or
// one much better known than the rest (the list is largest first).
export function theCity (words) {
  const key = plain(words).split(/\s*,\s*/)[0]
  return findCities(words).filter((c) => c.key === key)[0] || null
}

// US states written out, as the list has their letters.
const STATES = Object.fromEntries('alabama al alaska ak arizona az arkansas ar california ca colorado co connecticut ct delaware de florida fl georgia ga hawaii hi idaho id illinois il indiana in iowa ia kansas ks kentucky ky louisiana la maine me maryland md massachusetts ma michigan mi minnesota mn mississippi ms missouri mo montana mt nebraska ne nevada nv ohio oh oklahoma ok oregon or pennsylvania pa tennessee tn texas tx utah ut vermont vt virginia va washington wa wisconsin wi wyoming wy'.split(' ').reduce((out, w, i, list) => (i % 2 ? out : [...out, [w, list[i + 1]]]), []))
