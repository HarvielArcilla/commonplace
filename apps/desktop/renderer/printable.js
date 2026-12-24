// The page as it's laid out now, as text that a window that runs nothing can
// print (main.js, printPage). A file's tab is a frame, and a frame prints as
// one tall picture; this prints as pages.

const asData = async (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob) })

export const printable = () => pageOf(document.body)

// One thing by itself as a page, on a body with these classes.
export function pageWith (node, classes) {
  const body = document.createElement('body')
  body.className = classes
  body.append(node)
  return pageOf(body)
}

async function pageOf (from) {
  const body = from.cloneNode(true)
  // Drawings and pictures held in memory go along as what they show.
  const [was, now] = [[...from.querySelectorAll('canvas')], [...body.querySelectorAll('canvas')]]
  was.forEach((c, i) => { const img = document.createElement('img'); try { img.src = c.toDataURL() } catch {} img.className = c.className; img.style.cssText = `${c.style.cssText};width:${c.clientWidth}px;height:${c.clientHeight}px`; now[i].replaceWith(img) })
  await Promise.all([...body.querySelectorAll('img[src^="blob:"], image[href^="blob:"]')].map(async (img) => {
    const at = img.hasAttribute('src') ? 'src' : 'href'
    try { img.setAttribute(at, await asData(await (await fetch(img.getAttribute(at))).blob())) } catch {}
  }))
  for (const n of body.querySelectorAll('script, iframe, .ink-layer')) n.remove() // (what a call draws over the window isn’t the page’s)
  const styles = [...document.head.querySelectorAll('link[rel="stylesheet"], style')].map((n) => n.outerHTML).join('')
  return `<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8">${styles}</head>${body.outerHTML}</html>`
}
