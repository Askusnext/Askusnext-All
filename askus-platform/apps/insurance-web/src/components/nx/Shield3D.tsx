'use client'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/** Lit by a built-in studio room (no files to download), so the metal and clear-coat have something to reflect. */
function Studio() {
  const { gl, scene } = useThree()
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = env
    return () => { scene.environment = null; env.dispose(); pmrem.dispose() }
  }, [gl, scene])
  return null
}

const shieldShape = () => {
  const s = new THREE.Shape()
  s.moveTo(0, 1.35)
  s.bezierCurveTo(0.35, 1.2, 0.75, 1.12, 1.05, 1.1)
  s.bezierCurveTo(1.05, 0.2, 1.0, -0.5, 0, -1.4)
  s.bezierCurveTo(-1.0, -0.5, -1.05, 0.2, -1.05, 1.1)
  s.bezierCurveTo(-0.75, 1.12, -0.35, 1.2, 0, 1.35)
  return s
}

const checkShape = () => {
  const s = new THREE.Shape()
  s.moveTo(-0.6, 0.02); s.lineTo(-0.44, 0.18); s.lineTo(-0.12, -0.14); s.lineTo(0.46, 0.46); s.lineTo(0.62, 0.3); s.lineTo(-0.12, -0.46)
  s.closePath()
  return s
}

function Shield({ pointer, scroll }: { pointer: React.MutableRefObject<{ x: number; y: number }>; scroll: React.MutableRefObject<number> }) {
  const group = useRef<THREE.Group>(null)
  const body = useMemo(() => new THREE.ExtrudeGeometry(shieldShape(), { depth: 0.34, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.14, bevelSegments: 10, curveSegments: 40 }), [])
  const rim = useMemo(() => new THREE.ExtrudeGeometry(shieldShape(), { depth: 0.08, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.2, bevelSegments: 6, curveSegments: 40 }), [])
  const check = useMemo(() => new THREE.ExtrudeGeometry(checkShape(), { depth: 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 5 }), [])
  useEffect(() => () => { body.dispose(); rim.dispose(); check.dispose() }, [body, rim, check])
  const smooth = useRef({ x: 0, y: 0 })

  useFrame((state, dt) => {
    const g = group.current
    if (!g) return
    // ease toward the pointer and the scroll position, never snapping
    const k = 1 - Math.pow(0.001, dt)
    smooth.current.x += (pointer.current.x - smooth.current.x) * k
    smooth.current.y += (pointer.current.y - smooth.current.y) * k
    const t = state.clock.elapsedTime
    g.rotation.y = -0.45 + smooth.current.x * 0.55 + scroll.current * Math.PI * 0.9 + Math.sin(t * 0.5) * 0.08
    g.rotation.x = -smooth.current.y * 0.3 + Math.sin(t * 0.6) * 0.04
    g.position.y = Math.sin(t * 0.9) * 0.08 - scroll.current * 0.6
  })

  return (
    <group ref={group} scale={0.82}>
      <mesh geometry={rim} position={[0, 0, -0.2]}>
        <meshPhysicalMaterial color="#f5b93a" metalness={1} roughness={0.22} clearcoat={0.6} envMapIntensity={1.4} />
      </mesh>
      <mesh geometry={body} position={[0, 0, -0.04]}>
        <meshPhysicalMaterial color="#2f5bff" metalness={0.55} roughness={0.16} clearcoat={1} clearcoatRoughness={0.06} envMapIntensity={1.2} />
      </mesh>
      <mesh geometry={check} position={[0, 0.1, 0.42]}>
        <meshPhysicalMaterial color="#ffd36b" metalness={1} roughness={0.18} clearcoat={0.5} envMapIntensity={1.6} />
      </mesh>
    </group>
  )
}

/** A handful of gold coins drifting around the shield. One instanced mesh, so it costs a single draw call. */
function Coins({ count = 14, pointer }: { count?: number; pointer: React.MutableRefObject<{ x: number; y: number }> }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const seeds = useMemo(() => Array.from({ length: count }, (_, i) => ({
    a: (i / count) * Math.PI * 2 + Math.random() * 0.6, r: 1.9 + Math.random() * 1.1, y: (Math.random() - 0.5) * 2.6,
    s: 0.09 + Math.random() * 0.1, sp: 0.15 + Math.random() * 0.25, ph: Math.random() * 6.28,
  })), [count])
  const dummy = useMemo(() => new THREE.Object3D(), [])
  useFrame((state) => {
    const m = mesh.current
    if (!m) return
    const t = state.clock.elapsedTime
    seeds.forEach((c, i) => {
      const a = c.a + t * c.sp
      dummy.position.set(Math.cos(a) * c.r + pointer.current.x * 0.2, c.y + Math.sin(t * 0.8 + c.ph) * 0.18, Math.sin(a) * c.r * 0.6 - 0.4)
      dummy.rotation.set(t * 0.8 + c.ph, t * 0.6, 0)
      dummy.scale.setScalar(c.s * 2.2)
      dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
    })
    m.instanceMatrix.needsUpdate = true
  })
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, count]}>
      <cylinderGeometry args={[0.5, 0.5, 0.12, 40]} />
      <meshPhysicalMaterial color="#ffc94d" metalness={1} roughness={0.2} envMapIntensity={1.5} />
    </instancedMesh>
  )
}

export default function Shield3D() {
  const pointer = useRef({ x: 0, y: 0 })
  const scroll = useRef(0)
  const box = useRef<HTMLDivElement>(null)
  const visible = useRef(true)

  useEffect(() => {
    const move = (e: PointerEvent) => { pointer.current = { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 } }
    const onScroll = () => { const h = box.current?.parentElement?.offsetHeight ?? innerHeight; scroll.current = Math.min(1, Math.max(0, scrollY / h)) }
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('scroll', onScroll, { passive: true })
    const io = new IntersectionObserver(([e]) => { visible.current = e.isIntersecting }, { threshold: 0 })
    if (box.current) io.observe(box.current)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('scroll', onScroll); io.disconnect() }
  }, [])

  return (
    <div ref={box} className="nx-3d" aria-hidden>
      <Canvas dpr={[1, 1.75]} camera={{ position: [0, 0, 7], fov: 38 }} gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; gl.outputColorSpace = THREE.SRGBColorSpace }}>
        <Studio />
        <ambientLight intensity={0.25} />
        <directionalLight position={[3, 4, 5]} intensity={2.2} color="#ffe9c2" />
        <directionalLight position={[-4, -1, 3]} intensity={1.2} color="#7aa2ff" />
        <Shield pointer={pointer} scroll={scroll} />
        <Coins pointer={pointer} />
      </Canvas>
    </div>
  )
}
