import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  Object3D,
  PerspectiveCamera,
  QuadraticBezierCurve3,
  Quaternion,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { HQ } from '../data/clients'
import { play } from '../lib/audio'
import { damp } from '../lib/format'
import { fx } from '../lib/fx'
import { GLOBE_R, latLngToVec3 } from '../lib/geo'
import { actor, sim } from '../lib/sim'
import { time } from '../lib/time'
import { useStore } from '../store/useStore'
import { globeState } from './globeState'
import { healthStatus } from '../lib/health'
import { matchesFilters } from '../lib/filters'
import type { Client } from '../data/types'

/** Pillar / arc color by health (won deals glow gold). */
export const HEALTH_COLOR: Record<string, string> = { healthy: '#3DF5FF', cooling: '#8C7BFF', risk: '#FF2E5E', won: '#FFC56B', lost: '#555a6a' }
export const healthKey = (c: Client) => (c.stage === 'won' || c.stage === 'lost' ? c.stage : healthStatus(c))

const STAGE_COLOR: Record<string, string> = {
  lead: '#3DF5FF',
  qualified: '#8C7BFF',
  proposal: '#FF4FA3',
  negotiation: '#FF2E7E',
  won: '#FFC56B',
  lost: '#555a6a',
}

const dummy = new Object3D()
const up = new Vector3(0, 1, 0)
const v = new Vector3()
const n = new Vector3()
const camDir = new Vector3()
const q = new Quaternion()

export function Globe() {
  const group = useRef<Group>(null)
  const pillars = useRef<InstancedMesh>(null)
  const occluder = useRef<Mesh>(null)
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const clients = useStore((s) => s.clients)
  const filters = useStore((s) => s.filters)
  const rise = useRef(new Float32Array(64))

  const { pillarGeo, pillarMat, aColor, aRnd } = useMemo(() => {
    const pillarGeo = new CylinderGeometry(0.16, 0.16, 1, 12, 1, true)
    pillarGeo.translate(0, 0.5, 0)
    const aColor = new InstancedBufferAttribute(new Float32Array(64 * 3), 3).setUsage(DynamicDrawUsage)
    const aRnd = new InstancedBufferAttribute(new Float32Array(64), 1)
    for (let i = 0; i < 64; i++) aRnd.setX(i, Math.random())
    pillarGeo.setAttribute('aColor', aColor)
    pillarGeo.setAttribute('aRnd', aRnd)
    const pillarMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: 2,
      uniforms: { uTime: { value: 0 }, uA: { value: 0 } },
      vertexShader: /* glsl */ `attribute vec3 aColor; attribute float aRnd; varying vec3 vC; varying float vY; varying float vR;
        void main(){ vC = aColor; vY = position.y; vR = aRnd; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `uniform float uTime; uniform float uA; varying vec3 vC; varying float vY; varying float vR;
        void main(){
          float a = pow(max(1.0 - vY, 0.0), 1.6) * 0.9 + smoothstep(0.92, 1.0, vY) * 1.2;
          float scan = smoothstep(0.06, 0.0, abs(fract(vY * 1.0 - uTime * 0.6 - vR) - 0.5)) * 0.8;
          gl_FragColor = vec4(vC * (a + scan) * uA * 1.6, 1.0);
        }`,
    })
    return { pillarGeo, pillarMat, aColor, aRnd }
  }, [])

  // signal arcs from HQ to every client, merged into a single draw call
  const arcs = useMemo(() => {
    const hq = latLngToVec3(HQ.lat, HQ.lng, GLOBE_R)
    const geos: BufferGeometry[] = []
    clients.forEach((c, i) => {
      if (c.stage === 'lost' || !matchesFilters(c, filters)) return
      const end = latLngToVec3(c.lat, c.lng, GLOBE_R)
      const dist = hq.distanceTo(end)
      const mid = hq.clone().add(end).multiplyScalar(0.5).normalize().multiplyScalar(GLOBE_R + 2 + dist * 0.45)
      const curve = new QuadraticBezierCurve3(hq, mid, end)
      const g = new TubeGeometry(curve, 64, 0.07, 5, false)
      const count = g.getAttribute('position').count
      g.setAttribute('aOffset', new Float32BufferAttribute(new Float32Array(count).fill((i * 0.137) % 1), 1))
      const col = new Color(HEALTH_COLOR[healthKey(c)])
      const cols = new Float32Array(count * 3)
      for (let k = 0; k < count; k++) cols.set([col.r, col.g, col.b], k * 3)
      g.setAttribute('aColor', new Float32BufferAttribute(cols, 3))
      geos.push(g)
    })
    const geo = geos.length ? mergeGeometries(geos) : new BufferGeometry()
    geos.forEach((g) => g.dispose())
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uReveal: { value: 0 }, uA: { value: 0 } },
      vertexShader: /* glsl */ `attribute float aOffset; attribute vec3 aColor; varying float vU; varying float vO; varying vec3 vC;
        void main(){ vU = uv.x; vO = aOffset; vC = aColor; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `uniform float uTime; uniform float uReveal; uniform float uA; varying float vU; varying float vO; varying vec3 vC;
        void main(){
          float reveal = smoothstep(uReveal * 1.6 - vO * 0.6, uReveal * 1.6 - vO * 0.6 - 0.05, vU);
          float head = fract(uTime * 0.32 + vO);
          float pulse = smoothstep(head - 0.22, head, vU) * step(vU, head);
          vec3 c = mix(vec3(1.0, 0.31, 0.64), vC, vU);
          float a = (0.14 + pulse * 1.6) * reveal * uA;
          gl_FragColor = vec4(c * a, 1.0);
        }`,
    })
    return { geo, mat }
  }, [clients, filters])
  // free the previous arc geometry/material whenever the arcs are rebuilt (no GPU leaks)
  useEffect(() => () => {
    arcs.geo.dispose()
    arcs.mat.dispose()
  }, [arcs])
  const colors = useMemo(() => clients.map((c) => new Color(HEALTH_COLOR[healthKey(c)])), [clients])
  const shown = useMemo(() => clients.map((c) => matchesFilters(c, filters)), [clients, filters])

  const shell = useMemo(
    () => ({
      atmo: new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: BackSide,
        blending: AdditiveBlending,
        uniforms: { uA: { value: 0 } },
        vertexShader: /* glsl */ `varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `uniform float uA; varying vec3 vN;
          void main(){ float i = pow(clamp(0.62 - dot(vN, vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 5.0); gl_FragColor = vec4(mix(vec3(1.0,0.31,0.64), vec3(0.24,0.96,1.0), 0.55) * i * 1.1 * uA, 1.0); }`,
      }),
      inner: new ShaderMaterial({
        transparent: true,
        uniforms: { uA: { value: 0 } },
        vertexShader: /* glsl */ `varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `uniform float uA; varying vec3 vN;
          void main(){ float f = pow(max(1.0 - max(dot(vN, vec3(0.0,0.0,1.0)), 0.0), 0.0), 3.0); gl_FragColor = vec4(vec3(0.02, 0.025, 0.05) + vec3(0.24, 0.5, 1.0) * f * 0.25, uA); }`,
      }),
    }),
    [],
  )

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05) * time.scale
    const w = fx.world
    globeState.rot += globeState.speed * dt * (w > 0.01 ? 1 : 0)
    if (group.current) {
      group.current.rotation.y = globeState.rot
      group.current.visible = w > 0.01
    }
    if (occluder.current) occluder.current.visible = w > 0.3
    shell.atmo.uniforms.uA.value = w
    shell.inner.uniforms.uA.value = Math.min(1, w * 1.4) * 0.92
    pillarMat.uniforms.uTime.value = time.elapsed
    pillarMat.uniforms.uA.value = w
    arcs.mat.uniforms.uTime.value = time.elapsed
    arcs.mat.uniforms.uA.value = w
    arcs.mat.uniforms.uReveal.value = Math.max(0, (w - 0.55) / 0.45)

    const pm = pillars.current
    if (!pm) return
    const st = useStore.getState()
    const list = st.clients
    camera.getWorldDirection(camDir)
    const { width, height } = state.size
    sim.globe.length = list.length
    for (let i = 0; i < list.length; i++) {
      const c = list[i]
      const target = w > 0.6 && c.stage !== 'lost' && shown[i] && !st.pendingDelete.includes(c.id) ? 1 : 0
      rise.current[i] = damp(rise.current[i], target, 2 + (i % 7) * 0.35, dt)
      const h = (1.4 + (c.value / 420000) * 10) * rise.current[i]
      latLngToVec3(c.lat, c.lng, GLOBE_R, v)
      n.copy(v).normalize()
      q.setFromUnitVectors(up, n)
      dummy.position.copy(v)
      dummy.quaternion.copy(q)
      const thick = sim.globeHover === i ? 2.2 : 1
      dummy.scale.set(thick, Math.max(0.001, h), thick)
      dummy.updateMatrix()
      pm.setMatrixAt(i, dummy.matrix)
      const col = colors[i]
      if (col) aColor.setXYZ(i, col.r, col.g, col.b)

      // screen position of the pillar tip for hover tooltips
      const tip = v.clone().addScaledVector(n, h).applyAxisAngle(up, globeState.rot)
      const facing = n.clone().applyAxisAngle(up, globeState.rot).dot(camDir) < -0.05
      tip.project(camera)
      sim.globe[i] = {
        x: (tip.x * 0.5 + 0.5) * width,
        y: (-tip.y * 0.5 + 0.5) * height,
        r: 14,
        visible: facing && rise.current[i] > 0.5 && w > 0.9,
      }
    }
    pm.count = list.length
    pm.instanceMatrix.needsUpdate = true
    aColor.needsUpdate = true

    // hover
    const a = actor()
    let best = -1
    let bestD = 26
    if (w > 0.9 && !useStore.getState().paletteOpen)
      sim.globe.forEach((p, i) => {
        if (!p.visible) return
        const d = Math.hypot(p.x - a.x, p.y - a.y)
        if (d < bestD) {
          bestD = d
          best = i
        }
      })
    if (best !== sim.globeHover) {
      sim.globeHover = best
      if (best >= 0) play('hover', { throttle: 60 })
      useStore.getState().set({ hoverId: best >= 0 ? list[best].id : null })
    }
    globeState.speed = damp(globeState.speed, best >= 0 ? 0.008 : 0.06, 3, dt)
  })

  const hq = useMemo(() => latLngToVec3(HQ.lat, HQ.lng, GLOBE_R + 0.15), [])
  void aRnd
  return (
    <group ref={group}>
      <mesh ref={occluder} material={shell.inner} renderOrder={-1}>
        <sphereGeometry args={[GLOBE_R - 0.25, 64, 48]} />
      </mesh>
      <mesh material={shell.atmo}>
        <sphereGeometry args={[GLOBE_R * 1.035, 96, 64]} />
      </mesh>
      <instancedMesh ref={pillars} args={[pillarGeo, pillarMat, 64]} frustumCulled={false} renderOrder={4} />
      <mesh geometry={arcs.geo} material={arcs.mat} frustumCulled={false} renderOrder={4} />
      <HqMarker position={hq} />
    </group>
  )
}

function HqMarker({ position }: { position: Vector3 }) {
  const ref = useRef<Mesh>(null)
  const camera = useThree((s) => s.camera)
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uA: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
        fragmentShader: `
#define sq(x) ((x) * (x))
uniform float uTime; uniform float uA; varying vec2 vUv;
          void main(){ float d=length(vUv-0.5)*2.0; float ph=fract(uTime*0.8); float ring=exp(-sq((d-ph)*10.0))*(1.0-ph); float core=exp(-d*9.0)*1.6;
          gl_FragColor=vec4(vec3(1.0,0.77,0.42)*(ring+core)*uA,1.0);} `,
      }),
    [],
  )
  const size = useThree((s) => s.size)
  useFrame(() => {
    mat.uniforms.uTime.value = time.elapsed
    mat.uniforms.uA.value = fx.world
    const m = ref.current
    if (!m || !m.parent) return
    // billboard inside the rotating globe group
    m.parent.getWorldQuaternion(q).invert().multiply(camera.quaternion)
    m.quaternion.copy(q)
    m.getWorldPosition(v).project(camera)
    sim.hq.x = (v.x * 0.5 + 0.5) * size.width
    sim.hq.y = (-v.y * 0.5 + 0.5) * size.height
    m.getWorldPosition(n)
    camera.getWorldDirection(camDir)
    sim.hq.visible = fx.world > 0.9 && n.normalize().dot(camDir) < 0
  })
  return (
    <mesh ref={ref} position={position} material={mat} renderOrder={5}>
      <planeGeometry args={[3.2, 3.2]} />
    </mesh>
  )
}
