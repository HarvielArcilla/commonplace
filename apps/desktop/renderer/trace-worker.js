// A picture as shapes, in a thread of its own (@commonplace/design/trace).
import { traced } from '@commonplace/design/trace'

self.onmessage = ({ data: { px, w, h, how } }) => { self.postMessage(traced(px, w, h, how)) }
