// What commonSolids shows a model on: bodies in the light, their edges inked,
// a floor to stand on, a cube to turn it by, and what's under the pointer.
// Up is z. Drawn only when something changes. (Sketches, and all that's
// written over the model, are solid-over.js.)

import { $t } from '@commonplace/words'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { el } from './ui.js'

const CLAY = '#cfccc3'
const [PICK, HOVER] = ['#7fc4a4', '#d8ebe1']
const CUBE = [[$t('Top'), [0, 0, 1]], [$t('Bottom'), [0, 0, -1]], [$t('Front'), [0, -1, 0]], [$t('view|Back'), [0, 1, 0]], [$t('Right'), [1, 0, 0]], [$t('Left'), [-1, 0, 0]]]
const V = (a) => new THREE.Vector3(...a)

// On a computer whose graphics can't draw 3D: an empty view. The model is
// worked out all the same, so its steps, drawings and files are all there.
function blind () {
  const nothing = () => {}
  let ratio = 1
  return { blind: true, domElement: el('canvas'), setPixelRatio (r) { ratio = r }, getPixelRatio: () => ratio, setSize: nothing, render: nothing, dispose: nothing, forceContextLoss: nothing }
}
function drawing () {
  try { return new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }) } catch { return blind() }
}

export function openScene (holder, { onDraw = () => {} } = {}) {
  const gl = drawing()
  gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
  gl.localClippingEnabled = true
  gl.toneMapping = THREE.NeutralToneMapping
  gl.toneMappingExposure = 0.95
  const canvas = gl.domElement
  canvas.className = 'solid-canvas'
  holder.append(canvas)
  if (gl.blind) holder.append(el('p', { class: 'solid-blind' }, $t('This computer’s graphics hardware can’t display 3D here. Steps, drawings and exports still work.')))
  const scene = new THREE.Scene()
  const room = gl.blind ? null : new THREE.PMREMGenerator(gl)
  scene.environment = room?.fromScene(new RoomEnvironment(), 0.04).texture || null
  scene.environmentIntensity = 0.62
  const sun = new THREE.DirectionalLight('#fff6e6', 1.5)
  scene.add(sun, sun.target)
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e5, 1e5)
  camera.up.set(0, 0, 1)
  const controls = new OrbitControls(camera, canvas)
  controls.zoomToCursor = true
  controls.enableDamping = false
  controls.rotateSpeed = 0.9
  controls.minZoom = 1e-4
  controls.maxZoom = 1e6
  const world = new THREE.Group()
  const marks = new THREE.Group()
  const floor = new THREE.Group()
  scene.add(floor, world, marks)

  const s = { canvas, camera, controls, bodies: new Map(), span: 100, tall: 140, clip: null, dim: false }
  let frame = 0
  const redraw = () => { frame ||= requestAnimationFrame(draw) }
  s.redraw = redraw
  function draw () {
    frame = 0
    if (s.gone) return
    camera.updateMatrixWorld()
    sun.position.copy(camera.position).add(new THREE.Vector3(-0.45, 0.8, 0.35).applyQuaternion(camera.quaternion).multiplyScalar(s.span * 4)).sub(controls.target).add(controls.target)
    sun.target.position.copy(controls.target)
    grid()
    gl.render(scene, camera)
    turnCube()
    onDraw()
  }
  controls.addEventListener('change', redraw)

  const size = () => {
    const [w, h] = [Math.max(1, holder.clientWidth), Math.max(1, holder.clientHeight)]
    gl.setSize(w, h, false)
    s.w = w; s.h = h
    const half = s.tall / 2
    camera.left = -half * w / h; camera.right = half * w / h; camera.top = half; camera.bottom = -half
    camera.updateProjectionMatrix()
    for (const b of s.bodies.values()) for (const p of b.parts) p.fat?.material.resolution.set(w, h)
    draw()
  }
  const watch = new ResizeObserver(size)
  watch.observe(holder)

  // ---- the floor: lines a round number apart, whatever the size --------------------

  let gridAt = ''
  function grid () {
    const across = (camera.right - camera.left) / camera.zoom
    const step = 10 ** Math.floor(Math.log10(across / 8))
    const [cx, cy] = [controls.target.x, controls.target.y].map((n) => Math.round(n / step / 10) * step * 10)
    const key = `${step}|${cx}|${cy}|${floor.visible}`
    if (key === gridAt) return
    gridAt = key
    s.step = step
    for (const c of [...floor.children]) { c.geometry.dispose(); c.material.dispose(); floor.remove(c) }
    const n = 60
    const lines = (every, skip, color, opacity) => {
      const pts = []
      for (let i = -n; i <= n; i++) {
        if (skip(i)) continue
        pts.push(cx + i * every, cy - n * every, 0, cx + i * every, cy + n * every, 0, cx - n * every, cy + i * every, 0, cx + n * every, cy + i * every, 0)
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }))
      l.renderOrder = -2
      floor.add(l)
    }
    lines(step, (i) => i % 10 === 0, '#ffffff', 0.045)
    lines(step * 10, () => false, '#ffffff', 0.1)
    const axis = (way, color) => { const g = new THREE.BufferGeometry(); const r = step * 1000; g.setAttribute('position', new THREE.Float32BufferAttribute([...way.map((v) => -v * r), ...way.map((v) => v * r)], 3)); const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false })); l.renderOrder = -1; floor.add(l) }
    axis([1, 0, 0], '#c26a58')
    axis([0, 1, 0], '#6fa36b')
  }
  s.showFloor = (on) => { floor.visible = on; redraw() }

  // ---- bodies ----------------------------------------------------------------------

  // list: [{ id, ver, parts, color, hidden, clear }], as the kernel drew them.
  s.setBodies = (list) => {
    const keep = new Set(list.map((b) => b.id))
    for (const [id, b] of s.bodies) if (!keep.has(id)) { drop(b); s.bodies.delete(id) }
    for (const b of list) {
      const was = s.bodies.get(b.id)
      if (was?.ver !== b.ver) {
        if (was) drop(was)
        s.bodies.set(b.id, { id: b.id, ver: b.ver, parts: b.parts.map((p) => part(b.id, p)) })
      }
      dress(s.bodies.get(b.id), b)
    }
    bounds()
    setMarks(marksNow)
    redraw()
  }
  function part (id, p) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(p.positions, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(p.normals, 3))
    g.setIndex(new THREE.BufferAttribute(p.indices, 1))
    const mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: CLAY, roughness: 0.55, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide }))
    // Its edges. (Where a round face is joined to itself isn't one.)
    const pts = []
    const of = []
    for (let i = 0; i + 2 < p.lineGroups.length; i += 3) {
      const e = p.lineGroups[i + 2]
      if (!p.edges[e]?.n.includes('|')) continue
      const [from, many] = [p.lineGroups[i], p.lineGroups[i + 1]]
      for (let j = from; j + 5 < from + many; j += 3) { pts.push(p.lines[j], p.lines[j + 1], p.lines[j + 2], p.lines[j + 3], p.lines[j + 4], p.lines[j + 5]); of.push(e) }
    }
    const eg = new THREE.BufferGeometry()
    eg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    const ink = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: '#191918', transparent: true, opacity: 0.85 }))
    mesh.userData = ink.userData = { body: id }
    world.add(mesh, ink)
    const faceOf = new Uint32Array(p.indices.length / 3)
    p.groups.forEach(([from, many], f) => faceOf.fill(f, from / 3, (from + many) / 3))
    return { mesh, ink, faceOf, edgeOf: of, src: p }
  }
  function dress (b, { color, material, hidden, clear }) {
    for (const p of b.parts) {
      const m = p.mesh.material
      m.color.set(color || CLAY)
      const metal = ['steel', 'stainless', 'aluminum', 'brass', 'copper', 'titanium', 'iron'].includes(material)
      m.metalness = metal ? 0.55 : 0
      m.roughness = metal ? 0.38 : 0.55
      m.transparent = Boolean(clear) || s.dim
      m.opacity = clear ? 0.32 : s.dim ? 0.5 : 1
      m.depthWrite = !clear
      m.clippingPlanes = p.ink.material.clippingPlanes = s.clip ? [s.clip] : null
      p.ink.material.opacity = s.dim ? 0.4 : 0.85
      p.mesh.visible = p.ink.visible = !hidden
    }
    b.look = { color, material, hidden, clear }
  }
  const drop = (b) => { for (const p of b.parts) { world.remove(p.mesh, p.ink); p.mesh.geometry.dispose(); p.mesh.material.dispose(); p.ink.geometry.dispose(); p.ink.material.dispose() } }
  s.setDim = (on) => { if (s.dim === on) return; s.dim = on; for (const b of s.bodies.values()) dress(b, b.look); redraw() }
  // Cut open, to see inside: { n, at } or null.
  s.setCut = (cut) => { s.clip = cut ? new THREE.Plane().setFromNormalAndCoplanarPoint(V(cut.n).negate(), V(cut.at)) : null; for (const b of s.bodies.values()) dress(b, b.look); setMarks(marksNow); redraw() }

  function bounds () {
    const box = new THREE.Box3()
    for (const b of s.bodies.values()) for (const p of b.parts) if (p.mesh.visible) { p.mesh.geometry.boundingBox || p.mesh.geometry.computeBoundingBox(); box.union(p.mesh.geometry.boundingBox) }
    s.box = box.isEmpty() ? null : box
    s.span = s.box ? Math.max(1e-3, box.getSize(new THREE.Vector3()).length()) : 100
  }

  // ---- what's picked, and under the pointer ----------------------------------------------

  let marksNow = { picked: [], over: null }
  // Each: { b, n?, kind: 'face' | 'edge' | 'body' }.
  function setMarks (next) {
    marksNow = next
    for (const m of [...marks.children]) { m.geometry.dispose(); m.material.dispose(); marks.remove(m) }
    const list = [...next.picked.map((p) => [p, PICK]), ...(next.over ? [[next.over, HOVER]] : [])]
    for (const [p, color] of list) {
      const b = s.bodies.get(p.b)
      if (!b) continue
      for (const part of b.parts) {
        const { src } = part
        if (p.kind === 'edge') {
          const pts = []
          part.edgeOf.forEach((e, i) => { if (src.edges[e].n === p.n && sameSpot(src.edges[e].at, p.at)) { const a = part.ink.geometry.attributes.position.array; for (let j = 0; j < 6; j++) pts.push(a[i * 6 + j]) } })
          if (!pts.length) continue
          const g = new LineSegmentsGeometry()
          g.setPositions(pts)
          const m = new LineMaterial({ color, linewidth: color === PICK ? 4 : 3, depthTest: false, transparent: true })
          m.resolution.set(s.w || 1, s.h || 1)
          const l = new LineSegments2(g, m)
          l.renderOrder = 5
          marks.add(l)
        } else {
          const wants = p.kind === 'body' ? null : new Set(src.faces.map((f, i) => (f.n === p.n && sameSpot(f.at, p.at) ? i : -1)).filter((i) => i >= 0))
          if (wants && !wants.size) continue
          const idx = wants ? src.groups.flatMap(([from, many], i) => (wants.has(i) ? [src.indices.subarray(from, from + many)] : [])) : [src.indices]
          const all = new Uint32Array(idx.reduce((n, a) => n + a.length, 0))
          let at = 0
          for (const a of idx) { all.set(a, at); at += a.length }
          const g = new THREE.BufferGeometry()
          g.setAttribute('position', part.mesh.geometry.attributes.position)
          g.setIndex(new THREE.BufferAttribute(all, 1))
          const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: color === PICK ? 0.62 : 0.34, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, depthWrite: false, clippingPlanes: s.clip ? [s.clip] : null }))
          m.renderOrder = 4
          marks.add(m)
        }
      }
    }
    redraw()
  }
  s.setMarks = setMarks
  const sameSpot = (a, b) => !b || Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-3

  const ray = new THREE.Raycaster()
  const put = (x, y) => new THREE.Vector2((x / s.w) * 2 - 1, 1 - (y / s.h) * 2)
  s.rayAt = (x, y) => { ray.setFromCamera(put(x, y), camera); return ray }
  // What's at a place on the screen: { b, kind, n, at, facts, point }.
  // want: which kinds count.
  s.hit = (x, y, want = ['face', 'edge']) => {
    if (!s.box || gl.blind) return null
    ray.setFromCamera(put(x, y), camera)
    // (From well outside: an orthographic camera has things behind it too.)
    ray.ray.origin.addScaledVector(ray.ray.direction, -s.span * 4)
    const shown = [...s.bodies.values()].filter((b) => !b.look.hidden)
    const open = (h) => !s.clip || s.clip.distanceToPoint(h.point) >= 0
    const face = ray.intersectObjects(shown.flatMap((b) => b.parts.map((p) => p.mesh)), false).find(open)
    const px = (camera.right - camera.left) / camera.zoom / s.w
    let edge = null
    if (want.includes('edge')) {
      ray.params.Line.threshold = 8 * px
      edge = ray.intersectObjects(shown.flatMap((b) => b.parts.map((p) => p.ink)), false).filter((h) => open(h) && (!face || h.distance <= face.distance + 12 * px)).sort((a, b) => near(a) - near(b))[0]
      function near (h) { return h.distanceToRay ?? ray.ray.distanceToPoint(h.point) }
    }
    const partOf = (o) => { const b = s.bodies.get(o.userData.body); return b.parts.find((p) => p.mesh === o || p.ink === o) }
    if (edge) { const p = partOf(edge.object); const e = p.src.edges[p.edgeOf[edge.index / 2 | 0]]; return { b: edge.object.userData.body, kind: 'edge', n: e.n, at: e.at, facts: e, point: edge.point.toArray() } }
    if (!face) return null
    if (!want.includes('face') && !want.includes('body')) return null
    const p = partOf(face.object)
    const f = p.src.faces[p.faceOf[face.faceIndex]]
    return want.includes('body') && !want.includes('face') ? { b: face.object.userData.body, kind: 'body', point: face.point.toArray() } : { b: face.object.userData.body, kind: 'face', n: f.n, at: f.at, facts: f, point: face.point.toArray() }
  }
  // The facts of something picked before, as it is now.
  s.factsOf = (r) => { for (const p of s.bodies.get(r.b)?.parts || []) { const f = (r.kind === 'edge' ? p.src.edges : p.src.faces).find((x) => x.n === r.n && sameSpot(x.at, r.at)) || (r.kind === 'edge' ? p.src.edges : p.src.faces).find((x) => x.n === r.n); if (f) return f } return null }

  // ---- looking ----------------------------------------------------------------------------

  // On the screen, in pixels.
  const at3 = new THREE.Vector3()
  s.toScreen = (p) => { at3.set(p[0], p[1], p[2]).project(camera); return [(at3.x + 1) / 2 * s.w, (1 - at3.y) / 2 * s.h] }
  // Where the line through a place on the screen meets a plane { o, n }.
  s.onPlane = (x, y, f) => {
    const r = s.rayAt(x, y).ray
    const d = r.direction.dot(V(f.n))
    if (Math.abs(d) < 1e-6) return null
    return r.origin.clone().addScaledVector(r.direction, V(f.o).sub(r.origin).dot(V(f.n)) / d).toArray()
  }
  s.pixel = () => (camera.right - camera.left) / camera.zoom / s.w
  s.lookFrom = () => camera.position.clone().sub(controls.target).normalize().toArray()

  let going = 0
  // Turns to look from a way, quickly. box: what to fit in.
  s.look = (way, up = null, { box = undefined, zoom = null, at = null, still = false } = {}) => {
    cancelAnimationFrame(going)
    const dir = V(way).normalize()
    const top = up ? V(up) : Math.abs(dir.z) > 0.999 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1)
    const right = top.clone().cross(dir).normalize()
    const real = dir.clone().cross(right)
    const goal = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, real, dir))
    const from = camera.quaternion.clone()
    const t0 = controls.target.clone()
    const z0 = camera.zoom
    let [t1, z1] = [at ? V(at) : t0.clone(), zoom || z0]
    if (box !== null) {
      const b = box || s.box
      if (b) {
        t1 = b.getCenter(new THREE.Vector3())
        const c = new THREE.Vector3()
        let [w, h] = [1e-9, 1e-9]
        for (let i = 0; i < 8; i++) { c.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(t1); w = Math.max(w, Math.abs(c.dot(right)) * 2); h = Math.max(h, Math.abs(c.dot(real)) * 2) }
        const [fw, fh] = [camera.right - camera.left, camera.top - camera.bottom]
        z1 = Math.min(fw / w, fh / h) * 0.72
      } else if (box === undefined && !zoom) { t1.set(0, 0, 0); z1 = 1 }
    }
    const far = Math.max(s.span * 3, 100)
    const place = (k) => {
      const e = 1 - (1 - k) ** 3
      camera.quaternion.slerpQuaternions(from, goal, e)
      controls.target.lerpVectors(t0, t1, e)
      camera.zoom = z0 * (z1 / z0) ** e
      camera.up.copy(k < 1 || Math.abs(dir.z) <= 0.999 ? new THREE.Vector3(0, 0, 1) : top)
      camera.position.copy(controls.target).add(new THREE.Vector3(0, 0, far).applyQuaternion(camera.quaternion))
      camera.updateProjectionMatrix()
      draw()
    }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (still || reduced) { place(1); settle(top, dir); return }
    const began = performance.now()
    const step = (now) => { const k = Math.min(1, (now - began) / 260); place(k); if (k < 1) going = requestAnimationFrame(step); else settle(top, dir) }
    going = requestAnimationFrame(step)
  }
  // (Straight down has no up of its own: hold what was asked for. The
  // controls turn round z, so up goes back to it at the next turn.)
  function settle (top, dir) {
    if (Math.abs(dir.z) > 0.999) { camera.position.copy(controls.target).add(dir.clone().multiplyScalar(Math.max(s.span * 3, 100))).add(top.clone().multiplyScalar(-1e-4 * Math.max(s.span * 3, 100) * Math.sign(dir.z))) }
    camera.up.set(0, 0, 1)
    controls.update()
    draw()
  }
  s.fit = (o = {}) => s.look(s.lookFrom(), null, o)

  // ---- the cube -----------------------------------------------------------------------------

  const cube = el('div', { class: 'solid-cube' })
  const HOW = { Top: '', Under: 'rotateX(180deg)', Front: 'rotateX(-90deg)', Back: 'rotateX(90deg) rotateZ(180deg)', Right: 'rotateY(90deg) rotateZ(-90deg)', Left: 'rotateY(-90deg) rotateZ(90deg)' }
  for (const [name, way] of CUBE) cube.append(el('button', { type: 'button', title: $t('Look from {value}', { value: { Top: 'above', Under: 'underneath', Front: $t('the front'), Back: $t('the back'), Right: $t('the right'), Left: $t('the left') }[name] }), style: `transform: ${HOW[name]} translateZ(27px)`, onclick: () => s.look(way) }, name))
  const corner = el('button', { type: 'button', class: 'solid-home', title: $t('Isometric view, fit to window (Home)'), 'aria-label': $t('Isometric view'), onclick: () => s.look([1, -1.3, 0.9]) })
  holder.append(el('div', { class: 'solid-cube-box' }, cube, corner))
  function turnCube () {
    const m = new THREE.Matrix4().makeRotationFromQuaternion(camera.quaternion.clone().invert()).elements
    // (CSS's y goes down.)
    cube.style.transform = `matrix3d(${[m[0], -m[1], m[2], 0, -m[4], m[5], -m[6], 0, m[8], -m[9], m[10], 0, 0, 0, 0, 1].map((n) => Math.round(n * 1e5) / 1e5).join()})`
  }

  // A small picture of it, for the Drive.
  s.picture = (w = 480, h = 300, type = 'image/webp') => {
    if (!s.box || gl.blind) return null
    const [keep, vis] = [[camera.position.clone(), camera.quaternion.clone(), controls.target.clone(), camera.zoom, s.w, s.h], [floor.visible, marks.visible]]
    floor.visible = marks.visible = false
    const cam = camera.clone()
    const dir = V([1, -1.3, 0.9]).normalize()
    const c = s.box.getCenter(new THREE.Vector3())
    cam.position.copy(c).addScaledVector(dir, s.span * 3)
    cam.up.set(0, 0, 1)
    cam.lookAt(c)
    const half = s.span * 0.5
    cam.zoom = 1
    cam.left = -half * w / h; cam.right = half * w / h; cam.top = half; cam.bottom = -half
    cam.updateProjectionMatrix()
    const ratio = gl.getPixelRatio()
    gl.setPixelRatio(1)
    gl.setSize(w, h, false)
    sun.position.copy(cam.position).add(new THREE.Vector3(-0.45, 0.8, 0.35).applyQuaternion(cam.quaternion).multiplyScalar(s.span * 4))
    sun.target.position.copy(c)
    gl.render(scene, cam)
    const url = canvas.toDataURL(type, 0.82)
    ;[floor.visible, marks.visible] = vis
    gl.setPixelRatio(ratio)
    gl.setSize(keep[4], keep[5], false)
    draw()
    return url
  }

  s.destroy = () => { s.gone = true; cancelAnimationFrame(going); watch.disconnect(); controls.dispose(); for (const b of s.bodies.values()) drop(b); room?.dispose(); gl.dispose(); gl.forceContextLoss() }
  size()
  s.look([1, -1.3, 0.9], null, { still: true })
  return s
}
