// For everything that opens a file: what goes wrong is said in words. Ours
// are sentences already; anything else (a library's, or a mistake a damaged
// file led to) becomes one, with what it was kept as the cause.

import { $t } from '@commonplace/words'

export const orDamaged = (open) => async (...args) => {
  try { return await open(...args) } catch (err) {
    if (err.said || (err.constructor === Error && /^[A-Z“].*[.!]$/s.test(err.message) && !/^Corrupted zip/.test(err.message))) throw err
    throw new Error($t('This file couldn’t be read. It may be damaged.'), { cause: err })
  }
}
