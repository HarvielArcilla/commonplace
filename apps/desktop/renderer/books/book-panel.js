// "How it reads": everything about how a book looks and turns, over the
// page so it changes as you do. Ready-made ways are at the top of the tab
// whose settings they set, with your own. The search looks in every tab.
// From Margins (github.com/HarvielArcilla/margins, MIT).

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

const TABS = [['text', 'Text'], ['page', 'Page'], ['colors', 'Colors'], ['turning', 'Turning'], ['help', 'Help']]
const FACTS = [['chapter', 'Chapter'], ['page', 'Page in the chapter'], ['chapter-left', 'Time left in the chapter'], ['book-left', 'Time left in the book'], ['percent', 'How far through'], ['clock', 'The time']]

let tab = 'text' // (where it was last, for as long as the app is open)

export function bookPanel (book, { onClose = () => {} } = {}) {
  const { settings } = book
  const s = () => settings.values
  const previews = turnPreviews(settings)
  let query = ''
  let installed = null
  useAllFaces()

  const root = el('aside', { class: 'book-panel', role: 'dialog', 'aria-label': 'How it reads' })
  const body = el('div', { class: 'set-body' })
  const search = el('input', { type: 'search', class: 'set-search', placeholder: 'Find a setting', 'aria-label': 'Find a setting', spellcheck: 'false', oninput: () => { query = search.value; draw() } })
  const tabs = el('div', { class: 'set-tabs', role: 'tablist' })
  const scope = el('div', { class: 'seg set-scope', role: 'group', 'aria-label': 'Which books' })

  const draw = () => {
    const at = body.scrollTop
    previews.done()
    tabs.replaceChildren(...TABS.map(([id, name]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === id && !query), onclick: () => { tab = id; query = search.value = ''; body.scrollTop = 0; draw() } }, name)))
    scope.replaceChildren(...[[false, 'Every book'], [true, 'Just this one']].map(([one, name]) => el('button', { type: 'button', 'aria-pressed': String(settings.forOne === one), onclick: () => { settings.scope(one); draw() } }, name)))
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
    return out.length ? out : [el('p', { class: 'set-none' }, `Nothing here is called “${query.trim()}”.`)]
  }

  // ---- ready-made ways, and your own --------------------------------------------------

  const LOOKS = {
    text: (v) => el('span', { class: 'look-text', style: `font-family:${v.font === 'publisher' ? stackOf('Literata') : stackOf(v.font)};font-weight:${v.fontWeight};line-height:${Math.min(1.9, v.lineHeight)};letter-spacing:${v.letterSpacing}em;word-spacing:${v.wordSpacing}em;text-align:${v.textAlign === 'justify' ? 'justify' : 'left'}` }, 'The lamp threw a soft circle of light across the open page.'),
    colors (v) {
      const t = themeOf(v)
      return el('span', { class: 'look-colors', style: `--bg:${t.bg};--fg:${t.fg};--link:${t.link};filter:brightness(${v.brightness / 100})` }, 'Aa')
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
      const name = await promptText({ title: 'Keep this way of reading', label: 'Name', confirm: 'Keep' })
      if (name) put([...list, { id: crypto.randomUUID().slice(0, 8), name, values: asIs(group, s()) }])
    }
    const more = (e, p) => { e.stopPropagation(); openMenu(e.currentTarget, [
      { label: 'Make it how it is now', onSelect: () => put(list.map((x) => (x.id === p.id ? { ...x, values: asIs(group, s()) } : x))) },
      { label: 'Rename…', onSelect: async () => { const name = await promptText({ title: 'Rename', label: 'Name', value: p.name }); if (name) put(list.map((x) => (x.id === p.id ? { ...x, name } : x))) } },
      { label: 'Delete', danger: true, onSelect: () => put(list.filter((x) => x.id !== p.id)) }
    ], { label: p.name }) }
    return el('section', { class: `set-part presets presets-${group}` },
      el('div', { class: 'preset-row' }, ...[...mine, ...builtins].map((p) => el('div', { class: 'preset' },
        el('button', { type: 'button', 'aria-pressed': String(using?.id === p.id && Boolean(using.own) === Boolean(p.own)), title: p.blurb || p.name, onclick: () => use(p) }, LOOKS[group](patchOf(group, p)), el('span', { class: 'preset-name' }, p.name)),
        p.own ? el('button', { type: 'button', class: 'preset-more', 'aria-label': `${p.name}: more`, 'aria-haspopup': 'menu', onclick: (e) => more(e, p) }, svg(icons.more)) : null))),
      using ? null : el('button', { type: 'button', class: 'btn btn-quiet preset-keep', onclick: save }, 'Keep this as your own…'))
  }

  // ---- text ---------------------------------------------------------------------------

  function faces (key, first) {
    const now = s()[key]
    const groups = [...facesByKind(), ...(installed?.length ? [['On this computer', installed.map((n) => [n, stackOf(n)])]] : [])]
    const known = first.some(([v]) => v === now) || groups.some(([, list]) => list.some(([n]) => n === now))
    return el('select', {
      id: `book-set-${key}`,
      onchange: async (e) => {
        if (e.target.value === '…') {
          installed = await installedFaces()
          if (!installed.length) toast('This computer’s typefaces couldn’t be listed.')
        } else set({ [key]: e.target.value })
        draw()
      }
    },
    ...first.map(([value, name]) => el('option', { value, selected: now === value ? '' : null }, name)),
    known ? null : el('option', { value: now, selected: '' }, now),
    ...groups.map(([label, list]) => el('optgroup', { label }, ...list.map(([name, stack]) => el('option', { value: name, selected: now === name ? '' : null, style: `font-family:${stack.replace(/"/g, '\'')}` }, name)))),
    installed ? null : el('option', { value: '…' }, 'This computer’s typefaces…'))
  }

  const SHOWS = {
    text: () => [
      presets('text'),
      section('Typeface',
        el('div', { class: 'set-row' }, el('label', { for: 'book-set-font' }, 'Face'), faces('font', [['publisher', 'The book’s own']]), hint(faceNamed(s().font)?.blurb)),
        range('fontSize', 'Size', 10, 48, 1, px),
        range('fontWeight', 'Weight', 300, 700, 50),
        range('boldWeight', 'Weight of bold', 500, 900, 100),
        range('strokes', 'Thicker strokes', 0, 0.8, 0.05, (v) => (v ? px(v) : 'Off'), 'For thin faces on a dark page.')),
      section('Spacing',
        range('lineHeight', 'Lines', 1, 3, 0.05, (v) => v.toFixed(2)),
        range('letterSpacing', 'Letters', -0.05, 0.25, 0.005, em),
        range('wordSpacing', 'Words', -0.1, 0.6, 0.01, em),
        range('paragraphSpacing', 'Between paragraphs', 0, 3, 0.05, em),
        range('paragraphIndent', 'First line in', 0, 5, 0.1, em)),
      section('Lines',
        choice('textAlign', 'Set', [['publisher', 'As the book is'], ['left', 'Left'], ['justify', 'Both edges'], ['center', 'Center']]),
        choice('wordBreaks', 'Split long words', [['auto', 'Yes'], ['book', 'As marked'], ['never', 'Never']])),
      section('Headings',
        el('div', { class: 'set-row' }, el('label', { for: 'book-set-headingFont' }, 'Face'), faces('headingFont', [['same', 'The same as the text'], ['publisher', 'The book’s own']])),
        range('headingScale', 'Size', 0.6, 1.6, 0.05, (v) => pct(Math.round(v * 100))),
        toggle('smallCapsHeadings', 'Small capitals'),
        toggle('dropCaps', 'A large first letter', 'Where a chapter starts.')),
      section('Details',
        choice('publisherStyles', 'The book’s own styles', [['respect', 'Keep'], ['mix', 'Mine for text'], ['override', 'All mine']]),
        toggle('ligatures', 'Joined letters (fi, fl)'),
        toggle('oldStyleNumbers', 'Old-style numerals'),
        reset(GROUPS.text.keys.concat('ligatures', 'oldStyleNumbers'), 'Put the text back'))
    ],

    page () {
      const paged = s().flow === 'paginated'
      const two = paged && s().spread !== 'none'
      return [
        presets('page'),
        section('Show the book as',
          choice('flow', 'Reading', [['paginated', 'Pages'], ['scrolled', 'By chapter'], ['continuous', 'One scroll']]),
          paged ? choice('spread', 'Side by side', [['auto', 'As they fit'], ['none', 'One'], ['always', 'Two']]) : null,
          paged ? toggle('covers', 'Show covers as covers', 'The book lies closed at its start and end, and opens as you turn.') : null),
        section('Margins',
          range('marginH', 'Sides', 0, 240, 4, px, 'Smaller by themselves in a narrow window.'),
          range('marginV', 'Top and bottom', 0, 160, 4, px),
          range('lineLength', 'Longest line', 40, 130, 1, (v) => (v >= 130 ? 'Any' : `${v} letters`), 'Between 60 and 75 is easiest to read.'),
          two ? range('columnGap', 'Between pages', 0, 160, 4, px) : null),
        section('Desk',
          range('deskX', 'At the sides', 0, 25, 0.5, (v) => (v ? pct(v) : 'None')),
          range('deskY', 'Above and below', 0, 15, 0.5, (v) => (v ? pct(v) : 'None')),
          s().deskX || s().deskY ? range('pageRadius', 'Rounded corners', 0, 32, 1, (v) => (v ? px(v) : 'Square')) : null,
          color('deskColor', 'Its color')),
        two
          ? section('The fold',
            toggle('crease', 'A fold between the pages'),
            s().crease ? range('creaseDepth', 'How dark', 0, 100, 1, pct) : null,
            s().crease ? range('creaseWidth', 'How wide', 0, 100, 1, pct) : null)
          : null,
        section('Along the foot',
          ...FACTS.map(([id, name]) => el('label', { class: 'set-row set-toggle' }, el('span', {}, name), el('input', { type: 'checkbox', checked: s().facts.includes(id) ? '' : null, onchange: (e) => set({ facts: FACTS.map(([f]) => f).filter((f) => (f === id ? e.target.checked : s().facts.includes(f))) }) }))),
          toggle('scrubber', 'A line to drag through the book'),
          reset(GROUPS.page.keys.concat('flow', 'covers', 'deskColor', 'facts', 'scrubber'), 'Put the page back'))
      ]
    },

    colors () {
      const theme = themeOf(s())
      const own = (k, name) => el('label', { class: 'own-color' }, el('input', { type: 'color', value: theme[k], oninput: (e) => set({ customColors: { ...Object.fromEntries(['bg', 'fg', 'link', 'accent'].map((x) => [x, themeOf(s())[x]])), [k]: e.target.value } }), onchange: draw }), name)
      return [
        presets('colors'),
        section('Your own colors',
          el('div', { class: 'own-colors' }, own('bg', 'Page'), own('fg', 'Text'), own('link', 'Links'), own('accent', 'Accent')),
          s().customColors ? el('button', { type: 'button', class: 'btn btn-quiet set-reset', onclick: () => { set({ customColors: null }); draw() } }, 'Back to the ready-made ones') : null,
          toggle('keepPublisherColors', 'Keep the colors the book gives its text', 'On a light page. A dark one always uses these, so the text can be read.'),
          select('darkTheme', 'When commonplace is dark, use', [['', 'The same colors'], ...THEMES.filter(isDark).map((t) => [t.id, t.name])])),
        section('Paper',
          el('div', { class: 'papers' }, ...PAPERS.map((p) => {
            const url = ['smooth', 'custom'].includes(p.id) ? null : tileUrl(p.id, isDark(theme))
            return el('button', { type: 'button', class: 'paper-card', 'aria-pressed': String(s().paperType === p.id), onclick: () => (p.id === 'custom' ? ownPaper() : (set({ paperType: p.id }), draw())) },
              el('span', { style: `background-color:${theme.bg};${url ? `background-image:url(${url});background-size:128px` : ''}` }), p.name)
          })),
          s().paperType !== 'smooth' ? range('paperTexture', 'Strength', 0, 100, 1, pct) : null,
          s().paperType !== 'smooth' ? range('paperScale', 'Scale', 0.5, 3, 0.05, (v) => pct(Math.round(v * 100))) : null),
        section('Light',
          range('brightness', 'Brightness', 30, 100, 1, pct),
          range('warmth', 'Night light', 0, 100, 1, pct),
          range('vignette', 'Darker at the edges', 0, 100, 1, pct)),
        section('Pictures',
          choice('imageFit', 'Size', [['contain', 'Fit the page'], ['width', 'Full width'], ['original', 'As they are']]),
          range('dimImages', 'Dimmer', 0, 60, 1, pct),
          toggle('invertImagesInDark', 'Swap light and dark on a dark page', 'For drawings in black on white.')),
        section('Highlights',
          select('highlightStyle', 'Drawn as', HIGHLIGHT_STYLES.map((x) => [x.id, x.name])),
          range('highlightOpacity', 'Strength', 10, 90, 1, pct),
          reset(GROUPS.colors.keys.concat('keepPublisherColors', 'darkTheme', 'invertImagesInDark', 'imageFit', 'highlightStyle', 'highlightOpacity'), 'Put the colors back'))
      ]
    },

    turning () {
      const paged = s().flow === 'paginated'
      return [
        section('Turning a page',
          paged ? null : hint('Pages turn when the book is shown as pages.'),
          el('div', { class: 'turn-cards' }, ...ANIMATIONS.map((a) => previews.card(a.id, a, s().pageAnimation === a.id, () => { set({ pageAnimation: a.id }); draw(); if (paged) book.next() }))),
          range('animationMs', 'How long it takes', 100, 900, 20, (v) => (v < 200 ? 'Quick' : v < 400 ? 'Ordinary' : v < 650 ? 'Relaxed' : 'Slow')),
          s().pageAnimation === 'curl' ? choice('curlFrom', 'Curls from', [['auto', 'The click'], ['bottom', 'The foot'], ['middle', 'Straight'], ['top', 'The top']], 'Or pull the page over yourself, from the margin beside the text.') : null),
        section('Clicking',
          select('clickZones', 'A click', ZONES.map((z) => [z.id, z.name])),
          zones(),
          toggle('invertZones', 'The other way round')),
        section('Wheel, swipes and keys',
          toggle('wheelTurns', 'The wheel turns pages'),
          s().wheelTurns ? toggle('wheelInvert', 'The other way round') : null,
          toggle('swipeTurns', 'Swiping turns pages'),
          toggle('keyVim', 'H J K L turn pages too'),
          toggle('keyWasd', 'W A S D turn pages too'),
          toggle('keyMedia', 'Volume and track keys turn pages', 'Many page-turner remotes send these.'),
          toggle('gamepad', 'A game controller turns pages')),
        section('By itself',
          paged ? range('autoTurnSeconds', 'A page every', 3, 300, 1, (v) => `${v} s`) : range('autoScrollSpeed', 'Scroll', 5, 400, 5, (v) => `${v}px a second`),
          hint('P starts and stops it.'),
          reset(['pageAnimation', 'animationMs', 'curlFrom', 'clickZones', 'invertZones', 'wheelTurns', 'wheelInvert', 'swipeTurns', 'keyVim', 'keyWasd', 'keyMedia', 'gamepad', 'autoTurnSeconds', 'autoScrollSpeed'], 'Put turning back'))
      ]
    },

    help: () => [
      section('A ruler',
        choice('ruler', 'Follow the lines with', [['off', 'Nothing'], ['line', 'A line'], ['band', 'A band'], ['spotlight', 'A light']], 'It goes with the pointer, or the up and down arrows.'),
        s().ruler !== 'off' && s().ruler !== 'line' ? range('rulerLines', 'Tall', 1, 8, 1, (v) => `${v} line${v === 1 ? '' : 's'}`) : null,
        s().ruler !== 'off' ? range('rulerOpacity', 'Strength', 5, 90, 1, pct) : null),
      section('Starts of words',
        toggle('fixation', 'Dim the ends of words', 'So the eye lands on where each starts.'),
        s().fixation ? range('fixationStrength', 'How much', 0, 100, 1, pct) : null),
      section('Read aloud',
        select('voice', 'Voice', [['', 'This computer’s own'], ...voices().map((v) => [v.name, `${v.name} (${v.lang})`])]),
        range('voiceRate', 'Speed', 0.5, 3, 0.05, (v) => `${v.toFixed(2)}×`),
        range('voicePitch', 'Pitch', 0.5, 1.5, 0.05, (v) => v.toFixed(2))),
      section('Time',
        range('goalMinutes', 'To read each day', 5, 240, 5, (v) => `${v} min`),
        range('wpm', 'Your pace, to start with', 100, 600, 10, (v) => `${v} words a minute`, 'Used for the time left until commonBooks has seen how fast you read.')),
      section('Your own ways of reading',
        hint('Kept on this computer. Save them to a file for another one, or to pass on.'),
        el('div', { class: 'set-buttons' },
          el('button', { type: 'button', class: 'btn', disabled: ['ownText', 'ownColors', 'ownPages'].some((k) => s()[k].length) ? null : '', onclick: async () => { const name = await cp.saveText('Ways of reading.json', presetsFile(s())); if (name) toast(`Saved ${name}`) } }, 'Save to a file…'),
          el('button', { type: 'button', class: 'btn', onclick: bringIn }, 'Bring in…')),
        el('button', { type: 'button', class: 'btn btn-quiet set-reset', onclick: async () => { if (await confirmAction({ title: 'Put everything back?', body: 'Every setting for how books read goes back to how it came. Your own ways of reading are kept.', confirm: 'Put back' })) { settings.reset(); draw() } } }, 'Put everything back'))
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
    return el('div', { class: 'zones', 'aria-hidden': 'true' }, el('div', {}, ...cells), el('p', {}, el('span', { class: 'zone-prev' }, 'Back'), el('span', { class: 'zone-menu' }, 'Settings'), el('span', { class: 'zone-next' }, 'On')))
  }

  const pick = (accept) => new Promise((resolve) => { const input = el('input', { type: 'file', accept, onchange: () => resolve(input.files[0] || null), oncancel: () => resolve(null) }); input.click() })
  async function bringIn () {
    const file = await pick('.json')
    if (!file) return
    const got = file.size < 2e6 && fromPresetsFile(await file.text())
    const n = got ? Object.values(got).flat().length : 0
    if (!n) { toast('That file has no ways of reading in it.'); return }
    set(Object.fromEntries(Object.entries(got).map(([k, list]) => [k, [...s()[k], ...list]])))
    toast(`Brought in ${n}`)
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
    } catch { toast('That picture couldn’t be used.') }
  }

  root.append(
    el('div', { class: 'set-head' }, el('h2', {}, 'How it reads'), scope, el('button', { type: 'button', class: 'tool', 'aria-label': 'Close', onclick: () => close() }, svg(icons.close))),
    search, tabs, body)
  root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); if (query) { query = search.value = ''; draw() } else close() } })
  const offVoices = onVoices(() => { if (tab === 'help') draw() })
  draw()
  function close () { previews.done(); offVoices(); root.remove(); onClose() }
  return { root, close, draw }
}
