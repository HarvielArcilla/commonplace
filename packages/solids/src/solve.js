// Makes a sketch obey its rules and sizes.
//
// Every rule is one or two sums over the sketch's points and radii that
// should come to zero. From where things are now, Newton's method moves them
// to where all of them do, by the least movement there is each time, so what
// isn't held stays put. What's in the sketch in separate pieces is solved
// piece by piece: the sums grow with the cube of their number, so ten small
// ones take a hundredth of the time of one big one.
//
// It says, too, what can still move, and which rules fight each other or say
// nothing new, from the same sums.
//
//   solve({ vars: [numbers], weights: [how easily each moves], rules: [{ id, uses: [which], f: (values) => [numbers] }] })

const ENOUGH = 1e-9
const STEPS = 60

// -> { vars, ok, wrong: [ids of rules that can't be met], idle: [ids that say
//      nothing new], free: how many ways it can still move, held: [whether
//      each var is] }
export function solve ({ vars, weights, rules }) {
  const out = { vars: Float64Array.from(vars), ok: true, wrong: [], idle: [], free: 0, held: new Array(vars.length).fill(false) }
  for (const group of apart(vars.length, rules)) {
    if (!group.rules.length) { out.free += group.vars.filter((v) => weights[v] > 0).length; for (const v of group.vars) out.held[v] = weights[v] === 0; continue }
    part(out, group, weights)
  }
  out.ok = !out.wrong.length
  return out
}

// What has nothing to do with each other: { vars, rules } for each.
export function apart (n, rules) {
  const up = Int32Array.from({ length: n }, (_, i) => i)
  const top = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i] } return i }
  for (const r of rules) for (const v of r.uses) up[top(v)] = top(r.uses[0])
  const groups = new Map()
  for (let i = 0; i < n; i++) { const t = top(i); if (!groups.has(t)) groups.set(t, { vars: [], rules: [] }); groups.get(t).vars.push(i) }
  for (const r of rules) if (r.uses.length) groups.get(top(r.uses[0])).rules.push(r)
  return [...groups.values()]
}

function part (out, { vars, rules }, weights) {
  const x = out.vars
  const movable = vars.filter((v) => weights[v] > 0)
  const place = new Map(movable.map((v, i) => [v, i]))
  // (How big things are, so a millimeter in a bridge counts as little as a
  // micron in a watch.)
  let size = 1e-6
  for (const v of vars) size = Math.max(size, Math.abs(x[v]))
  const enough = Math.max(ENOUGH, size * 1e-11)

  const values = (r) => r.uses.map((v) => x[v])
  const errors = () => rules.map((r) => r.f(values(r)))
  const slopes = (errs) => {
    const rows = []
    rules.forEach((r, ri) => {
      const at = values(r)
      const own = errs[ri].map(() => new Map())
      r.uses.forEach((v, k) => {
        if (!place.has(v)) return
        const h = Math.max(1e-7, Math.abs(at[k]) * 1e-7)
        const was = at[k]
        at[k] = was + h; const up = r.f(at)
        at[k] = was - h; const down = r.f(at)
        at[k] = was
        up.forEach((u, e) => { const d = (u - down[e]) / (2 * h); if (d) own[e].set(place.get(v), (own[e].get(place.get(v)) || 0) + d) })
      })
      own.forEach((m, e) => rows.push({ rule: r.id, by: m, err: errs[ri][e] }))
    })
    return rows
  }
  const total = (errs) => { let n = 0; for (const e of errs) for (const v of e) n = Math.max(n, Math.abs(v)); return n }

  let errs = errors()
  let worst = total(errs)
  const start = movable.map((v) => x[v])
  let [best, bestWorst] = [start, worst]
  for (let step = 0; step < STEPS && worst > enough; step++) {
    const rows = slopes(errs)
    const move = least(rows, movable.map((v) => weights[v]), movable.length)
    const was = movable.map((v) => x[v])
    // (Not all the way if that makes it worse: a long step past a bend.)
    let [took, next] = [1, worst]
    for (let tries = 0; tries < 8; tries++, took /= 2) {
      movable.forEach((v, i) => { x[v] = was[i] + move[i] * took })
      errs = errors()
      next = total(errs)
      if (Number.isFinite(next) && (next < worst || next <= enough)) break
    }
    if (!Number.isFinite(next)) { movable.forEach((v, i) => { x[v] = was[i] }); break }
    const better = next < bestWorst
    if (better) { best = movable.map((v) => x[v]); bestWorst = next }
    if (!better && step > 20) break
    worst = next
  }
  const met = bestWorst <= Math.max(1e-6, size * 1e-8)
  movable.forEach((v, i) => { x[v] = (met ? best : start)[i] })

  // What's held, and which rules are too many.
  const { extra, pivots, loose } = reduced(slopes(errors()), movable.length)
  for (const e of extra) (e.fights && !met ? out.wrong : out.idle).push(e.rule)
  if (!met && !extra.some((e) => e.fights)) for (const [i, r] of rules.entries()) if (total([r.f(values(r))]) > 1e-6 * size && i >= 0) out.wrong.push(r.id)
  out.wrong = [...new Set(out.wrong)]
  out.idle = [...new Set(out.idle)].filter((id) => !out.wrong.includes(id))
  out.free += movable.length - pivots
  for (const v of vars) out.held[v] = weights[v] === 0
  movable.forEach((v, i) => { out.held[v] = !loose[i] })
}

// The least movement (each counted by its weight) that puts every error
// right, going by the slopes: W Jt (J W Jt)^-1 -e.
function least (rows, w, n) {
  const m = rows.length
  const a = Array.from({ length: m }, () => new Float64Array(m + 1))
  let big = 0
  for (let i = 0; i < m; i++) {
    for (let j = 0; j <= i; j++) {
      const [p, q] = rows[i].by.size < rows[j].by.size ? [rows[i].by, rows[j].by] : [rows[j].by, rows[i].by]
      let s = 0
      for (const [k, v] of p) { const o = q.get(k); if (o) s += v * o * w[k] }
      a[i][j] = a[j][i] = s
    }
    big = Math.max(big, a[i][i])
    a[i][m] = -rows[i].err
  }
  // (A hair on the diagonal, so rules that say the same thing twice don't
  // divide by nothing.)
  for (let i = 0; i < m; i++) a[i][i] += big * 1e-13 + 1e-18
  // Cholesky would do, but not where a rule has no slope at all.
  for (let c = 0; c < m; c++) {
    let p = c
    for (let r = c + 1; r < m; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r
    if (p !== c) [a[c], a[p]] = [a[p], a[c]]
    const d = a[c][c]
    if (Math.abs(d) < 1e-300) continue
    for (let r = c + 1; r < m; r++) { const f = a[r][c] / d; if (f) for (let k = c; k <= m; k++) a[r][k] -= f * a[c][k] }
  }
  const y = new Float64Array(m)
  for (let r = m - 1; r >= 0; r--) { let s = a[r][m]; for (let k = r + 1; k < m; k++) s -= a[r][k] * y[k]; y[r] = Math.abs(a[r][r]) < 1e-300 ? 0 : s / a[r][r] }
  const move = new Float64Array(n)
  rows.forEach((row, i) => { for (const [k, v] of row.by) move[k] += v * y[i] * w[k] })
  return move
}

// The slopes, taken from one another till each says one thing: which rules
// add nothing (and whether they're wrong besides), how many things are held
// (pivots), and what's still loose.
function reduced (rows, n) {
  const kept = [] // { col, row: Float64Array }
  const extra = []
  for (const { rule, by, err } of rows) {
    const r = new Float64Array(n)
    let size = 0
    for (const [k, v] of by) { r[k] = v; size = Math.max(size, Math.abs(v)) }
    for (const k of kept) { const f = r[k.col]; if (f) for (let i = 0; i < n; i++) r[i] -= f * k.row[i] }
    let c = -1
    for (let i = 0; i < n; i++) if (Math.abs(r[i]) > Math.max(1e-6 * size, 1e-9) && (c < 0 || Math.abs(r[i]) > Math.abs(r[c]))) c = i
    if (c < 0) { extra.push({ rule, fights: Math.abs(err) > 1e-6 }); continue }
    const d = r[c]
    for (let i = 0; i < n; i++) r[i] /= d
    r[c] = 1
    for (const k of kept) { const f = k.row[c]; if (f) for (let i = 0; i < n; i++) k.row[i] -= f * r[i] }
    kept.push({ col: c, row: r })
  }
  const loose = new Array(n).fill(true)
  const cols = new Set(kept.map((k) => k.col))
  for (const k of kept) loose[k.col] = k.row.some((v, i) => i !== k.col && !cols.has(i) && Math.abs(v) > 1e-6)
  return { extra, pivots: kept.length, loose }
}
