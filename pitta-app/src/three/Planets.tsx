import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  AdditiveBlending,
  BackSide,
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
} from 'three'
import { stageAt, stageProgressAt, valueAt } from '../data/clients'
import type { Stage } from '../data/types'
import { play } from '../lib/audio'
import { RING_R } from '../lib/director'
import { damp } from '../lib/format'
import { fx } from '../lib/fx'
import { engagementOf, healthStatus } from '../lib/health'
import { matchesFilters } from '../lib/filters'
import type { Client } from '../data/types'
import { actor, MAX_PLANETS, sim } from '../lib/sim'
import { time } from '../lib/time'
import { ASSETS } from '../lib/assets'
import { useStore } from '../store/useStore'
import { noise3 } from './glsl'

const dummy = new Object3D()
const v = new Vector3()
const vis = sim.vis
// health is recomputed only when the client list or filters change, not every frame
const hCool = new Float32Array(MAX_PLANETS)
const hRisk = new Float32Array(MAX_PLANETS)
const hGlow = new Float32Array(MAX_PLANETS)
const hShow = new Uint8Array(MAX_PLANETS)
let cacheClients: Client[] | null = null
let cacheFilters: unknown = null
let cachePending: unknown = null
function refreshHealth(clients: Client[], filters: Parameters<typeof matchesFilters>[1], pending: string[]) {
  if (clients === cacheClients && filters === cacheFilters && pending === cachePending) return
  cacheClients = clients
  cacheFilters = filters
  cachePending = pending
  for (let i = 0; i < clients.length; i++) {
    const c = clients[i]
    const st = c.stage === 'won' || c.stage === 'lost' ? 'healthy' : healthStatus(c)
    hCool[i] = st === 'cooling' ? 1 : st === 'risk' ? 1 : 0
    hRisk[i] = st === 'risk' ? 1 : 0
    hGlow[i] = engagementOf(c) / 100
    hShow[i] = matchesFilters(c, filters) && !pending.includes(c.id) ? 1 : 0
  }
}
const LOG_MIN = Math.log(5000)
const LOG_SPAN = Math.log(420000) - LOG_MIN
const slotAngle = new Float32Array(MAX_PLANETS)
const slotStage: string[] = []
const ringBase: Record<string, number> = {}
const RING_PHASE: Record<string, number> = { lead: 0.3, qualified: 1.4, proposal: 2.6, negotiation: 0.9, won: 2.0 }
const ringFor = (s: Stage) => (s === 'won' ? RING_R.won : s === 'lost' ? 0 : RING_R[s])
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

export const planetColor = (hue: number, out = new Color()) => out.setHSL(hue / 360, 0.85, 0.62)

const planetVert = /* glsl */ `
  attribute vec3 aColor; attribute vec4 aParams; attribute vec4 aParams2;
  varying vec3 vNormalW; varying vec3 vWorld; varying vec3 vLocal; varying vec3 vColor; varying vec4 vParams; varying vec4 vParams2;
  void main(){
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormalW = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vLocal = position;
    vColor = aColor; vParams = aParams; vParams2 = aParams2;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const planetFrag = /* glsl */ `
  ${noise3}
  uniform float uTime; uniform float uUseTex;
  uniform sampler2D uTex0; uniform sampler2D uTex1; uniform sampler2D uTex2; uniform sampler2D uTex3; uniform sampler2D uTex4; uniform sampler2D uTex5;
  varying vec3 vNormalW; varying vec3 vWorld; varying vec3 vLocal; varying vec3 vColor; varying vec4 vParams; varying vec4 vParams2;
  void main(){
    float glow = vParams.x; float cold = vParams.y; float seed = vParams.z; float hl = vParams.w;
    float dim = vParams2.z; float gold = vParams2.w;
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 L = normalize(-vWorld);

    float spin = uTime * 0.08 + seed;
    vec3 lp = vLocal;
    lp.xz = mat2(cos(spin), -sin(spin), sin(spin), cos(spin)) * lp.xz;

    vec3 surface;
    if (uUseTex > 0.5) {
      vec3 sp = normalize(lp);
      float u = atan(sp.z, sp.x + 1e-5) / 6.28318 + 0.5;
      // seam-free longitude: pick whichever wrap of u has continuous derivatives (keeps mipmaps sharp)
      float u2 = fract(u + 0.5) - 0.5;
      u = fwidth(u) <= fwidth(u2) + 1e-6 ? u : u2;
      vec2 st = vec2(u, 1.0 - acos(clamp(sp.y, -1.0, 1.0)) / 3.14159);
      float idx = vParams2.x;
      vec3 t;
      if (idx < 0.5) t = texture2D(uTex0, st).rgb;
      else if (idx < 1.5) t = texture2D(uTex1, st).rgb;
      else if (idx < 2.5) t = texture2D(uTex2, st).rgb;
      else if (idx < 3.5) t = texture2D(uTex3, st).rgb;
      else if (idx < 4.5) t = texture2D(uTex4, st).rgb;
      else t = texture2D(uTex5, st).rgb;
      surface = t * mix(vec3(1.0), vColor * 1.25, 0.25);
    } else {
      float n = fbm(vec3(lp.x * 1.1, lp.y * 4.2, lp.z * 1.1) + seed);
      float n2 = snoise(lp * 3.0 + seed * 2.0);
      vec3 deep = vColor * 0.22 + vec3(0.03, 0.01, 0.06);
      vec3 light = mix(vColor, vec3(1.0), 0.38);
      surface = mix(deep, vColor, smoothstep(-0.35, 0.35, n));
      surface = mix(surface, light, smoothstep(0.35, 0.75, n + n2 * 0.15));
    }
    surface = mix(surface, vec3(1.0, 0.77, 0.42) * (0.6 + 0.4 * surface.r), gold * 0.55);

    float ndl = dot(N, L);
    float wrap = smoothstep(-0.3, 1.0, ndl);
    vec3 col = surface * (0.3 + 1.0 * wrap) * vec3(1.0, 0.95, 0.88);
    col += surface * (0.08 + glow * 0.18);
    // soft shoulder keeps texture detail instead of clipping to white near the core
    col = col / (1.0 + col * 0.45);
    float rim = pow(max(1.0 - max(dot(N, V), 0.0), 0.0), 3.2);
    col += vColor * rim * (0.25 + glow * 0.9);

    float lum = dot(col, vec3(0.3, 0.59, 0.11));
    col = mix(col, vec3(lum) * 0.55, cold * 0.75);
    col *= 1.0 - cold * 0.3;
    float riskP = vParams2.y;
    col += vec3(1.0, 0.13, 0.25) * rim * riskP * (0.55 + 0.45 * sin(uTime * 2.2 + seed)) * 1.4;
    col += rim * hl * vec3(1.0, 0.9, 0.95) * 1.2;
    col *= 1.0 - dim;
    gl_FragColor = vec4(col, 1.0);
  }
`

const atmoVert = /* glsl */ `
  attribute vec3 aColor; attribute vec4 aParams; attribute vec4 aParams2;
  varying vec3 vN; varying vec3 vColor; varying vec4 vParams; varying vec4 vParams2;
  void main(){
    vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
    vColor = aColor; vParams = aParams; vParams2 = aParams2;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position * 1.15, 1.0);
  }
`
const atmoFrag = /* glsl */ `
  varying vec3 vN; varying vec3 vColor; varying vec4 vParams; varying vec4 vParams2;
  void main(){
    float i = pow(clamp(0.62 - dot(normalize(vN), vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 2.4);
    vec3 c = mix(vColor, vec3(1.0, 0.2, 0.3), vParams2.y * 0.7);
    c = mix(c, vec3(0.55, 0.6, 0.75), (vParams.y - vParams2.y * 0.25) * 0.5);
    c = mix(c, vec3(1.0, 0.77, 0.42), vParams2.w * 0.6);
    gl_FragColor = vec4(c * i * (0.3 + vParams.x * 1.0 + vParams.w) * (1.0 - vParams2.z), 1.0);
  }
`

const riskFrag = /* glsl */ `
#define sq(x) ((x) * (x))
  uniform float uTime; uniform float uBoost; varying vec2 vUv; varying float vSeed;
  void main(){
    float d = length(vUv - 0.5) * 2.0;
    float ph = fract(uTime * 0.55 + vSeed);
    float wave = exp(-sq((d - ph) * 9.0)) * (1.0 - ph);
    float ring = exp(-sq((d - 0.56) * 40.0)) * (0.35 + 0.25 * sin(uTime * 3.0 + vSeed * 6.0));
    float a = (wave * 0.9 + ring) * (0.55 + uBoost);
    gl_FragColor = vec4(vec3(1.0, 0.16, 0.3) * a, 1.0);
  }
`
const riskVert = /* glsl */ `
  attribute vec4 aParams; varying vec2 vUv; varying float vSeed;
  void main(){
    vUv = uv; vSeed = aParams.z;
    vec3 center = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float s = length(instanceMatrix[0].xyz);
    vec4 mv = viewMatrix * modelMatrix * vec4(center, 1.0);
    mv.xy += position.xy * s;
    gl_Position = projectionMatrix * mv;
  }
`

/** Loads the six planet textures (full resolution, mipmapped, anisotropic) once all exist. */
function usePlanetTextures() {
  const ready = useStore((s) => !!s.assets.planets)
  const gl = useThree((s) => s.gl)
  return useMemo(() => {
    if (!ready) return null
    const loader = new TextureLoader()
    const aniso = Math.min(16, gl.capabilities.getMaxAnisotropy())
    return ASSETS.planets.map((src) => {
      const t = loader.load(src)
      t.colorSpace = SRGBColorSpace
      t.wrapS = RepeatWrapping
      t.anisotropy = aniso
      return t
    })
  }, [ready, gl])
}

export function Planets() {
  const mesh = useRef<InstancedMesh>(null)
  const atmo = useRef<InstancedMesh>(null)
  const risk = useRef<InstancedMesh>(null)
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const textures = usePlanetTextures()

  const { geo, atmoGeo, riskGeo, attrs } = useMemo(() => {
    const aColor = new InstancedBufferAttribute(new Float32Array(MAX_PLANETS * 3), 3).setUsage(DynamicDrawUsage)
    const aParams = new InstancedBufferAttribute(new Float32Array(MAX_PLANETS * 4), 4).setUsage(DynamicDrawUsage)
    const aParams2 = new InstancedBufferAttribute(new Float32Array(MAX_PLANETS * 4), 4).setUsage(DynamicDrawUsage)
    const geo = new SphereGeometry(1, 64, 40)
    const atmoGeo = new SphereGeometry(1, 32, 20)
    const riskGeo = new PlaneGeometry(1, 1)
    for (const g of [geo, atmoGeo, riskGeo]) {
      g.setAttribute('aColor', aColor)
      g.setAttribute('aParams', aParams)
      g.setAttribute('aParams2', aParams2)
    }
    return { geo, atmoGeo, riskGeo, attrs: { aColor, aParams, aParams2 } }
  }, [])

  const mats = useMemo(() => {
    const planet = new ShaderMaterial({
      vertexShader: planetVert,
      fragmentShader: planetFrag,
      uniforms: { uTime: { value: 0 }, uUseTex: { value: 0 }, uTex0: { value: null }, uTex1: { value: null }, uTex2: { value: null }, uTex3: { value: null }, uTex4: { value: null }, uTex5: { value: null } },
    })
    const atmo = new ShaderMaterial({ vertexShader: atmoVert, fragmentShader: atmoFrag, side: BackSide, transparent: true, depthWrite: false, blending: AdditiveBlending })
    const risk = new ShaderMaterial({ vertexShader: riskVert, fragmentShader: riskFrag, transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uTime: { value: 0 }, uBoost: { value: 0 } } })
    return { planet, atmo, risk }
  }, [])

  useEffect(() => {
    textures?.forEach((t, i) => (mats.planet.uniforms[`uTex${i}`].value = t))
    mats.planet.uniforms.uUseTex.value = textures ? 1 : 0
  }, [textures, mats])

  useEffect(() => {
    if (atmo.current && mesh.current) atmo.current.instanceMatrix = mesh.current.instanceMatrix
    for (const m of [mesh.current, atmo.current, risk.current]) if (m) m.instanceMatrix.setUsage(DynamicDrawUsage)
  }, [])

  const col = useMemo(() => new Color(), [])

  // simulation + instance update (runs before the camera rig)
  useFrame((_, delta) => {
    const m = mesh.current
    const rk = risk.current
    if (!m || !rk) return
    const dt = Math.min(delta, 0.05) * time.scale
    const t = time.elapsed
    const s = useStore.getState()
    const clients = s.clients
    const tm = s.timeMonth
    const sel = s.selectedId
    const n = clients.length
    const riskMode = s.highlightRisk ? 1 : 0
    fx.risk = damp(fx.risk, riskMode, 4, dt)

    const selIdx = sel ? clients.findIndex((c) => c.id === sel) : -1
    refreshHealth(clients, s.filters, s.pendingDelete)

    // Orbit slots: planets sharing a ring sit at evenly spaced angles that rotate together,
    // so worlds on the same orbit can never collide.
    const groups: Record<string, number[]> = {}
    for (let i = 0; i < n; i++) {
      const st = tm !== null ? stageAt(clients[i], tm) : clients[i].stage
      slotStage[i] = st ?? ''
      if (st && st !== 'lost') (groups[st] ??= []).push(i)
    }
    for (const st of Object.keys(groups)) {
      const R = ringFor(st as Stage)
      ringBase[st] = (ringBase[st] ?? RING_PHASE[st] ?? 0) - (1.1 / (R + 5)) * (1 - 0.96 * fx.flatten) * dt
      const members = groups[st]
      members.forEach((idx, k) => (slotAngle[idx] = ringBase[st] + (k / members.length) * Math.PI * 2))
    }

    for (let i = 0; i < n; i++) {
      const c = clients[i]
      let stage: Stage | null = c.stage
      let from: Stage = c.stage
      let blend = 1
      let value = c.value
      if (tm !== null) {
        const sp = stageProgressAt(c, tm)
        stage = sp.stage
        from = sp.from
        blend = sp.blend
        value = valueAt(c, tm)
      }
      const targetR = stage ? ringFor(from) + (ringFor(stage === 'lost' ? from : stage) - ringFor(from)) * ease(blend) : RING_R.lead + 8
      if (sim.ringR[i] < 0) {
        sim.ringR[i] = targetR
        sim.angle[i] = slotAngle[i]
      }
      sim.ringR[i] = damp(sim.ringR[i], targetR, 1.5, dt)
      const R0 = sim.ringR[i]
      if (sim.drag !== i && slotStage[i]) {
        // glide along the shortest arc into this planet's slot
        let diff = slotAngle[i] - sim.angle[i]
        diff = Math.atan2(Math.sin(diff), Math.cos(diff))
        sim.angle[i] += diff * (1 - Math.exp(-1.6 * dt))
      }

      // smooth health transitions (time controls, follow-ups) instead of popping
      const live = tm === null ? 1 : 0
      sim.cool[i] = damp(sim.cool[i], hCool[i] * live, 1.6, dt)
      sim.riskV[i] = damp(sim.riskV[i], hRisk[i] * live, 1.6, dt)
      sim.glow[i] = damp(sim.glow[i], hGlow[i], 2, dt)
      sim.warm[i] = Math.max(0, sim.warm[i] - dt * 0.55)
      const cold = sim.cool[i]
      const flat = 1 - fx.flatten
      const R = R0 + cold * (0.5 + Math.sin(t * 0.35 + c.seed) * 0.4) * flat
      const a = sim.angle[i]
      const y = cold * Math.sin(t * 0.5 + c.seed) * 0.5 * flat
      const p = sim.pos[i].set(Math.cos(a) * R, y, Math.sin(a) * R)
      const ov = sim.override[i]
      if (ov.active > 0) p.lerp(ov.pos, ov.active)
      if (fx.world > 0) p.multiplyScalar(1 + fx.world * 0.8)

      const exists = (stage !== null && stage !== 'lost' ? (stage === 'won' ? 1 - fx.flatten : 1) : 0) * hShow[i]
      vis[i] = damp(vis[i], exists, 3.5, dt)
      // size: log scale of the deal value ($5K → $420K)
      const lv = Math.min(1, Math.max(0, (Math.log(Math.max(value, 1000)) - LOG_MIN) / LOG_SPAN))
      const base = (0.5 + 1.55 * lv) * (stage === 'won' ? 0.55 : 1)
      let clear = 1
      if (selIdx >= 0 && selIdx !== i && fx.focusPlanet > 0) {
        const d = p.distanceTo(sim.pos[selIdx])
        clear = 1 - fx.focusPlanet * (1 - Math.min(1, Math.max(0, (d - 9) / 12)))
        // also clear any world that overlaps the hero planet on screen (e.g. a farther orbit peeking over its edge)
        const sa = sim.screen[selIdx]
        const sb = sim.screen[i]
        const gap = Math.hypot(sa.x - sb.x, sa.y - sb.y) - (sa.r + sb.r) * 1.15
        if (gap < 60) clear *= 1 - fx.focusPlanet * Math.min(1, Math.max(0, 1 - gap / 60))
      }
      const size = base * vis[i] * clear * (1 - fx.focus * 0.8) * sim.scaleOverride[i] * (1 - fx.world) * (0.2 + 0.8 * fx.boot)
      sim.size[i] = size

      dummy.position.copy(p)
      dummy.scale.setScalar(Math.max(size, 0.0001))
      dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)

      const rv = stage !== 'won' && stage !== null ? sim.riskV[i] : 0
      const isRisk = rv > 0.5
      dummy.scale.setScalar(rv > 0.02 ? size * (3.2 + fx.risk * 1.2) * rv : 0.0001)
      dummy.updateMatrix()
      rk.setMatrixAt(i, dummy.matrix)

      planetColor(c.hue, col)
      attrs.aColor.setXYZ(i, col.r, col.g, col.b)
      const hl = (sim.hover === i ? 0.6 : 0) + (sim.drag === i ? 0.8 : 0) + (sel === c.id ? 0.08 : 0) + sim.warm[i] * 1.4
      let dim = fx.focus * 0.9
      if (riskMode || fx.risk > 0.01) dim = Math.max(dim, isRisk ? 0 : fx.risk * 0.7)
      if (sel && sel !== c.id) dim = Math.max(dim, fx.focusPlanet * 0.35)
      attrs.aParams.setXYZW(i, sim.glow[i], cold * 0.6 + rv * 0.2, c.seed, hl)
      attrs.aParams2.setXYZW(i, c.palette, rv, dim, stage === 'won' ? 1 : 0)
    }
    for (let i = n; i < MAX_PLANETS; i++) {
      dummy.scale.setScalar(0.0001)
      dummy.position.set(0, -999, 0)
      dummy.updateMatrix()
      m.setMatrixAt(i, dummy.matrix)
      rk.setMatrixAt(i, dummy.matrix)
    }
    m.count = n
    rk.count = n
    if (atmo.current) atmo.current.count = n
    m.instanceMatrix.needsUpdate = true
    rk.instanceMatrix.needsUpdate = true
    attrs.aColor.needsUpdate = true
    attrs.aParams.needsUpdate = true
    attrs.aParams2.needsUpdate = true
    mats.planet.uniforms.uTime.value = t
    mats.risk.uniforms.uTime.value = t
    mats.risk.uniforms.uBoost.value = fx.risk * 0.9
  }, -3)

  // screen-space picking (after the camera rig has moved)
  useFrame((state) => {
    const s = useStore.getState()
    const n = s.clients.length
    const { width, height } = state.size
    sim.width = width
    sim.height = height
    const halfH = height / 2
    const tanF = Math.tan((camera.fov * Math.PI) / 360)
    for (let i = 0; i < n; i++) {
      v.copy(sim.pos[i]).project(camera)
      const sc = sim.screen[i]
      sc.x = (v.x * 0.5 + 0.5) * width
      sc.y = (-v.y * 0.5 + 0.5) * height
      const dist = camera.position.distanceTo(sim.pos[i])
      sc.r = (sim.size[i] / (dist * tanF)) * halfH
      sc.visible = v.z < 1 && sim.size[i] > 0.08
    }
    v.set(0, 0, 0).project(camera)
    sim.core.x = (v.x * 0.5 + 0.5) * width
    sim.core.y = (-v.y * 0.5 + 0.5) * height

    // hover pick
    const a = actor()
    let best = -1
    let bestD = Infinity
    const pickable = fx.boot > 0.9 && fx.world < 0.5 && fx.focus < 0.5 && !s.paletteOpen && !s.endCard
    if (sim.drag >= 0) best = sim.drag
    else if (pickable)
      for (let i = 0; i < n; i++) {
        const sc = sim.screen[i]
        if (!sc.visible) continue
        const c = s.clients[i]
        if (s.view === 'pipeline' && c.stage === 'won') continue
        const d = Math.hypot(sc.x - a.x, sc.y - a.y)
        const reach = Math.max(sc.r + 10, 18)
        if (d < reach && d - sc.r < bestD) {
          bestD = d - sc.r
          best = i
        }
      }
    if (best !== sim.hover) {
      sim.hover = best
      const id = best >= 0 ? s.clients[best].id : null
      if (id !== s.hoverId) s.set({ hoverId: id })
      if (best >= 0) play('hover', { throttle: 70 })
    }
  }, -1)

  return (
    <>
      <instancedMesh ref={mesh} args={[geo, mats.planet, MAX_PLANETS]} frustumCulled={false} />
      <instancedMesh ref={atmo} args={[atmoGeo, mats.atmo, MAX_PLANETS]} frustumCulled={false} />
      <instancedMesh ref={risk} args={[riskGeo, mats.risk, MAX_PLANETS]} frustumCulled={false} renderOrder={5} />
    </>
  )
}

export const _unused = Matrix4
