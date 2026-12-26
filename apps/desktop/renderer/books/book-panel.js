// "How it reads": everything about how a book looks and turns, over the
// page so it changes as you do. Ready-made ways are at the top of the tab
// whose settings they set, with your own. The search looks in every tab.
// From Margins (github.com/HarvielArcilla/margins, MIT).

import { $t, decimal } from '@commonplace/words'
import { el, svg, toast, promptText, confirmAction, openMenu } from '../ui.js'
import { icons } from '../icons.js'
import { cp } from '../state.js'
import { useAllFaces, installedFaces, facesByKind, faceNamed, stackOf } from '../typefaces.js'
import { GROUPS, patchOf, asIs, ownOnes, nowUsing, presetsFile, fromPresetsFile } from './presets.js'
import { THEMES, HIGHLIGHT_STYLES, themeOf, isDark } from './themes.js'
import { PAPERS, tileUrl } from './paper.js'
import { ANIMATIONS } from './turning.js'
import { ZONES, zoneAt } from './turn-input.js'
import { voices, onVoices } from './aloud.js'
import { turnPreviews } from './turn-preview.js'
import { keep, kept } from './kept.js'
import { OWN_PAPER } from './book-frame.js'
import { parts, px, em, pct } from './panel-parts.js'

const TABS = [['text', $t('Text')], ['page', $t('Page')], ['colors', $t('Colors')], ['turning', $t('Page turning')], ['help', $t('Help')]]
const FACTS = [['chapter', $t('Chapter')], ['page', $t('Page in the chapter')], ['chapter-left', $t('Time left in the chapter')], ['book-left', $t('Time left in the book')], ['percent', $t('Percentage read')], ['clock', $t('Clock')]]

let tab = 'text' // (where it was last, for as long as the app is open)

export function bookPanel (book, { onClose = () => {} } = {}) {
  const { settings } = book
  const s = () => settings.values
  const previews = turnPreviews(settings)
  let query = ''
  let installed = null
  useAllFaces()

  const root = el('aside', { class: 'book-panel', role: 'dialog', 'aria-label': $t('Reading settings') })
  const body = el('div', { class: 'set-body' })
  const search = el('input', { type: 'search', class: 'set-search', placeholder: $t('Search settings'), 'aria-label': $t('Search settings'), spellcheck: 'false', oninput: () => { query = search.value; draw() } })
  const tabs = el('div', { class: 'set-tabs', role: 'tablist' })
  const scope = el('div', { class: 'seg set-scope', role: 'group', 'aria-label': $t('Apply to') })

  const draw = () => {
    const at = body.scrollTop
    previews.done()
    tabs.replaceChildren(...TABS.map(([id, name]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === id && !query), onclick: () => { tab = id; query = search.value = ''; body.scrollTop = 0; draw() } }, name)))
    scope.replaceChildren(...[[false, $t('All books')], [true, $t('This book only')]].map(([one, name]) => el('button', { type: 'button', 'aria-pressed': String(settings.forOne === one), onclick: () => { settings.scope(one); draw() } }, name)))
    body.replaceChildren(...(query.trim() ? found() : SHOWS[tab]()).flat(9).filter(Boolean))
    body.scrollTop = query ? 0 : at
  }
  const { set, section, hint, range, select, choice, toggle, color, reset } = parts(settings, draw)

  // Settings whose words match, from every tab, each under its section.
  function found () {
    const q = query.trim().toLowerCase()
    const out = []
    for (const [id] of TABS) {
      for (const part of SHOWS[id]().flat(9).filter(Boolean)) {
        const title = part.querySelector(':scope > h3')
        if (!title?.textContent.toLowerCase().includes(q)) {
          for (const row of [...part.children]) if (row !== title && !(row.matches('.set-row') ? row.querySelector('label, .set-label, span')?.parentNode.textContent : row.textContent).toLowerCase().includes(q)) row.remove()
          if (part.children.length <= 1) continue
        }
        out.push(part)
      }
    }
    return out.length ? out : [el('p', { class: 'set-none' }, $t('No settings match “{query}”.', { query: query.trim() }))]
  }

  // ---- ready-made ways, and your own --------------------------------------------------

  const LOOKS = {
    text: (v) => el('span', { class: 'look-text', style: `font-family:${v.font === 'publisher' ? stackOf('Literata') : stackOf(v.font)};font-weight:${v.fontWeight};line-height:${Math.min(1.9, v.lineHeight)};letter-spacing:${v.letterSpacing}em;word-spacing:${v.wordSpacing}em;text-align:${v.textAlign === 'justify' ? 'justify' : 'left'}` }, $t('The lamp threw a soft circle of light across the open page.')),
    colors (v) {
      const t = themeOf(v)
      return el('span', { class: 'look-colors', style: `--bg:${t.bg};--fg:${t.fg};--link:${t.link};filter:brightness(${v.brightness / 100})` }, $t('Aa'))
    },
    page (v) {
      const page = () => el('i', { style: `--x:${Math.max(2, v.marginH / 10)}px;--y:${Math.max(2, v.marginV / 8)}px` })
      const two = v.spread !== 'none'
      return el('span', { class: 'look-page' }, el('span', { class: two && v.crease ? 'folded' : '', style: `inset:${v.deskY * 1.6}% ${v.deskX}%;border-radius:${Math.min(8, v.pageRadius / 3)}px` }, page(), two ? page() : null))
    }
  }
  function presets (group) {
    const { own, builtins } = GROUPS[group]
    const mine = ownOnes(group, s())
    const using = nowUsing(group, s())
    const use = (p) => { settings.set(patchOf(group, p)); draw() }
    const put = (list) => { settings.set({ [own]: list }); draw() }
    const list = s()[own]
    const save = async () => {
      const name = await promptText({ title: $t('Save preset'), label: $t('Name'), confirm: $t('Save') })
      if (name) put([...list, { id: crypto.randomUUID().slice(0, 8), name, values: asIs(group, s()) }])
    }
    const more = (e, p) => { e.stopPropagation(); openMenu(e.currentTarget, [
      { label: $t('Update to current settings'), onSelect: () => put(list.map((x) => (x.id === p.id ? { ...x, values: asIs(group, s()) } : x))) },
      { label: $t('Rename…'), onSelect: async () => { const name = await promptText({ title: $t('Rename'), label: $t('Name'), value: p.name }); if (name) put(list.map((x) => (x.id === p.id ? { ...x, name } : x))) } },
      { label: $t('Delete'), danger: true, onSelect: () => put(list.filter((x) => x.id !== p.id)) }
    ], { label: p.name }) }
    return el('section', { class: `set-part presets presets-${group}` },
      el('div', { class: 'preset-row' }, ...[...mine, ...builtins].map((p) => el('div', { class: 'preset' },
        el('button', { type: 'button', 'aria-pressed': String(using?.id === p.id && Boolean(using.own) === Boolean(p.own)), title: p.blurb || p.name, onclick: () => use(p) }, LOOKS[group](patchOf(group, p)), el('span', { class: 'preset-name' }, p.name)),
        p.own ? el('button', { type: 'button', class: 'preset-more', 'aria-label': $t('{name}: more options', { name: p.name }), 'aria-haspopup': 'menu', onclick: (e) => more(e, p) }, svg(icons.more)) : null))),
      using ? null : el('button', { type: 'button', class: 'btn btn-quiet preset-keep', onclick: save }, $t('Save as preset…')))
  }

  // ---- text ---------------------------------------------------------------------------

  function faces (key, first) {
    const now = s()[key]
    const groups = [...facesByKind(), ...(installed?.length ? [[$t('On this computer'), installed.map((n) => [n, stackOf(n)])]] : [])]
    const known = first.some(([v]) => v === now) || groups.some(([, list]) => list.some(([n]) => n === now))
    return el('select', {
      id: `book-set-${key}`,
      onchange: async (e) => {
        if (e.target.value === '…') {
          installed = await installedFaces()
          if (!installed.length) toast($t('This computer’s fonts couldn’t be listed.'))
        } else set({ [key]: e.target.value })
        draw()
      }
    },
    ...first.map(([value, name]) => el('option', { value, selected: now === value ? '' : null }, name)),
    known ? null : el('option', { value: now, selected: '' }, now),
    ...groups.map(([label, list]) => el('optgroup', { label }, ...list.map(([name, stack]) => el('option', { value: name, selected: now === name ? '' : null, style: `font-family:${stack.replace(/"/g, '\'')}` }, name)))),
    installed ? null : el('option', { value: '…' }, $t('Fonts on this computer…')))
  }

  const SHOWS = {
    text: () => [
      presets('text'),
      section($t('Typeface'),
        el('div', { class: 'set-row' }, el('label', { for: 'book-set-font' }, $t('Face')), faces('font', [['publisher', $t('Book default')]]), hint(faceNamed(s().font)?.blurb)),
        range('fontSize', $t('Size'), 10, 48, 1, px),
        range('fontWeight', $t('Weight'), 300, 700, 50),
        range('boldWeight', $t('Weight of bold'), 500, 900, 100),
        range('strokes', $t('Stroke thickness'), 0, 0.8, 0.05, (v) => (v ? px(v) : $t('Off')), $t('Helps thin typefaces on a dark page.'))),
      section($t('Spacing'),
        range('lineHeight', $t('Line spacing'), 1, 3, 0.05, (v) => decimal(v, 2)),
        range('letterSpacing', $t('Letter spacing'), -0.05, 0.25, 0.005, em),
        range('wordSpacing', $t('Text'), -0.1, 0.6, 0.01, em),
        range('paragraphSpacing', $t('Paragraph spacing'), 0, 3, 0.05, em),
        range('paragraphIndent', $t('First-line indent'), 0, 5, 0.1, em)),
      section($t('Line spacing'),
        choice('textAlign', $t('Alignment'), [['publisher', $t('Book default')], ['left', $t('Left')], ['justify', $t('Justified')], ['center', $t('Center')]]),
        choice('wordBreaks', $t('Hyphenation'), [['auto', $t('Yes')], ['book', $t('As specified by the book')], ['never', $t('Never')]])),
      section($t('Headings'),
        el('div', { class: 'set-row' }, el('label', { for: 'book-set-headingFont' }, $t('Face')), faces('headingFont', [['same', $t('Same as text')], ['publisher', $t('Book default')]])),
        range('headingScale', $t('Size'), 0.6, 1.6, 0.05, (v) => pct(Math.round(v * 100))),
        toggle('smallCapsHeadings', $t('Small capitals')),
        toggle('dropCaps', $t('Drop caps'), $t('At the start of each chapter.'))),
      section($t('Details'),
        choice('publisherStyles', $t('Book styles'), [['respect', $t('Save')], ['mix', $t('Use my text settings')], ['override', $t('Override completely')]]),
        toggle('ligatures', $t('Ligatures (fi, fl)')),
        toggle('oldStyleNumbers', $t('Old-style numerals')),
        reset(GROUPS.text.keys.concat('ligatures', 'oldStyleNumbers'), $t('Reset text settings')))
    ],

    page () {
      const paged = s().flow === 'paginated'
      const two = paged && s().spread !== 'none'
      return [
        presets('page'),
        section($t('Layout'),
          choice('flow', $t('Mode'), [['paginated', $t('Pages')], ['scrolled', $t('Scroll by chapter')], ['continuous', $t('Continuous scroll')]]),
          paged ? choice('spread', $t('Pages shown'), [['auto', $t('Automatic')], ['none', $t('One')], ['always', $t('Two')]]) : null,
          paged ? toggle('covers', $t('Animated cover'), $t('The book appears closed at the start and end, and opens as you turn the page.')) : null),
        section($t('Margins'),
          range('marginH', $t('Sides'), 0, 240, 4, px, $t('Reduced automatically in narrow windows.')),
          range('marginV', $t('Top and bottom'), 0, 160, 4, px),
          range('lineLength', $t('Maximum line length'), 40, 130, 1, (v) => (v >= 130 ? $t('No limit') : `${v} letters`), $t('60 to 75 characters is easiest to read.')),
          two ? range('columnGap', $t('Gap between pages'), 0, 160, 4, px) : null),
        section($t('Background'),
          range('deskX', $t('Side margins'), 0, 25, 0.5, (v) => (v ? pct(v) : $t('None'))),
          range('deskY', $t('Top and bottom margins'), 0, 15, 0.5, (v) => (v ? pct(v) : $t('None'))),
          s().deskX || s().deskY ? range('pageRadius', $t('Rounded corners'), 0, 32, 1, (v) => (v ? px(v) : $t('corners|Square'))) : null,
          color('deskColor', $t('Color'))),
        two
          ? section($t('Spine'),
            toggle('crease', $t('Show spine shadow')),
            s().crease ? range('creaseDepth', $t('Darkness'), 0, 100, 1, pct) : null,
            s().crease ? range('creaseWidth', $t('Width'), 0, 100, 1, pct) : null)
          : null,
        section($t('Footer'),
          ...FACTS.map(([id, name]) => el('label', { class: 'set-row set-toggle' }, el('span', {}, name), el('input', { type: 'checkbox', checked: s().facts.includes(id) ? '' : null, onchange: (e) => set({ facts: FACTS.map(([f]) => f).filter((f) => (f === id ? e.target.checked : s().facts.includes(f))) }) }))),
          toggle('scrubber', $t('Progress slider')),
          reset(GROUPS.page.keys.concat('flow', 'covers', 'deskColor', 'facts', 'scrubber'), $t('Reset page settings')))
      ]
    },

    colors () {
      const theme = themeOf(s())
      const own = (k, name) => el('label', { class: 'own-color' }, el('input', { type: 'color', value: theme[k], oninput: (e) => set({ customColors: { ...Object.fromEntries(['bg', 'fg', 'link', 'accent'].map((x) => [x, themeOf(s())[x]])), [k]: e.target.value } }), onchange: draw }), name)
      return [
        presets('colors'),
        section($t('Custom colors'),
          el('div', { class: 'own-colors' }, own('bg', $t('Page')), own('fg', $t('Text')), own('link', $t('Links')), own('accent', $t('Accent'))),
          s().customColors ? el('button', { type: 'button', class: 'btn btn-quiet set-reset', onclick: () => { set({ customColors: null }); draw() } }, $t('Reset to theme colors')) : null,
          toggle('keepPublisherColors', $t('Keep the book’s text colors'), $t('Applies to light themes. Dark themes always use the theme’s colors, for readability.')),
          select('darkTheme', $t('Theme when commonplace is dark'), [['', $t('Same theme')], ...THEMES.filter(isDark).map((t) => [t.id, t.name])])),
        section($t('Paper'),
          el('div', { class: 'papers' }, ...PAPERS.map((p) => {
            const url = ['smooth', 'custom'].includes(p.id) ? null : tileUrl(p.id, isDark(theme))
            return el('button', { type: 'button', class: 'paper-card', 'aria-pressed': String(s().paperType === p.id), onclick: () => (p.id === 'custom' ? ownPaper() : (set({ paperType: p.id }), draw())) },
              el('span', { style: `background-color:${theme.bg};${url ? `background-image:url(${url});background-size:128px` : ''}` }), p.name)
          })),
          s().paperType !== 'smooth' ? range('paperTexture', $t('Opacity'), 0, 100, 1, pct) : null,
          s().paperType !== 'smooth' ? range('paperScale', $t('Scale'), 0.5, 3, 0.05, (v) => pct(Math.round(v * 100))) : null),
        section($t('Light'),
          range('brightness', $t('Brightness'), 30, 100, 1, pct),
          range('warmth', $t('Night light'), 0, 100, 1, pct),
          range('vignette', $t('Vignette'), 0, 100, 1, pct)),
        section($t('Images'),
          choice('imageFit', $t('Size'), [['contain', $t('Fit the page')], ['width', $t('Full width')], ['original', $t('Original size')]]),
          range('dimImages', $t('Dim images'), 0, 60, 1, pct),
          toggle('invertImagesInDark', $t('Invert on dark pages'), $t('For black-and-white drawings.'))),
        section($t('Highlights'),
          select('highlightStyle', $t('Highlight style'), HIGHLIGHT_STYLES.map((x) => [x.id, x.name])),
          range('highlightOpacity', $t('Opacity'), 10, 90, 1, pct),
          reset(GROUPS.colors.keys.concat('keepPublisherColors', 'darkTheme', 'invertImagesInDark', 'imageFit', 'highlightStyle', 'highlightOpacity'), $t('Reset colors')))
      ]
    },

    turning () {
      const paged = s().flow === 'paginated'
      return [
        section($t('Page turn effect'),
          paged ? null : hint($t('Page turn effects apply when the layout shows pages.')),
          el('div', { class: 'turn-cards' }, ...ANIMATIONS.map((a) => previews.card(a.id, a, s().pageAnimation === a.id, () => { set({ pageAnimation: a.id }); draw(); if (paged) book.next() }))),
          range('animationMs', $t('Duration'), 100, 900, 20, (v) => (v < 200 ? $t('Quick') : v < 400 ? $t('Normal') : v < 650 ? $t('Relaxed') : $t('Slow'))),
          s().pageAnimation === 'curl' ? choice('curlFrom', $t('Curl origin'), [['auto', $t('Click position')], ['bottom', $t('Bottom corner')], ['middle', $t('Straight')], ['top', $t('Top corner')]], $t('You can also drag the page from the margin.')) : null),
        section($t('Click to turn'),
          select('clickZones', $t('Click zones'), ZONES.map((z) => [z.id, z.name])),
          zones(),
          toggle('invertZones', $t('Swap directions'))),
        section($t('Other controls'),
          toggle('wheelTurns', $t('Turn pages with the scroll wheel')),
          s().wheelTurns ? toggle('wheelInvert', $t('Swap directions')) : null,
          toggle('swipeTurns', $t('Turn pages by swiping')),
          toggle('keyVim', $t('Turn pages with H J K L')),
          toggle('keyWasd', $t('Turn pages with W A S D')),
          toggle('keyMedia', $t('Turn pages with media keys'), $t('Used by many page-turner remotes.')),
          toggle('gamepad', $t('Turn pages with a game controller'))),
        section($t('Auto-advance'),
          paged ? range('autoTurnSeconds', $t('Page interval'), 3, 300, 1, (v) => `${v} s`) : range('autoScrollSpeed', $t('Scroll speed'), 5, 400, 5, (v) => `${v} px per second`),
          hint($t('Press P to start or stop.')),
          reset(['pageAnimation', 'animationMs', 'curlFrom', 'clickZones', 'invertZones', 'wheelTurns', 'wheelInvert', 'swipeTurns', 'keyVim', 'keyWasd', 'keyMedia', 'gamepad', 'autoTurnSeconds', 'autoScrollSpeed'], $t('Reset page turning')))
      ]
    },

    help: () => [
      section($t('Reading ruler'),
        choice('ruler', $t('Style'), [['off', $t('None')], ['line', $t('Line')], ['band', $t('Band')], ['spotlight', $t('Spotlight')]], $t('Follows the pointer, or the up and down arrow keys.')),
        s().ruler !== 'off' && s().ruler !== 'line' ? range('rulerLines', $t('Height'), 1, 8, 1, (v) => $t('{n, plural, one {# line} other {# lines}}', { n: v })) : null,
        s().ruler !== 'off' ? range('rulerOpacity', $t('Opacity'), 5, 90, 1, pct) : null),
      section($t('Bionic reading'),
        toggle('fixation', $t('Emphasize the start of each word'), $t('Guides the eye from word to word.')),
        s().fixation ? range('fixationStrength', $t('Amount'), 0, 100, 1, pct) : null),
      section($t('Read aloud'),
        select('voice', $t('Voice'), [['', $t('System default')], ...voices().map((v) => [v.name, `${v.name} (${v.lang})`])]),
        range('voiceRate', $t('Speed'), 0.5, 3, 0.05, (v) => `${decimal(v, 2)}×`),
        range('voicePitch', $t('Pitch'), 0.5, 1.5, 0.05, (v) => decimal(v, 2))),
      section($t('Time'),
        range('goalMinutes', $t('Daily goal'), 5, 240, 5, (v) => `${v} min`),
        range('wpm', $t('Initial reading speed'), 100, 600, 10, (v) => $t('{v} words per minute', { v }), $t('Used to estimate time left until commonBooks has measured your speed.'))),
      section($t('Your presets'),
        hint($t('Stored on this computer. Export them to use on another computer or to share.')),
        el('div', { class: 'set-buttons' },
          el('button', { type: 'button', class: 'btn', disabled: ['ownText', 'ownColors', 'ownPages'].some((k) => s()[k].length) ? null : '', onclick: async () => { const name = await cp.saveText($t('Reading presets.json'), presetsFile(s())); if (name) toast($t('Saved {name}', { name })) } }, $t('Export…')),
          el('button', { type: 'button', class: 'btn', onclick: bringIn }, $t('Import…'))),
        el('button', { type: 'button', class: 'btn btn-quiet set-reset', onclick: async () => { if (await confirmAction({ title: $t('Reset all reading settings?'), body: $t('All reading settings return to their defaults. Your presets are kept.'), confirm: $t('Restore') })) { settings.reset(); draw() } } }, $t('Reset all settings')))
    ]
  }

  // What a click does where, drawn.
  function zones () {
    const cells = []
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 12; x++) {
        let does = zoneAt(s().clickZones, (x + 0.5) / 12, (y + 0.5) / 8)
        if (s().invertZones && does !== 'menu') does = does === 'next' ? 'prev' : 'next'
        cells.push(el('i', { class: `zone-${does}` }))
      }
    }
    return el('div', { class: 'zones', 'aria-hidden': 'true' }, el('div', {}, ...cells), el('p', {}, el('span', { class: 'zone-prev' }, $t('Back')), el('span', { class: 'zone-menu' }, $t('Settings')), el('span', { class: 'zone-next' }, $t('On'))))
  }

  const pick = (accept) => new Promise((resolve) => { const input = el('input', { type: 'file', accept, onchange: () => resolve(input.files[0] || null), oncancel: () => resolve(null) }); input.click() })
  async function bringIn () {
    const file = await pick('.json')
    if (!file) return
    const got = file.size < 2e6 && fromPresetsFile(await file.text())
    const n = got ? Object.values(got).flat().length : 0
    if (!n) { toast($t('This file contains no reading presets.')); return }
    set(Object.fromEntries(Object.entries(got).map(([k, list]) => [k, [...s()[k], ...list]])))
    toast($t('{n} imported', { n }))
    draw()
  }
  // Your own picture as the paper, no larger than it needs to be.
  async function ownPaper () {
    if (s().paperType !== 'custom' && await kept(OWN_PAPER)) { set({ paperType: 'custom' }); draw(); return }
    const file = await pick('image/*')
    if (!file) return
    try {
      const img = await createImageBitmap(file)
      const k = Math.min(1, 1600 / Math.max(img.width, img.height))
      const c = new OffscreenCanvas(Math.round(img.width * k), Math.round(img.height * k))
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })).arrayBuffer())
      await keep(OWN_PAPER, `data:image/jpeg;base64,${bytes.toBase64()}`)
      settings.set({ paperType: 'smooth' })
      set({ paperType: 'custom', paperTexture: Math.max(50, s().paperTexture) })
      draw()
    } catch { toast($t('This image couldn’t be used.')) }
  }

  root.append(
    el('div', { class: 'set-head' }, el('h2', {}, $t('Reading settings')), scope, el('button', { type: 'button', class: 'tool', 'aria-label': $t('Close'), onclick: () => close() }, svg(icons.close))),
    search, tabs, body)
  root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); if (query) { query = search.value = ''; draw() } else close() } })
  const offVoices = onVoices(() => { if (tab === 'help') draw() })
  draw()
  function close () { previews.done(); offVoices(); root.remove(); onClose() }
  return { root, close, draw }
}
