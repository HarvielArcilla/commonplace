// The tree: what has to be done before what, left to right, with the tasks
// inside each (@commonplace/tasks/links, tree). Dragging from one task's dot
// to another makes that one wait for it.

import { updateCard } from '@commonplace/tasks/model'
import { issueKey, isFinished } from '@commonplace/tasks/issues'
import { along, clash, taskAt, tree } from '@commonplace/tasks/links'
import { el, openMenu, plural } from './ui.js'
import { allCardsOf, isWork, picked, some, typeMark, whoChip, dayName } from './task-common.js'
import { goTo, moveAfter, nameOf, relate, stopWaiting } from './task-links.js'

const NS = 'http://www.w3.org/2000/svg'
const shape = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, x] of Object.entries(attrs)) n.setAttribute(k, x); return n }

export function treeView (v) {
  const { ydoc } = v
  const only = (c) => picked(v, c) && (!v.hideDone || !isFinished(ydoc, c))
  const { groups, lines } = tree(ydoc, only)
  const drawn = groups.reduce((n, g) => n + g.columns.flat().reduce((m, b) => m + (b.task.elsewhere ? 0 : 1 + b.inside.length), 0), 0)
  const alone = allCardsOf(v).filter((c) => isWork(c) && only(c)).length - drawn
  if (!groups.length) return el('div', { class: 'empty' }, el('h2', {}, 'Nothing waits for anything yet'), el('p', {}, 'Open a task and choose “Link to a task…” to say what it waits for, here or in another project. What comes first shows on the left, and what’s after it to the right.'))
  const task = (x, inBox) => {
    const t = x.task
    const done = t.elsewhere ? Boolean(t.finished) : isFinished(ydoc, t)
    const key = t.elsewhere ? t.key : issueKey(ydoc, t)
    return el('div', { class: `tree-task${done ? ' done' : ''}`, 'data-node': x.id, style: inBox ? `--in:${x.depth}` : null },
      t.elsewhere ? null : el('input', { type: 'checkbox', checked: done || null, disabled: !v.writable || null, 'aria-label': `${nameOf(t)}: done`, onchange: (e) => updateCard(ydoc, x.id, { done: e.target.checked }) }),
      t.unknown
        ? el('span', { class: 'tree-name fineprint-plain' }, 'Something in a project you don’t have')
        : el('button', { type: 'button', class: 'tree-name', title: nameOf(t), onclick: () => goTo(v, t) }, inBox || t.elsewhere ? null : typeMark(ydoc, t), key ? el('span', { class: 'issue-key' }, key) : null, el('span', {}, nameOf(t))),
      t.due && !done ? el('span', { class: 'link-day' }, dayName(t.due)) : null,
      t.elsewhere ? null : whoChip(v, t),
      v.writable && !t.unknown ? el('span', { class: 'tree-dot', title: 'Drag to a task that has to wait for this', onpointerdown: (e) => dragLine(v, e, x.id) }) : null)
  }
  const box = (b) => el('section', { class: `tree-box${b.task.elsewhere ? ' elsewhere' : ''}` },
    b.task.elsewhere && !b.task.unknown ? el('p', { class: 'link-place' }, b.task.placeTitle) : null,
    task(b), b.inside.length ? el('div', { class: 'tree-inside' }, ...b.inside.map((x) => task(x, true))) : null)

  const drawGroup = (g) => {
    const mine = new Set(g.columns.flat().flatMap((b) => [b.id, ...b.inside.map((x) => x.id)]))
    const node = el('div', { class: 'tree-group' }, ...g.columns.map((c) => el('div', { class: 'tree-column' }, ...c.map(box))))
    const own = lines.filter((l) => mine.has(l.from))
    requestAnimationFrame(() => { if (node.isConnected) node.prepend(drawLines(v, node, own)) })
    return node
  }
  // The one that's pointed at, and everything before and after it, stand out.
  let on = null
  const point = (e) => {
    const id = e.type === 'pointerleave' ? null : e.target.closest?.('[data-node]')?.dataset.node || null
    if (id === on) return
    on = id
    const lit = id && lines.some((l) => l.from === id || l.to === id) ? along(lines, id) : null
    for (const n of root.querySelectorAll('[data-node]')) n.classList.toggle('dim', Boolean(lit) && !lit.has(n.dataset.node))
    for (const p of root.querySelectorAll('.tree-lines [data-from]')) { const has = lit && lit.has(p.dataset.from) && lit.has(p.dataset.to); p.classList.toggle('lit', Boolean(has)); p.classList.toggle('dim', Boolean(lit) && !has) }
  }
  const root = el('div', { class: 'tree', onpointerover: point, onpointerleave: point }, ...some(v, 'tree', groups, drawGroup),
    alone > 0 ? el('p', { class: 'fineprint-plain tree-rest' }, `${plural(alone, 'task')} that ${alone === 1 ? 'waits' : 'wait'} for nothing and ${alone === 1 ? 'has' : 'have'} nothing in ${alone === 1 ? 'it isn’t' : 'them aren’t'} here.`) : null)
  return root
}

const curve = (x1, y1, x2, y2) => { const by = Math.max(24, Math.abs(x2 - x1) / 2); return `M${x1} ${y1}C${x1 + by} ${y1} ${x2 - by} ${y2} ${x2} ${y2}` }

function drawLines (v, group, lines) {
  const all = group.getBoundingClientRect()
  const picture = shape('svg', { class: 'tree-lines', width: group.scrollWidth, height: group.scrollHeight })
  const at = (id) => {
    const n = group.querySelector(`[data-node="${id}"]`)
    if (!n) return null
    const [row, b] = [n.getBoundingClientRect(), n.closest('.tree-box').getBoundingClientRect()]
    return { left: b.left - all.left, right: b.right - all.left, y: row.top + row.height / 2 - all.top }
  }
  for (const l of lines) {
    const [a, b] = [at(l.from), at(l.to)]
    if (!a || !b) continue
    const [before, after] = [taskAt(v.ydoc, l.from), taskAt(v.ydoc, l.to)]
    const over = before ? (before.elsewhere ? before.finished : isFinished(v.ydoc, before)) : l.done
    const early = !over && clash(before, after)
    const d = curve(a.right, a.y, b.left - 5, b.y)
    const line = shape('path', { d, class: `${over ? 'done' : ''} ${early ? 'clash' : ''}`, 'data-from': l.from, 'data-to': l.to })
    const tip = shape('path', { d: `M${b.left - 6} ${b.y - 4}L${b.left - 1} ${b.y}L${b.left - 6} ${b.y + 4}`, class: line.getAttribute('class'), 'data-from': l.from, 'data-to': l.to })
    const hit = shape('path', { d, class: 'hit' })
    const says = shape('title', {})
    says.textContent = `${nameOf(after)} waits for ${before ? nameOf(before) : 'something in a project you don’t have'}${early ? `, and is set to start before that’s due (${dayName(before.due)})` : ''}`
    hit.append(says)
    hit.addEventListener('click', () => v.writable && openMenu(hit, [
      { heading: says.textContent },
      early ? { label: 'Move what’s after it', onSelect: () => moveAfter(l.from) } : null,
      { label: 'It doesn’t have to wait', onSelect: () => stopWaiting(v, l.to, l.from) }
    ], { label: 'Link' }))
    picture.append(line, tip, hit)
  }
  return picture
}

function dragLine (v, e, id) {
  if (e.button) return
  e.preventDefault()
  const group = e.target.closest('.tree-group')
  const from = e.target.getBoundingClientRect()
  const picture = shape('svg', { class: 'tree-drag' })
  const line = shape('path', {})
  picture.append(line)
  document.body.append(picture)
  let over = null
  const move = (m) => {
    line.setAttribute('d', curve(from.right, from.top + from.height / 2, m.clientX, m.clientY))
    const now = document.elementFromPoint(m.clientX, m.clientY)?.closest('[data-node]') || null
    if (now === over) return
    over?.classList.remove('drop')
    over = now && now.dataset.node !== id ? now : null
    over?.classList.add('drop')
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    picture.remove()
    over?.classList.remove('drop')
    if (over) relate(v, over.dataset.node, id, 'waits')
  }
  group.setPointerCapture?.(e.pointerId)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up, { once: true })
}
