// My work: what's mine to do in every project I have, soonest first.
// And how a task looks anywhere outside its board (a project uses it too).

import { $t, locale } from '@commonplace/words'
import { el, toast, cleanError } from './ui.js'
import { readQuick } from '@commonplace/tasks/quick'
import { cp } from './state.js'
import { drawnPage } from './drive-page.js'
import { waitingSection } from './signoff-view.js'
import { viewTabs, drawMyView } from './my-views.js'

// A day by this computer's clock, as 'YYYY-MM-DD', n days from now.
export const day = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
// (The year is said when it isn't this one and isn't plain: in January,
// "Dec 20" is last month, and in December "Feb 8" is the next one.)
const near = (iso) => iso.slice(0, 4) === day().slice(0, 4) || (iso > day(-150) && iso < day(210))
export const dayName = (iso, opts = {}) => {
  if (iso === day()) return $t('Today')
  if (iso === day(1)) return $t('Tomorrow')
  if (iso === day(-1)) return $t('Yesterday')
  const d = new Date(`${iso}T12:00:00`)
  return d.toLocaleDateString(locale(), { month: 'short', day: 'numeric', ...(near(iso) ? {} : { year: 'numeric' }), ...opts })
}

export const openTask = (t) => window.dispatchEvent(new CustomEvent('commonplace:open', { detail: { docId: t.id } }))

// t: a task as drive.project() and drive.myWork() give it. where: say which
// board it's on; who: say whose it is.
export function taskRow (t, { where = true, who = false, done = false, changed = () => {}, open = openTask } = {}) {
  const late = !done && t.due && t.due < day()
  return el('li', { class: `work-task${done ? ' done' : ''}` },
    el('input', {
      type: 'checkbox',
      class: 'task-check',
      checked: done || null,
      disabled: !t.edit || null,
      'aria-label': $t('{hasDone, select, true {Mark as not done} other {Done}}: {title}', { hasDone: Boolean(done), title: t.title }),
      onchange: async (e) => {
        try { await cp.work('setTaskDone', t.board, t.id, !done); changed() } catch (err) { e.target.checked = done; toast(cleanError(err)) }
        if (!done) toast($t('Done: {title}', { title: t.title }), { label: $t('Undo'), run: async () => { await cp.work('setTaskDone', t.board, t.id, false); changed() } })
      }
    }),
    el('button', { type: 'button', class: 'work-open', onclick: () => open(t) },
      el('span', { class: 'work-title' }, t.key ? el('span', { class: 'issue-key' }, `${t.key} `) : null, t.title),
      t.waits ? el('span', { class: 'chip waiting', title: $t('Blocked by another task') }, $t('Blocked')) : null,
      where ? el('span', { class: 'work-where' }, [t.projects?.[0]?.title, t.boardTitle].filter(Boolean).join(' / ')) : null),
    who ? el('span', { class: 'work-who' }, t.assigneeName || '') : null,
    el('span', { class: `work-due${late ? ' late' : ''}` }, done && t.at ? dayName(new Date(t.at).toLocaleDateString('sv')) : t.due ? dayName(t.due) : ''))
}

export const taskList = (tasks, opts) => el('ul', { class: 'work-list' }, ...tasks.map((t) => taskRow(t, opts)))

// Written down without saying where it goes; it can move to a project later.
function inboxSection ({ open, finished }, again) {
  const input = el('input', { class: 'project-add', placeholder: $t('Add a task'), 'aria-label': $t('Add a task'), maxlength: '500', title: $t('Saved to your inbox. You can include #label, !high or a day') })
  const add = async (e) => {
    e.preventDefault()
    const { title, fields } = readQuick(input.value, {})
    if (!title) return
    input.value = ''
    input.blur()
    try { await cp.work('jot', title, fields) } catch (err) { toast(cleanError(err)) }
    await again()
    document.querySelector('.page-work .project-add')?.focus()
  }
  const lately = finished.filter((t) => t.at > Date.now() - 864e5)
  return el('section', { class: 'page-section' }, el('h2', {}, $t('Inbox'), open.length ? el('span', { class: 'page-count' }, String(open.length)) : null),
    taskList(open, { where: false, changed: again }), taskList(lately, { where: false, done: true, changed: again }),
    el('form', { class: 'project-add-row', onsubmit: add }, input))
}

export function drawWork (list) {
  drawnPage(list, 'work', async (page, again) => {
    const [tabs, view] = await viewTabs(again)
    const rest = view ? await drawMyView(view, again) : await forYou(again)
    if (page.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]), select')) return // (writing one)
    page.classList.toggle('wide', Boolean(view) && view.layout !== 'list')
    const across = page.querySelector('.my-board')?.scrollLeft || 0
    page.replaceChildren(tabs, ...rest)
    if (across && page.querySelector('.my-board')) page.querySelector('.my-board').scrollLeft = across
  })
}

// What's mine to do, soonest first.
async function forYou (again) {
  const [w, waiting] = await Promise.all([cp.work('myWork'), waitingSection(again)])
  const inbox = inboxSection(w.inbox, again)
  if (!w.open.length && !w.finished.length && !waiting) {
    return [inbox, el('div', { class: 'empty' }, el('h2', {}, $t('No tasks assigned to you')),
      el('p', {}, w.boards ? $t('Tasks assigned to you in any project appear here, earliest first.') : $t('Tasks assigned to you in any project appear here. You have none yet.')),
      w.boards ? null : el('button', { type: 'button', class: 'btn btn-primary', onclick: async () => window.dispatchEvent(new CustomEvent('commonplace:open', { detail: { docId: await cp.work('createProject', $t('Untitled project'), null) } })) }, $t('Create project')))]
  }
  const [today, week] = [day(), day(7)]
  const groups = [
    [$t('Overdue'), w.open.filter((t) => t.due && t.due < today)],
    [$t('Today'), w.open.filter((t) => t.due === today)],
    [$t('Next 7 days'), w.open.filter((t) => t.due > today && t.due <= week)],
    [$t('Later'), w.open.filter((t) => t.due > week)],
    [$t('No date'), w.open.filter((t) => !t.due)],
    [$t('Completed this week'), w.finished.filter((t) => t.at > Date.now() - 7 * 864e5), true]
  ].filter(([, tasks]) => tasks.length)
  return [...(waiting ? [waiting] : []), inbox, ...groups.map(([name, tasks, done]) => el('section', { class: 'page-section' },
    el('h2', {}, name, el('span', { class: 'page-count' }, String(tasks.length))),
    taskList(tasks, { done, changed: again })))]
}

// How far along: a thin bar and the count, in words for whoever can't see it.
export const progress = (done, total) => el('span', { class: 'work-progress', title: $t('{done} of {total, plural, one {# task} other {# tasks}} done', { done, total }) },
  el('span', { class: 'meter', 'aria-hidden': 'true' }, el('i', { style: `width:${total ? done / total * 100 : 0}%` })), $t('{done} of {total}', { done, total }))

