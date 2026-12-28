// A picture of a map, made out of sight: for putting it in another file
// (embed-sources.js).

import { el } from './ui.js'
import { mapPlate } from './map-plate.js'
import { closestTo, paintThings } from './map-paint.js'

// plain: a small one, without streets. Resolves to a canvas, `wide` across.
export async function pictureOfMap ({ things, bounds }, { w, h, wide = w, plain = false }) {
  const box = el('div', { class: 'map-studio', style: `position:fixed;left:-9999px;top:0;width:${w}px;height:${h}px;display:flex` })
  const plate = mapPlate({ label: '', bounds: () => bounds, plain, quiet: true, light: true, closest: closestTo(() => things), lines: () => things.map((t) => t.xy), paint: (g, c) => paintThings(plate, g, c, things, { color: c('--mark'), ends: true }) })
  box.append(plate.stage)
  document.body.append(box)
  try {
    await plate.settled()
    return plate.picture(wide)
  } finally { plate.stop(); box.remove() }
}
