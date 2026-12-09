/**
 * Scroll-driven 3D scene for the loans home page (plain three.js, loaded only on that page).
 *
 * A minted gold ₹ coin, lit by a studio environment, glows softly (bloom) under a fine film grain.
 * Every page section marks where the coin should sit with data-coin="x,y,scale,flip": as you scroll,
 * the coin glides between those marks, flipping and turning, and never snaps (everything is damped).
 * Smaller coins drift in the dark behind it and gold dust rises slowly.
 */
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'

type Mark = { x: number; y: number; s: number; flip: number }
type Damped = { c: number; t: number; e: number }

const BG = 0x05070d

/** Profile of a minted coin: recessed face, raised rim, rounded edge. Turned on a lathe. */
function coinGeometry(segments = 128) {
  const p: [number, number][] = [
    [0, 0.05], [0.8, 0.05], [0.83, 0.075], [0.95, 0.085], [0.99, 0.075], [1, 0.05],
    [1, -0.05], [0.99, -0.075], [0.95, -0.085], [0.83, -0.075], [0.8, -0.05], [0, -0.05],
  ]
  const g = new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), segments)
  g.computeVertexNormals()
  return g
}

/** Relief for the coin face, drawn once: ₹ in the middle, a lettered ring and fine radial brushing. */
function faceMaps() {
  const S = 1024
  const c = document.createElement('canvas')
  c.width = c.height = S
  const x = c.getContext('2d')!
  x.fillStyle = '#808080'
  x.fillRect(0, 0, S, S)
  // brushed metal: faint concentric rings
  for (let r = 10; r < S / 2; r += 3) {
    x.strokeStyle = `rgba(${Math.random() > 0.5 ? 255 : 0},${Math.random() > 0.5 ? 255 : 0},${Math.random() > 0.5 ? 255 : 0},0.035)`
    x.beginPath(); x.arc(S / 2, S / 2, r, 0, Math.PI * 2); x.stroke()
  }
  // raised ring of dots and lettering
  x.fillStyle = '#d8d8d8'
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2
    x.beginPath(); x.arc(S / 2 + Math.cos(a) * 470, S / 2 + Math.sin(a) * 470, 5, 0, Math.PI * 2); x.fill()
  }
  x.save(); x.translate(S / 2, S / 2)
  const text = '  ASKUS FIN  ·  PLAN BEFORE YOU BORROW  ·  '
  x.font = '600 40px Poppins, Arial, sans-serif'
  const step = (Math.PI * 2) / text.length
  for (let i = 0; i < text.length; i++) {
    x.save(); x.rotate(i * step - Math.PI / 2); x.translate(0, -405); x.fillText(text[i], -12, 0); x.restore()
  }
  x.restore()
  // the ₹
  x.fillStyle = '#ffffff'
  x.font = '700 520px "Noto Sans", "Segoe UI", Arial, sans-serif'
  x.textAlign = 'center'; x.textBaseline = 'middle'
  x.shadowColor = '#000'; x.shadowBlur = 12
  x.fillText('₹', S / 2, S / 2 + 30)
  const tex = new THREE.CanvasTexture(c)
  tex.anisotropy = 8
  return tex
}

/**
 * Reflections for the gold: a dark room with soft strip lights at the sides, top and back, and nothing bright
 * straight in front. Face-on, the coin reflects darkness and reads deep gold; the strips draw its edges.
 * (A bright studio box in front is what made the face blow out to white.)
 */
function studioEnvironment() {
  const s = new THREE.Scene()
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0a0806, side: THREE.BackSide })))
  const strip = (w: number, h: number, color: number, power: number, pos: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }))
    m.position.set(...pos); m.lookAt(0, 0, 0); s.add(m)
  }
  strip(9, 1.4, 0xfff0d2, 2.6, [-7, 7, 1])   // long soft box, top left
  strip(1.4, 9, 0xffdca6, 2.0, [9, 0, -2])   // tall strip, right
  strip(7, 7, 0xfff4e4, 1.1, [0, 5, -9])     // back rim light
  strip(10, 2, 0x7f9fff, 0.35, [0, -8, 4])   // faint cool bounce from below
  strip(14, 8, 0xffe7c4, 1.05, [0, 3, 12])   // large, dim warm fill in front: face-on reads gold, never white
  return s
}

function makeCoin(face: THREE.Texture, envBoost: number) {
  const group = new THREE.Group()
  const gold = new THREE.MeshPhysicalMaterial({ color: 0xd9a83f, metalness: 1, roughness: 0.32, envMapIntensity: envBoost })
  const body = new THREE.Mesh(coinGeometry(), gold)
  group.add(body)
  const faceMat = new THREE.MeshPhysicalMaterial({ color: 0xdcae48, metalness: 1, roughness: 0.4, bumpMap: face, bumpScale: 2.2, roughnessMap: face, envMapIntensity: envBoost * 0.85 })
  for (const side of [1, -1]) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.8, 96), faceMat)
    disc.rotation.x = -Math.PI / 2 * side
    disc.position.y = 0.0505 * side
    if (side < 0) disc.rotation.z = Math.PI
    group.add(disc)
  }
  return group
}

export function startCoinScene(canvas: HTMLCanvasElement, opts: { reduceMotion: boolean; small: boolean }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false })
  const dprCap = opts.small ? 1.5 : 1.75
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, dprCap))
  renderer.setSize(window.innerWidth, window.innerHeight, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(BG)
  scene.fog = new THREE.FogExp2(BG, 0.09)
  const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.1, 100)
  camera.position.set(0, 0, 8)

  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = studioEnvironment()
  const env = pmrem.fromScene(envScene, 0.03).texture
  envScene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); (m.material as THREE.Material | undefined)?.dispose?.() })
  scene.environment = env
  pmrem.dispose()

  // warm key for gold, cool fill, white rim that draws the edge
  const key = new THREE.DirectionalLight(0xffe2b0, 1.1); key.position.set(4, 6, 6)
  const fill = new THREE.DirectionalLight(0x5b86ff, 0.7); fill.position.set(-6, -1, 3)
  const rim = new THREE.DirectionalLight(0xffffff, 1.0); rim.position.set(-2, 4, -6)
  scene.add(key, fill, rim)

  const face = faceMaps()
  const hero = makeCoin(face, 1.4)
  const pivot = new THREE.Group() // position + scale
  const spinner = new THREE.Group() // flips and turns
  hero.rotation.x = Math.PI / 2 // the ₹ face looks at the camera; the spinner turns it from there
  spinner.add(hero)
  pivot.add(spinner)
  scene.add(pivot)

  // background coins: one instanced mesh, far back in the fog
  const bgCount = opts.small ? 9 : 16
  const bgMat = new THREE.MeshStandardMaterial({ color: 0xb88a2c, metalness: 1, roughness: 0.4, envMapIntensity: 0.55 })
  const bg = new THREE.InstancedMesh(coinGeometry(48), bgMat, bgCount)
  const seeds = Array.from({ length: bgCount }, () => ({
    x: (Math.random() > 0.5 ? 1 : -1) * (3 + Math.random() * 6), y: (Math.random() - 0.5) * 9, z: -6 - Math.random() * 8,
    s: 0.3 + Math.random() * 0.4, rx: Math.random() * 6, ry: Math.random() * 6, sp: 0.15 + Math.random() * 0.35, ph: Math.random() * 6.28,
  }))
  scene.add(bg)

  // gold dust
  const dustN = opts.small ? 220 : 520
  const dustGeo = new THREE.BufferGeometry()
  const dp = new Float32Array(dustN * 3)
  for (let i = 0; i < dustN; i++) { dp[i * 3] = (Math.random() - 0.5) * 18; dp[i * 3 + 1] = (Math.random() - 0.5) * 12; dp[i * 3 + 2] = -1 - Math.random() * 9 }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3))
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xffd98a, size: 0.035, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }))
  scene.add(dust)

  // post: bloom + vignette, then grain after tone mapping
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType }))
  composer.setPixelRatio(Math.min(window.devicePixelRatio, dprCap))
  composer.setSize(window.innerWidth, window.innerHeight)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), opts.small ? 0.14 : 0.2, 0.4, 0.97)
  composer.addPass(bloom)
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); float v = smoothstep(0.85, 0.35, length(vUv - 0.5)); gl_FragColor = vec4(mix(c.rgb * 0.45, c.rgb, v), c.a); }',
  }))
  composer.addPass(new OutputPass())
  const grain = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv; float r(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); } void main(){ vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(c.rgb + (r(vUv + uTime) - 0.5) * 0.04, c.a); }',
  })
  composer.addPass(grain)

  // ---------- choreography ----------
  const d = (v: number, e = 0.07): Damped => ({ c: v, t: v, e })
  const st = { x: d(1.6), y: d(0), s: d(1.15), flip: d(0), turn: d(0), mx: d(0, 0.1), my: d(0, 0.1), intro: d(0, 0.035) }
  st.intro.t = 1
  const readMark = (el: Element): Mark => {
    const [x = 0, y = 0, s = 1, flip = 0] = (el.getAttribute('data-coin') ?? '').split(',').map(Number)
    return { x: opts.small ? x * 0.35 : x, y: opts.small ? y * 0.6 + 1.4 : y, s: opts.small ? s * 0.62 : s, flip }
  }
  const ease = (t: number) => t * t * (3 - 2 * t)
  function onScroll() {
    const marks = Array.from(document.querySelectorAll('[data-coin]'))
    if (!marks.length) return
    const mid = window.innerHeight / 2
    const centers = marks.map((m) => { const r = m.getBoundingClientRect(); return r.top + r.height / 2 })
    let i = 0
    while (i < centers.length - 1 && centers[i + 1] <= mid) i++
    const a = readMark(marks[i]), b = readMark(marks[Math.min(i + 1, marks.length - 1)])
    const span = centers[i + 1] !== undefined ? centers[i + 1] - centers[i] : 1
    const t = centers[i + 1] !== undefined ? ease(Math.min(1, Math.max(0, (mid - centers[i]) / span))) : 0
    st.x.t = a.x + (b.x - a.x) * t
    st.y.t = a.y + (b.y - a.y) * t
    st.s.t = a.s + (b.s - a.s) * t
    st.flip.t = (a.flip + (b.flip - a.flip) * t) * Math.PI
    st.turn.t = window.scrollY * 0.0016
  }
  const onMove = (e: PointerEvent) => { st.mx.t = (e.clientX / window.innerWidth) * 2 - 1; st.my.t = (e.clientY / window.innerHeight) * 2 - 1 }
  function onResize() {
    const w = window.innerWidth, h = window.innerHeight
    camera.aspect = w / h; camera.updateProjectionMatrix()
    renderer.setSize(w, h, false); composer.setSize(w, h); bloom.resolution.set(w, h)
    onScroll()
  }
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onResize)
  if (!opts.small) window.addEventListener('pointermove', onMove, { passive: true })
  onScroll()
  if (process.env.NODE_ENV !== 'production') (window as unknown as { __coin?: unknown }).__coin = st
  for (const k of ['x', 'y', 's', 'flip'] as const) st[k].c = st[k].t

  const clock = new THREE.Clock()
  const dummy = new THREE.Object3D()
  let raf = 0, running = true
  // slow graphics chip? after ~2 s of slow frames, drop the glow passes and render at 1x
  let lowPower = false, slowFrames = 0, sampled = 0
  const tick = () => {
    if (!running) return
    const dt = Math.min(clock.getDelta(), 0.1)
    const t = clock.elapsedTime
    const idle = opts.reduceMotion ? 0 : 1
    for (const v of Object.values(st)) v.c += (v.t - v.c) * (1 - Math.pow(1 - v.e, dt * 60))

    pivot.position.set(st.x.c, st.y.c + Math.sin(t * 0.8) * 0.06 * idle, 0)
    pivot.scale.setScalar(st.s.c * (0.6 + 0.4 * st.intro.c))
    spinner.rotation.set(st.flip.c - st.my.c * 0.25 + Math.sin(t * 0.5) * 0.06 * idle, -0.35 + Math.sin(st.turn.c) * 0.5 + Math.sin(t * 0.35) * 0.18 * idle + st.mx.c * 0.35, Math.sin(t * 0.4) * 0.04 * idle)

    seeds.forEach((s, i) => {
      dummy.position.set(s.x + st.mx.c * 0.25 * (s.z / -5), s.y + Math.sin(t * s.sp + s.ph) * 0.25 * idle - window.scrollY * 0.0006 * (10 + s.z), s.z)
      dummy.rotation.set(s.rx + t * s.sp * idle, s.ry + t * s.sp * 0.6 * idle, 0)
      dummy.scale.setScalar(s.s)
      dummy.updateMatrix(); bg.setMatrixAt(i, dummy.matrix)
    })
    bg.instanceMatrix.needsUpdate = true
    dust.position.y = ((t * 0.08 * idle) % 6) - window.scrollY * 0.0004
    dust.rotation.y = t * 0.01 * idle

    camera.position.x = st.mx.c * 0.18
    camera.position.y = -st.my.c * 0.12
    camera.lookAt(0, 0, 0)
    if (!lowPower && sampled < 120) {
      sampled++
      if (dt > 0.045) slowFrames++
      if (sampled === 120 && slowFrames > 60) { lowPower = true; renderer.setPixelRatio(1); renderer.setSize(window.innerWidth, window.innerHeight, false) }
    }
    grain.uniforms.uTime.value = t
    if (lowPower) renderer.render(scene, camera)
    else composer.render()
    raf = requestAnimationFrame(tick)
  }
  const onVis = () => {
    if (document.hidden) { running = false; cancelAnimationFrame(raf) } else if (!running) { running = true; clock.getDelta(); tick() }
  }
  document.addEventListener('visibilitychange', onVis)
  tick()

  return () => {
    running = false
    cancelAnimationFrame(raf)
    window.removeEventListener('scroll', onScroll)
    window.removeEventListener('resize', onResize)
    window.removeEventListener('pointermove', onMove)
    document.removeEventListener('visibilitychange', onVis)
    scene.traverse((o) => {
      const m = o as THREE.Mesh
      m.geometry?.dispose?.()
      const mat = m.material as THREE.Material | THREE.Material[] | undefined
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.()
    })
    face.dispose(); env.dispose(); composer.dispose(); renderer.dispose()
  }
}
