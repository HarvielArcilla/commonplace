// Reading maps of maps. Whoever may edit a file can put anything in it, with
// a program of their own if not with ours, and one wrong kind of value must
// not keep the file from opening for everybody else. So what isn't the kind
// it should be is passed over, as if it weren't there.

import * as Y from 'yjs'

export const mapAt = (map, id) => { const m = map instanceof Y.Map ? map.get(id) : null; return m instanceof Y.Map ? m : null }
export const mapsIn = (map) => (map instanceof Y.Map ? [...map.entries()].filter(([, m]) => m instanceof Y.Map) : [])
export const listIn = (map, name) => { const a = map.get(name); return a instanceof Y.Array ? a.toArray() : [] }
