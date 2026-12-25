// The introduction: who you are, where your files are, a backup, and what
// to begin with. Shown the first time commonplace opens, where only the name
// is asked for and the rest can be skipped; and again whenever it's asked for
// (Settings, or searching for it), without the parts that are for a new Drive.

import { $t } from '@commonplace/words'
import { el, svg, toast, cleanError, dialog } from './ui.js'
import { state, cp } from './state.js'
import { icons } from './icons.js'
import { makeBackup } from './recovery-view.js'
import { showByThemselves, takeTour } from './tour.js'

const COLORS = ['#b4532a', '#2f6f5e', '#4a5aa8', '#8a4f8c', '#a2741b', '#2d6f8f', '#9b3d4f', '#55703a']
// The colors to choose a cursor's from (here, and in Settings).
export const colorChoices = (now) => COLORS.map((c, i) => el('label', { title: c },
  el('input', { type: 'radio', name: 'color', value: c, checked: c === now || (!COLORS.includes(now) && i === 0) || null, 'aria-label': $t('Color {n}', { n: i + 1 }) }),
  el('span', { class: 'swatch', style: `--swatch:${c}` })))

// hooks: { drawn(), addFiles(), join(), restore(), moveHere(), importFrom(), openFolder(id) } (app.js)
export function openWelcome (hooks) {
  const first = !state.me.hasChosenName
  const d = el('dialog', { class: 'dialog welcome', 'aria-labelledby': 'welcome-title' })
  const pages = [first ? named : null, about, together, kept, begin].filter(Boolean)
  let at = 0
  const close = () => { d.close(); d.remove() }
  const step = (n) => { at = n; draw() }
  const error = el('p', { class: 'error', role: 'alert' })

  function draw () {
    const p = pages[at]()
    const last = at === pages.length - 1
    const dots = el('span', { class: 'welcome-dots', 'aria-label': $t('Step {n} of {total}', { n: at + 1, total: pages.length }), role: 'img' }, ...pages.map((_, i) => el('i', { class: i === at ? 'now' : null })))
    const form = el('form', { method: 'dialog', novalidate: true, onsubmit: async (e) => { e.preventDefault(); if (p.next && !(await p.next())) return; if (last) close(); else step(at + 1) } },
      p.picture ? el('div', { class: 'welcome-picture', 'aria-hidden': 'true' }, svg(p.picture)) : null,
      el('h2', { id: 'welcome-title' }, p.title), ...p.body, error,
      el('div', { class: 'dialog-actions' }, dots, el('span', { class: 'spacer' }),
        at > (first ? 1 : 0) ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => step(at - 1) }, $t('Back')) : null,
        p.must || last ? null : el('button', { type: 'button', class: 'btn btn-quiet', onclick: close }, $t('Skip')),
        el('button', { type: 'submit', class: 'btn btn-primary' }, p.go || (last ? $t('Done') : $t('Continue')))))
    error.textContent = ''
    d.replaceChildren(form)
    ;(form.querySelector('input:not([type=radio])') || form.querySelector('[type=submit]')).focus()
  }

  function named () {
    const name = el('input', { name: 'name', maxlength: '40', autocomplete: 'name', placeholder: $t('Your name'), oninput: () => { error.textContent = '' } })
    const colors = el('fieldset', { class: 'colors' }, el('legend', {}, $t('Cursor color')), ...colorChoices(state.me.color))
    const instead = (run) => async () => { close(); await run(); if (!state.me.hasChosenName) openWelcome(hooks) }
    return {
      must: true,
      title: $t('Welcome to commonplace'),
      body: [
        el('p', {}, $t('An office suite that keeps your files on your own computers. There’s no account to create.')),
        el('label', { class: 'field' }, $t('What name should others see?'), name), colors,
        el('p', { class: 'welcome-other' }, $t('Already use commonplace?'), ' ',
          el('button', { type: 'button', class: 'link-button', onclick: instead(hooks.moveHere) }, $t('Transfer from another computer')), ' · ',
          el('button', { type: 'button', class: 'link-button', onclick: instead(hooks.restore) }, $t('Restore from a backup')))
      ],
      next: async () => {
        if (!name.value.trim()) { error.textContent = $t('Enter a name first.'); name.focus(); return false }
        state.me = await cp.setProfile({ name: name.value.trim(), color: colors.querySelector('input:checked')?.value })
        showByThemselves(true)
        hooks.drawn()
        return true
      }
    }
  }

  function about () {
    return {
      picture: PICTURES.here,
      title: $t('Your files stay on your computers'),
      body: [
        el('p', {}, $t('My Drive is stored on this computer, and encrypted. No company keeps a copy, and commonplace works without an internet connection.')),
        el('p', {}, $t('Your own computers can share one Drive. Link them in Settings → Your computers.'))
      ]
    }
  }

  function together () {
    return {
      picture: PICTURES.together,
      title: $t('Share directly with other people'),
      body: [
        el('p', {}, $t('Share a file or a folder with a link. Changes travel directly between computers, encrypted, and you can edit at the same time.')),
        el('p', {}, $t('Computers sync when they’re online together. If you’re often online at different times, an always-on computer can keep a copy so that no one has to wait. Set one up in Settings → Always-on computers.'))
      ]
    }
  }

  function kept () {
    const done = el('p', { class: 'fineprint-plain' })
    const make = el('button', { type: 'button', class: 'btn', onclick: async () => { if (await makeBackup()) shown(true) } }, $t('Create a backup…'))
    const shown = (on) => { make.hidden = on; done.textContent = on ? $t('Your backup is on. It updates once a day.') : $t('You can also do this later in Settings → Recovery.') }
    shown(false)
    cp.backupStatus().then((s) => shown(s.on)).catch(() => {})
    return {
      picture: PICTURES.key,
      title: $t('Protect your access'),
      body: [
        el('p', {}, $t('Because there’s no account, no one can reset access for you. A backup and its recovery key restore your identity, folders and files if you lose this computer.')),
        el('div', { class: 'computer-actions' }, make), done
      ]
    }
  }

  function begin () {
    const choice = (icon, title, text, run) => el('button', { type: 'button', class: 'welcome-choice', onclick: async () => { close(); try { await run() } catch (err) { toast(cleanError(err)) } } }, svg(icon), el('span', {}, el('b', {}, title), el('span', {}, text)))
    return {
      title: $t('Where would you like to start?'),
      body: [el('div', { class: 'welcome-choices' },
        choice(icons.info, $t('Take a tour'), $t('See what’s where in a minute.'), async () => { hooks.showDrive(); takeTour('drive') }),
        choice(icons.template, $t('Explore examples'), $t('Add a folder with a document, a spreadsheet, a presentation and a project.'), () => examples(hooks)),
        choice(icons.import, $t('Add your files'), $t('Import files from this computer, or from Google Drive, Notion or Obsidian.'), () => bring(hooks)),
        choice(icons.link, $t('Join someone'), $t('Paste an invite link you received.'), async () => hooks.join()))],
      go: $t('Go to your Drive')
    }
  }

  d.addEventListener('cancel', (e) => { if (!state.me.hasChosenName) e.preventDefault() })
  d.addEventListener('close', () => { if (!state.me.hasChosenName && d.isConnected) d.showModal() })
  document.body.append(d)
  d.showModal()
  draw()
}

async function bring (hooks) {
  const r = await dialog({ title: $t('Add your files'), body: $t('Choose where they are now.'), confirm: $t('This computer…'), extraActions: [{ label: $t('Another app…'), value: 'app' }] })
  if (r?.action === 'app') return hooks.importFrom()
  if (r) return hooks.addFiles()
}

// A folder of the ready-made files people begin with most.
const EXAMPLES = [['paged.meeting', 'paged'], ['sheet.budget', 'sheet'], ['slides.update', 'slides'], ['project.plan', 'project']]
async function examples (hooks) {
  const folder = await cp.createFolder($t('Examples'), null)
  const all = await cp.listTemplates()
  for (const [id, type] of EXAMPLES) { const t = all.find((x) => x.id === id) || all.find((x) => x.type === type); if (t) await cp.createFromTemplate(t.id, folder) }
  await hooks.openFolder(folder)
  toast($t('Added to the folder “Examples”. Delete it when you no longer need it.'))
}

const LINE = 'fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"'
const laptop = (x, y) => `<rect x="${x}" y="${y}" width="44" height="28" rx="3"/><path d="M${x - 6} ${y + 33}h56"/>`
const PICTURES = {
  here: `<svg viewBox="0 0 240 84" ${LINE}>${laptop(98, 22)}<path class="ink" d="M111 30h11l5 5v11h-16zM122 30v5h5"/><path d="M60 40h22M158 40h22" stroke-dasharray="2 5"/><circle cx="46" cy="40" r="9"/><path d="M40 46l12-12"/><circle cx="194" cy="40" r="9"/><path d="M188 46l12-12"/></svg>`,
  together: `<svg viewBox="0 0 240 84" ${LINE}>${laptop(34, 26)}${laptop(162, 26)}<path class="ink" d="M88 36h64M146 31l6 5-6 5M152 48H88M94 43l-6 5 6 5"/><rect x="113" y="6" width="14" height="14" rx="2"/><path d="M117 13h6" /><path d="M108 20L70 25M132 20l38 5" stroke-dasharray="2 4"/></svg>`,
  key: `<svg viewBox="0 0 240 84" ${LINE}><circle class="ink" cx="92" cy="42" r="14"/><circle cx="92" cy="42" r="4"/><path class="ink" d="M106 42h52v10M146 42v7"/></svg>`
}
