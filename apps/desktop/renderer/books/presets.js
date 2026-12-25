// Ready-made ways of reading, and your own: text styles, colors and page
// layouts. Each sets its own group of settings (anything it doesn't name goes
// back to how it comes) and leaves the rest alone. From Margins
// (github.com/HarvielArcilla/margins, MIT).

import { $t } from '@commonplace/words'
import { DEFAULTS, understood } from './settings.js'
import { THEMES } from './themes.js'

export const GROUPS = {
  text: {
    keys: ['font', 'fontSize', 'fontWeight', 'boldWeight', 'strokes', 'lineHeight', 'letterSpacing', 'wordSpacing',
      'paragraphSpacing', 'paragraphIndent', 'textAlign', 'wordBreaks', 'publisherStyles', 'headingFont', 'headingScale',
      'dropCaps', 'smallCapsHeadings'],
    own: 'ownText',
    builtins: [
      { id: 'default', name: $t('As published'), blurb: $t('The book’s own fonts and layout'), values: {} },
      {
        id: 'margins',
        name: $t('Margins'),
        blurb: $t('Literata, justified, evenly spaced'),
        values: { font: 'Literata', textAlign: 'justify', wordBreaks: 'auto', publisherStyles: 'mix' }
      },
      {
        id: 'classic',
        name: $t('Classic novel'),
        blurb: $t('Garamond, justified, indented, with drop caps'),
        values: { font: 'EB Garamond', fontSize: 21, lineHeight: 1.5, textAlign: 'justify', paragraphIndent: 1.5, paragraphSpacing: 0, wordBreaks: 'auto', dropCaps: true, smallCapsHeadings: true, publisherStyles: 'mix' }
      },
      {
        id: 'essay',
        name: $t('Modern essay'),
        blurb: $t('Airy, left-aligned, block paragraphs'),
        values: { font: 'Source Serif 4', fontSize: 19, lineHeight: 1.75, textAlign: 'left', paragraphIndent: 0, paragraphSpacing: 1, wordBreaks: 'never' }
      },
      {
        id: 'comfort',
        name: $t('Comfort'),
        blurb: $t('Large with loose spacing'),
        values: { font: 'Literata', fontSize: 22, lineHeight: 1.85, letterSpacing: 0.01, wordSpacing: 0.05, textAlign: 'left', paragraphSpacing: 0.7, paragraphIndent: 0 }
      },
      {
        id: 'dyslexia',
        name: $t('Dyslexia-friendly'),
        blurb: $t('OpenDyslexic, wide spacing'),
        values: { font: 'OpenDyslexic', fontSize: 19, lineHeight: 2, letterSpacing: 0.05, wordSpacing: 0.16, textAlign: 'left', wordBreaks: 'never', paragraphIndent: 0, paragraphSpacing: 1.2, publisherStyles: 'override' }
      },
      {
        id: 'large-print',
        name: $t('Large print'),
        blurb: $t('Hyperlegible and heavy'),
        values: { font: 'Atkinson Hyperlegible Next', fontSize: 30, fontWeight: 600, lineHeight: 1.6, textAlign: 'left', wordBreaks: 'never', paragraphIndent: 0, paragraphSpacing: 1, publisherStyles: 'override' }
      },
      {
        id: 'compact',
        name: $t('Compact'),
        blurb: $t('Small sans, tight lines'),
        values: { font: 'Source Sans 3', fontSize: 16, lineHeight: 1.45, paragraphSpacing: 0.3 }
      },
      {
        id: 'academic',
        name: $t('Academic'),
        blurb: $t('Plex Serif, left-aligned'),
        values: { font: 'IBM Plex Serif', fontSize: 17, lineHeight: 1.65, textAlign: 'left', paragraphIndent: 0, paragraphSpacing: 0.8 }
      },
      {
        id: 'speed',
        name: $t('Quick'),
        blurb: $t('Lexend, open lines'),
        values: { font: 'Lexend', fontSize: 19, lineHeight: 1.7, textAlign: 'left', paragraphIndent: 0, paragraphSpacing: 0.8 }
      },
      {
        id: 'typewriter',
        name: $t('Typewriter'),
        blurb: $t('Monospaced'),
        values: { font: 'JetBrains Mono', fontSize: 16, lineHeight: 1.7, textAlign: 'left', paragraphIndent: 0, paragraphSpacing: 1, wordBreaks: 'never' }
      },
      {
        id: 'manuscript',
        name: $t('Manuscript'),
        blurb: $t('Cormorant, justified, drop caps'),
        values: { font: 'Cormorant Garamond', fontSize: 23, fontWeight: 500, lineHeight: 1.5, dropCaps: true, textAlign: 'justify' }
      }
    ]
  },
  colors: {
    // a color preset is a scheme (page, text, links, accent) with any
    // colors you changed over it, plus paper and atmosphere
    keys: ['theme', 'customColors', 'paperType', 'paperTexture', 'paperScale', 'brightness', 'warmth', 'vignette', 'dimImages'],
    own: 'ownColors',
    builtins: [
      ...THEMES.map((t) => ({ id: `theme-${t.id}`, name: t.name, values: { theme: t.id } })),
      { id: 'classic', name: $t('Classic'), blurb: $t('Cream on laid paper'), values: { theme: 'cream', paperType: 'laid', paperTexture: 40 } },
      { id: 'warm', name: $t('Warm'), blurb: $t('Sepia with a little warmth'), values: { theme: 'sepia', warmth: 10 } },
      { id: 'manuscript', name: $t('Manuscript'), blurb: $t('Parchment and vignette'), values: { theme: 'parchment', paperTexture: 60, paperType: 'parchment', vignette: 40 } },
      { id: 'night-owl', name: $t('Night owl'), blurb: $t('Dark, dim and warm'), values: { theme: 'night', brightness: 80, warmth: 35 } },
      { id: 'lights-out', name: $t('Lights out'), blurb: $t('True black, red text'), values: { theme: 'red-night', brightness: 70, dimImages: 50 } }
    ]
  },
  page: {
    keys: ['spread', 'marginH', 'marginV', 'lineLength', 'columnGap', 'deskX', 'deskY', 'pageRadius', 'crease', 'creaseDepth', 'creaseWidth'],
    own: 'ownPages',
    builtins: [
      { id: 'full', name: $t('Full window'), blurb: $t('Pages fill the window'), values: { spread: 'auto' } },
      {
        id: 'open-book',
        name: $t('Open book'),
        blurb: $t('Two pages with a background'),
        values: { spread: 'always', marginH: 64, marginV: 40, lineLength: 62, columnGap: 72, deskX: 6, deskY: 4, pageRadius: 6, creaseDepth: 60, creaseWidth: 60 }
      },
      {
        id: 'paperback',
        name: $t('Paperback'),
        blurb: $t('Narrow margins, small background'),
        values: { spread: 'auto', marginH: 44, marginV: 30, lineLength: 58, columnGap: 56, deskX: 10, deskY: 5, pageRadius: 3, creaseDepth: 40, creaseWidth: 45 }
      },
      {
        id: 'single-desk',
        name: $t('Single page'),
        blurb: $t('One centered page with a background'),
        values: { spread: 'none', marginH: 56, marginV: 40, lineLength: 64, deskX: 24, deskY: 4, pageRadius: 10 }
      },
      {
        id: 'roomy',
        name: $t('Roomy'),
        blurb: $t('Wide margins, no background'),
        values: { spread: 'auto', marginH: 128, marginV: 64, lineLength: 68, columnGap: 96, creaseDepth: 35, creaseWidth: 45 }
      },
      {
        id: 'compact',
        name: $t('Compact'),
        blurb: $t('Fits the most text on screen'),
        values: { spread: 'auto', marginH: 28, marginV: 18, lineLength: 84, columnGap: 40, crease: false }
      }
    ]
  }
}

const pick = (keys, from) => Object.fromEntries(keys.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]))

// What a preset sets.
export const patchOf = (group, p) => ({ ...pick(GROUPS[group].keys, DEFAULTS), ...pick(GROUPS[group].keys, p.values || {}) })
export const asIs = (group, s) => pick(GROUPS[group].keys, s)
export const ownOnes = (group, s) => s[GROUPS[group].own].map((p) => ({ ...p, own: true }))

// The one the settings are now, if any: yours before the ones that come with it.
export function nowUsing (group, s) {
  const same = (p) => Object.entries(patchOf(group, p)).every(([k, v]) => JSON.stringify(s[k]) === JSON.stringify(v))
  return [...ownOnes(group, s), ...GROUPS[group].builtins].find(same) || null
}

// Your own, to keep or pass on, and back.
export const presetsFile = (s) => JSON.stringify({ format: 'commonbooks-presets', text: s.ownText, colors: s.ownColors, pages: s.ownPages }, null, 2)
export function fromPresetsFile (text) {
  let data = null
  try { data = JSON.parse(text) } catch {}
  // (Margins' own files too.)
  const lists = data?.format === 'commonbooks-presets' ? { text: data.text, colors: data.colors, page: data.pages } : data?.format === 'margins-presets' ? { text: data.textStyles, colors: data.colorPresets, page: data.layouts } : null
  if (!lists) return null
  const out = {}
  for (const [group, list] of Object.entries(lists)) {
    out[GROUPS[group].own] = (Array.isArray(list) ? list : []).slice(0, 200).map((p) => ({ id: crypto.randomUUID().slice(0, 8), name: String(p?.name || $t('Brought in')).slice(0, 60), values: pick(GROUPS[group].keys, understood(p?.values)) })).filter((p) => Object.keys(p.values).length)
  }
  return out
}
