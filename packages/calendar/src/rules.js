// When things repeat, said the way calendars say it to each other
// ("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE"): read, worked out, and said in
// words. Days are this computer's, so 9am stays 9am when clocks change.

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const UNITS = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }

export function readRule (text) {
  const r = Object.fromEntries(String(text || '').split(';').filter(Boolean).map((p) => p.split('=')))
  const list = (v) => (v ? v.split(',') : [])
  return {
    freq: UNITS[r.FREQ] ? r.FREQ : null,
    interval: Math.max(1, Number(r.INTERVAL) || 1),
    count: Number(r.COUNT) || null,
    byday: list(r.BYDAY).map((d) => /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d.trim())).filter(Boolean).map((m) => ({ n: Number(m[1]) || 0, day: DAYS.indexOf(m[2]) })),
    bymonthday: list(r.BYMONTHDAY).map(Number).filter(Boolean),
    bymonth: list(r.BYMONTH).map(Number).filter(Boolean),
    bysetpos: list(r.BYSETPOS).map(Number).filter(Boolean),
    wkst: Math.max(0, DAYS.indexOf(r.WKST || 'MO')),
    whole: Object.keys(r).every((k) => ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS', 'WKST'].includes(k))
  }
}

export function writeRule ({ freq, interval = 1, count = null, byday = [], bymonthday = [] }) {
  return [`FREQ=${freq}`, interval > 1 && `INTERVAL=${interval}`, byday.length && `BYDAY=${byday.map((d) => `${d.n || ''}${DAYS[d.day]}`).join(',')}`, bymonthday.length && `BYMONTHDAY=${bymonthday.join(',')}`, count && `COUNT=${count}`].filter(Boolean).join(';')
}

// Each start from `start` on, until fn says stop (returns false) or there
// are no more. `near`: nothing before this is of interest, so years of
// weeks needn't be walked through.
export function eachStart (start, text, near, fn) {
  const r = readRule(text)
  if (!r.freq) { fn(start); return }
  const day = (y, m, d) => new Date(y, m, d, start.getHours(), start.getMinutes(), start.getSeconds())
  const [Y, M, D] = [start.getFullYear(), start.getMonth(), start.getDate()]
  const back = (start.getDay() - r.wkst + 7) % 7
  // The days in the nth period.
  const inMonth = (y, m) => {
    const last = new Date(y, m + 1, 0).getDate()
    let days = Array.from({ length: last }, (_, i) => i + 1)
    if (!r.byday.length && !r.bymonthday.length) return D <= last ? [D] : []
    if (r.bymonthday.length) { const want = new Set(r.bymonthday.map((n) => (n < 0 ? last + 1 + n : n))); days = days.filter((d) => want.has(d)) }
    if (r.byday.length) {
      const first = new Date(y, m, 1).getDay()
      days = days.filter((d) => r.byday.some(({ n, day: w }) => (first + d - 1) % 7 === w && (!n || (n > 0 ? Math.ceil(d / 7) === n : Math.ceil((last - d + 1) / 7) === -n))))
    }
    return days
  }
  const period = (n) => {
    const k = n * r.interval
    if (r.freq === 'DAILY') { const d = day(Y, M, D + k); return !r.byday.length || r.byday.some((b) => b.day === d.getDay()) ? [d] : [] }
    if (r.freq === 'WEEKLY') return (r.byday.length ? r.byday.map((b) => (b.day - r.wkst + 7) % 7).sort((a, b) => a - b) : [back]).map((o) => day(Y, M, D - back + k * 7 + o))
    if (r.freq === 'MONTHLY') { const at = new Date(Y, M + k, 1); return inMonth(at.getFullYear(), at.getMonth()).map((d) => day(at.getFullYear(), at.getMonth(), d)) }
    const months = r.bymonth.length ? r.bymonth.map((m) => m - 1).sort((a, b) => a - b) : [M]
    return months.flatMap((m) => inMonth(Y + k, m).map((d) => day(Y + k, m, d)))
  }
  const long = { DAILY: 1, WEEKLY: 7, MONTHLY: 28, YEARLY: 365 }[r.freq] * 864e5 * r.interval
  let n = r.count ? 0 : Math.max(0, Math.floor((near - start) / long) - 2)
  if (r.freq === 'MONTHLY' || r.freq === 'YEARLY') n = Math.floor(n * 0.9)
  let said = 0
  let empty = 0
  for (let guard = 0; guard < 5000; guard++, n++) {
    let days = period(n).filter((d) => !r.bymonth.length || r.freq === 'YEARLY' || r.bymonth.includes(d.getMonth() + 1))
    if (r.bysetpos.length) days = r.bysetpos.map((p) => days.at(p > 0 ? p - 1 : p)).filter(Boolean)
    empty = days.length ? 0 : empty + 1
    if (empty > 400) return
    for (const d of days) {
      if (d < start) continue
      if (r.count && ++said > r.count) return
      if (fn(d) === false) return
    }
  }
}

const list = (words) => (words.length < 2 ? words[0] || '' : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)
const NTH = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', '-1': 'last', '-2': 'second to last' }
const nth = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`

// "Every 2 weeks on Monday and Wednesday, 10 times"
export function sayRule (text, start = null) {
  const r = readRule(text)
  if (!r.freq) return 'Repeats'
  const name = (d) => new Date(2023, 0, 1 + d).toLocaleDateString(undefined, { weekday: 'long' })
  let out = r.interval > 1 ? `Every ${r.interval} ${UNITS[r.freq]}s` : `Every ${UNITS[r.freq]}`
  if (r.byday.length && r.bysetpos.length === 1 && NTH[r.bysetpos[0]]) out += ` on the ${NTH[r.bysetpos[0]]} ${r.byday.length === 5 && !r.byday.some((b) => b.day === 0 || b.day === 6) ? 'weekday' : list(r.byday.map((b) => name(b.day)))}`
  else if (r.byday.length) out += ` on ${list(r.byday.map((b) => (b.n && NTH[b.n] ? `the ${NTH[b.n]} ${name(b.day)}` : name(b.day))))}`
  else if (r.bymonthday.length) out += ` on the ${list(r.bymonthday.map((d) => (d < 0 ? 'last day' : nth(d))))}`
  else if (r.freq === 'WEEKLY' && start) out += ` on ${name(start.getDay())}`
  return out + (r.count ? `, ${r.count} times` : '')
}
