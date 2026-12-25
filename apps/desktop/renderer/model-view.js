// A 3D model, on the page: turn it, move it, zoom it. Drawn with three.js
// (MIT), which loads the first time a model opens. Files with no colors of
// their own (.stl, .ply) are shown in a plain clay with their edges inked.

import { $t, locale } from '@commonplace/words'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { el } from './ui.js'
import { cp } from './state.js'

const MAX_EDGE_TRIANGLES = 200000 // (more than this and finding edges takes too long)

// Pictures on a model, once they've loaded; any kept in files of their own
// aren't here, and are taken off (they'd show as black). -> how many.
async function settle (object) {
  const maps = []
  object.traverse((o) => { if (o.isMesh) for (const m of [o.material].flat()) if (m) for (const [k, t] of Object.entries(m)) if (t?.isTexture) maps.push([m, k, t]) })
  const here = (t) => t.isDataTexture || t.isCompressedTexture || t.image?.width || t.image?.data
  for (let n = 0; n < 40 && maps.some(([, , t]) => !here(t)); n++) await new Promise((resolve) => setTimeout(resolve, 50))
  const lost = maps.filter(([, , t]) => !here(t))
  for (const [m, k] of lost) { m[k] = null; if (k === 'map') m.color?.set('#ffffff'); m.needsUpdate = true }
  return lost.length
}

// Each kind, read. (Up is z in files made for printing, y in the others.)
const LOADERS = {
  stl: async (b) => mesh((await import('three/examples/jsm/loaders/STLLoader.js')).STLLoader, b, true),
  ply: async (b) => mesh((await import('three/examples/jsm/loaders/PLYLoader.js')).PLYLoader, b, false),
  obj: async (b) => ({ object: new (await import('three/examples/jsm/loaders/OBJLoader.js')).OBJLoader().parse(new TextDecoder().decode(b)) }),
  '3mf': async (b) => ({ object: new (await import('three/examples/jsm/loaders/3MFLoader.js')).ThreeMFLoader().parse(b), zUp: true, unit: 'mm' }),
  fbx: async (b) => ({ object: new (await import('three/examples/jsm/loaders/FBXLoader.js')).FBXLoader().parse(b, '') }),
  dae: async (b) => ({ object: new (await import('three/examples/jsm/loaders/ColladaLoader.js')).ColladaLoader().parse(new TextDecoder().decode(b), '').scene }),
  usdz: async (b) => ({ object: new (await import('three/examples/jsm/loaders/USDLoader.js')).USDLoader().parse(b) }),
  glb: gltf,
  gltf,
  step: (b) => cad(b, 'ReadStepFile'),
  stp: (b) => cad(b, 'ReadStepFile'),
  iges: (b) => cad(b, 'ReadIgesFile'),
  igs: (b) => cad(b, 'ReadIgesFile'),
  brep: (b) => cad(b, 'ReadBrepFile')
}

// CAD solids (STEP, IGES, BREP), made into triangles by OpenCascade in a
// worker, so a big one doesn't hold the window up.
async function cad (bytes, read) {
  const reader = await cp.cadReader()
  const worker = new Worker('dist/cad/worker.js')
  try {
    const got = await new Promise((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data)
      worker.onerror = () => reject(new Error($t('This model couldn’t be read. It may be damaged.')))
      worker.postMessage({ reader, bytes: new Uint8Array(bytes), read })
    })
    if (!got.success || !got.meshes.length) throw new Error($t('This model couldn’t be read. It may be damaged.'))
    const object = new THREE.Group()
    for (const m of got.meshes) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(m.position, 3))
      if (m.normal) g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3))
      g.setIndex(new THREE.BufferAttribute(m.index, 1))
      if (!m.normal) g.computeVertexNormals()
      const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 })
      if (m.color) material.color.setRGB(...m.color, THREE.SRGBColorSpace)
      object.add(new THREE.Mesh(g, material))
    }
    return { object, zUp: true, unit: 'mm', inked: true }
  } finally { worker.terminate() }
}

async function gltf (b) {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
  const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js')
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  try { return { object: (await loader.parseAsync(b, '')).scene, unit: 'm' } } catch (err) {
    if (/DRACO/i.test(err.message)) throw new Error($t('This model uses Draco compression, which isn’t supported yet.'))
    throw new Error($t('This model couldn’t be read. If it’s a .gltf, its shapes or pictures may be in separate files; export it as .glb to keep them together.'))
  }
}

function mesh (Loader, bytes, zUp) {
  const geometry = new Loader().parse(bytes)
  if (!geometry.attributes.normal) geometry.computeVertexNormals()
  const colored = Boolean(geometry.attributes.color)
  if (!geometry.index && geometry.attributes.position.count % 3) return { object: new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.01, vertexColors: colored })), zUp }
  return { object: new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: colored })), zUp }
}

export async function model (box, source, name, done, { cover = false } = {}) {
  const raw = await cp.viewModel(source)
  const bytes = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)
  const ext = name.split('.').pop().toLowerCase()
  let got
  try { got = await LOADERS[ext](bytes) } catch (err) { throw /[’.]$/.test(err.message) ? err : new Error($t('This model couldn’t be read. It may be damaged.')) }
  const { object, unit } = got
  const lost = await settle(object)
  // (Plain: nothing in the file says a color, so it's all untouched white,
  // or for CAD all black.)
  let plain = true
  object.traverse((o) => { if (o.isPoints || (o.isMesh && (o.geometry.attributes.color || [o.material].flat().some((m) => m?.map || m?.vertexColors || (m?.color && m.color.getHex() !== 0xffffff && !(got.inked && m.color.getHex() === 0)))))) plain = false })
  if (got.zUp) object.rotation.x = -Math.PI / 2
  const holder = new THREE.Group()
  holder.add(object)
  holder.updateMatrixWorld(true)
  const bounds = new THREE.Box3().setFromObject(holder)
  if (bounds.isEmpty()) throw new Error($t('This model contains nothing to display.'))
  const size = bounds.getSize(new THREE.Vector3())
  const span = size.length() || 1
  holder.position.sub(bounds.getCenter(new THREE.Vector3()))

  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim()
  let triangles = 0
  const inks = []
  object.traverse((o) => {
    if (!o.isMesh) return
    triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3
    for (const m of [o.material].flat()) if (m && plain) { m.color?.set('#d9d2c5'); if ('roughness' in m) m.roughness = 0.85; m.side = THREE.DoubleSide }
  })
  if ((plain || got.inked) && triangles < MAX_EDGE_TRIANGLES) {
    const meshes = []
    object.traverse((o) => { if (o.isMesh) meshes.push(o) })
    for (const m of meshes) {
      const ink = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 28), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55 }))
      m.add(ink)
      inks.push(ink)
    }
  }

  const scene = new THREE.Scene()
  scene.add(holder)
  const key = new THREE.DirectionalLight('#fff6e6', 1.6)
  key.position.set(1, 1.6, 1.2)
  scene.add(key, new THREE.AmbientLight('#ffffff', 0.25))

  let renderer
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) } catch { throw new Error($t('This computer’s graphics hardware can’t display 3D models.')) }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  renderer.toneMapping = THREE.NeutralToneMapping
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.6
  const camera = new THREE.PerspectiveCamera(32, 1, span / 1000, span * 50)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.minDistance = span / 50
  controls.maxDistance = span * 10

  // (Drawn when something changes, not all the time.)
  let due = false
  const draw = () => { if (!due) { due = true; requestAnimationFrame(() => { due = false; renderer.render(scene, camera) }) } }
  const paint = () => { for (const i of inks) i.material.color.set(css('--ink')); draw() }
  const home = () => {
    camera.position.set(0.9, 0.62, 1.15).normalize().multiplyScalar(span * (camera.aspect < 1 ? 1.9 / camera.aspect : 1.9))
    controls.target.set(0, 0, 0)
    controls.update()
    draw()
  }
  controls.addEventListener('change', draw)

  const stage = el('div', { class: 'model-stage' }, renderer.domElement)
  renderer.domElement.tabIndex = 0
  renderer.domElement.setAttribute('role', 'img')
  renderer.domElement.setAttribute('aria-label', $t('{name}, a 3D model', { name }))
  // Arrow keys turn it, + and - zoom.
  renderer.domElement.addEventListener('keydown', (e) => {
    const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target))
    const by = { ArrowLeft: () => { s.theta -= 0.15 }, ArrowRight: () => { s.theta += 0.15 }, ArrowUp: () => { s.phi -= 0.12 }, ArrowDown: () => { s.phi += 0.12 }, '+': () => { s.radius *= 0.88 }, '=': () => { s.radius *= 0.88 }, '-': () => { s.radius *= 1.14 } }[e.key]
    if (!by) return
    e.preventDefault()
    by()
    s.makeSafe()
    camera.position.setFromSpherical(s).add(controls.target)
    controls.update()
    draw()
  })
  const n = (v) => v.toLocaleString(locale(), { maximumFractionDigits: v < 10 ? 2 : v < 100 ? 1 : 0 })
  const dims = got.zUp ? [size.x, size.z, size.y] : [size.x, size.y, size.z]
  box.replaceChildren(el('div', { class: 'model' }, stage,
    el('footer', { class: 'view-caption' },
      el('span', {}, `${dims.map(n).join(' × ')}${unit ? ` ${unit}` : ''}`),
      triangles ? el('span', {}, $t('{triangles} triangles', { triangles: Math.round(triangles).toLocaleString(locale()) })) : null,
      lost ? el('span', {}, $t('Its textures are stored in separate files, so they aren’t shown')) : null,
      el('span', { class: 'view-caption-gap' }),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: home }, $t('Reset view')))))

  let first = true
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = stage
    if (!w || !h) return
    renderer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    if (first) { first = false; home() }
    draw()
  }
  const watch = new ResizeObserver(fit)
  watch.observe(stage)
  const theme = new MutationObserver(paint)
  theme.observe(document.documentElement, { attributeFilter: ['data-theme'] })
  paint()
  fit()
  done.push(() => {
    watch.disconnect()
    theme.disconnect()
    controls.dispose()
    pmrem.dispose()
    object.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat()) if (m) { for (const t of Object.values(m)) if (t?.isTexture) t.dispose(); m.dispose() } })
    renderer.dispose()
    renderer.forceContextLoss()
  })
  if (cover) stage.nextSibling.remove()
  // (A picture of it as it stands, for a cover.)
  return { still () { fit(); renderer.render(scene, camera); return renderer.domElement.toDataURL('image/png') } }
}
