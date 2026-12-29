// The PDF bar's Tools: arrange pages (order, turn, take out, split), fill
// in a form, sign, put PDFs together, and save highlights out. The work
// itself happens in the app (src/pdf-tools.js); changes become a new
// version of the file, or a copy of your own if you can't edit it; a PDF on
// this computer is changed where it is.

import { $t, locale } from '@commonplace/words'
import { readThreads } from '@commonplace/core/threads'
import { el, toast, cleanError, openMenu, dialog, selectField } from './ui.js'
import { state, cp, can, openFile } from './state.js'

const fileOf = (o) => state.files.find((f) => f.docId === o.docId)
const said = (res, what) => {
  if (!res) return
  if (res.local) { toast($t('{what}: saved in the file', { what })); return }
  if (res.copy) { toast($t('{what}: saved as a copy in your Drive', { what })); openFile(res.docId) } else toast($t('{what}: saved as a new version', { what }))
}
// (v.after: what a PDF on this computer does once it's changed, or made.)
const run = async (fn, what, v) => {
  try { said(await fn(), what); v.after?.() } catch (err) { toast(cleanError(err)) }
}

export function pdfToolsButton (v) {
  return el('button', { type: 'button', class: 'btn btn-quiet', 'aria-haspopup': 'menu', onclick: (e) => toolsMenu(v, e.currentTarget) }, $t('Tools'))
}

async function toolsMenu (v, anchor) {
  const o = v.o
  const editable = o.local || can(fileOf(o), 'edit')
  let info = { pages: v.viewer?.pages || 0, fields: [] }
  try { info = await cp.pdfInfo(o.docId) } catch {}
  const others = o.local ? await v.near() : state.files.filter((f) => f.docId !== o.docId && !f.trashedAt && f.upload?.ext === 'pdf' && f.upload?.ready)
  openMenu(anchor, [
    { label: $t('Pages…'), hint: editable ? $t('Reorder, rotate, remove or split') : $t('In your copy: reorder, rotate, remove or split'), onSelect: () => pagesDialog(v, info.pages) },
    info.fields.length ? { label: $t('Fill in form…'), hint: $t('{n, plural, one {# field} other {# fields}}', { n: info.fields.length }), onSelect: () => fillDialog(v, info.fields) } : null,
    { label: $t('Sign…'), hint: $t('Draw your signature and put it on a page'), onSelect: () => signFlow(v) },
    { label: $t('Redact…'), hint: $t('Permanently remove text or images, in a new copy'), onSelect: () => redactFlow(v) },
    { label: $t('Page numbers and watermark…'), onSelect: () => stampDialog(v) },
    { label: $t('Combine with other PDFs…'), disabled: !others.length, hint: others.length ? null : $t('There are no other PDFs in this folder'), onSelect: () => mergeDialog(v, others) },
    ...(o.local ? [] : [{ sep: true },
    { label: $t('Save highlights in a PDF…'), hint: $t('Visible in other PDF readers'), onSelect: () => exportHighlights(v, 'pdf') },
    { label: $t('Save highlights as Markdown…'), onSelect: () => exportHighlights(v, 'md') },
    { label: $t('Save highlights as Web Annotations…'), hint: $t('W3C JSON-LD, for annotation tools'), onSelect: () => exportHighlights(v, 'json') }])
  ].filter(Boolean), { label: $t('PDF tools') })
}

// ---- pages -------------------------------------------------------------------------

async function pagesDialog (v, count) {
  const o = v.o
  const items = Array.from({ length: count }, (_, i) => ({ page: i + 1, rotate: 0, gone: false, cut: false }))
  const grid = el('div', { class: 'pdf-pages-grid' })
  let dragging = null
  const draw = () => {
    grid.replaceChildren(...items.map((it, i) => {
      const img = el('img', { alt: $t('Page {page}', { page: it.page }), style: `transform: rotate(${it.rotate}deg)${it.rotate % 180 ? ' scale(0.75)' : ''}` })
      v.viewer.thumb(it.page, 120).then((src) => { if (src) img.src = src })
      const card = el('div', { class: `pdf-page-card${it.gone ? ' gone' : ''}`, draggable: 'true' },
        el('div', { class: 'pdf-page-thumb' }, img),
        el('div', { class: 'pdf-page-card-tools' },
          el('span', {}, String(it.page)),
          el('button', { type: 'button', class: 'link-button', 'aria-label': $t('Rotate page {page}', { page: it.page }), onclick: () => { it.rotate = (it.rotate + 90) % 360; draw() } }, $t('Rotate')),
          el('button', { type: 'button', class: 'link-button', 'aria-label': it.gone ? $t('Keep page {page}', { page: it.page }) : $t('Remove page {page}', { page: it.page }), onclick: () => { it.gone = !it.gone; draw() } }, it.gone ? $t('Keep') : $t('Remove'))),
        i < items.length - 1 ? el('button', { type: 'button', class: `pdf-cut${it.cut ? ' on' : ''}`, title: it.cut ? $t('Don’t split here') : $t('Split after this page'), 'aria-pressed': String(it.cut), onclick: () => { it.cut = !it.cut; draw() } }, '✂') : null)
      card.addEventListener('dragstart', (e) => { dragging = i; e.dataTransfer.effectAllowed = 'move' })
      card.addEventListener('dragover', (e) => { e.preventDefault(); card.classList.add('over') })
      card.addEventListener('dragleave', () => card.classList.remove('over'))
      card.addEventListener('drop', (e) => {
        e.preventDefault()
        if (dragging == null || dragging === i) return
        const [moved] = items.splice(dragging, 1)
        items.splice(i, 0, moved)
        dragging = null
        draw()
      })
      return card
    }))
  }
  draw()
  const res = await dialog({
    title: $t('Pages'),
    body: el('div', {}, el('p', { class: 'fineprint-plain' }, $t('Drag pages to reorder them. Use ✂ to split into a new file after a page.')), grid),
    wide: true,
    confirm: $t('Save pages'),
    extraActions: [{ label: $t('Split into files'), value: 'split' }]
  })
  if (!res) return
  const kept = items.filter((it) => !it.gone)
  if (!kept.length) { toast($t('A PDF must have at least one page.')); return }
  if (res.action === 'split') {
    // Each piece is saved as it's arranged, then split: arrange first.
    const cuts = []
    let at = 0
    let from = 1
    for (const it of items) {
      if (!it.gone) at++
      if (it.cut && at >= from) { cuts.push([from, at]); from = at + 1 }
    }
    if (from <= at) cuts.push([from, at])
    if (cuts.length < 2) { toast($t('Choose where to split with ✂ first.')); return }
    try {
      const arranged = kept.some((it, k) => it.page !== k + 1 || it.rotate) || kept.length !== items.length
      if (arranged) await cp.pdfArrange(o.docId, kept.map(({ page, rotate }) => ({ page, rotate })))
      const made = await cp.pdfSplit(o.docId, cuts)
      toast($t('Created {madeCount} files next to this one', { madeCount: made.length }))
      if (arranged) v.after?.()
    } catch (err) { toast(cleanError(err)) }
    return
  }
  run(() => cp.pdfArrange(o.docId, kept.map(({ page, rotate }) => ({ page, rotate }))), $t('Pages'), v)
}

// ---- forms -------------------------------------------------------------------------

async function fillDialog (v, fields) {
  const inputs = fields.map((f) => {
    const id = `pdf-field-${Math.random().toString(36).slice(2)}`
    let input
    if (f.kind === 'check') input = el('input', { type: 'checkbox', id, name: f.name, checked: f.value ? '' : null, disabled: f.readOnly ? '' : null })
    else if (f.kind === 'choice' || f.kind === 'radio') input = el('select', { id, name: f.name, disabled: f.readOnly ? '' : null }, el('option', { value: '' }, '—'), ...f.options.map((opt) => el('option', { value: opt, selected: opt === f.value ? '' : null }, opt)))
    else input = el(f.multiline ? 'textarea' : 'input', { id, name: f.name, value: f.value, disabled: f.readOnly ? '' : null })
    if (input.tagName === 'TEXTAREA') input.value = f.value
    return el('label', { class: f.kind === 'check' ? 'check' : 'field', for: id }, f.kind === 'check' ? input : null, el('span', {}, f.name), f.kind === 'check' ? null : input)
  })
  const res = await dialog({
    title: $t('Fill in form'),
    body: el('div', { class: 'pdf-form-fields' }, ...inputs),
    fields: [el('label', { class: 'check' }, el('input', { type: 'checkbox', name: '__flatten' }), ' ' + $t('Finalize: the answers become part of the page and can’t be changed'))],
    confirm: $t('Save')
  })
  if (!res) return
  const { __flatten: flatten, ...data } = res.data
  const values = {}
  for (const f of fields) if (!f.readOnly) values[f.name] = f.kind === 'check' ? Boolean(data[f.name]) : data[f.name] ?? ''
  run(() => cp.pdfFill(v.o.docId, values, flatten), $t('Form'), v)
}

// ---- signatures --------------------------------------------------------------------

async function signFlow (v) {
  const pad = el('canvas', { class: 'signature-pad', width: '880', height: '280' })
  const ctx = pad.getContext('2d')
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#1b2a4a'
  let drawing = false
  let drawn = false
  const at = (e) => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height] }
  pad.addEventListener('pointerdown', (e) => { drawing = true; pad.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(...at(e)) })
  pad.addEventListener('pointermove', (e) => { if (!drawing) return; ctx.lineTo(...at(e)); ctx.stroke(); drawn = true })
  pad.addEventListener('pointerup', () => { drawing = false })
  const res = await dialog({
    title: $t('Sign'),
    body: el('div', {},
      el('p', { class: 'fineprint-plain' }, $t('Draw your signature, then click where it goes on the page. This adds an image of your signature, not a digital certificate.')),
      pad,
      el('button', { type: 'button', class: 'link-button', onclick: () => { ctx.clearRect(0, 0, pad.width, pad.height); drawn = false } }, $t('Clear'))),
    confirm: $t('Next: place signature'),
    validate: () => (drawn ? null : $t('Draw your signature first.'))
  })
  if (!res) return
  const png = trimmed(pad)
  const scroller = v.viewer.scroller
  const ghost = el('img', { class: 'signature-ghost', src: png, alt: '' })
  document.body.append(ghost)
  const hint = el('div', { class: 'pdf-place-hint' }, $t('Click where the signature goes. Press Esc to stop.'))
  document.body.append(hint)
  const width = 0.25
  const move = (e) => {
    const pt = v.viewer.pointAt(e.clientX, e.clientY)
    ghost.hidden = !pt
    if (pt) { ghost.style.left = `${e.clientX}px`; ghost.style.top = `${e.clientY}px`; ghost.style.width = `${pt.box.width * width}px` }
  }
  const stop = () => { ghost.remove(); hint.remove(); scroller.removeEventListener('mousemove', move); scroller.removeEventListener('click', place, true); document.removeEventListener('keydown', key) }
  const key = (e) => { if (e.key === 'Escape') stop() }
  const place = (e) => {
    const pt = v.viewer.pointAt(e.clientX, e.clientY)
    if (!pt) return
    e.preventDefault()
    e.stopPropagation()
    stop()
    run(() => cp.pdfSign(v.o.docId, { page: pt.page, x: pt.x, y: pt.y, width, png }), $t('Signature'), v)
  }
  scroller.addEventListener('mousemove', move)
  scroller.addEventListener('click', place, true)
  document.addEventListener('keydown', key)
}

// The drawing, cut to what was drawn.
function trimmed (canvas) {
  const { width, height } = canvas
  const data = canvas.getContext('2d').getImageData(0, 0, width, height).data
  let x1 = width; let y1 = height; let x2 = 0; let y2 = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 10) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y }
    }
  }
  const pad = 6
  x1 = Math.max(0, x1 - pad); y1 = Math.max(0, y1 - pad); x2 = Math.min(width - 1, x2 + pad); y2 = Math.min(height - 1, y2 + pad)
  const out = el('canvas', { width: String(x2 - x1 + 1), height: String(y2 - y1 + 1) })
  out.getContext('2d').drawImage(canvas, x1, y1, x2 - x1 + 1, y2 - y1 + 1, 0, 0, x2 - x1 + 1, y2 - y1 + 1)
  return out.toDataURL('image/png')
}

// ---- redaction ---------------------------------------------------------------------

// Boxes over what goes, drawn by hand or found by its words. The pages with
// any become pictures with the boxes painted in, so there's nothing left
// under them (redactPages in src/pdf-tools.js).
function redactFlow (v) {
  if (v.redacting) return
  const { viewer } = v
  const { scroller } = viewer
  let boxes = [] // { page, x, y, w, h, node }, fractions of the page
  let sought = '' // the words last looked for
  const count = el('span', {})
  const find = el('input', { type: 'search', placeholder: $t('Find text to redact'), 'aria-label': $t('Find text to redact'), spellcheck: 'false' })
  const make = el('button', { type: 'button', class: 'btn btn-primary', onclick: () => finish() }, $t('Create redacted copy'))
  const bar = el('form', { class: 'pdf-redact-bar', onsubmit: (e) => { e.preventDefault(); search() } }, count, find, el('button', { type: 'submit', class: 'btn btn-quiet' }, $t('Mark all')), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => stop() }, $t('Cancel')), make)
  const say = () => { count.textContent = boxes.length ? $t('{n, plural, one {# place} other {# places}} marked', { n: boxes.length }) : $t('Drag over the area to redact'); make.disabled = !boxes.length }
  const place = (b) => Object.assign(b.node.style, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` })
  // (Drawing a page again clears it: the boxes go back on.)
  const keep = setInterval(() => { for (const b of boxes) { const on = viewer.boxOf(b.page); if (on && b.node.parentNode !== on) on.append(b.node) } }, 200)
  const add = (b) => {
    b.node = el('button', { type: 'button', class: 'pdf-redact-box', title: $t('Click to unmark'), 'aria-label': $t('Marked on page {page}. Click to unmark.', { page: b.page }), onclick: (e) => { e.stopPropagation(); b.node.remove(); boxes = boxes.filter((x) => x !== b); say() } })
    place(b)
    viewer.boxOf(b.page).append(b.node)
    boxes.push(b)
    say()
    return b
  }
  const down = (e) => {
    if (e.button !== 0 || e.target.closest('.pdf-redact-box')) return
    const from = viewer.pointAt(e.clientX, e.clientY)
    if (!from) return
    e.preventDefault()
    e.stopPropagation()
    let b = null
    const move = (ev) => {
      const at = (n, lo, size) => Math.max(0, Math.min(1, (n - lo) / size))
      const r = from.box
      const [x, y] = [at(ev.clientX, r.left, r.width), at(ev.clientY, r.top, r.height)]
      if (!b && Math.hypot((x - from.x) * r.width, (y - from.y) * r.height) < 4) return
      b ||= add({ page: from.page, x, y, w: 0, h: 0 })
      Object.assign(b, { x: Math.min(x, from.x), y: Math.min(y, from.y), w: Math.abs(x - from.x), h: Math.abs(y - from.y) })
      place(b)
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const search = async () => {
    const words = find.value.trim().split(/\s+/).filter(Boolean)
    if (!words.length) return
    // (A name can go on in the next line, with no space there to find.)
    const q = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'), 'gi')
    let n = 0
    for (let page = 1; page <= viewer.pages; page++) {
      const text = (await viewer.pageText(page)).replace(/\n/g, '')
      for (const m of text.matchAll(q)) {
        for (const b of await viewer.boxes({ page, start: m.index, end: m.index + m[0].length })) {
          // (A little over, for letters that lean out of their box.)
          const [px, py] = [b.h * 0.12, b.h * 0.08]
          const box = { page, x: Math.max(0, b.x - px), y: Math.max(0, b.y - py), w: b.w + 2 * px, h: b.h + 2 * py }
          if (!boxes.some((o) => o.page === page && Math.abs(o.x - box.x) < 1e-3 && Math.abs(o.y - box.y) < 1e-3)) { add(box); n++ }
        }
      }
    }
    sought = find.value
    toast(n ? $t('Marked {n, plural, one {# place} other {# places}}. Text inside images can’t be found this way, so check for it too.', { n }) : $t('This text isn’t in the PDF. If the PDF is a scan, drag over the area instead.'))
  }
  const stop = () => {
    v.redacting = null
    clearInterval(keep)
    bar.remove()
    for (const b of boxes) b.node.remove()
    scroller.classList.remove('redacting')
    scroller.removeEventListener('pointerdown', down, true)
    document.removeEventListener('keydown', key)
  }
  const key = (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) stop() }
  const finish = async () => {
    // Words typed but not marked: marked now, to be looked at first.
    if (find.value.trim() && find.value !== sought) { await search(); return }
    make.disabled = true
    make.textContent = $t('Working…')
    try {
      const pages = []
      for (const page of [...new Set(boxes.map((b) => b.page))]) {
        const p = await viewer.picture(page)
        const own = boxes.filter((b) => b.page === page && b.w > 0 && b.h > 0)
        const ctx = p.canvas.getContext('2d')
        ctx.fillStyle = '#000'
        for (const b of own) ctx.fillRect(Math.floor(b.x * p.canvas.width), Math.floor(b.y * p.canvas.height), Math.ceil(b.w * p.canvas.width) + 1, Math.ceil(b.h * p.canvas.height) + 1)
        // Words are kept a run at a time: one that a box so much as touches
        // goes whole, since where each letter ends is only a guess.
        const clear = (t) => own.every((b) => {
          const [x, y, w, h] = [b.x * p.width, b.y * p.height, b.w * p.width, b.h * p.height]
          return t.x > x + w + 1 || t.x + t.width < x - 1 || t.y - t.size > y + h + 1 || t.y + t.size * 0.3 < y - 1
        })
        const blob = (type, q) => new Promise((resolve) => p.canvas.toBlob(resolve, type, q))
        let type = 'png'
        let data = await blob('image/png')
        if (data.size > 1.5e6) { const small = await blob('image/jpeg', 0.9); if (small.size < data.size) { data = small; type = 'jpeg' } }
        pages.push({ page, width: p.width, height: p.height, text: p.text.filter(clear), image: { type, bytes: new Uint8Array(await data.arrayBuffer()) } })
      }
      const made = await cp.pdfRedact(v.o.docId, pages)
      stop()
      toast($t('A redacted copy was created next to this file. The original still contains everything.'))
      if (v.o.local) v.made(made); else openFile(made)
    } catch (err) { toast(cleanError(err)); make.textContent = $t('Create redacted copy'); say() }
  }
  v.redacting = { stop }
  scroller.classList.add('redacting')
  scroller.addEventListener('pointerdown', down, true)
  document.addEventListener('keydown', key)
  scroller.parentNode.append(bar)
  say()
}

// ---- page numbers and words across ----------------------------------------------------

async function stampDialog (v) {
  const pick = (label, name, value, options) => selectField({ label, name, value, options: options.map(([val, text]) => ({ value: val, label: text })) })
  const field = (label, name, value, more = {}) => el('label', { class: 'field' }, label, el('input', { name, value, autocomplete: 'off', ...more }))
  const res = await dialog({
    title: $t('Page numbers and watermark'),
    fields: [
      pick($t('Page numbers'), 'style', 'plain', [['', $t('None')], ['plain', '1, 2, 3'], ['page', $t('Page 1')], ['of', $t('Page 1 of 9')], ['bates', $t('Bates numbers (ABC000001)')]]),
      pick($t('Position'), 'place', 'bottom-center', [['bottom-center', $t('Bottom center')], ['bottom-right', $t('Bottom right')], ['bottom-left', $t('Bottom left')], ['top-center', $t('Top center')], ['top-right', $t('Top right')], ['top-left', $t('Top left')]]),
      field($t('Start at'), 'start', '1', { type: 'number', min: '0' }),
      field($t('Prefix for Bates numbers'), 'prefix', '', { maxlength: '30' }),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'skipFirst' }), $t('Skip the first page')),
      field($t('Watermark'), 'across', '', { placeholder: $t('Such as Draft or Confidential'), maxlength: '60' })
    ],
    confirm: $t('Apply'),
    validate: (d) => (d.style || d.across.trim() ? null : $t('Choose a page number style, or enter watermark text.'))
  })
  if (res?.action !== 'confirm') return
  const { style, place, start, prefix, skipFirst, across } = res.data
  run(() => cp.pdfStamp(v.o.docId, { numbers: style ? { style, place, start: Number(start), prefix, skipFirst } : null, across }), style && across.trim() ? $t('Page numbers and watermark') : style ? $t('Page numbers') : $t('Text'), v)
}

// ---- merging -----------------------------------------------------------------------

async function mergeDialog (v, others) {
  const order = []
  const list = el('ol', { class: 'pdf-merge-list' })
  const me = v.o.local ? { title: v.o.name } : fileOf(v.o)
  const draw = () => list.replaceChildren(
    el('li', {}, el('strong', {}, me?.title || $t('This PDF')), ' ' + $t('(first)')),
    ...order.map((id, i) => el('li', {}, others.find((f) => f.docId === id)?.title || 'PDF', ' ',
      el('button', { type: 'button', class: 'link-button', onclick: () => { order.splice(i, 1); draw(); picks() } }, $t('Remove')))))
  const choices = el('div', { class: 'pdf-merge-choices' })
  const picks = () => choices.replaceChildren(...others.filter((f) => !order.includes(f.docId)).map((f) => el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { order.push(f.docId); draw(); picks() } }, `+ ${f.title}`)))
  draw()
  picks()
  const res = await dialog({
    title: $t('Combine PDFs'),
    body: el('div', {}, el('p', { class: 'fineprint-plain' }, $t('Creates a new PDF with all of their pages, in this order, next to this one. The original PDFs don’t change.')), list, choices),
    confirm: $t('Combine'),
    validate: () => (order.length ? null : $t('Add at least one more PDF.'))
  })
  if (!res) return
  try {
    const id = await cp.pdfMerge([v.o.docId, ...order])
    toast($t('PDF created'))
    if (v.o.local) v.made(id); else openFile(id)
  } catch (err) { toast(cleanError(err)) }
}

// ---- highlights out ----------------------------------------------------------------

async function exportHighlights (v, format) {
  const o = v.o
  const name = fileOf(o)?.upload?.name || fileOf(o)?.title || 'Document.pdf'
  const nameOf = (userId) => (userId === state.me.userId ? state.me.name : fileOf(o)?.members?.find((m) => m.userId === userId)?.name) || $t('Someone')
  const shared = readThreads(o.ydoc).filter((t) => t.anchor?.kind === 'pdf')
  const { mine } = v.notes.all()
  const all = [
    ...shared.map((t) => ({ page: t.anchor.page, start: t.anchor.start, end: t.anchor.end, color: t.anchor.color, quote: t.quote, at: t.at, by: nameOf(t.userId), text: t.messages.filter((m) => m.text).map((m) => (t.messages.length > 1 ? `${nameOf(m.userId)}: ${m.text}` : m.text)).join('\n'), resolved: t.resolved })),
    ...mine.map((m) => ({ page: m.anchor.page, start: m.anchor.start, end: m.anchor.end, color: m.color, quote: m.quote, at: m.at, by: state.me.name, text: m.text || '', mine: true }))
  ].sort((a, b) => a.page - b.page || a.start - b.start)
  if (!all.length) { toast($t('There are no highlights to save yet.')); return }
  let payload
  if (format === 'pdf') {
    payload = []
    for (const h of all) payload.push({ page: h.page, rects: await v.viewer.pdfRects(h), color: h.color, text: h.text, author: h.by, at: h.at })
  } else if (format === 'md') {
    const out = [`# Highlights: ${name}`, '']
    let page = null
    for (const h of all) {
      if (h.page !== page) { out.push(`## Page ${h.page}`, ''); page = h.page }
      out.push(`> ${h.quote.replace(/\n/g, ' ')}`, '')
      if (h.text) out.push(h.text.split('\n').map((l) => `${l}  `).join('\n'), '')
      out.push($t('— {by}{hasMine, select, true { (private)} other {}}, {value}', { by: h.by, hasMine: Boolean(h.mine), value: new Date(h.at).toLocaleDateString(locale()) }), '')
    }
    payload = out.join('\n')
  } else {
    payload = JSON.stringify({
      '@context': 'http://www.w3.org/ns/anno.jsonld',
      type: 'AnnotationCollection',
      label: $t('Highlights: {name}', { name }),
      total: all.length,
      first: {
        type: 'AnnotationPage',
        items: all.map((h, i) => ({
          id: `urn:commonplace:${o.docId}:${i + 1}`,
          type: 'Annotation',
          motivation: h.text ? 'commenting' : 'highlighting',
          created: new Date(h.at).toISOString(),
          creator: { type: 'Person', name: h.by },
          ...(h.text ? { body: { type: 'TextualBody', value: h.text, format: 'text/plain' } } : {}),
          target: {
            source: name,
            selector: [
              { type: 'FragmentSelector', conformsTo: 'http://tools.ietf.org/rfc/rfc3778', value: `page=${h.page}` },
              { type: 'TextQuoteSelector', exact: h.quote },
              { type: 'TextPositionSelector', start: h.start, end: h.end }
            ]
          }
        }))
      }
    }, null, 2)
  }
  try {
    const saved = await cp.pdfExportHighlights(o.docId, format, payload)
    if (saved) toast($t('Saved {saved}', { saved }))
  } catch (err) { toast(cleanError(err)) }
}
