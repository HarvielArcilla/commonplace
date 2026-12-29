// commonSlides' masters: what many slides have behind them (a logo, a band
// of color, the slide's number), edited once, on the same stage as a slide.

import { $t } from '@commonplace/words'
import { addText, deleteMaster, isMaster, makeMaster, masterOf, masters, setMaster, slideIds, slideMap, slidesOn } from '@commonplace/slides/model'
import { confirmAction, el, promptText } from './ui.js'

// The part of the theme menu about it. go(id): shows a slide, or a master.
export function masterItems (v, go) {
  // (An OpenDocument file keeps the masters it came with.)
  if (/\.(odp|otp)$/i.test(v.o.local?.rel || '')) return []
  if (isMaster(v.ydoc, v.slideId)) return []
  const all = masters(v.ydoc)
  const make = () => go(makeMaster(v.ydoc, v.slideId))
  if (!all.length) return [{ label: $t('Edit the slide master…'), hint: $t('What’s behind all of the slides, such as a logo'), onSelect: make }]
  const now = masterOf(v.ydoc, v.slideId)
  return [{
    label: $t('Slide master'),
    hint: all.find((m) => m.id === now)?.name || $t('None'),
    items: [
      ...(now ? [{ label: $t('Edit this slide’s master…'), onSelect: () => go(now) }, { sep: true }] : []),
      { heading: $t('Behind this slide') },
      { label: $t('None'), checked: !now, onSelect: () => setMaster(v.ydoc, [v.slideId], null) },
      ...all.map((m) => ({ label: m.name, checked: m.id === now, onSelect: () => setMaster(v.ydoc, [v.slideId], m.id) })),
      { sep: true },
      { label: $t('New master for this slide…'), onSelect: () => { setMaster(v.ydoc, [v.slideId], null); make() } }
    ]
  }]
}

// Above the stage while a master is being edited.
export function drawMasterBar (v, go) {
  const main = v.stage.parentNode
  main.querySelector('.master-bar')?.remove()
  const id = v.slideId
  const on = isMaster(v.ydoc, id)
  v.notes.hidden = on
  if (!on) return
  const { name } = masters(v.ydoc).find((m) => m.id === id)
  const under = slidesOn(v.ydoc, id)
  const back = () => go(under.includes(v.before) ? v.before : under[0] || slideIds(v.ydoc)[0])
  const act = (label, fn) => el('button', { type: 'button', class: 'btn btn-quiet', onclick: fn }, label)
  main.prepend(el('div', { class: 'master-bar', role: 'status' },
    el('b', {}, name),
    el('span', {}, $t('Behind {n, plural, one {# slide} other {# slides}}', { n: under.length })),
    el('span', { class: 'spacer' }),
    ...(v.writable
      ? [
          under.length < slideIds(v.ydoc).length ? act($t('Use for all slides'), () => setMaster(v.ydoc, slideIds(v.ydoc), id)) : null,
          slideMap(v.ydoc, id).get('elements').size && [...slideMap(v.ydoc, id).get('elements').values()].some((m) => m.get('field') === 'number') ? null : act($t('Add slide number'), () => addText(v.ydoc, id, { x: 850, y: 498, w: 80, h: 30, size: 13, align: 'right', valign: 'middle', text: '#', field: 'number' })),
          act($t('Rename…'), async () => { const to = await promptText({ title: $t('Rename master'), label: $t('Name'), value: name }); if (to) slideMap(v.ydoc, id)?.set('name', to) }),
          act($t('Delete…'), async () => { if (await confirmAction({ title: $t('Delete “{name}”?', { name }), body: $t('Its slides stay, without what it puts behind them.'), confirm: $t('Delete') })) { back(); deleteMaster(v.ydoc, id) } })
        ].filter(Boolean)
      : []),
    el('button', { type: 'button', class: 'btn btn-primary', onclick: back }, $t('Done'))))
}
