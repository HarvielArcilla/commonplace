// Settles the language, before the rest of the app loads (Node only; see
// apps/desktop/src/language.js).

import fs from 'node:fs'
import path from 'node:path'

// What there is, each named in itself.
export const LANGUAGES = { en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch' }

// chosen: a tag, or nothing to go by the computer's own (system: its tags,
// the first liked best). The locale keeps the computer's region where the
// language is the same: Spanish in Mexico writes numbers the Mexican way.
export function choose (chosen, system = []) {
  const of = (t) => String(t || '').split(/[-_]/)[0].toLowerCase()
  const tag = chosen && (LANGUAGES[chosen] || chosen === 'en-XA') ? chosen : system.map(of).find((t) => LANGUAGES[t]) || 'en'
  const locale = system.find((t) => of(t) === of(tag)) || tag
  try { return { tag, locale: Intl.getCanonicalLocales(locale.replace('_', '-'))[0] } } catch { return { tag, locale: tag } }
}

// Leaves word of the language where @commonplace/words starts from (index.js),
// in this process and in its workers. folder: where the catalogs are.
export function speak ({ tag, locale }, folder) {
  const file = path.join(folder, `${tag}.json`)
  process.env.COMMONPLACE_LANGUAGE = JSON.stringify({ tag, locale, file: fs.existsSync(file) ? file : null })
}
