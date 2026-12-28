// Summary: the days you changed things, what takes up the space and how
// near the limits it is, and what got finished. Worked out on this computer
// (drive/parts/summary.js), and only for you.

import { $t, locale } from '@commonplace/words'
import { el, svg, ago } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, openFile, folderPath, formatBytes } from './state.js'
import { drawnPage } from './drive-page.js'
import { progress, dayName, day } from './work-view.js'

const WEEKS = 53
const KIND_NAMES = { image: $t('Images'), raw: $t('Camera RAW'), video: $t('Video'), audio: $t('Sound'), pdf: $t('PDFs'), book: $t('Books'), comic: $t('Comics'), mail: $t('Saved mail'), contacts: $t('Saved contacts'), webpage: $t('Web pages'), notebook: $t('Uploaded notebooks'), data: $t('Data files'), font: $t('Fonts'), text: $t('Text files'), archive: $t('Archives'), document: $t('Word documents'), spreadsheet: $t('Excel spreadsheets'), presentation: $t('PowerPoint decks'), model: $t('3D models'), drawing: $t('Drawings'), map: $t('Maps'), program: $t('Programs'), other: $t('Other files') }
const PLURALS = { markdown: $t('Markdown documents'), paged: $t('Documents'), sheet: $t('Spreadsheets'), dashboard: $t('Dashboards'), slides: $t('Presentations'), table: $t('Tables'), tasks: $t('Task lists'), requests: $t('Request queues'), calendar: $t('Calendars'), whiteboard: $t('Whiteboards'), design: $t('Designs'), form: $t('Forms'), code: $t('Code'), notebook: $t('Notebooks'), paint: $t('Paintings'), music: $t('Songs'), solid: $t('Models'), map: $t('Maps'), mail: $t('Mailboxes'), contacts: $t('Address books'), project: $t('Projects') }
let picked = null // the day whose files are listed

export function drawSummary (list) {
  drawnPage(list, 'summary', async (page) => {
    const s = await cp.work('summary')
    page.replaceChildren(changes(s), space(s.space), finished(s))
  })
}

const section = (title, note, ...content) => el('section', { class: 'page-section' }, el('h2', {}, title, note ? el('span', { class: 'page-note' }, note) : null), ...content)

// One small label for whatever's under the pointer or has the focus.
const tip = el('div', { class: 'chart-tip', role: 'status', hidden: true })
function tipped (node, text) {
  const show = () => {
    const r = node.getBoundingClientRect()
    tip.replaceChildren(text)
    document.body.append(tip)
    // (Gone with the page it's about, however that goes.)
    const gone = new MutationObserver(() => { if (!node.isConnected) { tip.remove(); gone.disconnect() } })
    gone.observe(document.querySelector('#file-list'), { childList: true, subtree: true })
    tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.x + r.width / 2 - tip.offsetWidth / 2))}px`
    tip.style.top = `${r.y - tip.offsetHeight - 6}px`
  }
  const hide = () => { tip.remove() }
  for (const [e, fn] of [['pointerenter', show], ['focus', show], ['pointerleave', hide], ['blur', hide], ['click', hide]]) node.addEventListener(e, fn)
  return node
}

// ---- the days ---------------------------------------------------------------------------

function changes (s) {
  const byDay = new Map(s.days.map((d) => [d.day, d]))
  // Weeks as columns, days as rows, ending with this week.
  const back = new Date().getDay() + (WEEKS - 1) * 7
  const shown = Array.from({ length: back + 1 }, (_, i) => day(i - back))
  const counts = shown.map((d) => byDay.get(d)?.n || 0).filter(Boolean).sort((a, b) => a - b)
  const total = counts.reduce((a, b) => a + b, 0)
  // Four steps, by how this year's days compare with one another.
  const at = (q) => counts[Math.floor(q * (counts.length - 1))] || 0
  const level = (n) => (!n ? 0 : 1 + [0.25, 0.5, 0.75].filter((q) => n > at(q)).length)
  const detail = el('div', { class: 'day-files' })
  const cells = shown.map((d) => {
    const n = byDay.get(d)?.n || 0
    const says = $t('{dayName}: {hasN, select, true {{n, plural, one {# change} other {# changes}} in {filesCount, plural, one {# file} other {# files}}} other {no changes}}', { dayName: dayName(d, { weekday: 'short' }), n, filesCount: n ? byDay.get(d).files.length : '', hasN: Boolean(n) })
    return tipped(el('button', { type: 'button', class: `day l${level(n)}`, 'aria-label': says, 'aria-pressed': String(d === picked), 'data-day': d, tabindex: d === (picked || day()) ? '0' : '-1', onclick: () => { picked = picked === d ? null : d; mark(); files() } }), says)
  })
  const mark = () => { for (const c of cells) c.setAttribute('aria-pressed', String(c.dataset.day === picked)) }
  function files () {
    const d = picked && byDay.get(picked)
    detail.replaceChildren(...(!picked ? [] : [el('h3', {}, dayName(picked, { weekday: 'long' })),
      d ? el('ul', { class: 'project-links' }, ...d.files.map(({ id, n }) => {
        const f = state.files.find((x) => x.docId === id)
        if (!f) return el('li', { class: 'project-link away' }, svg(icons.file), el('span', { class: 'work-title' }, $t('A file you no longer have')))
        const icon = svg(kindIcon(f.kind, f.thumb?.kind))
        icon.classList.add(`kind-${f.kind}`)
        return el('li', { class: 'project-link' }, icon, el('button', { type: 'button', class: 'work-title', onclick: () => openFile(id) }, f.title || $t('Untitled')), el('span', { class: 'work-where' }, $t('{n, plural, one {# change} other {# changes}}', { n })))
      })) : el('p', { class: 'page-hint' }, $t('No changes.'))]))
  }
  files()
  const grid = el('div', { class: 'days', role: 'group', 'aria-label': $t('Days of the last year') }, ...cells)
  grid.addEventListener('keydown', (e) => {
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[e.key]
    const next = step && cells[cells.indexOf(document.activeElement) + step]
    if (!next) return
    e.preventDefault()
    e.stopPropagation()
    next.focus()
  })
  // A month's name over the first full week in it.
  const months = []
  for (let w = 0; w < WEEKS; w++) {
    const d = shown[w * 7]
    if (d && Number(d.slice(8)) <= 7 && w < WEEKS - 1) months.push(el('span', { style: `grid-column:${w + 1}` }, new Date(`${d}T12:00:00`).toLocaleDateString(locale(), { month: 'short' })))
  }
  const scroll = el('div', { class: 'days-scroll' }, el('div', { class: 'days-months', 'aria-hidden': 'true' }, ...months), grid,
    el('p', { class: 'days-key', 'aria-hidden': 'true' }, $t('Fewer'), ...[0, 1, 2, 3, 4].map((l) => el('i', { class: `day l${l}` })), $t('More')))
  requestAnimationFrame(() => { scroll.scrollLeft = scroll.scrollWidth }) // (this week, where it doesn't all fit)
  return section($t('Your changes'), total ? $t('{plural} on {countsCount, plural, one {# day} other {# days}} in the last year', { plural: $t('{n, plural, one {# change} other {# changes}}', { n: total }).replace(String(total), total.toLocaleString(locale())), countsCount: counts.length }) : $t('Days with changes are filled in here'),
    scroll,
    detail)
}

// ---- the space ---------------------------------------------------------------------------

function meter (label, used, limit, says) {
  const part = limit ? Math.min(1, used / limit) : 0
  return el('div', { class: 'limit-row' }, el('span', { class: 'limit-name' }, label),
    el('span', { class: `meter meter-wide${part > 0.9 ? ' near' : ''}`, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(part * 100)), 'aria-label': label }, el('i', { style: `width:${part && Math.max(part * 100, 0.7)}%` })),
    el('span', { class: 'limit-says' }, $t('{says}{isPart2, select, true {{isPart, select, true {, at the limit} other {, almost full}}} other {}}', { says, isPart: part > 0.9 && part >= 1, isPart2: part > 0.9 })))
}

function space (s) {
  const most = s.kinds[0]?.bytes || 1
  const rows = s.kinds.slice(0, 8)
  const rest = s.kinds.slice(8)
  if (rest.length) rows.push({ kind: 'file', name: $t('Other'), bytes: rest.reduce((n, k) => n + k.bytes, 0), files: rest.reduce((n, k) => n + k.files, 0), rest: true })
  return section($t('storage|Space'), $t('{formatBytes} on this computer', { formatBytes: formatBytes(s.used) }),
    el('div', { class: 'space-limits' },
      s.free != null ? meter($t('This disk'), s.used, s.used + Math.max(0, s.free - s.keepFree), $t('{used} used, {free} free', { used: formatBytes(s.used), free: formatBytes(s.free) })) : null,
      meter($t('Files from others'), s.others.used, s.others.limit, $t('{used} of {limit}', { used: formatBytes(s.others.used), limit: formatBytes(s.others.limit) })),
      meter($t('Downloads today'), s.today.used, s.today.limit, $t('{used} of {limit}', { used: formatBytes(s.today.used), limit: formatBytes(s.today.limit) })),
      el('button', { type: 'button', class: 'link-button', onclick: () => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'limits' } })) }, $t('Change limits'))),
    rows.length ? el('h3', {}, $t('Storage by type')) : null,
    el('ul', { class: 'kinds' }, ...rows.map((k) => {
      const icon = svg(kindIcon(k.kind, k.holds))
      if (!k.rest) icon.classList.add(`kind-${k.kind}`)
      return el('li', { class: 'kind-row' }, icon, el('span', { class: 'kind-name' }, k.rest ? k.name : k.holds ? KIND_NAMES[k.holds] || $t('Other files') : PLURALS[k.kind] || k.name),
        el('span', { class: 'kind-bar', 'aria-hidden': 'true' }, el('i', { style: `width:${k.bytes / most * 100}%` })),
        el('span', { class: 'kind-says' }, formatBytes(k.bytes)), el('span', { class: 'kind-files' }, $t('{n, plural, one {# file} other {# files}}', { n: k.files })))
    })),
    s.largest.length ? el('h3', {}, $t('Largest files')) : null,
    el('ul', { class: 'project-links' }, ...s.largest.map((x) => {
      const f = state.files.find((y) => y.docId === x.docId)
      const icon = svg(kindIcon(f?.kind, f?.thumb?.kind))
      if (f) icon.classList.add(`kind-${f.kind}`)
      return el('li', { class: 'project-link' }, icon, el('button', { type: 'button', class: 'work-title', onclick: () => openFile(x.docId) }, x.title || $t('Untitled')), el('span', { class: 'work-where' }, formatBytes(x.bytes)))
    })),
    s.identical.length ? el('h3', {}, $t('Identical files')) : null,
    s.identical.length ? el('p', { class: 'page-hint' }, $t('These uploads have the same content. It’s stored only once, so removing copies tidies your Drive but doesn’t free space.')) : null,
    ...s.identical.map((g) => el('ul', { class: 'project-links identical' }, ...g.files.map((x) => {
      const f = state.files.find((y) => y.docId === x.docId)
      return el('li', { class: 'project-link' }, svg(kindIcon(f?.kind, f?.thumb?.kind)), el('button', { type: 'button', class: 'work-title', onclick: () => openFile(x.docId) }, x.title || $t('Untitled')), el('span', { class: 'work-where' }, folderPath(f?.folderId).map((p) => p.name).join(' / ') || $t('Top level')))
    }))),
    s.trash > 1024 ** 2 ? el('p', { class: 'page-hint' }, $t('{formatBytes} of this is in the trash.', { formatBytes: formatBytes(s.trash) })) : null)
}

// ---- what got finished -----------------------------------------------------------------------

function finished ({ tasks, projects }) {
  const { weeks } = tasks
  const most = Math.max(...weeks.map((w) => w.all), 1)
  const total = weeks.reduce((n, w) => n + w.all, 0)
  const top = weeks.findLastIndex((w) => w.all === most)
  const label = (w) => new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric' }).formatRange(new Date(w.to - 6 * 864e5), new Date(w.to))
  const going = projects.filter((p) => p.status !== 'done').sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))
  const done = projects.filter((p) => p.status === 'done').sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0))
  const row = (p) => {
    const icon = svg(icons.project)
    icon.classList.add('kind-project')
    return el('li', { class: 'project-link' }, icon, el('button', { type: 'button', class: 'work-title', onclick: () => openFile(p.docId) }, p.title || $t('Untitled project')),
      p.status === 'done' ? el('span', { class: 'work-where' }, p.doneAt ? $t('finished {ago}', { ago: ago(p.doneAt) }) : $t('finished')) : p.due ? el('span', { class: `work-due${p.due < day() ? ' late' : ''}` }, $t('due {day}', { day: dayName(p.due) })) : null,
      p.total ? progress(p.done, p.total) : null)
  }
  return section($t('Completed'), [total ? $t('{n, plural, one {# task} other {# tasks}} in 12 weeks', { n: total }) : null, done.length ? $t('{n, plural, one {# project} other {# projects}}', { n: done.length }) : null].filter(Boolean).join(', ') || $t('Tasks and projects you complete appear here'),
    total ? el('div', { class: 'weeks', role: 'group', 'aria-label': $t('Tasks completed each week') }, ...weeks.map((w, i) => tipped(el('div', { class: 'week-bar', tabindex: '0', 'aria-label': $t('{label}: {all, plural, one {# task} other {# tasks}} completed', { label: label(w), all: w.all }) },
      i === top ? el('span', { class: 'week-bar-n' }, String(w.all)) : null, el('i', { style: `height:${w.all / most * 72}px` })), $t('{label}: {all, plural, one {# task} other {# tasks}} completed{hasMine, select, true {, {mine} yours} other {}}', { label: label(w), all: w.all, mine: w.mine ? w.mine : '', hasMine: Boolean(w.mine) })))) : null,
    total ? el('div', { class: 'weeks-ends', 'aria-hidden': 'true' }, el('span', {}, $t('12 weeks ago')), el('span', {}, $t('This week'))) : null,
    going.length ? el('h3', {}, $t('Active projects')) : null, going.length ? el('ul', { class: 'project-links' }, ...going.map(row)) : null,
    done.length ? el('h3', {}, $t('Completed projects')) : null, done.length ? el('ul', { class: 'project-links' }, ...done.map(row)) : null)
}

