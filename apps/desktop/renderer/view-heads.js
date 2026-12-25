// The rule down the side of a view starts below its bars, however tall they
// are now (--rule-top, styles.css).
export function watchHeads () {
  for (const view of document.querySelectorAll('.view')) {
    const heads = [...view.querySelectorAll(':scope > :is(.bar, .rooms-bar, .toolbar)')]
    const watch = new ResizeObserver(() => view.style.setProperty('--rule-top', `${heads.reduce((n, x) => n + (x.offsetParent && getComputedStyle(x).position !== 'absolute' ? x.offsetHeight : 0), 0)}px`))
    heads.forEach((n) => watch.observe(n))
  }
}
