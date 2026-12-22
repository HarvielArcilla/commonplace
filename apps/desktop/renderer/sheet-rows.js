// Where rows are in a spreadsheet's grid. Only those near the screen are in
// the table (sheet-view.js), so it's worked out: rows are all one height, and
// those hidden by a filter have none. A row's place is its place among the
// ones that show (v.flow, or its own number when they all do).

export const ROW_H = 24

const placeOf = (v, r) => {
  if (!v.flow) return r
  let [lo, hi] = [0, v.flow.length]
  while (lo < hi) { const mid = (lo + hi) >> 1; if (v.flow[mid] < r) lo = mid + 1; else hi = mid }
  return lo
}
// How far down the table a row is, and which row is that far down.
export const rowTop = (v, r) => ROW_H * (1 + placeOf(v, r))
export const rowAtPoint = (v, y) => {
  const count = v.flow ? v.flow.length : v.sheet.rows.length
  const i = Math.max(0, Math.min(count - 1, Math.floor(y / ROW_H) - 1))
  return v.flow ? v.flow[i] ?? 0 : i
}
