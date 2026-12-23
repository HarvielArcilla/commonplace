// Days as 'YYYY-MM-DD', by this computer's clock.

export const DAY = /^\d{4}-\d{2}-\d{2}$/
export const isDay = (v) => DAY.test(v || '') && !Number.isNaN(Date.parse(`${v}T12:00:00Z`))
const two = (n) => String(n).padStart(2, '0')
export const dayOf = (at = Date.now()) => { const d = new Date(at); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` }
const noon = (day) => Date.parse(`${day}T12:00:00Z`)
const iso = (ms) => new Date(ms).toISOString().slice(0, 10)
export const addDays = (day, n) => iso(noon(day) + n * 864e5)
export const daysBetween = (a, b) => Math.round((noon(b) - noon(a)) / 864e5)
export const weekday = (day) => new Date(noon(day)).getUTCDay()

// n months on; the 31st becomes the last day of a shorter month.
export function addMonths (day, n) {
  const [y, m, d] = day.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate()
  return iso(Date.UTC(y, m - 1 + n, Math.min(d, last), 12))
}
