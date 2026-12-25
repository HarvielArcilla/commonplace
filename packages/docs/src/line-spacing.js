// How far apart the lines of a paragraph are, when it isn't what the
// document's styles say: 1 is single spacing, as Word counts it.

import { Extension } from '@tiptap/core'

const TYPES = ['paragraph', 'heading']
// (A single-spaced line is about 1.2 times as high as its letters.)
export const SINGLE = 1.2
export const lineOf = (v) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) && n > 0 ? Math.round(Math.min(5, Math.max(0.5, n)) * 100) / 100 : null }

export const LineSpacing = Extension.create({
  name: 'lineSpacing',
  addGlobalAttributes () {
    return [{
      types: TYPES,
      attributes: {
        lineSpacing: {
          default: null,
          keepOnSplit: true,
          parseHTML: (el) => { const n = /^[\d.]+$/.test(el.style.lineHeight) ? Number(el.style.lineHeight) : null; return lineOf(n && n / SINGLE) },
          renderHTML: (a) => (lineOf(a.lineSpacing) ? { style: `line-height: ${Math.round(lineOf(a.lineSpacing) * SINGLE * 1000) / 1000}` } : {})
        }
      }
    }]
  },
  addCommands () {
    return {
      // n: null for what the styles say.
      setLineSpacing: (n) => ({ commands }) => TYPES.map((type) => commands.updateAttributes(type, { lineSpacing: lineOf(n) })).some(Boolean)
    }
  }
})
