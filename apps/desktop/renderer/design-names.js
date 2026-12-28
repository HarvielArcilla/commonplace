// What to call a thing in a design: by the name it was given, the words in
// it, or what it is.

import { $t } from '@commonplace/words'

const KINDS = { frame: $t('Frame'), image: $t('Image'), component: $t('Component'), instance: $t('Component instance'), text: $t('Text'), rect: $t('Rectangle'), ellipse: $t('Ellipse'), polygon: $t('Polygon'), path: $t('Path'), line: $t('Line'), pen: $t('Drawing'), story: $t('Story') }
export const kindOf = (s) => KINDS[s.type] || $t('Shape')
const said = (s) => s.name || s.text?.trim().replace(/\s+/g, ' ') || ''
export const nameOf = (s) => said(s).slice(0, 40) || kindOf(s)
// With both, as a comment on it says.
export function labelOf (s) {
  const words = said(s)
  return words ? `${kindOf(s)} “${words.slice(0, 40)}${words.length > 40 ? '…' : ''}”` : kindOf(s)
}
