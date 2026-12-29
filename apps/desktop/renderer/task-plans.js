// The timeline (drag a bar to move it, its ends to make it longer) and how
// sprints and weeks have gone.

import { $t, locale } from '@commonplace/words'
import { readSprints, activeSprints } from '@commonplace/tasks/issues'
import { clash, linksOn } from '@commonplace/tasks/links'
import { timeline, burndown, velocity, pace, workload } from '@commonplace/tasks/plan'
import { showMinutes, timeReport } from '@commonplace/tasks/time'
import { addDays, dayOf, daysBetween, weekday } from '@commonplace/tasks/days'
import { el } from './ui.js'
import { setDates } from './task-links.js'
import { picked, allCardsOf, memberNames, typeMark, isWork, dayName } from './task-common.js'

const ZOOM = { week: [$t('Weeks'), 26], month: [$t('Months'), 9], quarter: [$t('Quarters'), 3.4] } // px a day
const NAMES = 240
const ROW = 34
const month = (day, opts) => new Date(`${day}T12:00:00`).toLocaleDateString(locale(), opts)

export function timelineView (v) {
  const all = timeline(v.ydoc).filter((t) => picked(v, t.card) && (!v.hideDone || !t.done))
  const undated = allCardsOf(v).filter((c) => isWork(c) && !c.start && !c.due && !c.done && picked(v, c))
  if (!all.length) return el('div', { class: 'empty' }, el('h2', {}, $t('No dates yet')), el('p', {}, $t('Tasks with a start or due date appear here as bars, epics as spans of their tasks, and milestones as markers.')))
  const zoom = ZOOM[v.zoom] ? v.zoom : 'month'
  const px = ZOOM[zoom][1]
  const today = dayOf()
  // From the first thing to the last, with room; always today.
  const from = addDays([...all.map((t) => t.start), today].sort()[0], -7)
  const to = addDays([...all.map((t) => t.end), today].sort().at(-1), zoom === 'quarter' ? 60 : 28)
  const days = daysBetween(from, to) + 1
  const x = (day) => daysBetween(from, day) * px

  // Epics with their tasks under them, then the rest.
  const epics = all.filter((t) => t.kind === 'epic')
  const inEpic = new Set(epics.map((e) => e.card.id))
  const rows = [...epics.flatMap((e) => [e, ...all.filter((t) => t.card.epic === e.card.id)]), ...all.filter((t) => t.kind !== 'epic' && !inEpic.has(t.card.epic))]
  const rowOf = new Map(rows.map((t, i) => [t.card.id, i]))

  const heads = []
  for (let d = `${from.slice(0, 7)}-01`; d <= to; d = addDays(d, 32).slice(0, 7) + '-01') heads.push(el('span', { class: 'tl-month', style: `left:${Math.max(0, x(d))}px` }, month(d, { month: 'long', ...(d.endsWith('-01-01') || heads.length === 0 ? { year: 'numeric' } : {}) })))
  const ticks = []
  if (zoom !== 'quarter') for (let i = 0; i < days; i++) { const d = addDays(from, i); if (zoom === 'week' || weekday(d) === 1) ticks.push(el('span', { class: 'tl-tick', style: `left:${i * px}px;width:${zoom === 'week' ? px : px * 7}px` }, String(Number(d.slice(8))))) }

  const bar = (t, i) => {
    const wide = Math.max(px, (daysBetween(t.start, t.end) + 1) * px)
    const label = $t('{title}: {isStart, select, true {{dayName}} other {{dayName2} to {dayName3}}}{hasParts, select, true {, {partsDone} of {parts} done} other {}}', { title: t.card.title || $t('Untitled'), dayName: t.start === t.end ? dayName(t.start) : '', dayName2: !(t.start === t.end) ? dayName(t.start) : '', dayName3: !(t.start === t.end) ? dayName(t.end) : '', isStart: t.start === t.end, partsDone: t.parts ? t.partsDone : '', parts: t.parts ? t.parts : '', hasParts: Boolean(t.parts) })
    const node = el('button', { type: 'button', class: `tl-bar tl-${t.kind}${wide < 26 ? ' short' : ''}${t.done ? ' done' : ''}${!t.done && t.end < today ? ' late' : ''}`, style: `top:${i * ROW + 7}px;left:${x(t.start)}px;width:${t.kind === 'milestone' ? 20 : wide}px;--part:${t.parts ? t.partsDone / t.parts : 0}`, title: label, 'aria-label': label }, t.kind === 'milestone' ? '' : el('span', { class: 'tl-end tl-from' }), t.kind === 'milestone' ? '' : el('span', { class: 'tl-end tl-to' }))
    if (v.writable && t.given) draggable(v, node, t, px)
    node.addEventListener('click', () => { if (!node.dataset.moved) v.openCard(t.card.id) })
    // (Without a mouse: arrows move it, with Shift its end.)
    node.addEventListener('keydown', (e) => {
      const n = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
      if (!n || !v.writable || !t.given) return
      e.preventDefault()
      shift(v, t, e.shiftKey ? 0 : n, n)
      requestAnimationFrame(() => requestAnimationFrame(() => v.main.querySelector(`[data-bar="${t.card.id}"]`)?.focus()))
    })
    node.dataset.bar = t.card.id
    return node
  }

  const scroller = el('div', { class: 'tl-scroll', onscroll: (e) => { v.tlAt = addDays(from, Math.round(e.target.scrollLeft / px)) } },
    el('div', { class: 'tl-inner', style: `width:${NAMES + days * px}px` },
      el('div', { class: 'tl-head' }, el('div', { class: 'tl-corner' }), el('div', { class: 'tl-dates' }, ...heads, ...ticks)),
      el('div', { class: 'tl-body', style: `height:${rows.length * ROW + 12}px` },
        el('div', { class: 'tl-names' }, ...rows.map((t) => el('button', { type: 'button', class: `tl-name${t.kind === 'epic' ? ' epic' : inEpic.has(t.card.epic) ? ' in-epic' : ''}`, onclick: () => v.openCard(t.card.id) }, typeMark(v.ydoc, t.card), el('span', {}, t.card.title || $t('Untitled'))))),
        el('div', { class: 'tl-chart', style: `background-size:${px * 7}px 100%;background-position:${((8 - weekday(from)) % 7) * px}px 0` },
          today >= from && today <= to ? el('i', { class: 'tl-today', style: `left:${x(today) + px / 2}px`, title: $t('Today') }) : null,
          waits(v, rows, rowOf, x, px),
          ...rows.map(bar)))))
  requestAnimationFrame(() => { scroller.scrollLeft = Math.max(0, x(v.tlAt && v.tlAt >= from ? v.tlAt : addDays(today, -10))) })
  return el('div', { class: 'tl' },
    el('div', { class: 'tl-bar-top' },
      el('div', { class: 'segments', role: 'group', 'aria-label': $t('Zoom level') }, ...Object.entries(ZOOM).map(([k, [name]]) => el('button', { type: 'button', 'aria-pressed': String(k === zoom), onclick: () => { v.zoom = k; v.render() } }, name))),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { scroller.scrollTo({ left: Math.max(0, x(addDays(today, -10))), behavior: 'smooth' }) } }, $t('Today')),
      undated.length ? el('span', { class: 'fineprint-plain' }, $t('{undatedCount, plural, one {# task} other {# tasks}} without a date {undatedCount, plural, one {isn’t} other {aren’t}} here', { undatedCount: undated.length })) : null),
    scroller)
}

// Lines from what's waited for to what waits.
function waits (v, rows, rowOf, x, px) {
  const NS = 'http://www.w3.org/2000/svg'
  const box = document.createElementNS(NS, 'svg')
  box.setAttribute('class', 'tl-waits')
  for (const t of rows) {
    for (const l of linksOn(t.card)) {
      if (l.type !== 'waits' || !rowOf.has(l.to)) continue
      const from = rows[rowOf.get(l.to)]
      const [x1, y1, x2, y2] = [x(from.end) + px, rowOf.get(l.to) * ROW + 17, x(t.start), rowOf.get(t.card.id) * ROW + 17]
      const p = document.createElementNS(NS, 'path')
      const mid = x2 > x1 + 14 ? x1 + 7 : x1 + 8
      p.setAttribute('d', x2 > x1 + 14 ? `M${x1} ${y1}H${mid}V${y2}H${x2 - 1}` : `M${x1} ${y1}H${mid}V${(y1 + y2) / 2}H${x2 - 8}V${y2}H${x2 - 1}`)
      if (!from.done && !t.done && clash(from.card, t.card)) p.setAttribute('class', 'clash')
      box.append(p)
    }
  }
  return box
}

function shift (v, t, a, b) {
  const [start, end] = [addDays(t.start, a), addDays(t.end, b)]
  if (end < start) return
  // (A task with one date keeps to one, unless it's made longer.)
  const one = !t.card.start || !t.card.due
  if (one && start === end) setDates(v, t.card.id, t.card.due ? { due: end } : { start })
  else setDates(v, t.card.id, t.kind === 'milestone' ? { due: end } : { start, due: end })
}

function draggable (v, node, t, px) {
  node.addEventListener('pointerdown', (e) => {
    if (e.button) return
    const from = e.clientX
    const { left, width } = { left: parseFloat(node.style.left), width: parseFloat(node.style.width) }
    // (A short one has no room for ends: it moves, and is made longer in its panel or with Shift and an arrow.)
    const edge = width < 26 ? null : e.target.classList.contains('tl-from') ? 'from' : e.target.classList.contains('tl-to') ? 'to' : null
    let n = 0
    delete node.dataset.moved
    node.setPointerCapture(e.pointerId)
    const move = (m) => {
      n = Math.round((m.clientX - from) / px)
      if (n) node.dataset.moved = '1'
      if (edge !== 'to') node.style.left = `${left + n * px}px`
      if (edge) node.style.width = `${Math.max(px, width + (edge === 'to' ? n : -n) * px)}px`
    }
    const up = () => {
      node.removeEventListener('pointermove', move)
      if (n) shift(v, t, edge === 'to' ? 0 : n, edge === 'from' ? 0 : n)
      v.render()
    }
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerup', up, { once: true })
    node.addEventListener('pointercancel', () => { n = 0; up() }, { once: true })
  })
}

// ---- reports ---------------------------------------------------------------------------

const svgEl = (tag, attrs, ...kids) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, x] of Object.entries(attrs)) n.setAttribute(k, x); n.append(...kids.filter(Boolean)); return n }
const tip = (text) => { const t = svgEl('title', {}); t.textContent = text; return t }
const label = (x, y, text, anchor = 'start') => { const t = svgEl('text', { x, y, 'text-anchor': anchor }); t.textContent = text; return t }

function burn (b) {
  const [W, H, L, T, B] = [640, 220, 34, 12, 26]
  const x = (i) => L + i / Math.max(1, b.days.length - 1) * (W - L - 12)
  const y = (n) => T + (1 - n / Math.max(1, b.total)) * (H - T - B)
  const past = b.days.filter((d) => d.left != null)
  const last = past.at(-1)
  return svgEl('svg', { class: 'report-chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': $t('{left} of {total} {unit} left', { left: last ? last.left : b.total, total: b.total, unit: b.unit }) },
    ...[0, 0.5, 1].map((p) => svgEl('line', { class: 'grid', x1: L, x2: W - 12, y1: y(b.total * p), y2: y(b.total * p) })),
    label(L - 8, y(b.total) + 4, String(b.total), 'end'), label(L - 8, y(0) + 4, '0', 'end'),
    label(L, H - 6, dayName(b.days[0].day)), label(W - 12, H - 6, dayName(b.days.at(-1).day), 'end'),
    svgEl('line', { class: 'ideal', x1: x(0), y1: y(b.total), x2: x(b.days.length - 1), y2: y(0) }),
    svgEl('polyline', { class: 'left', points: past.map((d, i) => `${x(i)},${y(d.left)}`).join(' ') }),
    ...past.map((d, i) => svgEl('circle', { class: 'left-dot', cx: x(i), cy: y(d.left), r: 4 }, tip($t('{day}: {n} left', { day: dayName(d.day), n: d.left })))))
}

// Bars side by side, two to a group: [{ name, a, b }].
function bars (groups, [aName, bName]) {
  const most = Math.max(1, ...groups.flatMap((g) => [g.a, g.b]))
  return el('div', { class: 'report-bars' },
    el('div', { class: 'report-groups' }, ...groups.map((g) => el('div', { class: 'report-group', title: `${g.name}. ${aName}: ${g.a}. ${bName}: ${g.b}` },
      el('span', { class: 'report-pair' }, el('i', { class: 'a', style: `height:${g.a / most * 100}%` }), el('i', { class: 'b', style: `height:${g.b / most * 100}%` })), el('span', { class: 'report-name' }, g.label ?? g.name)))),
    el('p', { class: 'report-key' }, el('i', { class: 'a' }), aName, el('i', { class: 'b' }), bName))
}

// Who has how much to do in the next weeks: darker is more.
function loadTable (v, w) {
  const people = w.people.filter((p) => p.id).map((p) => ({ ...p, name: memberNames(v)[p.id] || $t('Someone no longer in this project') })).sort((a, b) => a.name.localeCompare(b.name))
  const none = w.people.find((p) => !p.id)
  const open = (id) => { v.only.person = id || 'nobody'; v.see('list') }
  const row = (p, name) => el('tr', {},
    el('th', { scope: 'row' }, el('button', { type: 'button', class: 'link-button', title: $t('Show these tasks'), onclick: () => open(p.id) }, name)),
    ...p.weeks.map((n) => el('td', { style: p.id && n ? `--load:${Math.round(n / (w.most || 1) * 60)}%` : null, class: n ? 'some' : '' }, n ? n.toLocaleString(locale()) : '')),
    el('td', { class: 'undated' }, p.undated ? p.undated.toLocaleString(locale()) : ''))
  return el('div', { class: 'load-scroll' }, el('table', { class: 'load-table' },
    el('thead', {}, el('tr', {}, el('th'), ...w.weeks.map((x, i) => el('th', { scope: 'col' }, i ? month(x.from, { month: 'short', day: 'numeric' }) : $t('This week'))), el('th', { scope: 'col' }, $t('No date')))),
    el('tbody', {}, ...people.map((p) => row(p, p.name)), none ? row(none, $t('No one yet')) : null)))
}

// The same for time that was spent, a week a column, and what took the most.
function timeTable (v, t) {
  const say = (n) => (n ? showMinutes(n) : '')
  return el('div', { class: 'load-scroll' }, el('table', { class: 'load-table' },
    el('thead', {}, el('tr', {}, el('th'), ...t.weeks.map((w, i) => el('th', { scope: 'col' }, i === t.weeks.length - 1 ? $t('This week') : month(w, { month: 'short', day: 'numeric' }))), el('th', { scope: 'col' }, $t('Total')))),
    el('tbody', {}, ...t.people.map((p) => el('tr', {}, el('th', { scope: 'row' }, memberNames(v)[p.id] || $t('Someone no longer in this project')), ...p.weeks.map((n) => el('td', { style: n ? `--load:${Math.round(n / (t.most || 1) * 60)}%` : null, class: n ? 'some' : '' }, say(n))), el('td', { class: 'undated' }, say(p.total)))))),
  el('ul', { class: 'panel-steps time-top' }, ...t.tasks.slice(0, 8).map(({ card, spent, planned }) => el('li', {}, el('b', { class: planned && spent > planned ? 'late' : null }, showMinutes(spent)), el('button', { type: 'button', class: 'link-button', onclick: () => v.openCard(card.id) }, card.title || $t('Untitled task')), planned ? el('span', { class: 'fineprint-plain' }, $t('{planned} planned', { planned: showMinutes(planned) })) : null))))
}

export function reports (v) {
  const { ydoc } = v
  const sprints = readSprints(ydoc).filter((s) => s.state !== 'future' && s.start)
  const shown = sprints.find((s) => s.id === (v.report || v.only.sprint)) || activeSprints(ydoc)[0] || sprints.at(-1)
  const b = shown && burndown(ydoc, shown)
  const vel = velocity(ydoc)
  const p = pace(ydoc)
  const load = workload(ydoc)
  const spent = timeReport(ydoc)
  const section = (title, note, ...body) => el('section', { class: 'page-section' }, el('h2', {}, title), note ? el('p', { class: 'page-hint' }, note) : null, ...body)
  return el('div', { class: 'reports' },
    section($t('Burndown'), b ? null : $t('Start a sprint to see its remaining work day by day.'),
      ...(b ? [
        sprints.length > 1 ? el('select', { class: 'tool-select', 'aria-label': $t('Sprint'), onchange: (e) => { v.report = e.target.value; v.render() } }, ...sprints.map((s) => el('option', { value: s.id, selected: s === shown || null }, s.name))) : el('p', { class: 'page-note' }, shown.name),
        b.total ? burn(b) : el('p', { class: 'page-hint' }, $t('This sprint is empty.')),
        b.total ? el('p', { class: 'report-key' }, el('i', { class: 'line' }), $t('{isPoints, select, true {Points} other {Tasks}} left', { isPoints: b.unit === 'points' }), el('i', { class: 'line dashed' }), $t('Ideal pace')) : null] : [])),
    load.people.length ? section($t('Workload'), $t('Open {unit} per person and week, spread over each task’s working days. Overdue tasks count toward this week.', { unit: load.unit }), loadTable(v, load)) : null,
    spent.total ? section($t('Time spent'), $t('{total} in all. Export the project as a timesheet for every entry.', { total: showMinutes(spent.total) }), timeTable(v, spent)) : null,
    vel.sprints.length ? section($t('Velocity'), vel.usual != null ? $t('Average of {usual} {unit} per sprint, based on the last {value}.', { usual: vel.usual, unit: vel.unit, value: Math.min(3, vel.sprints.length) }) : null, bars(vel.sprints.map((s) => ({ name: s.name, a: s.planned, b: s.finished })), [$t('Planned'), $t('Completed')])) : null,
    section($t('Throughput'), p.days != null ? $t('Average time to complete a task: {isDays, select, true {less than a day} other {{days, plural, one {# day} other {# days}}}}, from creation to completion.', { days: !(p.days < 1) ? Math.round(p.days) : '', isDays: p.days < 1 }) : null,
      p.weeks.some((w) => w.added || w.finished)
        ? bars(p.weeks.map((w, i) => ({ name: $t('The week to {month}', { month: month(dayOf(w.to), { month: 'short', day: 'numeric' }) }), label: i % 3 === 2 ? month(dayOf(w.to), { month: 'short', day: 'numeric' }) : '', a: w.added, b: w.finished })), [$t('Added'), $t('Completed')])
        : el('p', { class: 'page-hint' }, $t('No tasks were added or completed in the last 12 weeks.'))))
}
