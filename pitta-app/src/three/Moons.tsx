import { useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Object3D, PerspectiveCamera, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import type { TimelineKind } from '../data/types'
import { play } from '../lib/audio'
import { damp } from '../lib/format'
import { fx } from '../lib/fx'
import { actor, sim } from '../lib/sim'
import { time } from '../lib/time'
import { useStore } from '../store/useStore'

export const MOON_MAX = 9
export const KIND_COLOR: Record<TimelineKind, string> = {
  email: '#3DF5FF',
  call: '#8C7BFF',
  meeting: '#FF4FA3',
  proposal: '#FFC56B',
  stage: '#FF2E7E',
  note: '#B9C2D9',
  won: '#FFC56B',
  file: '#7CFFB2',
}

const dummy = new Object3D()
const v = new Vector3()

/** One moon per timeline interaction, orbiting the focused planet. */
export function Moons() {
  const mesh = useRef<InstancedMesh>(null)
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const appear = useRef(0)
  const { geo, mat, aColor, aHover } = useMemo(() => {
    const geo = new SphereGeometry(1, 24, 16)
    const aColor = new InstancedBufferAttribute(new Float32Array(MOON_MAX * 3), 3).setUsage(DynamicDrawUsage)
    const aHover = new InstancedBufferAttribute(new Float32Array(MOON_MAX), 1).setUsage(DynamicDrawUsage)
    geo.setAttribute('aColor', aColor)
    geo.setAttribute('aHover', aHover)
    const mat = new ShaderMaterial({
      vertexShader: /* glsl */ `attribute vec3 aColor; attribute float aHover; varying vec3 vC; varying float vH; varying vec3 vN; varying vec3 vW;
        void main(){ vC = aColor; vH = aHover; vec4 w = modelMatrix * instanceMatrix * vec4(position,1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix*instanceMatrix)*normal); gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */ `
#define sq(x) ((x) * (x))
varying vec3 vC; varying float vH; varying vec3 vN; varying vec3 vW;
        void main(){ vec3 V = normalize(cameraPosition - vW); float rim = sq(1.0 - max(dot(vN, V), 0.0));
          vec3 c = vC * (0.35 + rim * 1.8) + vec3(1.0) * rim * vH * 1.5 + vC * vH * 0.8; gl_FragColor = vec4(c, 1.0); }`,
    })
    return { geo, mat, aColor, aHover }
  }, [])

  useFrame((state, delta) => {
    const m = mesh.current
    if (!m) return
    const dt = Math.min(delta, 0.05) * time.scale
    const s = useStore.getState()
    const idx = s.selectedId ? s.clients.findIndex((c) => c.id === s.selectedId) : -1
    appear.current = damp(appear.current, idx >= 0 && fx.focusPlanet > 0.6 ? 1 : 0, 3, dt)
    const events = idx >= 0 ? s.clients[idx].timeline.slice(0, MOON_MAX) : []
    const center = idx >= 0 ? sim.pos[idx] : v.set(0, -999, 0)
    const ps = idx >= 0 ? Math.max(0.6, sim.size[idx]) : 1
    const col = new Color()
    const { width, height } = state.size
    sim.moons.length = MOON_MAX
    const a = actor()
    let hover = -1
    let bestD = 22
    for (let i = 0; i < MOON_MAX; i++) {
      const on = i < events.length ? appear.current : 0
      const r = ps * (1.7 + i * 0.32)
      const speed = 0.5 / (1 + i * 0.25)
      const ang = time.elapsed * speed + i * 2.399
      const incl = 0.25 + (i % 3) * 0.18
      const x = Math.cos(ang) * r
      const z = Math.sin(ang) * r
      dummy.position.set(center.x + x, center.y + z * Math.sin(incl) * 0.6, center.z + z * Math.cos(incl))
      dummy.scale.setScalar(Math.max(0.0001, ps * (0.09 + (i === sim.moonHover ? 0.05 : 0)) * on))
      dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
      col.set(i < events.length ? KIND_COLOR[events[i].kind] : '#fff')
      aColor.setXYZ(i, col.r, col.g, col.b)
      aHover.setX(i, i === sim.moonHover ? 1 : 0)

      v.copy(dummy.position).project(camera)
      const p = { x: (v.x * 0.5 + 0.5) * width, y: (-v.y * 0.5 + 0.5) * height, r: 10, visible: on > 0.8 && v.z < 1 }
      sim.moons[i] = p
      if (p.visible) {
        const d = Math.hypot(p.x - a.x, p.y - a.y)
        if (d < bestD) {
          bestD = d
          hover = i
        }
      }
    }
    if (hover !== sim.moonHover) {
      sim.moonHover = hover
      if (hover >= 0) play('tick', { throttle: 60 })
    }
    m.instanceMatrix.needsUpdate = true
    aColor.needsUpdate = true
    aHover.needsUpdate = true
  })

  return <instancedMesh ref={mesh} args={[geo, mat, MOON_MAX]} frustumCulled={false} />
}
