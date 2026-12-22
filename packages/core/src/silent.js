// When two computers dial each other at once, a line can open on one side
// only. That side would keep it, and turn away every good one the other
// makes, for minutes. So each says something as soon as a line opens, and
// one that's still silent a few seconds later is dropped for the next.
const SILENT_MS = 3000
export function dropIfSilent (socket) {
  socket.sendKeepAlive?.()
  const timer = setTimeout(() => { if (socket.rawBytesRead === 0) socket.destroy() }, SILENT_MS)
  timer.unref?.()
  socket.on('close', () => clearTimeout(timer))
}
