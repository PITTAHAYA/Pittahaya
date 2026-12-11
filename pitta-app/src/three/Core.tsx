import { useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { AdditiveBlending, DoubleSide, Group, Mesh, PerspectiveCamera, ShaderMaterial, Vector3 } from 'three'
import { LOST_POS, RING_R } from '../lib/director'
import { fx } from '../lib/fx'
import { sim } from '../lib/sim'
import { time } from '../lib/time'
import { noise3 } from './glsl'

const v = new Vector3()

/** Gold core — the gravitational centre holding the pipeline value. */
export function Core() {
  const halo = useRef<Mesh>(null)
  const group = useRef<Group>(null)
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const mats = useMemo(() => {
    const core = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uFlash: { value: 0 } },
      vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vP; varying vec3 vW;
        void main(){ vN = normalize(normalMatrix*normal); vP = position; vW = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: /* glsl */ `${noise3}
        uniform float uTime; uniform float uFlash; varying vec3 vN; varying vec3 vP; varying vec3 vW;
        void main(){
          float n = fbm(vP * 1.6 + vec3(0.0, uTime * 0.25, uTime * 0.1));
          float f = pow(max(1.0 - abs(dot(normalize(vN), vec3(0.0,0.0,1.0))), 0.0), 1.5);
          vec3 hot = vec3(1.0, 0.95, 0.85);
          vec3 gold = vec3(1.0, 0.77, 0.42);
          vec3 pink = vec3(1.0, 0.31, 0.64);
          vec3 c = mix(gold, hot, smoothstep(-0.2, 0.6, n));
          c = mix(c, pink, f * 0.65);
          c *= 0.85 + uFlash * 6.0;
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
    const halo = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uFlash: { value: 0 }, uAlpha: { value: 1 } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: /* glsl */ `uniform float uTime; uniform float uFlash; uniform float uAlpha; varying vec2 vUv;
        void main(){
          vec2 p = vUv - 0.5; float d = length(p) * 2.0;
          float a = atan(p.y, p.x + 1e-5);
          float glow = exp(-d * 11.0) * 0.8 + exp(-d * 5.0) * 0.08;
          float rays = pow(abs(sin(a * 6.0 + uTime * 0.2)), 24.0) * exp(-d * 6.0) * 0.12;
          float rays2 = pow(abs(sin(a * 2.0 - uTime * 0.1)), 40.0) * exp(-d * 5.0) * 0.1;
          vec3 c = mix(vec3(1.0, 0.77, 0.42), vec3(1.0, 0.31, 0.64), smoothstep(0.1, 0.7, d));
          float edge = smoothstep(1.0, 0.75, d);
          gl_FragColor = vec4(c * (glow + rays + rays2) * edge * (1.0 + uFlash * 3.0) * uAlpha, 1.0);
        }`,
    })
    return { core, halo }
  }, [])

  useFrame(() => {
    const t = time.elapsed
    const vis = fx.boot * (1 - fx.world)
    mats.core.uniforms.uTime.value = t
    mats.core.uniforms.uFlash.value = fx.coreFlash
    mats.halo.uniforms.uTime.value = t
    mats.halo.uniforms.uFlash.value = fx.coreFlash
    mats.halo.uniforms.uAlpha.value = vis * (1 - fx.focus * 0.4) * (1 - fx.focusPlanet * 0.55)
    if (group.current) group.current.scale.setScalar(Math.max(0.0001, vis * (1 + fx.coreFlash * 0.6)))
    if (halo.current) halo.current.quaternion.copy(camera.quaternion)
  })

  return (
    <group ref={group}>
      <mesh material={mats.core}>
        <sphereGeometry args={[1.8, 64, 48]} />
      </mesh>
      <mesh ref={halo} material={mats.halo} renderOrder={2}>
        <planeGeometry args={[24, 24]} />
      </mesh>
    </group>
  )
}

const RINGS: { key: keyof typeof RING_R; idx: number }[] = [
  { key: 'lead', idx: 0 },
  { key: 'qualified', idx: 1 },
  { key: 'proposal', idx: 2 },
  { key: 'negotiation', idx: 3 },
  { key: 'won', idx: 4 },
]

/** Orbit rings, one per pipeline stage. They brighten in Pipeline mode and glow under a dragged planet. */
export function Rings() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const size = useThree((s) => s.size)
  const mats = useMemo(
    () =>
      RINGS.map(
        (r) =>
          new ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: DoubleSide,
            blending: AdditiveBlending,
            uniforms: { uR: { value: RING_R[r.key] }, uBase: { value: 0.1 }, uGlow: { value: 0 }, uTime: { value: 0 }, uWon: { value: r.key === 'won' ? 1 : 0 } },
            vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
            fragmentShader: /* glsl */ `
              uniform float uR; uniform float uBase; uniform float uGlow; uniform float uTime; uniform float uWon; varying vec2 vP;
              void main(){
                float r = length(vP);
                float d = abs(r - uR);
                float w = fwidth(r) * 1.2;
                float line = 1.0 - smoothstep(0.02, 0.02 + w, d);
                float ang = atan(vP.y, vP.x + 1e-5);
                float dash = 0.65 + 0.35 * step(0.5, fract(ang * 24.0 / 6.28318 - uTime * 0.05));
                float glow = exp(-d * d * 0.9) * uGlow;
                vec3 base = mix(vec3(0.85, 0.8, 1.0), vec3(1.0, 0.77, 0.42), uWon);
                vec3 hot = mix(vec3(1.0, 0.31, 0.64), vec3(1.0, 0.77, 0.42), uWon);
                vec3 c = base * line * dash * uBase + hot * (glow * 0.55 + line * uGlow * 1.2);
                gl_FragColor = vec4(c, 1.0);
              }`,
          }),
      ),
    [],
  )
  useFrame(() => {
    mats.forEach((m, i) => {
      const u = m.uniforms
      u.uTime.value = time.elapsed
      const vis = fx.boot * (1 - fx.world) * (1 - fx.focus * 0.9)
      u.uBase.value = (0.12 + fx.flatten * 0.45) * vis * (i === 4 ? 1 - fx.flatten * 0.6 : 1)
      u.uGlow.value = fx.ringGlow[i] * vis
      const R = RING_R[RINGS[i].key]
      v.set(0, 0, i === 4 ? 0 : -R).project(camera)
      sim.ringLabels[i].x = (v.x * 0.5 + 0.5) * size.width
      sim.ringLabels[i].y = (-v.y * 0.5 + 0.5) * size.height
    })
  })
  return (
    <group rotation={[-Math.PI / 2, 0, 0]}>
      {RINGS.map((r, i) => (
        <mesh key={r.key} material={mats[i]} renderOrder={1}>
          <ringGeometry args={[Math.max(0.1, RING_R[r.key] - 2.6), RING_R[r.key] + 2.6, 256, 1]} />
        </mesh>
      ))}
    </group>
  )
}

/** The "Lost" void: a small black hole at the edge of Pipeline mode. */
export function LostVoid() {
  const ref = useRef<Mesh>(null)
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const size = useThree((s) => s.size)
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uTime: { value: 0 }, uA: { value: 0 }, uGlow: { value: 0 } },
        vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
        fragmentShader: /* glsl */ `
#define sq(x) ((x) * (x))
${noise3}
          uniform float uTime; uniform float uA; uniform float uGlow; varying vec2 vUv;
          void main(){
            vec2 p = (vUv - 0.5) * 2.0; float r = length(p);
            float a = atan(p.y, p.x + 1e-5);
            float swirl = snoise(vec3(cos(a + r * 6.0 - uTime * 1.6) * 2.0, sin(a + r * 6.0 - uTime * 1.6) * 2.0, r * 3.0));
            float disk = smoothstep(0.95, 0.35, r) * smoothstep(0.18, 0.32, r);
            vec3 col = mix(vec3(0.55, 0.2, 1.0), vec3(0.24, 0.96, 1.0), 0.5 + 0.5 * swirl) * disk * (0.35 + 0.45 * (0.5 + 0.5 * swirl));
            col += vec3(1.0, 0.3, 0.5) * exp(-sq((r - 0.3) * 18.0)) * (0.8 + uGlow * 3.0);
            float hole = smoothstep(0.26, 0.22, r);
            float alpha = max(disk * 0.85, hole) * uA;
            col = mix(col, vec3(0.0), hole);
            col *= 1.0 + uGlow * 1.5;
            gl_FragColor = vec4(col * uA, alpha);
          }`,
      }),
    [],
  )
  useFrame(() => {
    mat.uniforms.uTime.value = time.elapsed
    mat.uniforms.uA.value = fx.flatten * fx.boot
    mat.uniforms.uGlow.value = fx.lostGlow
    if (ref.current) ref.current.scale.setScalar(1 + fx.lostGlow * 0.25)
    v.copy(LOST_POS).project(camera)
    sim.lostZone.x = (v.x * 0.5 + 0.5) * size.width
    sim.lostZone.y = (-v.y * 0.5 + 0.5) * size.height
  })
  return (
    <mesh ref={ref} position={LOST_POS} rotation={[-Math.PI / 2, 0, 0]} material={mat} renderOrder={3}>
      <planeGeometry args={[13, 13]} />
    </mesh>
  )
}
