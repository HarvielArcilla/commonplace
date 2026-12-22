// How loud each file in a video is, over time, worked out once: the timeline
// draws it, and music dips where someone talks (@commonplace/video/talk).

export function createLoudness ({ url, media, onMore }) {
  const known = new Map() // source -> its values, or null while there are none
  let gone = false
  const it = {
    version: 0,
    // What's known so far; asking begins it.
    of (source) {
      if (!known.has(source)) {
        known.set(source, null)
        Promise.all([url(source), media()]).then(([src, m]) => src && m.loudness(src, (values) => { known.set(source, values); it.version++; onMore() }, () => gone)).catch(() => {})
      }
      return known.get(source)
    },
    destroy () { gone = true }
  }
  return it
}
