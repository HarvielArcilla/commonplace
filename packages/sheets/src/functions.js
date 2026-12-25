// The rest of commonSheets' functions: looking things up, dates, text,
// money and statistics. (The everyday ones, and those that decide what to
// work out as they go, are in formula.js.) They behave as Excel's do,
// checked against answers saved in real workbooks.

import { format as formatNumber } from 'numfmt'

// What takes one value at a time (so, over a range, gives a range).
const MOST = 100000 // cells a function makes up out of nothing

export const EACH_MORE = 'SIN COS TAN ASIN ACOS ATAN ATAN2 SINH COSH TANH EXP LN LOG LOG10 SIGN TRUNC CEILING FLOOR CEILING.MATH FLOOR.MATH MROUND EVEN ODD FACT COMBIN PERMUT QUOTIENT RADIANS DEGREES BITAND BITOR BITXOR DATE YEAR MONTH DAY HOUR MINUTE SECOND WEEKDAY WEEKNUM ISOWEEKNUM EDATE EOMONTH DATEVALUE TIMEVALUE TIME DAYS DATEDIF YEARFRAC DAYS360 PROPER SUBSTITUTE REPLACE FIND SEARCH EXACT REPT CHAR CODE UNICHAR UNICODE CLEAN VALUE NUMBERVALUE TEXT FIXED DOLLAR T N ISERR ISNA ISLOGICAL ISNONTEXT ISEVEN ISODD TEXTBEFORE TEXTAFTER NORM.DIST NORMDIST NORM.S.DIST NORMSDIST NORM.INV NORMINV NORM.S.INV NORMSINV BASE DEC2BIN DEC2HEX BIN2DEC HEX2DEC'

export function moreFunctions (f) {
  const { fail, ERR, isError, num, str, bool, flat, numbers, criterion, wildcard, literal, FUNCTIONS } = f

  // ---- helpers ----------------------------------------------------------------------

  // A function of numbers; the first `need` must be given.
  const N = (fn, defaults = []) => (args) => {
    const n = []
    for (let i = 0; i < Math.max(args.length, defaults.length); i++) {
      const v = args[i] == null && defaults[i] !== undefined ? defaults[i] : num(args[i])
      if (isError(v)) return v
      n.push(v)
    }
    const out = fn(...n)
    return typeof out === 'number' && Number.isNaN(out) ? fail(ERR.num) : out
  }
  // Over all the numbers in the arguments.
  const L = (fn, least = 1) => (args) => { const n = numbers(args); return isError(n) ? n : n.length < least ? fail(least > 1 ? ERR.div0 : ERR.num) : fn(n) }
  const grid = (v) => (v?.range ? v.range : [[v]])
  const one = (rows) => (rows.length === 1 && rows[0].length === 1 ? rows[0][0] : { range: rows })
  const total = (n) => n.reduce((a, b) => a + b, 0)
  const mean = (n) => total(n) / n.length
  const spread = (n) => { const m = mean(n); return n.reduce((a, b) => a + (b - m) ** 2, 0) }
  const transpose = (rows) => rows[0].map((_, c) => rows.map((r) => r[c]))
  // (Nothing left of a list isn't a list.)
  const some = (rows) => (rows.length && rows[0].length ? one(rows) : fail('#CALC!'))
  const ends = (t, down, across, cut) => { const rows = down == null ? t : cut(t, down); return across == null ? rows : rows.map((r) => cut(r, across)) }
  // The kth of n, counted from the end if it's less than nothing.
  const nth = (k, n) => { const i = num(k); return isError(i) ? i : !i || Math.abs(i) > n ? fail(ERR.value) : Math.trunc(i) > 0 ? Math.trunc(i) - 1 : n + Math.trunc(i) }
  // A table as one list, leaving out empty cells (1), errors (2) or both (3).
  const kept = (v, skip, across) => { const k = num(skip ?? 0); const by = bool(across ?? false); return [k, by].find(isError) || (by ? transpose(grid(v)) : grid(v)).flat().filter((x) => !((k & 1 && (x == null || x === '')) || (k & 2 && isError(x)))) }
  const wrapped = (v, n, pad) => { const l = grid(v).flat(); const w = num(n); if (isError(w)) return w; if (w < 1) return fail(ERR.num); const rows = []; for (let i = 0; i < l.length; i += Math.trunc(w)) rows.push(Array.from({ length: Math.trunc(w) }, (_, c) => (i + c < l.length ? l[i + c] : pad ?? fail(ERR.na)))); return one(rows) }
  const guard = (fn) => (args) => { const bad = args.find(isError); return bad || fn(args) }

  // How values sort: numbers, then text, then true and false.
  const rank = (v) => (v == null || v === '' ? 3 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2)
  const order = (a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b)
    if (typeof a === 'string') { const x = a.toLowerCase(); const y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0 }
    return a === b ? 0 : a < b ? -1 : 1
  }
  const same = (a, b) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : (a ?? '') === (b ?? ''))

  // Where key is in a list. how: 0 exactly, -1 or the next smaller, 1 or
  // the next larger, 2 with wildcards.
  function find (key, list, how, backwards = false) {
    const at = [...list.keys()]
    if (backwards) at.reverse()
    const like = how === 2 && typeof key === 'string' ? wildcard(key) : null
    const hit = at.find((i) => (like ? typeof list[i] === 'string' && like.test(list[i]) : same(list[i], key) && list[i] != null))
    if (hit !== undefined || how === 0 || how === 2) return hit ?? -1
    let best = -1
    for (const i of at) {
      if (list[i] == null || rank(list[i]) !== rank(key)) continue
      const d = order(list[i], key)
      if (how < 0 ? d < 0 : d > 0) if (best < 0 || (how < 0 ? order(list[i], list[best]) > 0 : order(list[i], list[best]) < 0)) best = i
    }
    return best
  }
  // The older lookups go through a sorted list by halves, and take the last
  // that isn't past the key.
  function sorted (key, list) {
    let lo = 0
    let hi = list.length - 1
    let best = -1
    while (lo <= hi) {
      let mid = (lo + hi) >> 1
      const from = mid
      while (mid <= hi && (list[mid] == null || rank(list[mid]) !== rank(key))) mid++
      if (mid > hi) { hi = from - 1; continue }
      if (order(list[mid], key) <= 0) { best = mid; lo = mid + 1 } else hi = from - 1
    }
    return best
  }

  // (From the largest down: the last before one that's smaller.)
  function down (key, list) {
    let at = -1
    for (let i = 0; i < list.length; i++) { if (list[i] == null || rank(list[i]) !== rank(key)) continue; if (order(list[i], key) < 0) break; at = i }
    return at
  }

  // ---- dates ------------------------------------------------------------------------

  const DAY = 86400000
  const utc = (n) => new Date(Math.round((Math.floor(n) - 25569) * DAY))
  const serial = (y, m, d) => { const t = new Date(0); t.setUTCFullYear(y, m, d); return Math.round(t.getTime() / DAY) + 25569 }
  // (Text that's a date counts as one, as it does in other spreadsheets.)
  const day = (v) => {
    if (typeof v === 'string' && typeof literal(v) !== 'number') { const n = parseDate(v); return n == null ? fail(ERR.value) : n }
    const n = num(v)
    return isError(n) ? n : n < 0 ? fail(ERR.num) : n
  }
  const D = (fn) => (args) => { const [d, ...rest] = args; const n = day(d); if (isError(n)) return n; const r = rest.map((x) => (x == null ? undefined : num(x))); return r.find(isError) || fn(n, ...r) }
  const seconds = (n) => Math.round((n - Math.floor(n)) * 86400) % 86400

  function parseDate (text) {
    const s = String(text).trim()
    const t = /(?:^|[ T])(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?\s*([ap]m)?$/i.exec(s)
    let time = 0
    if (t) { let h = Number(t[1]); if (t[4]) h = (h % 12) + (/p/i.test(t[4]) ? 12 : 0); time = (h * 3600 + Number(t[2]) * 60 + Number(t[3] || 0)) / 86400 }
    const rest = (t ? s.slice(0, t.index) : s).trim()
    if (!rest) return t ? time : null
    const hour = /^(\d{1,2})\s*([ap])m$/i.exec(rest)
    if (hour) return ((Number(hour[1]) % 12) + (/p/i.test(hour[2]) ? 12 : 0)) / 24
    let m
    const year = (y) => (y == null ? new Date().getFullYear() : y.length <= 2 ? Number(y) + (Number(y) < 30 ? 2000 : 1900) : Number(y))
    const make = (y, mo, d) => (mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate() ? serial(y, mo - 1, d) + time : null)
    if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(rest))) return make(Number(m[1]), Number(m[2]), Number(m[3]))
    if ((m = /^(\d{1,2})[-/](\d{1,2})(?:[-/](\d{2}|\d{4}))?$/.exec(rest))) return make(year(m[3]), Number(m[1]), Number(m[2]))
    const month = (n) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(n.slice(0, 3).toLowerCase()) + 1
    if ((m = /^(\d{1,2})[- ]([a-z]{3,9})\.?(?:,?[- ](\d{2}|\d{4}))?$/i.exec(rest))) return make(year(m[3]), month(m[2]), Number(m[1]))
    if ((m = /^([a-z]{3,9})\.? (\d{1,2})(?:,? (\d{4}))?$/i.exec(rest))) return make(year(m[3]), month(m[1]), Number(m[2]))
    if ((m = /^([a-z]{3,9})\.?[- ](\d{4})$/i.exec(rest))) return make(Number(m[2]), month(m[1]), 1)
    return null
  }

  const addMonths = (n, months, end) => {
    const d = utc(n)
    const y = d.getUTCFullYear()
    const m = d.getUTCMonth() + Math.trunc(months)
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
    return serial(y, m, end ? last : Math.min(d.getUTCDate(), last))
  }
  const days360 = (a, b, european) => {
    const x = utc(a)
    const y = utc(b)
    let d1 = x.getUTCDate()
    let d2 = y.getUTCDate()
    if (european) { d1 = Math.min(d1, 30); d2 = Math.min(d2, 30) } else {
      const lastOf = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate() === d.getUTCDate()
      const feb = (d) => d.getUTCMonth() === 1 && lastOf(d)
      if (feb(x) && feb(y)) d2 = 30
      if (d1 === 31 || feb(x)) d1 = 30
      if (d2 === 31 && d1 >= 30) d2 = 30
    }
    return (y.getUTCFullYear() - x.getUTCFullYear()) * 360 + (y.getUTCMonth() - x.getUTCMonth()) * 30 + d2 - d1
  }
  const weekNumber = (n) => { const d = utc(n); const th = Math.floor(n) - ((d.getUTCDay() + 6) % 7) + 3; const y = utc(th).getUTCFullYear(); return 1 + Math.floor((th - serial(y, 0, 1)) / 7) }
  // Days that aren't the weekend (1: Saturday and Sunday, or '0000011') or a holiday.
  const working = (weekend, holidays) => {
    let off = [6, 0]
    if (typeof weekend === 'string' && /^[01]{7}$/.test(weekend)) off = [...weekend].map((c, i) => (c === '1' ? (i + 1) % 7 : -1)).filter((x) => x >= 0)
    else if (weekend != null) { const w = Number(weekend); off = w >= 11 ? [w - 11] : [(w + 5) % 7, (w + 6) % 7] }
    const free = new Set((holidays == null ? [] : flat([holidays])).map(day).filter((x) => !isError(x)).map(Math.floor))
    return (n) => !off.includes(utc(n).getUTCDay()) && !free.has(n)
  }
  const networkdays = (a, b, is) => { const [x, y] = [day(a), day(b)].map((v) => (isError(v) ? v : Math.floor(v))); const bad = [x, y].find(isError); if (bad) return bad; if (Math.abs(y - x) > 200000) return fail(ERR.num); let n = 0; for (let d = Math.min(x, y); d <= Math.max(x, y); d++) if (is(d)) n++; return x <= y ? n : -n }
  const workday = (a, k, is) => { const x = day(a); const n = num(k); if (isError(x)) return x; if (isError(n)) return n; let d = Math.floor(x); const step = Math.sign(n); for (let left = Math.abs(Math.trunc(n)), tries = 0; left > 0; tries++) { if (tries > 200000) return fail(ERR.num); d += step; if (is(d)) left-- } return d }

  // ---- money -----------------------------------------------------------------------

  const due = (t) => (t ? 1 : 0) // (any number but 0 means at the start)
  const pmt = (r, n, pv, fv = 0, type = 0) => (r === 0 ? -(pv + fv) / n : -(r * (pv * (1 + r) ** n + fv)) / ((1 + r * due(type)) * ((1 + r) ** n - 1)))
  const fvOf = (r, n, p, pv = 0, type = 0) => (r === 0 ? -(pv + p * n) : -(pv * (1 + r) ** n + p * (1 + r * due(type)) * ((1 + r) ** n - 1) / r))
  const ipmt = (r, per, n, pv, fv = 0, type = 0) => { const p = pmt(r, n, pv, fv, type); if (type && per === 1) return 0; const i = fvOf(r, per - 1, p, pv, type) * r; return type ? i / (1 + r) : i }
  // Where fn crosses zero, from a guess: Newton's way, then by halves.
  function solve (fn, guess) {
    let x = guess
    for (let i = 0; i < 60; i++) {
      const y = fn(x)
      if (Math.abs(y) < 1e-9) return x
      const h = Math.max(1e-7, Math.abs(x) * 1e-7)
      const next = x - y * h / (fn(x + h) - y)
      if (!Number.isFinite(next) || next <= -1) break
      if (Math.abs(next - x) < 1e-13) return next
      x = next
    }
    let lo = null
    let prev = [-0.9999, fn(-0.9999)]
    for (const r of [-0.9, -0.5, -0.2, -0.05, 0, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 100]) { const y = fn(r); if (Number.isFinite(prev[1]) && Math.sign(y) !== Math.sign(prev[1])) { lo = [prev[0], r]; break } prev = [r, y] }
    if (!lo) return NaN
    let [a, b] = lo
    for (let i = 0; i < 200; i++) { const m = (a + b) / 2; if (Math.sign(fn(m)) === Math.sign(fn(a))) a = m; else b = m }
    return (a + b) / 2
  }

  // ---- the bell curve ------------------------------------------------------------------

  const density = (z) => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI)
  // (Hart's approximation, good to about 15 digits.)
  function below (z) {
    const x = Math.abs(z)
    let p = 0
    if (x <= 37) {
      const e = Math.exp(-x * x / 2)
      if (x < 7.07106781186547) {
        const a = [3.52624965998911e-2, 0.700383064443688, 6.37396220353165, 33.912866078383, 112.079291497871, 221.213596169931, 220.206867912376].reduce((s, k) => s * x + k, 0)
        const b = [8.83883476483184e-2, 1.75566716318264, 16.064177579207, 86.7807322029461, 296.564248779674, 637.333633378831, 793.826512519948, 440.413735824752].reduce((s, k) => s * x + k, 0)
        p = e * a / b
      } else p = e / (x + 1 / (x + 2 / (x + 3 / (x + 4 / (x + 0.65))))) / 2.506628274631
    }
    return z > 0 ? 1 - p : p
  }
  function inverse (p) {
    if (!(p > 0 && p < 1)) return NaN
    let lo = -40
    let hi = 40
    for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (below(m) < p) lo = m; else hi = m }
    return (lo + hi) / 2
  }

  const percentile = (n, k) => { if (!(k >= 0 && k <= 1)) return NaN; const s = [...n].sort((a, b) => a - b); const i = k * (s.length - 1); const lo = Math.floor(i); return s[lo] + (i - lo) * ((s[lo + 1] ?? s[lo]) - s[lo]) }
  const percentileExc = (n, k) => { const s = [...n].sort((a, b) => a - b); const i = k * (s.length + 1) - 1; if (i < 0 || i > s.length - 1) return NaN; const lo = Math.floor(i); return s[lo] + (i - lo) * ((s[lo + 1] ?? s[lo]) - s[lo]) }
  // A list and one more number (LARGE, PERCENTILE...).
  const K = (fn) => ([range, k]) => {
    if (k?.range) return { range: k.range.map((r) => r.map((x) => K(fn)([range, x]))) }
    const n = numbers([range])
    const x = num(k)
    if (isError(n)) return n
    if (isError(x)) return x
    const v = n.length ? fn(n, x) : NaN
    return v === undefined || Number.isNaN(v) ? fail(ERR.num) : v
  }
  // Two lists side by side, where both have numbers.
  const pairsOf = (fn) => ([a, b]) => {
    const x = flat([a])
    const y = flat([b])
    if (x.length !== y.length) return fail(ERR.na)
    const bad = [...x, ...y].find(isError)
    if (bad) return bad
    const p = x.map((v, i) => [v, y[i]]).filter(([u, v]) => typeof u === 'number' && typeof v === 'number')
    const v = p.length ? fn(p.map((q) => q[0]), p.map((q) => q[1])) : NaN
    return Number.isFinite(v) ? v : fail(ERR.div0)
  }
  const co = (x, y) => { const mx = mean(x); const my = mean(y); return x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) }
  const mode = (n) => { const c = new Map(); for (const v of n) c.set(v, (c.get(v) || 0) + 1); const [v, k] = [...c].reduce((a, b) => (b[1] > a[1] ? b : a)); return k > 1 ? v : fail(ERR.na) }

  const cut = (n, digits) => { const f = 10 ** digits; return Math.trunc(Number((n * f).toPrecision(15))) / f }
  const step = (way) => (n, s) => { if (s === 0) return 0; if (n > 0 && s < 0) return NaN; return Number((way(Number((n / s).toPrecision(15))) * s).toPrecision(15)) }
  const factorial = (n) => { let r = 1; for (let i = 2; i <= Math.floor(n); i++) r *= i; return n < 0 ? NaN : r }
  const combin = (n, k) => { n = Math.floor(n); k = Math.floor(k); if (n < 0 || k < 0 || k > n) return NaN; let r = 1; for (let i = 1; i <= Math.min(k, n - k); i++) r = r * (n - Math.min(k, n - k) + i) / i; return Math.round(r) }
  const text = (fn) => (args) => { const s = args.map((a, i) => (i === 0 ? str(a) : a)); const bad = s.find(isError); return bad || fn(...s) }
  const table = (v) => (v?.range ? v.range : null)
  const fixed = (n, d, commas) => { const v = Math.abs(FUNCTIONS.ROUND([n, d])); const s = v.toFixed(Math.max(0, d)); const [w, p] = s.split('.'); return `${n < 0 && Number(v) ? '-' : ''}${commas ? w.replace(/\B(?=(\d{3})+$)/g, ',') : w}${p ? `.${p}` : ''}` }

  const lookup = (rowsOf) => ([key, given, which, approx]) => {
    const t = table(given)
    if (!t) return fail(ERR.value)
    const rows = rowsOf(t)
    const c = num(which)
    if (isError(c)) return c
    if (key?.range) key = key.range[0][0]
    if (c < 1) return fail(ERR.value)
    if (c > rows[0].length) return fail(ERR.ref)
    const near = approx == null || (isError(bool(approx)) ? true : bool(approx))
    const list = rows.map((r) => r[0])
    const i = near ? sorted(key, list) : find(key, list, 2)
    return i < 0 ? fail(ERR.na) : rows[i][Math.trunc(c) - 1] ?? null
  }
  const xfind = (key, list, how, way) => find(key, list, how ?? 0, way === -1)
  const line = (v) => { const t = grid(v); return t.length === 1 ? t[0] : t.map((r) => r[0]) }

  // SUBTOTAL and AGGREGATE: which sum to do, by number.
  const SUMS = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV.S', 8: 'STDEV.P', 9: 'SUM', 10: 'VAR.S', 11: 'VAR.P', 12: 'MEDIAN', 13: 'MODE', 14: 'LARGE', 15: 'SMALL', 16: 'PERCENTILE', 17: 'QUARTILE' }

  const M = {
    // ---- numbers
    SIN: N(Math.sin), COS: N(Math.cos), TAN: N(Math.tan), ASIN: N(Math.asin), ACOS: N(Math.acos), ATAN: N(Math.atan), ATAN2: N((x, y) => Math.atan2(y, x)), SINH: N(Math.sinh), COSH: N(Math.cosh), TANH: N(Math.tanh),
    EXP: N(Math.exp),
    LN: N((n) => (n > 0 ? Math.log(n) : NaN)),
    LOG10: N((n) => (n > 0 ? Math.log10(n) : NaN)),
    LOG: N((n, b) => (n > 0 && b > 0 ? (b === 10 ? Math.log10(n) : b === 2 ? Math.log2(n) : Math.log(n) / Math.log(b)) : NaN), [undefined, 10]),
    SIGN: N(Math.sign),
    TRUNC: N(cut, [undefined, 0]),
    CEILING: N(step(Math.ceil)), FLOOR: N(step(Math.floor)),
    'CEILING.MATH': N((n, s, m) => (s === 0 ? 0 : (m && n < 0 ? -Math.ceil(-n / Math.abs(s)) : Math.ceil(Number((n / Math.abs(s)).toPrecision(15)))) * Math.abs(s)), [undefined, 1, 0]),
    'FLOOR.MATH': N((n, s, m) => (s === 0 ? 0 : (m && n < 0 ? -Math.floor(-n / Math.abs(s)) : Math.floor(Number((n / Math.abs(s)).toPrecision(15)))) * Math.abs(s)), [undefined, 1, 0]),
    MROUND: N((n, m) => (m === 0 ? 0 : Math.sign(n) * Math.sign(m) < 0 ? NaN : Number((Math.round(Number((n / m).toPrecision(15))) * m).toPrecision(15)))),
    EVEN: N((n) => Math.sign(n) * Math.ceil(Math.abs(n) / 2) * 2),
    ODD: N((n) => (n === 0 ? 1 : Math.sign(n) * (Math.ceil((Math.abs(n) - 1) / 2) * 2 + 1))),
    FACT: N(factorial), COMBIN: N(combin), PERMUT: N((n, k) => factorial(n) / factorial(n - k)),
    GCD: L((n) => n.map(Math.trunc).reduce((a, b) => { while (b) [a, b] = [b, a % b]; return Math.abs(a) })),
    LCM: L((n) => n.map(Math.trunc).reduce((a, b) => { let [x, y] = [a, b]; while (y) [x, y] = [y, x % y]; return x ? Math.abs(a * b / x) : 0 })),
    QUOTIENT: N((a, b) => (b === 0 ? fail(ERR.div0) : Math.trunc(a / b))),
    RADIANS: N((n) => n * Math.PI / 180), DEGREES: N((n) => n * 180 / Math.PI),
    BITAND: N((a, b) => Number(BigInt(a) & BigInt(b))), BITOR: N((a, b) => Number(BigInt(a) | BigInt(b))), BITXOR: N((a, b) => Number(BigInt(a) ^ BigInt(b))),
    RAND: () => Math.random(), RANDBETWEEN: N((a, b) => Math.floor(Math.random() * (Math.floor(b) - Math.ceil(a) + 1)) + Math.ceil(a)),
    SUMSQ: L((n) => total(n.map((x) => x * x))),
    SUMPRODUCT: guard((args) => {
      const g = args.map(grid)
      if (g.some((x) => x.length !== g[0].length || x[0].length !== g[0][0].length)) return fail(ERR.value)
      let sum = 0
      for (let r = 0; r < g[0].length; r++) {
        for (let c = 0; c < g[0][0].length; c++) {
          let p = 1
          for (const x of g) { const v = x[r][c]; if (isError(v)) return v; p *= typeof v === 'number' ? v : 0 }
          sum += p
        }
      }
      return sum
    }),
    SUBTOTAL: ([which, ...rest]) => { const k = num(which); if (isError(k)) return k; const fn = SUMS[k > 100 ? k - 100 : k]; return fn && k % 100 <= 11 ? FUNCTIONS[fn](rest) : fail(ERR.value) },
    AGGREGATE: ([which, options, ...rest]) => {
      const fn = SUMS[num(which)]
      const o = num(options)
      if (!fn || isError(o)) return fail(ERR.value)
      const clean = [2, 3, 6, 7].includes(o) ? rest.map((a) => (a?.range ? { range: a.range.map((r) => r.map((v) => (isError(v) ? null : v))) } : isError(a) ? { range: [[null]] } : a)) : rest
      return clean.find(isError) || FUNCTIONS[fn](clean)
    },
    SEQUENCE: N((rows, cols, from, by) => (rows * cols > MOST || rows < 1 || cols < 1 ? NaN : one(Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => from + (r * cols + c) * by)))), [undefined, 1, 1, 1]),
    MMULT: guard(([a, b]) => { const x = grid(a); const y = grid(b); return x[0].length !== y.length || [...x.flat(), ...y.flat()].some((v) => typeof v !== 'number') ? fail(ERR.value) : one(x.map((r) => y[0].map((_, c) => r.reduce((s, v, i) => s + num(v) * num(y[i][c]), 0)))) }),
    BASE: N((n, b, w) => Math.trunc(n).toString(b).toUpperCase().padStart(w, '0'), [undefined, undefined, 0]),
    DEC2BIN: N((n, w) => (n < 0 ? (n + 1024) : n).toString(2).padStart(w, '0'), [undefined, 0]), DEC2HEX: N((n, w) => (n < 0 ? n + 2 ** 40 : n).toString(16).toUpperCase().padStart(w, '0'), [undefined, 0]),
    BIN2DEC: text((s) => { const n = parseInt(s, 2); return Number.isNaN(n) ? fail(ERR.num) : s.length === 10 && s[0] === '1' ? n - 1024 : n }), HEX2DEC: text((s) => { const n = parseInt(s, 16); return Number.isNaN(n) ? fail(ERR.num) : n >= 2 ** 39 ? n - 2 ** 40 : n }),

    // ---- statistics
    'STDEV.S': L((n) => Math.sqrt(spread(n) / (n.length - 1)), 2), 'STDEV.P': L((n) => Math.sqrt(spread(n) / n.length)), 'VAR.S': L((n) => spread(n) / (n.length - 1), 2), 'VAR.P': L((n) => spread(n) / n.length),
    DEVSQ: L(spread), AVEDEV: L((n) => { const m = mean(n); return mean(n.map((x) => Math.abs(x - m))) }),
    GEOMEAN: L((n) => (n.some((x) => x <= 0) ? fail(ERR.num) : Math.exp(mean(n.map(Math.log))))), HARMEAN: L((n) => (n.some((x) => x <= 0) ? fail(ERR.num) : n.length / total(n.map((x) => 1 / x)))),
    SKEW: L((n) => { const m = mean(n); const s = Math.sqrt(spread(n) / (n.length - 1)); return n.length / ((n.length - 1) * (n.length - 2)) * total(n.map((x) => ((x - m) / s) ** 3)) }, 3),
    'MODE.SNGL': L(mode),
    LARGE: K((n, k) => [...n].sort((a, b) => b - a)[Math.ceil(k) - 1]), SMALL: K((n, k) => [...n].sort((a, b) => a - b)[Math.ceil(k) - 1]),
    'PERCENTILE.INC': K(percentile), 'PERCENTILE.EXC': K(percentileExc), 'QUARTILE.INC': K((n, q) => percentile(n, Math.trunc(q) / 4)), 'QUARTILE.EXC': K((n, q) => percentileExc(n, Math.trunc(q) / 4)),
    'PERCENTRANK.INC': ([range, x, digits]) => { const n = numbers([range]); const v = num(x); const d = num(digits ?? 3); if (isError(n)) return n; if (isError(v)) return v; const s = [...n].sort((a, b) => a - b); if (!s.length || v < s[0] || v > s.at(-1)) return fail(ERR.na); const i = s.findLastIndex((y) => y <= v); const p = s[i] === v ? s.indexOf(v) : i + (v - s[i]) / (s[i + 1] - s[i]); return cut(s.length === 1 ? 1 : p / (s.length - 1), d) },
    'RANK.EQ': ([x, range, up]) => { const v = num(x); const n = numbers([range]); if (isError(v)) return v; if (isError(n)) return n; const asc = up != null && bool(up) === true; return n.includes(v) ? 1 + n.filter((y) => (asc ? y < v : y > v)).length : fail(ERR.na) },
    'RANK.AVG': ([x, range, up]) => { const first = M['RANK.EQ']([x, range, up]); return isError(first) ? first : first + (numbers([range]).filter((y) => y === num(x)).length - 1) / 2 },
    CORREL: pairsOf((x, y) => co(x, y) / Math.sqrt(spread(x) * spread(y))), RSQ: pairsOf((x, y) => co(x, y) ** 2 / (spread(x) * spread(y))),
    'COVARIANCE.P': pairsOf((x, y) => co(x, y) / x.length), 'COVARIANCE.S': pairsOf((x, y) => co(x, y) / (x.length - 1)),
    SLOPE: pairsOf((y, x) => co(x, y) / spread(x)), INTERCEPT: pairsOf((y, x) => mean(y) - mean(x) * co(x, y) / spread(x)),
    STEYX: pairsOf((y, x) => Math.sqrt((spread(y) - co(x, y) ** 2 / spread(x)) / (x.length - 2))),
    'FORECAST.LINEAR': ([at, y, x]) => { const v = num(at); if (isError(v)) return v; const m = M.SLOPE([y, x]); const b = M.INTERCEPT([y, x]); return isError(m) ? m : isError(b) ? b : m * v + b },
    'NORM.S.DIST': N((z, c) => (c ? below(z) : density(z)), [undefined, 1]), 'NORM.DIST': N((x, m, s, c) => (s <= 0 ? NaN : c ? below((x - m) / s) : density((x - m) / s) / s), [undefined, undefined, undefined, 1]),
    'NORM.S.INV': N(inverse), 'NORM.INV': N((p, m, s) => (s <= 0 ? NaN : m + s * inverse(p))),
    FREQUENCY: ([data, bins]) => { const n = numbers([data]); const b = numbers([bins]); if (isError(n)) return n; if (isError(b)) return b; const s = [...b].sort((x, y) => x - y); return { range: [...s, Infinity].map((hi, i) => [n.filter((v) => v <= hi && (i === 0 || v > s[i - 1])).length]) } },

    // ---- finding things
    VLOOKUP: lookup((t) => t), HLOOKUP: lookup(transpose),
    LOOKUP: ([key, where, from]) => { const t = grid(where); const wide = t[0].length > t.length; const list = from == null && t.length > 1 && t[0].length > 1 ? (wide ? t[0] : t.map((r) => r[0])) : line(where); const out = from == null ? (t.length > 1 && t[0].length > 1 ? (wide ? t.at(-1) : t.map((r) => r.at(-1))) : list) : line(from); const i = sorted(key, list); return i < 0 ? fail(ERR.na) : out[i] ?? null },
    MATCH: ([key, range, type]) => { if (key?.range) key = key.range[0][0]; const list = line(range); const t = type == null ? 1 : num(type); if (isError(t)) return t; const i = t === 0 ? find(key, list, 2) : t > 0 ? sorted(key, list) : down(key, list); return i < 0 ? fail(ERR.na) : i + 1 },
    XMATCH: ([key, range, how, way]) => { const i = xfind(key, line(range), how, way); return i < 0 ? fail(ERR.na) : i + 1 },
    XLOOKUP: ([key, where, from, otherwise, how, way]) => {
      const w = grid(where)
      const down = w.length > 1 || w[0].length === 1
      const i = xfind(key, line(where), how, way)
      if (i < 0) return otherwise ?? fail(ERR.na)
      const out = grid(from)
      return one(down ? [out[i] || [fail(ERR.value)]] : out.map((r) => [r[i]]))
    },
    INDEX: ([range, r, c]) => {
      const t = grid(range)
      let row = num(r ?? 0)
      let col = c == null ? null : num(c)
      if (isError(row)) return row
      if (isError(col)) return col
      if (col == null) { if (t.length === 1) { col = row; row = 1 } else col = t[0].length === 1 ? 1 : 0 }
      row = Math.trunc(row)
      col = Math.trunc(col)
      if (row < 0 || col < 0 || row > t.length || col > t[0].length) return fail(ERR.ref)
      const rows = row ? [t[row - 1]] : t
      return one(col ? rows.map((x) => [x[col - 1]]) : rows)
    },
    TRANSPOSE: ([v]) => one(transpose(grid(v))),
    FILTER: ([v, keep, otherwise]) => { const t = grid(v); const k = grid(keep); const down = k.length === t.length && k[0].length === 1; const yes = (x) => { const b = bool(x); return !isError(b) && b }; const rows = down ? t.filter((_, i) => yes(k[i][0])) : t.map((r) => r.filter((_, i) => yes(k[0][i]))); return rows.length && rows[0].length ? one(rows) : otherwise ?? fail('#CALC!') },
    UNIQUE: ([v]) => { const seen = new Set(); return one(grid(v).filter((r) => { const k = JSON.stringify(r.map((x) => (typeof x === 'string' ? x.toLowerCase() : x))); return !seen.has(k) && seen.add(k) })) },
    SORT: ([v, by, way]) => { const k = num(by ?? 1) - 1; const d = num(way ?? 1); return one([...grid(v)].sort((a, b) => order(a[k], b[k]) * d)) },
    SORTBY: ([v, ...by]) => { const keys = []; for (let i = 0; i < by.length; i += 2) keys.push([line(by[i]), num(by[i + 1] ?? 1)]); return one(grid(v).map((r, i) => [r, i]).sort((a, b) => { for (const [l, d] of keys) { const o = order(l[a[1]], l[b[1]]) * d; if (o) return o } return a[1] - b[1] }).map(([r]) => r)) },
    // (By rows, by columns, or both.)
    TAKE: ([v, down, across]) => { const [a, b] = [down, across].map((x) => (x == null ? null : num(x))); return [a, b].find(isError) || some(ends(grid(v), a, b, (l, k) => (k < 0 ? l.slice(k) : l.slice(0, k)))) },
    DROP: ([v, down, across]) => { const [a, b] = [down, across].map((x) => (x == null ? null : num(x))); return [a, b].find(isError) || some(ends(grid(v), a, b, (l, k) => (k < 0 ? l.slice(0, k) : l.slice(k)))) },
    CHOOSEROWS: ([v, ...which]) => { const t = grid(v); const at = flat(which).map((k) => nth(k, t.length)); return at.find(isError) || some(at.map((i) => t[i])) },
    CHOOSECOLS: ([v, ...which]) => { const t = grid(v); const at = flat(which).map((k) => nth(k, t[0].length)); return at.find(isError) || some(t.map((r) => at.map((i) => r[i]))) },
    HSTACK: (args) => { const g = args.map(grid); const h = Math.max(...g.map((t) => t.length)); return one(Array.from({ length: h }, (_, i) => g.flatMap((t) => t[i] || Array(t[0].length).fill(fail(ERR.na))))) },
    TOCOL: ([v, skip, across]) => { const l = kept(v, skip, across); return isError(l) ? l : some(l.map((x) => [x])) }, TOROW: ([v, skip, across]) => { const l = kept(v, skip, across); return isError(l) ? l : some(l.length ? [l] : []) },
    WRAPROWS: ([v, n, pad]) => wrapped(v, n, pad), WRAPCOLS: ([v, n, pad]) => { const w = wrapped(v, n, pad); return w?.range ? one(transpose(w.range)) : w },
    EXPAND: ([v, h, w, pad]) => { const t = grid(v); const a = h == null ? t.length : num(h); const b = w == null ? t[0].length : num(w); const bad = [a, b].find(isError); if (bad) return bad; if (a < t.length || b < t[0].length || a * b > MOST) return fail(ERR.value); return one(Array.from({ length: a }, (_, r) => Array.from({ length: b }, (_, c) => t[r]?.[c] ?? (r < t.length && c < t[0].length ? null : pad ?? fail(ERR.na))))) },
    RANDARRAY: N((h, w, lo, hi, whole) => (h < 1 || w < 1 || h * w > MOST ? NaN : one(Array.from({ length: h }, () => Array.from({ length: w }, () => (whole ? Math.floor(lo + Math.random() * (hi - lo + 1)) : lo + Math.random() * (hi - lo)))))), [1, 1, 0, 1, 0]),
    // With a LAMBDA to do for each.
    MAP: (args) => { const f = args.at(-1)?.lambda; const g = args.slice(0, -1).map(grid); return f && g.length ? one(g[0].map((row, r) => row.map((_, c) => f(...g.map((t) => t[r]?.[c] ?? null))))) : fail(ERR.value) },
    REDUCE: ([start, v, f]) => (f?.lambda ? grid(v).flat().reduce((sum, x) => f.lambda(sum, x), start) : fail(ERR.value)),
    SCAN: ([start, v, f]) => { if (!f?.lambda) return fail(ERR.value); let sum = start; return one(grid(v).map((row) => row.map((x) => (sum = f.lambda(sum, x))))) },
    BYROW: ([v, f]) => (f?.lambda ? one(grid(v).map((row) => [f.lambda({ range: [row] })])) : fail(ERR.value)), BYCOL: ([v, f]) => (f?.lambda ? one([transpose(grid(v)).map((col) => f.lambda({ range: col.map((x) => [x]) }))]) : fail(ERR.value)),
    MAKEARRAY: ([h, w, f]) => { const a = num(h); const b = num(w); return [a, b].find(isError) || (!f?.lambda || a < 1 || b < 1 || a * b > MOST ? fail(ERR.value) : one(Array.from({ length: a }, (_, r) => Array.from({ length: b }, (_, c) => f.lambda(r + 1, c + 1))))) },
    VSTACK: (args) => { const w = Math.max(...args.map((a) => grid(a)[0].length)); return one(args.flatMap(grid).map((r) => [...r, ...Array(w - r.length).fill(fail(ERR.na))])) },
    ADDRESS: ([r, c, abs, a1, sheet]) => { const row = num(r); const col = num(c); const k = num(abs ?? 1); let s = ''; for (let n = col; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return `${sheet == null ? '' : `${/^\w+$/.test(sheet) ? sheet : `'${sheet}'`}!`}${k === 1 || k === 3 ? '$' : ''}${s}${k <= 2 ? '$' : ''}${row}` },
    HYPERLINK: ([to, label]) => label ?? to,
    NA: () => fail(ERR.na), TRUE: () => true, FALSE: () => false,
    XOR: (args) => { const v = flat(args).filter((x) => x != null).map(bool); return v.find(isError) || v.filter(Boolean).length % 2 === 1 },
    ISERR: ([a]) => isError(a) && a.code !== ERR.na, ISNA: ([a]) => isError(a) && a.code === ERR.na, ISLOGICAL: ([a]) => typeof a === 'boolean', ISNONTEXT: ([a]) => typeof a !== 'string',
    ISEVEN: N((n) => Math.trunc(n) % 2 === 0), ISODD: N((n) => Math.trunc(n) % 2 !== 0),
    'ERROR.TYPE': ([a]) => { const i = ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A'].indexOf(a?.code); return i < 0 ? fail(ERR.na) : i + 1 },
    TYPE: ([a]) => (isError(a) ? 16 : a?.range ? 64 : typeof a === 'string' ? 2 : typeof a === 'boolean' ? 4 : 1),
    N: ([a]) => (isError(a) ? a : typeof a === 'number' ? a : a === true ? 1 : 0), T: ([a]) => (typeof a === 'string' ? a : ''),

    // ---- dates and times
    DATE: N((y, m, d) => { const n = serial(y < 1900 ? y + 1900 : y, m - 1, d); return n < 0 ? NaN : n }), TIME: N((h, m, s) => ((h * 3600 + m * 60 + s) % 86400) / 86400),
    YEAR: D((n) => utc(n).getUTCFullYear()), MONTH: D((n) => utc(n).getUTCMonth() + 1), DAY: D((n) => utc(n).getUTCDate()),
    HOUR: D((n) => Math.floor(seconds(n) / 3600)), MINUTE: D((n) => Math.floor(seconds(n) / 60) % 60), SECOND: D((n) => seconds(n) % 60),
    WEEKDAY: D((n, t = 1) => { const d = utc(n).getUTCDay(); if (t === 1) return d + 1; if (t === 2) return (d + 6) % 7 + 1; if (t === 3) return (d + 6) % 7; return t >= 11 && t <= 17 ? (d - (t - 10) + 7) % 7 + 1 : fail(ERR.num) }),
    WEEKNUM: D((n, t = 1) => { if (t === 21) return weekNumber(n); const first = serial(utc(n).getUTCFullYear(), 0, 1); const starts = t === 1 ? 0 : t === 2 ? 1 : (t - 10) % 7; return Math.floor((Math.floor(n) - first + (utc(first).getUTCDay() - starts + 7) % 7) / 7) + 1 }), ISOWEEKNUM: D(weekNumber),
    EDATE: D((n, m) => addMonths(n, m)), EOMONTH: D((n, m) => addMonths(n, m, true)),
    DATEVALUE: ([s]) => { const n = parseDate(str(s)); return n == null ? fail(ERR.value) : Math.floor(n) }, TIMEVALUE: ([s]) => { const n = parseDate(str(s)); return n == null ? fail(ERR.value) : n - Math.floor(n) },
    DAYS: ([a, b]) => { const x = day(a); const y = day(b); return isError(x) ? x : isError(y) ? y : Math.floor(x) - Math.floor(y) },
    DAYS360: ([a, b, e]) => { const x = day(a); const y = day(b); return isError(x) ? x : isError(y) ? y : days360(x, y, e != null && bool(e)) },
    DATEDIF: ([a, b, unit]) => {
      const x = day(a); const y = day(b)
      if (isError(x)) return x
      if (isError(y)) return y
      if (x > y) return fail(ERR.num)
      const p = utc(x); const q = utc(y)
      const months = (q.getUTCFullYear() - p.getUTCFullYear()) * 12 + q.getUTCMonth() - p.getUTCMonth() - (q.getUTCDate() < p.getUTCDate() ? 1 : 0)
      switch (String(unit).toUpperCase()) {
        case 'D': return Math.floor(y) - Math.floor(x)
        case 'M': return months
        case 'Y': return Math.floor(months / 12)
        case 'YM': return months % 12
        case 'MD': return Math.floor(y) - addMonths(x, months)
        case 'YD': return Math.floor(y) - addMonths(x, Math.floor(months / 12) * 12)
      }
      return fail(ERR.num)
    },
    YEARFRAC: ([a, b, basis]) => {
      let x = day(a); let y = day(b); const k = num(basis ?? 0)
      if (isError(x)) return x
      if (isError(y)) return y
      if (x > y) [x, y] = [y, x]
      x = Math.floor(x); y = Math.floor(y)
      if (k === 0 || k === 4) return days360(x, y, k === 4) / 360
      if (k === 2) return (y - x) / 360
      if (k === 3) return (y - x) / 365
      const from = utc(x).getUTCFullYear(); const to = utc(y).getUTCFullYear()
      const leap = (v) => new Date(Date.UTC(v, 2, 0)).getUTCDate() === 29
      if (to === from) return (y - x) / (leap(from) ? 366 : 365)
      if (addMonths(x, 12) >= y) { const feb = [from, to].filter(leap).some((v) => { const d = serial(v, 1, 29); return d >= x && d <= y }); return (y - x) / (feb ? 366 : 365) }
      return (y - x) / ((serial(to + 1, 0, 1) - serial(from, 0, 1)) / (to - from + 1))
    },
    NETWORKDAYS: ([a, b, h]) => networkdays(a, b, working(null, h)), 'NETWORKDAYS.INTL': ([a, b, w, h]) => networkdays(a, b, working(w, h)), WORKDAY: ([a, n, h]) => workday(a, n, working(null, h)), 'WORKDAY.INTL': ([a, n, w, h]) => workday(a, n, working(w, h)),

    // ---- text
    PROPER: text((s) => s.toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())),
    SUBSTITUTE: ([a, b, c, nth]) => { const [s, x, y] = [a, b, c].map(str); const bad = [s, x, y].find(isError); if (bad) return bad; if (!x) return s; if (nth == null) return s.split(x).join(y); const k = num(nth); let i = -1; for (let n = 0; n < k; n++) { i = s.indexOf(x, i + 1); if (i < 0) return s } return s.slice(0, i) + y + s.slice(i + x.length) },
    REPLACE: ([a, from, n, b]) => { const s = str(a); const i = num(from); const k = num(n); const t = str(b); return [s, i, k, t].find(isError) || s.slice(0, i - 1) + t + s.slice(i - 1 + k) },
    FIND: ([x, a, from]) => { const s = str(a); const t = str(x); const k = num(from ?? 1); const bad = [s, t, k].find(isError); if (bad) return bad; const i = s.indexOf(t, k - 1); return i < 0 || k < 1 ? fail(ERR.value) : i + 1 },
    SEARCH: ([x, a, from]) => { const s = str(a); const t = str(x); const k = num(from ?? 1); const bad = [s, t, k].find(isError); if (bad) return bad; const at = wildcard(t).find(s.slice(k - 1)); return at >= 0 ? at + k : fail(ERR.value) },
    EXACT: ([a, b]) => { const x = str(a); const y = str(b); return isError(x) ? x : isError(y) ? y : x === y },
    REPT: ([a, n]) => { const s = str(a); const k = num(n); return isError(s) ? s : isError(k) ? k : k < 0 || s.length * k > 32767 ? fail(ERR.value) : s.repeat(Math.trunc(k)) },
    CHAR: N((n) => (n >= 1 && n <= 255 ? new TextDecoder('windows-1252').decode(Uint8Array.of(n)) : fail(ERR.value))), UNICHAR: N((n) => (n >= 1 && n <= 0x10ffff ? String.fromCodePoint(n) : fail(ERR.value))),
    CODE: text((s) => (s ? s.codePointAt(0) : fail(ERR.value))), UNICODE: text((s) => (s ? s.codePointAt(0) : fail(ERR.value))),
     
    CLEAN: text((s) => s.replace(/[\x00-\x1f]/g, '')),
    VALUE: ([a]) => { if (typeof a === 'number') return a; const s = str(a); if (isError(s)) return s; const n = literal(s.trim().replace(/^\((.*)\)$/, '-$1')); return typeof n === 'number' ? n : parseDate(s) ?? fail(ERR.value) },
    NUMBERVALUE: ([a, point, group]) => { const s = str(a); if (isError(s)) return s; const n = literal(s.replace(/\s/g, '').split(group ?? ',').join('').replace(point ?? '.', '.')); return typeof n === 'number' ? n : n == null ? 0 : fail(ERR.value) },
    TEXT: ([v, how]) => { if (isError(v)) return v; const x = typeof v === 'string' ? (typeof literal(v) === 'number' ? literal(v) : parseDate(v) ?? v) : v ?? 0; try { return formatNumber(str(how), x) } catch { return fail(ERR.value) } },
    FIXED: ([n, d, plain]) => { const x = num(n); const k = num(d ?? 2); return isError(x) ? x : isError(k) ? k : fixed(x, k, !(plain != null && bool(plain))) }, DOLLAR: ([n, d]) => { const x = num(n); const k = num(d ?? 2); if (isError(x)) return x; const s = `$${fixed(Math.abs(x), k, true)}`; return x < 0 ? `(${s})` : s },
    TEXTJOIN: ([sep, skip, ...rest]) => { const by = flat([sep]).map(str); const v = flat(rest).map(str); const bad = v.find(isError); if (bad) return bad; const list = bool(skip ?? true) ? v.filter((s) => s !== '') : v; return list.reduce((s, x, i) => s + (i ? by[(i - 1) % by.length] : '') + x, '') },
    TEXTBEFORE: ([a, x, n]) => part(a, x, n, true), TEXTAFTER: ([a, x, n]) => part(a, x, n, false),
    TEXTSPLIT: ([a, cols, rows]) => { const s = str(a); if (isError(s)) return s; const lines = rows == null ? [s] : s.split(str(rows)); const t = lines.map((l) => (cols == null ? [l] : l.split(str(cols)))); const w = Math.max(...t.map((r) => r.length)); return one(t.map((r) => [...r, ...Array(w - r.length).fill(fail(ERR.na))])) },

    // ---- money
    PMT: N(pmt, [undefined, undefined, undefined, 0, 0]), FV: N(fvOf, [undefined, undefined, 0, 0, 0]),
    PV: N((r, n, p, fv, t) => (r === 0 ? -(fv + p * n) : -(fv + p * (1 + r * due(t)) * ((1 + r) ** n - 1) / r) / (1 + r) ** n), [undefined, undefined, 0, 0, 0]),
    NPER: N((r, p, pv, fv, t) => (r === 0 ? -(pv + fv) / p : Math.log((p * (1 + r * due(t)) - fv * r) / (pv * r + p * (1 + r * due(t)))) / Math.log(1 + r)), [undefined, undefined, undefined, 0, 0]),
    IPMT: N(ipmt, [undefined, undefined, undefined, undefined, 0, 0]), PPMT: N((r, k, n, pv, fv, t) => pmt(r, n, pv, fv, t) - ipmt(r, k, n, pv, fv, t), [undefined, undefined, undefined, undefined, 0, 0]),
    CUMIPMT: N((r, n, pv, a, b, t) => { let s = 0; for (let k = a; k <= b; k++) s += ipmt(r, k, n, pv, 0, t); return s }), CUMPRINC: N((r, n, pv, a, b, t) => { let s = 0; for (let k = a; k <= b; k++) s += pmt(r, n, pv, 0, t) - ipmt(r, k, n, pv, 0, t); return s }),
    RATE: N((n, p, pv, fv, t, g) => solve((r) => (r === 0 ? pv + p * n + fv : pv * (1 + r) ** n + p * (1 + r * due(t)) * ((1 + r) ** n - 1) / r + fv), g), [undefined, undefined, undefined, 0, 0, 0.1]),
    NPV: ([r, ...rest]) => { const k = num(r); const n = numbers(rest); return isError(k) ? k : isError(n) ? n : n.reduce((s, v, i) => s + v / (1 + k) ** (i + 1), 0) },
    IRR: ([v, g]) => { const n = numbers([v]); if (isError(n)) return n; if (!n.some((x) => x > 0) || !n.some((x) => x < 0)) return fail(ERR.num); const r = solve((k) => n.reduce((s, x, i) => s + x / (1 + k) ** i, 0), g == null ? 0.1 : num(g)); return Number.isFinite(r) ? r : fail(ERR.num) },
    XNPV: ([r, v, d]) => { const k = num(r); const n = flat([v]).map(num); const t = flat([d]).map(day); return [k, ...n, ...t].find(isError) || n.reduce((s, x, i) => s + x / (1 + k) ** ((t[i] - t[0]) / 365), 0) },
    XIRR: ([v, d, g]) => { const n = flat([v]).map(num); const t = flat([d]).map(day); const bad = [...n, ...t].find(isError); if (bad) return bad; const r = solve((k) => n.reduce((s, x, i) => s + x / (1 + k) ** ((t[i] - t[0]) / 365), 0), g == null ? 0.1 : num(g)); return Number.isFinite(r) ? r : fail(ERR.num) },
    MIRR: ([v, f1, f2]) => { const n = numbers([v]); const a = num(f1); const b = num(f2); if (isError(n)) return n; const k = n.length - 1; const pos = n.reduce((s, x, i) => s + (x > 0 ? x * (1 + b) ** (k - i) : 0), 0); const neg = n.reduce((s, x, i) => s + (x < 0 ? x / (1 + a) ** i : 0), 0); return neg === 0 ? fail(ERR.div0) : (-pos / neg) ** (1 / k) - 1 },
    EFFECT: N((r, n) => (1 + r / Math.trunc(n)) ** Math.trunc(n) - 1), NOMINAL: N((r, n) => ((1 + r) ** (1 / Math.trunc(n)) - 1) * Math.trunc(n)),
    SLN: N((c, s, l) => (c - s) / l), SYD: N((c, s, l, p) => (c - s) * (l - p + 1) * 2 / (l * (l + 1))),
    DDB: N((c, s, l, p, f) => { let left = c; let d = 0; for (let i = 1; i <= p; i++) { d = Math.min(left * f / l, Math.max(0, left - s)); left -= d } return d }, [undefined, undefined, undefined, undefined, 2]),

    // ---- made from the others
    AVERAGEA: (args) => { const v = flat(args).filter((x) => x != null).map((x) => (typeof x === 'string' ? 0 : num(x))); return v.find(isError) || (v.length ? mean(v) : fail(ERR.div0)) },
    MAXA: (args) => { const v = flat(args).filter((x) => x != null).map((x) => (typeof x === 'string' ? 0 : num(x))); return v.find(isError) || Math.max(0, ...v) }, MINA: (args) => { const v = flat(args).filter((x) => x != null).map((x) => (typeof x === 'string' ? 0 : num(x))); return v.find(isError) || (v.length ? Math.min(...v) : 0) },
    // A database: headings on top, and what to match written under the same headings.
    DSUM: db('SUM'), DAVERAGE: db('AVERAGE'), DCOUNT: db('COUNT'), DCOUNTA: db('COUNTA'), DMAX: db('MAX'), DMIN: db('MIN')
  }

  function part (a, x, nth, before) {
    const s = str(a); const t = str(x); const n = num(nth ?? 1)
    const bad = [s, t, n].find(isError)
    if (bad) return bad
    let i = n > 0 ? -1 : s.length
    for (let k = 0; k < Math.abs(n); k++) { i = n > 0 ? s.indexOf(t, i + 1) : s.lastIndexOf(t, i - 1); if (i < 0) return fail(ERR.na) }
    return before ? s.slice(0, i) : s.slice(i + t.length)
  }

  function db (fn) {
    return ([data, field, where]) => {
      const t = grid(data)
      const w = grid(where)
      const col = typeof field === 'number' ? field - 1 : t[0].findIndex((h) => same(h, field))
      if (col < 0 || col >= t[0].length) return fail(ERR.value)
      const at = w[0].map((h) => t[0].findIndex((x) => same(x, h)))
      const tests = w.slice(1).map((r) => r.map((c, i) => (c == null || c === '' || at[i] < 0 ? null : [at[i], criterion(typeof c === 'string' && !/^[<>=]/.test(c) ? `${c}*` : c)])).filter(Boolean))
      const rows = t.slice(1).filter((r) => tests.some((list) => list.every(([i, ok]) => ok(r[i]))))
      return FUNCTIONS[fn]([{ range: rows.length ? rows.map((r) => [r[col]]) : [[null]] }])
    }
  }

  // The names some of these went by before 2010, still in most workbooks.
  for (const [old, now] of Object.entries({ STDEV: 'STDEV.S', STDEVP: 'STDEV.P', VAR: 'VAR.S', VARP: 'VAR.P', MODE: 'MODE.SNGL', PERCENTILE: 'PERCENTILE.INC', QUARTILE: 'QUARTILE.INC', PERCENTRANK: 'PERCENTRANK.INC', RANK: 'RANK.EQ', PEARSON: 'CORREL', COVAR: 'COVARIANCE.P', FORECAST: 'FORECAST.LINEAR', NORMSDIST: 'NORM.S.DIST', NORMDIST: 'NORM.DIST', NORMSINV: 'NORM.S.INV', NORMINV: 'NORM.INV', 'ISO.CEILING': 'CEILING.MATH' })) M[old] = M[now]
  M.MODE = M['MODE.SNGL']
  return M
}
