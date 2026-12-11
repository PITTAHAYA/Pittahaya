import { useFrame, useThree } from '@react-three/fiber'
import { gsap } from 'gsap'
import { useEffect, useMemo } from 'react'
import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, ShaderMaterial, Vector3 } from 'three'
import { bus } from '../lib/bus'
import { fx } from '../lib/fx'
import { time } from '../lib/time'
import { pointSprite } from './glsl'

/** Expanding shockwave ring + gold particle burst for the Supernova (deal won). */
export function Supernova3D() {
  const ring = useMemo(
    () =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        uniforms: { uR: { value: 0 }, uA: { value: 0 } },
        vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
        fragmentShader: /* glsl */ `
#define sq(x) ((x) * (x))
uniform float uR; uniform float uA; varying vec2 vP;
          void main(){
            float r = length(vP);
            // crisp shockwave: a thin white front, a gold echo and a pink fringe, no hazy fill
            float w = 0.35 + uR * 0.008;
            float d = r - uR;
            float front = exp(-d * d / (w * w));
            float echo = exp(-sq(r - uR * 0.8) / (w * w * 1.5)) * 0.35;
            float fringe = exp(-sq(d - w * 2.2) / (w * w)) * 0.5;
            vec3 c = vec3(1.0) * front * 1.4 + vec3(1.0, 0.77, 0.42) * echo + vec3(1.0, 0.31, 0.64) * fringe;
            gl_FragColor = vec4(c * uA, 1.0);
          }`,
      }),
    [],
  )

  const burst = useMemo(() => {
    const N = 2600
    const dir = new Float32Array(N * 3)
    const rnd = new Float32Array(N * 2)
    for (let i = 0; i < N; i++) {
      const u = Math.random() * 2 - 1
      const th = Math.random() * Math.PI * 2
      const s = Math.sqrt(1 - u * u)
      const flat = Math.random() < 0.7
      dir.set([s * Math.cos(th), flat ? u * 0.15 : u, s * Math.sin(th)], i * 3)
      rnd.set([0.3 + Math.pow(Math.random(), 0.6), Math.random()], i * 2)
    }
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(dir, 3))
    geo.setAttribute('aRnd', new Float32BufferAttribute(rnd, 2))
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uT: { value: 10 }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `attribute vec2 aRnd; uniform float uT; uniform float uPx; varying float vA; varying float vR;
        void main(){
          float t = uT;
          vec3 p = position * aRnd.x * 46.0 * (1.0 - exp(-t * 2.2));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vA = clamp(1.0 - t / (1.6 + aRnd.y * 1.4), 0.0, 1.0) * step(0.0, t);
          vR = aRnd.y;
          gl_PointSize = (1.2 + aRnd.y * 2.4) * uPx * (200.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `${pointSprite} varying float vA; varying float vR;
        void main(){ vec3 c = mix(vec3(1.0, 0.77, 0.42), vR > 0.8 ? vec3(1.0) : vec3(1.0, 0.45, 0.65), step(0.65, vR)); gl_FragColor = vec4(c * sprite(gl_PointCoord) * vA * 1.4, 1.0); }`,
    })
    return { geo, mat }
  }, [])

  const dpr = useThree((s) => s.viewport.dpr)
  useEffect(
    () =>
      bus.on('supernova3d', () => {
        gsap.fromTo(ring.uniforms.uR, { value: 0 }, { value: 170, duration: 2.0, ease: 'power2.out' })
        gsap.fromTo(ring.uniforms.uA, { value: 1.0 }, { value: 0, duration: 2.0, ease: 'power1.in' })
        gsap.fromTo(burst.mat.uniforms.uT, { value: 0 }, { value: 4, duration: 4, ease: 'none' })
      }),
    [ring, burst],
  )
  useFrame(() => {
    burst.mat.uniforms.uPx.value = dpr
  })

  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={ring} renderOrder={6} frustumCulled={false}>
        <planeGeometry args={[420, 420]} />
      </mesh>
      <points geometry={burst.geo} material={burst.mat} frustumCulled={false} renderOrder={7} />
    </>
  )
}

/** Particles that stream from a point (a dissolving task card) back into the core. */
export function ParticleStream() {
  const N = 2400
  const PER = 400
  const sys = useMemo(() => {
    const from = new Float32Array(N * 3)
    const start = new Float32Array(N).fill(-100)
    const rnd = new Float32Array(N * 4)
    for (let i = 0; i < N; i++) rnd.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4)
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(from, 3))
    geo.setAttribute('aStart', new Float32BufferAttribute(start, 1))
    geo.setAttribute('aRnd', new Float32BufferAttribute(rnd, 4))
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `attribute float aStart; attribute vec4 aRnd; uniform float uTime; uniform float uPx; varying float vA; varying float vC;
        void main(){
          float t = (uTime - aStart - aRnd.x * 0.5) / (1.3 + aRnd.y * 0.6);
          vA = step(0.0, t) * step(t, 1.0) * sin(clamp(t, 0.0, 1.0) * 3.14159);
          t = clamp(t, 0.0, 1.0);
          float e = t * t * (3.0 - 2.0 * t);
          vec3 a = position + (aRnd.xyz - 0.5) * vec3(7.0, 2.4, 1.0);
          vec3 ctrl = mix(a, vec3(0.0), 0.5) + vec3((aRnd.z - 0.5) * 18.0, 9.0 + aRnd.w * 8.0, (aRnd.x - 0.5) * 10.0);
          vec3 p = mix(mix(a, ctrl, e), mix(ctrl, vec3(0.0), e), e);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (2.0 + aRnd.w * 4.0) * uPx * (160.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
          vC = aRnd.z;
        }`,
      fragmentShader: /* glsl */ `${pointSprite} varying float vA; varying float vC;
        void main(){ vec3 c = mix(vec3(1.0, 0.31, 0.64), vec3(1.0, 0.77, 0.42), vC); gl_FragColor = vec4(c * sprite(gl_PointCoord) * vA * 1.3, 1.0); }`,
    })
    return { geo, mat, cursor: 0 }
  }, [])

  const dpr = useThree((s) => s.viewport.dpr)
  useEffect(
    () =>
      bus.on('stream', ({ from }: { from: Vector3 }) => {
        const pos = sys.geo.getAttribute('position') as Float32BufferAttribute
        const st = sys.geo.getAttribute('aStart') as Float32BufferAttribute
        for (let k = 0; k < PER; k++) {
          const i = (sys.cursor + k) % N
          pos.setXYZ(i, from.x, from.y, from.z)
          st.setX(i, time.elapsed)
        }
        sys.cursor = (sys.cursor + PER) % N
        pos.needsUpdate = true
        st.needsUpdate = true
        gsap.to(fx, { coreFlash: 0.6, duration: 0.25, delay: 1.4, yoyo: true, repeat: 1 })
      }),
    [sys],
  )
  useFrame(() => {
    sys.mat.uniforms.uTime.value = time.elapsed
    sys.mat.uniforms.uPx.value = dpr
  })
  return <points geometry={sys.geo} material={sys.mat} frustumCulled={false} renderOrder={8} />
}
