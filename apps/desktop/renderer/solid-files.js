// What a model brings in from other files: STEP from other CAD programs, kept
// beside it in the Drive, or another commonSolids model, which comes as its
// steps (a few kilobytes) and is worked out here. Neither changes by itself:
// Get it again brings in what's there now.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { addStep, readPlan, setStep } from '@commonplace/solids/model'
import { svg, toast } from './ui.js'
import { kindIcon } from './icons.js'
import { state, cp } from './state.js'
import { pickList } from './pick-list.js'
import { editStep } from './solid-view.js'

const CAD = /\.(step|stp|brep)$/i
const extOf = (name) => name.split('.').pop().toLowerCase().replace('stp', 'step')

const theirs = (v) => state.files.filter((f) => !f.trashedAt && !f.waitingForPeer && f.mayTake !== false && f.docId !== v.o?.docId && (f.kind === 'solid' || (f.kind === 'file' && CAD.test(f.title || ''))))
  .sort((a, b) => (b.lastChangeAt || 0) - (a.lastChangeAt || 0)).map((f) => ({ id: f.docId, name: f.title || $t('Untitled'), icon: svg(kindIcon(f.kind, 'model')) }))

async function read (id) {
  const f = state.files.find((x) => x.docId === id)
  if (!f) throw new Error($t('This file is no longer in your Drive.'))
  if (f.kind !== 'solid') return { id, name: f.title, ext: extOf(f.title) }
  const ydoc = new Y.Doc()
  try {
    Y.applyUpdate(ydoc, await cp.docState(id))
    const plan = readPlan(ydoc)
    if (!plan.steps.length) throw new Error($t('“{title}” is empty.', { title: f.title || $t('this model') }))
    return { from: id, name: f.title || $t('Untitled'), plan, at: Date.now() }
  } finally { ydoc.destroy() }
}

// initial: a file to start with; step: one to change, instead of a new one.
export async function bringFile (v, initial = null, step = null) {
  let file = initial && { id: initial.id, name: initial.name, ext: extOf(initial.name) }
  if (!file) {
    const list = theirs(v)
    const got = await new Promise((resolve) => {
      const at = document.querySelector('.tool[data-cmd="add"]') || v.panel
      if (!list.length) { resolve('disk'); return }
      pickList(at, { items: [{ id: 'disk', name: $t('From this computer…'), note: '.step' }, ...list], placeholder: $t('Find a model…'), onPick: resolve, onClose: () => setTimeout(() => resolve(null), 0) })
    })
    if (!got) return
    if (got === 'disk') { file = await cp.solidBring(v.o.docId); if (!file) return } else file = await read(got)
  }
  if (step) { setStep(v.ydoc, step, { file }); return }
  const id = addStep(v.ydoc, 'bring', { file, name: file.name.replace(CAD, '') })
  editStep(v, id)
}

export async function reloadFile (v, s) {
  const id = s.file.from || s.file.id
  v.kernel.forget?.(id)
  const file = await read(id)
  setStep(v.ydoc, s.id, { file: s.file.id ? { ...file, at: Date.now() } : file })
  toast($t('Matches the current version of “{name}”.', { name: file.name }))
}

// Hands the kernel's thread the files a plan needs.
export async function filesFor (v, plan) {
  const steps = [...plan.steps, ...plan.steps.flatMap((s) => s.file?.plan?.steps || [])]
  for (const s of steps) {
    const f = s.file
    if (s.type !== 'bring' || !f?.id) continue
    const key = `${f.id}`
    if (v.kernel.has(key)) continue
    try { await v.kernel.give(key, new Uint8Array(await cp.viewModel({ docId: f.id }))) } catch { /* the step says it isn't here */ }
  }
}
