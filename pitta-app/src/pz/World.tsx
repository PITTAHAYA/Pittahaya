import { Html, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { balance, daysUntil, health, isOpen, money, openClient, STAGE_ES, useP, type Lead, type Stage } from './data'

/** Radio de cada anillo. Ganados = la cosecha, junto al corazón. */
const RING: Partial<Record<Stage, number>> = { won: 3.1, proposal_sent: 4.5, qualified: 5.8, contacted: 7.1, new: 8.4 }
const CAL_R = 10.6
const pos = new Map<string, THREE.Vector3>() // posición viva de cada semilla (para unir reuniones)
const MAGENTA = new THREE.Color('#e83487'), GOLD = new THREE.Color('#e8c97a'), LEAF = new THREE.Color('#8fd18a')

export function World() {
  return (
    <Canvas className="pz-canvas" dpr={[1, 1.8]} camera={{ position: [0, 9.5, 15.5], fov: 42 }} gl={{ antialias: true, powerPreference: 'high-performance' }}>
      <color attach="background" args={['#070507']} />
      <fog attach="fog" args={['#070507', 20, 42]} />
      <ambientLight intensity={0.35} />
      <pointLight position={[0, 0, 0]} intensity={60} distance={18} color="#ff5fa2" />
      <directionalLight position={[6, 10, 4]} intensity={1.1} color="#fff3df" />
      <Dust />
      <Pitahaya />
      <Rings />
      <Seeds />
      <Calendar />
      <CameraRig />
      <EffectComposer multisampling={0}>
        <Bloom intensity={0.9} luminanceThreshold={0.25} luminanceSmoothing={0.3} mipmapBlur />
        <Vignette offset={0.25} darkness={0.75} />
      </EffectComposer>
    </Canvas>
  )
}

/** El corazón: una pitahaya — esfera magenta con brácteas que se abren a verde. Late con el dinero del mes. */
function Pitahaya() {
  const g = useRef<THREE.Group>(null), bracts = useRef<THREE.InstancedMesh>(null)
  const N = 46
  const month = useP((s) => s.countries.reduce((a, c) => a + c.revenueThisMonth, 0))
  useEffect(() => {
    // escamas: pegadas a la fruta, apuntando hacia arriba, con la punta un poco abierta
    const m = bracts.current!, o = new THREE.Object3D(), Y = new THREE.Vector3(0, 1, 0)
    for (let i = 0; i < N; i++) {
      const y = 0.92 - (i / (N - 1)) * 1.78, r = Math.sqrt(Math.max(0, 1 - y * y)), th = i * 2.39996
      const n = new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r).normalize()
      const tangent = Y.clone().sub(n.clone().multiplyScalar(n.dot(Y))).normalize() // hacia el polo
      const dir = tangent.clone().multiplyScalar(0.82).add(n.clone().multiplyScalar(0.42)).normalize()
      o.position.copy(n.clone().multiplyScalar(1.5)).add(n.clone().multiplyScalar(0.02)).add(new THREE.Vector3(0, n.y * 0.2, 0))
      o.quaternion.setFromUnitVectors(Y, dir)
      const s = 0.7 + r * 0.55
      o.scale.set(0.2 * s, 0.46 * s, 0.13 * s)
      o.position.add(dir.clone().multiplyScalar(0.12 * s))
      o.updateMatrix(); m.setMatrixAt(i, o.matrix)
      m.setColorAt(i, new THREE.Color('#ff4f9a').lerp(LEAF, i % 3 === 0 ? 0.75 : 0.35))
    }
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime, beat = 1 + Math.sin(t * 1.6) * 0.012 * (month > 0 ? 2 : 1)
    if (g.current) { g.current.rotation.y = t * 0.08; g.current.scale.setScalar(beat) }
  })
  return (
    <group ref={g}>
      <mesh scale={[1.5, 1.72, 1.5]}>
        <sphereGeometry args={[1, 64, 64]} />
        <meshStandardMaterial color="#c2185b" emissive="#e83487" emissiveIntensity={0.55} roughness={0.42} metalness={0.05} />
      </mesh>
      <instancedMesh ref={bracts} args={[undefined, undefined, N]}>
        <sphereGeometry args={[1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
        <meshStandardMaterial roughness={0.45} emissive="#1f5a2a" emissiveIntensity={0.35} side={THREE.DoubleSide} />
      </instancedMesh>
      {/* corona de hojas */}
      {Array.from({ length: 7 }, (_, i) => (
        <mesh key={i} position={[0, 1.75, 0]} rotation={[0.5, (i / 7) * Math.PI * 2, 0]}>
          <coneGeometry args={[0.16, 0.9, 4]} />
          <meshStandardMaterial color="#7fc97a" emissive="#3f9b4a" emissiveIntensity={0.5} />
        </mesh>
      ))}
    </group>
  )
}

function Rings() {
  const curve = (r: number) => new THREE.EllipseCurve(0, 0, r, r).getPoints(160).map((p) => new THREE.Vector3(p.x, 0, p.y))
  const rings = useMemo(() => (Object.entries(RING) as [Stage, number][]).map(([s, r]) => ({ s, r, g: new THREE.BufferGeometry().setFromPoints(curve(r)) })), [])
  const cal = useMemo(() => new THREE.BufferGeometry().setFromPoints(curve(CAL_R)), [])
  return (
    <group>
      {rings.map(({ s, r, g }) => (
        <group key={s}>
          <lineLoop geometry={g}><lineBasicMaterial color={s === 'won' ? '#e8c97a' : '#e83487'} transparent opacity={s === 'won' ? 0.45 : 0.16} /></lineLoop>
          <Html position={[r, 0, 0.01]} center distanceFactor={14} className="pz-ringlabel">{STAGE_ES[s]}</Html>
        </group>
      ))}
      <lineLoop geometry={cal}><lineDashedMaterial color="#8fd18a" transparent opacity={0.35} dashSize={0.3} gapSize={0.25} /></lineLoop>
    </group>
  )
}

/** Cada cliente es una semilla que orbita en su anillo. Tamaño = valor; color = salud. */
function Seeds() {
  const leads = useP((s) => s.leads)
  const shown = useMemo(() => leads.filter((l) => RING[l.status]).sort((a, b) => (Number(b.deal_value) || 0) - (Number(a.deal_value) || 0)).slice(0, 140), [leads])
  const byRing = useMemo(() => { const m: Record<string, Lead[]> = {}; shown.forEach((l) => (m[l.status] ||= []).push(l)); return m }, [shown])
  const max = Math.max(1, ...shown.map((l) => Number(l.deal_value) || 0))
  return <>{shown.map((l) => { const list = byRing[l.status]; const i = list.indexOf(l); return <Seed key={l.id} l={l} r={RING[l.status]!} a0={(i / list.length) * Math.PI * 2 + l.status.length} size={0.16 + 0.26 * Math.sqrt((Number(l.deal_value) || 0) / max)} /> })}</>
}

function Seed({ l, r, a0, size }: { l: Lead; r: number; a0: number; size: number }) {
  const ref = useRef<THREE.Group>(null)
  const selected = useP((s) => s.selected === l.id), hovered = useP((s) => s.hover === l.id)
  const h = health(l), owes = l.status === 'won' && balance(l) > 0
  const color = l.status === 'won' ? '#e8c97a' : h === 'risk' ? '#ff3b6b' : h === 'cool' ? '#f0a54a' : '#f6efe6'
  const speed = 0.035 / Math.sqrt(r)
  useFrame(({ clock }) => {
    const a = a0 + clock.elapsedTime * speed, p = ref.current!
    p.position.set(Math.cos(a) * r, Math.sin(a * 3 + r) * 0.12, Math.sin(a) * r)
    pos.set(l.id, p.position)
    const k = selected ? 1.6 : hovered ? 1.3 : 1
    p.scale.lerp(new THREE.Vector3(k, k, k), 0.15)
  })
  return (
    <group ref={ref}>
      <mesh onPointerOver={(e) => { e.stopPropagation(); useP.setState({ hover: l.id }); document.body.style.cursor = 'pointer' }}
        onPointerOut={() => { useP.setState({ hover: null }); document.body.style.cursor = '' }}
        onClick={(e) => { e.stopPropagation(); openClient(l.id) }}>
        <sphereGeometry args={[size, 32, 32]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={selected ? 1.4 : 0.55} roughness={0.35} />
      </mesh>
      {(owes || h === 'risk') && (
        <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[size * 1.7, 0.018, 8, 48]} /><meshBasicMaterial color={owes ? '#e83487' : '#ff3b6b'} /></mesh>
      )}
      {hovered && !selected && (
        <Html center position={[0, size + 0.45, 0]} distanceFactor={11} className="pz-seedtag">
          <b>{l.name}</b><span>{l.company || l.service}</span><em>{money(Number(l.deal_value) || 0, l.currency, true)} · {STAGE_ES[l.status as Stage]}</em>
        </Html>
      )}
    </group>
  )
}

/** Anillo del calendario: cada reunión agendada es un faro, unido a su cliente con un hilo de luz. */
function Calendar() {
  const meetings = useP((s) => s.meetings)
  const list = meetings.filter((m) => daysUntil(m.due_date) >= -1 && daysUntil(m.due_date) <= 30).slice(0, 24)
  return <>{list.map((m, i) => <Beacon key={m.id} i={i} id={m.lead_id} title={m.title.replace(/^📅\s*/, '')} d={daysUntil(m.due_date)} who={m.lead?.name || ''} date={m.due_date || ''} />)}</>
}
function Beacon({ id, title, d, who, date, i }: { id: string; title: string; d: number; who: string; date: string; i: number }) {
  const a = -Math.PI / 2 + (Math.max(0, d) / 30) * Math.PI * 2 + i * 0.04
  const p = useMemo(() => new THREE.Vector3(Math.cos(a) * CAL_R, 0, Math.sin(a) * CAL_R), [a])
  const line = useMemo(() => new THREE.BufferGeometry().setFromPoints([p, p.clone()]), [p])
  const pillar = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    const c = pos.get(id); const arr = line.attributes.position as THREE.BufferAttribute
    if (c) { arr.setXYZ(1, c.x, c.y, c.z); arr.needsUpdate = true }
    if (pillar.current) (pillar.current.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(clock.elapsedTime * 2 + i) * 0.25
  })
  const soon = d <= 1
  return (
    <group>
      <mesh ref={pillar} position={[p.x, 1.1, p.z]}><cylinderGeometry args={[0.035, 0.09, 2.2, 12, 1, true]} /><meshBasicMaterial color={soon ? '#e8c97a' : '#8fd18a'} transparent opacity={0.7} /></mesh>
      <mesh position={[p.x, 2.25, p.z]} onClick={() => openClient(id)}><sphereGeometry args={[0.13, 16, 16]} /><meshBasicMaterial color={soon ? '#e8c97a' : '#8fd18a'} /></mesh>
      <Line_ geometry={line} />
      <Html position={[p.x, 2.7, p.z]} center distanceFactor={13} className={`pz-beacon ${soon ? 'soon' : ''}`}>
        <em>{d <= 0 ? 'HOY' : d === 1 ? 'MAÑANA' : new Date(date + 'T12:00').toLocaleDateString('es', { weekday: 'short', day: 'numeric' })}</em>
        <b>{title}</b><span>{who}</span>
      </Html>
    </group>
  )
}
// alias tipado para <line> (evita el choque con el elemento SVG)
function line_({ geometry }: { geometry: THREE.BufferGeometry }) {
  const obj = useMemo(() => new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: '#8fd18a', transparent: true, opacity: 0.45 })), [geometry])
  return <primitive object={obj} />
}
const Line_ = line_
export { Line_ }

function Dust() {
  const geo = useMemo(() => {
    const n = 2600, a = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { const r = 3 + Math.pow(Math.random(), 0.7) * 22, t = Math.random() * Math.PI * 2; a.set([Math.cos(t) * r, (Math.random() - 0.5) * (1.5 + r * 0.25), Math.sin(t) * r], i * 3) }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(a, 3))
  }, [])
  const ref = useRef<THREE.Points>(null)
  useFrame((_, dt) => { if (ref.current) ref.current.rotation.y += dt * 0.006 })
  return <points ref={ref} geometry={geo}><pointsMaterial size={0.035} color={GOLD} transparent opacity={0.55} sizeAttenuation depthWrite={false} /></points>
}

/** Cámara: libre con el mouse; al abrir un cliente se acerca a su semilla. */
function CameraRig() {
  const selected = useP((s) => s.selected)
  const { camera } = useThree()
  const ctl = useRef<any>(null)
  useEffect(() => { if (innerWidth < 820) camera.position.multiplyScalar(1.7) }, [camera])
  useFrame(() => {
    const c = ctl.current; if (!c) return
    const p = selected ? pos.get(selected) : null
    const goal = p ? p.clone().multiplyScalar(0.8) : new THREE.Vector3(0, 0, 0)
    c.target.lerp(goal, 0.04)
    if (p) { const out = p.clone().setY(0).normalize(); const want = p.clone().add(out.multiplyScalar(6.5)).add(new THREE.Vector3(0, 5.5, 0)); camera.position.lerp(want, 0.025) }
    c.update()
  })
  return <OrbitControls ref={ctl} enablePan={false} minDistance={6} maxDistance={26} maxPolarAngle={Math.PI * 0.47} autoRotate={!selected} autoRotateSpeed={0.25} enableDamping />
}
export { isOpen }
