// commonPaint's brushes: the ones that come with it, the ones in this
// painting, and the ones made or imported on this computer; and changing one.

import { $t } from '@commonplace/words'
import { BRUSHES, brushId, fromAbr, GRAINS, INK, LAYS, SETS, limits, soundBrush, tipFrom, TIPS } from '@commonplace/paint/brushes'
import { packStroke } from '@commonplace/paint/model'
import { layDown, takeGrain, waysOf } from '@commonplace/paint/ink'
import { cleanError, el, promptText, svg, toast } from './ui.js'
import { icons } from './icons.js'
import { photoshop } from './photoshop.js'
import { pagesDialog } from './pages-dialog.js'
import { cp } from './state.js'

let mine = null // asked for once
const load = async () => (mine ||= await cp.brushes().catch(() => []))
const save = async (list) => { mine = list; await cp.saveBrushes(list) }

// A stroke of it, pressed harder and then lighter.
export function strokeOf (brush, w = 190, h = 52, on = document.body) {
  const k = window.devicePixelRatio || 1
  const c = el('canvas', { class: 'brush-stroke', width: String(w * k), height: String(h * k), 'aria-hidden': 'true' })
  const ink = getComputedStyle(on).color.match(/\d+/g).slice(0, 3)
  const size = Math.max(2, Math.min(h * 0.5 / (1 + brush.scatter), brush.size))
  const pts = Array.from({ length: 40 }, (_, i) => { const t = i / 39; return [size * 0.6 + 6 + t * (w - size * 1.2 - 12), h / 2 + Math.sin(t * Math.PI * 2) * (h - size) * 0.28, 0.12 + 0.75 * Math.sin(t * Math.PI)] })
  const g = c.getContext('2d')
  g.scale(k, k)
  layDown(g, { color: `#${ink.map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`, size, points: packStroke(pts, 1).points }, brush, waysOf(null))
  takeGrain(g, brush, { x: 0, y: 0, w, h })
  return c
}

// Shows them, and changes one. use(brush): it was picked.
export async function brushDialog (v, { now, use }) {
  await load()
  let cur = now
  const p = pagesDialog({ class: 'brushes' })
  p.title($t('Brushes'))
  const same = (a, b) => brushId(a) === brushId(b)
  // (Only drawn once they're in sight: a set can have hundreds.)
  const seen = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { seen.unobserve(e.target); e.target.querySelector('.brush-stroke').replaceWith(strokeOf(e.target.brush)) } }, { root: null, rootMargin: '200px' })
  const card = (b) => {
    const node = el('button', { type: 'button', class: 'brush-card', 'aria-pressed': String(same(b, cur)), onclick: () => { cur = b; use(b); p.d.close() } }, el('span', { class: 'brush-stroke' }), el('span', { class: 'brush-name' }, b.name))
    node.brush = b
    seen.observe(node)
    return node
  }
  const group = (name, list) => (list.length ? el('section', { class: 'brush-set' }, el('h3', {}, name), el('div', { class: 'brush-grid' }, ...list.map(card))) : null)
  function draw () {
    const known = [...SETS.flatMap((s) => s.brushes), ...mine].map(brushId)
    const here = [...v.ydoc.getMap(BRUSHES).values()].map(soundBrush).filter((b) => !known.includes(brushId(b)))
    p.main.replaceChildren(...[
      el('div', { class: 'brush-actions' },
        el('button', { type: 'button', class: 'btn', 'data-line': 'edit', onclick: () => edit(cur) }, $t('Change “{name}”…', { name: cur.name })),
        el('button', { type: 'button', class: 'btn btn-quiet', 'data-line': 'new', onclick: () => edit(soundBrush({ ...INK, name: $t('New brush') })) }, $t('New brush')),
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: bring }, $t('Import Photoshop brushes…'))),
      group($t('My brushes'), mine),
      group($t('In this painting'), here),
      ...SETS.map((s) => group(s.set, s.brushes))
    ].filter(Boolean))
  }

  // ---- one of them ----
  const slider = (b, key, label, change, fmt = (n) => `${Math.round(n * 100)}%`) => {
    const [lo, hi] = limits(key)
    const out = el('output', {}, fmt(b[key]))
    const input = el('input', { type: 'range', min: '0', max: '1000', value: String(Math.round((b[key] - lo) / (hi - lo) * 1000)), 'aria-label': label })
    const mark = () => input.style.setProperty('--to', `${input.value / 10}%`)
    mark()
    input.addEventListener('input', () => { mark(); const n = lo + (hi - lo) * input.value / 1000; out.textContent = fmt(n); change({ [key]: n }) })
    return el('label', { class: 'photo-slider' }, el('span', {}, label), input, out)
  }
  const pick = (label, value, names, change) => el('label', { class: 'paint-row' }, el('span', {}, label), el('select', { class: 'tool-select', onchange: (e) => change(e.target.value) }, ...Object.entries(names).map(([id, name]) => el('option', { value: id, selected: id === value || null }, name))))
  const page = el('div', { class: 'brush-edit' })
  p.page('edit', $t('Change the brush'), page)
  function edit (from) {
    let b = from
    const at = mine.findIndex((x) => same(x, from)) // changed where it is, if it's mine
    const show = el('div', { class: 'brush-try' }, strokeOf(b, 560, 130))
    let frame = 0
    const change = (patch) => { b = soundBrush({ ...b, ...patch }); cur = b; use(b); cancelAnimationFrame(frame); frame = requestAnimationFrame(() => show.replaceChildren(strokeOf(b, 560, 130))) }
    const part = (name, ...what) => el('section', {}, el('h3', {}, name), ...what.filter(Boolean))
    const times = (n) => $t('{n}×', { n: Math.round(n * 100) / 100 })
    const fill = () => page.replaceChildren(show,
      el('div', { class: 'brush-parts' },
        part($t('Tip'),
          pick($t('Shape'), b.tip, TIPS, (tip) => { if (tip === 'image' && !b.img) picture(); else { change({ tip }); fill() } }),
          b.tip === 'image' ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: picture }, $t('Choose an image…')) : null,
          b.tip === 'round' ? slider(b, 'hard', $t('Hardness'), change) : null,
          slider(b, 'round', $t('Roundness'), change), slider(b, 'angle', $t('Angle'), change, (n) => `${Math.round(n)}°`),
          el('label', { class: 'paint-check' }, el('input', { type: 'checkbox', checked: b.follow || null, onchange: (e) => change({ follow: e.target.checked }) }), $t('Turns with the stroke'))),
        part($t('Stroke'), slider(b, 'gap', $t('Spacing'), change, times), slider(b, 'flow', $t('Flow'), change), slider(b, 'taper', $t('Taper'), change), slider(b, 'smooth', $t('Smoothing'), change), pick($t('Laid down as'), b.lay, LAYS, (lay) => change({ lay }))),
        part($t('Pen pressure and tilt'), slider(b, 'pressSize', $t('Size'), change), slider(b, 'pressFlow', $t('Flow'), change), slider(b, 'tilt', $t('Tilt'), change)),
        part($t('Texture'), pick($t('Grain'), b.grain, GRAINS, (grain) => { change({ grain, ...(grain !== 'none' && !b.depth ? { depth: 0.6 } : {}) }); fill() }), b.grain !== 'none' ? slider(b, 'depth', $t('Depth'), change) : null, b.grain !== 'none' ? slider(b, 'grainSize', $t('Grain size'), change, times) : null),
        part($t('Variation'), slider(b, 'scatter', $t('Scatter'), change), slider(b, 'count', $t('Count'), change, (n) => String(Math.round(n))), slider(b, 'varySize', $t('Size'), change), slider(b, 'varyAngle', $t('Angle'), change), slider(b, 'varyFlow', $t('Flow'), change), slider(b, 'varyHue', $t('Hue'), change), slider(b, 'varyLight', $t('Brightness'), change))),
      el('div', { class: 'brush-actions' },
        el('button', { type: 'button', class: 'btn btn-primary', onclick: keep }, at < 0 ? $t('Save to My brushes') : $t('Save changes')),
        el('span', { class: 'person-note' }, $t('Strokes you’ve already painted don’t change.')),
        at < 0 ? null : el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: async () => { await save(mine.filter((_x, i) => i !== at)); draw(); p.show(null) } }, $t('Delete'))))
    const picture = () => {
      const input = el('input', { type: 'file', accept: 'image/*', onchange: async () => { try { const img = await tipOfPicture(input.files[0]); change({ tip: 'image', img }); fill() } catch (err) { toast(cleanError(err)) } }, oncancel: fill })
      input.click()
    }
    const keep = async () => {
      const name = await promptText({ title: $t('Save the brush'), label: $t('Name'), value: b.name, confirm: $t('Save') })
      if (!name) return
      b = cur = soundBrush({ ...b, name })
      use(b)
      await save(at < 0 ? [b, ...mine] : mine.map((x, i) => (i === at ? b : x)))
      draw()
      p.show(null)
    }
    fill()
    p.show('edit')
  }

  function bring () {
    const input = el('input', { type: 'file', accept: '.abr', multiple: true, onchange: async () => {
      let [made, left] = [[], 0]
      for (const f of input.files) {
        try {
          const { readAbr } = await photoshop()
          const got = fromAbr(readAbr(new Uint8Array(await f.arrayBuffer())))
          made = made.concat(got.brushes); left += got.left
        } catch { toast($t('{name} couldn’t be read as Photoshop brushes.', { name: f.name })) }
      }
      const have = new Set(mine.map(brushId))
      made = made.filter((b) => !have.has(brushId(b)) && have.add(brushId(b)))
      if (!made.length && !left) return
      await save([...made, ...mine])
      draw()
      toast($t('{n, plural, one {# brush} other {# brushes}} imported.', { n: made.length }) + (left ? ' ' + $t('{left, plural, one {# is a kind} other {# are kinds}} that can’t be imported.', { left }) : ''))
    } })
    input.click()
  }

  p.d.addEventListener('close', () => seen.disconnect())
  draw()
  p.open()
  p.main.querySelector('[aria-pressed="true"], .brush-card').focus()
}

// A picture as a tip: what's dark paints. (Or what's there, in one that's
// see-through.)
async function tipOfPicture (file) {
  const img = await createImageBitmap(file).catch(() => { throw new Error($t('That image couldn’t be read.')) })
  const k = Math.min(1, 1024 / Math.max(img.width, img.height))
  const c = new OffscreenCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)))
  const g = c.getContext('2d')
  g.drawImage(img, 0, 0, c.width, c.height)
  const { data } = g.getImageData(0, 0, c.width, c.height)
  const clear = data.some((n, i) => i % 4 === 3 && n < 250)
  const tip = tipFrom(Uint8Array.from({ length: data.length / 4 }, (_, i) => (clear ? data[i * 4 + 3] : 255 - (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11))), c.width, c.height)
  if (!tip) throw new Error($t('That image is blank.'))
  return tip
}

// The brush in use, as a button that shows them all.
export const brushButton = (v, brush, use) => el('button', { type: 'button', class: 'brush-now', title: $t('Choose or change the brush'), onclick: () => brushDialog(v, { now: brush, use }) }, strokeOf(brush, 232, 46, v.panel), el('span', { class: 'brush-name' }, brush.name, svg(icons.chevron)))
