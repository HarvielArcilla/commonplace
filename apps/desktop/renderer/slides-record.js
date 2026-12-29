// Recording a talk: the slides as they're shown, a voice, and (if wanted)
// a face in the corner, kept as a video beside the presentation. Only this
// window's own picture is taken, never the rest of the screen.

import { $t } from '@commonplace/words'
import { META } from '@commonplace/core/container'
import { el, toast, cleanError } from './ui.js'
import { cp, openFile } from './state.js'

const FPS = 30
const KINDS = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=vp9,opus', 'video/webm;codecs=vp9,opus']

// o: the open file. slide(): where the slide is, as a rectangle. finish(): ends
// presenting. Returns { bar, face, notes(text), stop() }.
export function recorder (o, { slide, finish }) {
  let mic = null
  let camera = null
  let picture = null // this window, as a stream
  let making = null // { recorder, chunks, ext, timer }
  let spent = 0
  let since = 0

  const face = el('video', { class: 'record-face', autoplay: true, playsinline: true, hidden: true })
  face.muted = true
  const time = el('span', { class: 'presenter-timer', role: 'timer' }, '00:00')
  const says = el('div', { class: 'record-notes' })
  const button = (label, onclick, cls = 'btn') => el('button', { type: 'button', class: cls, onclick }, label)
  const mics = el('select', { 'aria-label': $t('Microphone'), onchange: () => hear(mics.value) })
  const cam = button($t('Camera'), () => look())
  const go = button($t('Record'), () => (making ? pause() : start()), 'btn btn-primary record-go')
  const end = button($t('Finish'), () => stop(true))
  end.hidden = true
  const bar = el('div', { class: 'record-bar' },
    el('div', { class: 'record-tools' }, time, go, end, mics, cam, button($t('Close'), () => { if (making) stop(true); else finish() }, 'btn btn-quiet')),
    says)
  // (Nothing pressed here is a click on the slide.)
  bar.addEventListener('click', (e) => e.stopPropagation())
  bar.addEventListener('keydown', (e) => { if (e.target.matches('select')) e.stopPropagation() })

  const quiet = (stream) => { for (const t of stream?.getTracks() || []) t.stop() }
  async function hear (deviceId) {
    quiet(mic)
    mic = null
    if (deviceId !== 'none') {
      try { mic = await navigator.mediaDevices.getUserMedia({ audio: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), echoCancellation: true, noiseSuppression: true } }) } catch { toast($t('No microphone found. The talk is recorded without sound.')) }
    }
    const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default')
    const now = mic?.getAudioTracks()[0]?.getSettings().deviceId
    mics.replaceChildren(...list.map((d) => el('option', { value: d.deviceId }, d.label || $t('Microphone'))), el('option', { value: 'none' }, $t('No sound')))
    mics.value = mic ? (list.find((d) => d.deviceId === now) || list[0])?.deviceId : 'none'
  }
  async function look () {
    if (camera) { quiet(camera); camera = null } else {
      try { camera = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } }) } catch { toast($t('No camera available.')) }
    }
    face.srcObject = camera
    face.hidden = !camera
    cam.setAttribute('aria-pressed', String(Boolean(camera)))
  }

  // The window's picture, cut to the slide.
  async function pictureOf () {
    await cp.pickScreen('self')
    picture = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: FPS }, audio: false })
    const video = el('video', { playsinline: true })
    video.muted = true
    video.srcObject = picture
    await video.play()
    const canvas = document.createElement('canvas')
    canvas.width = 1920
    canvas.height = 1080
    const ctx = canvas.getContext('2d', { alpha: false })
    const draw = () => {
      if (!picture) return
      const s = slide()
      const at = window.frameElement?.getBoundingClientRect() || { left: 0, top: 0 }
      const k = video.videoWidth / window.top.innerWidth
      if (s?.width && k) ctx.drawImage(video, (at.left + s.left) * k, (at.top + s.top) * k, s.width * k, s.height * k, 0, 0, canvas.width, canvas.height)
      timer = setTimeout(draw, 1000 / FPS)
    }
    let timer = 0
    draw()
    return { stream: canvas.captureStream(FPS), done: () => { clearTimeout(timer); quiet(picture); picture = null } }
  }

  async function start () {
    go.disabled = true
    try {
      const cut = await pictureOf()
      const type = KINDS.find((t) => MediaRecorder.isTypeSupported(t))
      const rec = new MediaRecorder(new MediaStream([...cut.stream.getVideoTracks(), ...(mic?.getAudioTracks() || [])]), { mimeType: type, videoBitsPerSecond: 3e6, audioBitsPerSecond: 128e3 })
      making = { rec, cut, chunks: [], ext: type.includes('mp4') ? 'mp4' : 'webm' }
      rec.ondataavailable = (e) => { if (e.data.size) making?.chunks.push(e.data) }
      rec.start(1000)
      since = Date.now()
      making.clock = setInterval(tick, 500)
      mics.disabled = true
      end.hidden = false
      show()
    } catch (err) { toast(cleanError(err)) } finally { go.disabled = false }
  }
  const pause = () => {
    if (making.rec.state === 'paused') { making.rec.resume(); since = Date.now() } else { making.rec.pause(); spent += Date.now() - since; since = 0 }
    show()
  }
  const show = () => { const on = making?.rec.state === 'recording'; go.textContent = on ? $t('Pause') : making ? $t('Resume') : $t('Record'); bar.classList.toggle('on', on); tick() }
  const tick = () => { const s = Math.floor((spent + (since ? Date.now() - since : 0)) / 1000); const two = (n) => String(n).padStart(2, '0'); time.textContent = `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` }

  // leave: presenting ends too. What's been recorded is always kept.
  async function stop (leave = false) {
    const m = making
    making = null
    if (m) {
      clearInterval(m.clock)
      await new Promise((resolve) => { m.rec.onstop = resolve; m.rec.ondataavailable = (e) => { if (e.data.size) m.chunks.push(e.data) }; m.rec.stop() })
      m.cut.done()
    }
    for (const s of [mic, camera]) quiet(s)
    mic = camera = null
    if (leave) finish()
    if (!m) return
    toast($t('Saving the recording…'), null, { timeout: 120000 })
    try {
      const bytes = new Uint8Array(await new Blob(m.chunks).arrayBuffer())
      const made = await cp.saveBeside(o.docId, `${$t('{title}, recorded', { title: o.ydoc.getMap(META).get('title') || $t('Presentation') })}.${m.ext}`, bytes)
      toast($t('The recording is next to the presentation.'), made.docId ? { label: $t('Open'), run: () => openFile(made.docId) } : null, { timeout: 8000 })
    } catch (err) { toast(cleanError(err)) }
  }

  hear('')
  return { bar, face, stop, notes: (text) => { says.textContent = text || $t('No notes for this slide.'); says.classList.toggle('without', !text) } }
}
