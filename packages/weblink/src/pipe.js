// The computer's end of a connection from a browser: WebRTC's data channel,
// in plain JavaScript (werift), so it's the same in the app and on an
// always-on computer with no window.

import { RTCPeerConnection } from 'werift'
import { STUN } from './index.js'

const ADDRESSES_MS = 4000
const FULL = 1024 * 1024 // bytes waiting to go out; then it waits
const LOST_MS = 15e3

// Answers a browser's offer: { answer, send(text or bytes) (resolves when
// there's room for more), onText, onClose, close() }.
export async function answerTo (offer, { stun = STUN } = {}) {
  const pc = new RTCPeerConnection({ iceServers: stun.map((urls) => ({ urls })), iceUseIpv6: true })
  const pipe = { answer: null, onText: () => {}, onClose: () => {}, send, close }
  let line = null
  let over = false
  let lost = null
  function close () { if (over) return; over = true; clearTimeout(lost); pc.close().catch(() => {}); pipe.onClose() }
  async function send (data) {
    if (over || line?.readyState !== 'open') throw new Error('closed')
    line.send(typeof data === 'string' ? data : Buffer.from(data.buffer, data.byteOffset, data.length))
    while (!over && line.bufferedAmount > FULL) await new Promise((resolve) => setTimeout(resolve, 4))
  }
  pc.onDataChannel.subscribe((channel) => {
    if (line || channel.label !== 'page') { channel.close(); return }
    line = channel
    channel.onMessage.subscribe((data) => { if (typeof data === 'string') pipe.onText(data) })
    channel.stateChanged.subscribe((state) => { if (state === 'closed') close() })
  })
  pc.connectionStateChange.subscribe((state) => {
    clearTimeout(lost)
    if (['failed', 'closed'].includes(state)) close()
    else if (state === 'disconnected') lost = setTimeout(close, LOST_MS)
  })
  try {
    await pc.setRemoteDescription({ type: 'offer', sdp: offer })
    await pc.setLocalDescription(await pc.createAnswer())
    // (Sent whole, in one note, so it waits for this computer's addresses.)
    const until = Date.now() + ADDRESSES_MS
    while (pc.iceGatheringState !== 'complete' && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 20))
    pipe.answer = pc.localDescription.sdp
  } catch (err) { close(); throw err }
  return pipe
}
