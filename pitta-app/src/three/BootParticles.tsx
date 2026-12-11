import { useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Group, Mesh, ShaderMaterial, Vector3 } from 'three'
import { fx } from '../lib/fx'
import { sampleText } from '../lib/textPoints'
import { time } from '../lib/time'
import { pointSprite } from './glsl'

/** Boot camera pose — the wordmark is placed in front of it so the fly-in passes through the shards. */
export const BOOT_CAM = (() => {
  const az = 0.55
  const polar = 1.12
  const d = 200
  return new Vector3(d * Math.sin(polar) * Math.sin(az), d * Math.cos(polar), d * Math.sin(polar) * Math.cos(az))
})()

const WORD_W = 34

export function BootParticles() {
  const group = useRef<Group>(null)
  const seed = useRef<Mesh>(null)
  const dpr = useThree((s) => s.viewport.dpr)

  const sys = useMemo(() => {
    const { points } = sampleText('PITTA', { font: '400 380px "Instrument Serif"', step: 3, letterSpacing: 40, max: 22000 })
    const n = points.length / 2
    const target = new Float32Array(n * 3)
    const dir = new Float32Array(n * 3)
    const rnd = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      target.set([points[i * 2] * WORD_W, points[i * 2 + 1] * WORD_W, (Math.random() - 0.5) * 0.6], i * 3)
      const u = Math.random() * 2 - 1
      const th = Math.random() * Math.PI * 2
      const s = Math.sqrt(1 - u * u)
      dir.set([s * Math.cos(th), s * Math.sin(th) * 0.8, u * 0.4 + 0.6], i * 3)
      rnd.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4)
    }
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(target, 3))
    geo.setAttribute('aDir', new Float32BufferAttribute(dir, 3))
    geo.setAttribute('aRnd', new Float32BufferAttribute(rnd, 4))
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uForm: { value: 0 }, uShatter: { value: 0 }, uTime: { value: 0 }, uVis: { value: 0 }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec3 aDir; attribute vec4 aRnd;
        uniform float uForm; uniform float uShatter; uniform float uTime; uniform float uPx;
        varying float vA; varying vec3 vC;
        void main(){
          float f = clamp((uForm - aRnd.x * 0.35) / 0.65, 0.0, 1.0);
          float e = 1.0 - pow(max(1.0 - f, 0.0), 4.0);
          // burst out of the seed in a spiral before settling into the letterform
          float ang = aRnd.y * 6.2831 + (1.0 - e) * 5.0;
          vec3 orbit = vec3(cos(ang), sin(ang), 0.0) * (sin(e * 3.14159) * (3.0 + aRnd.z * 7.0));
          vec3 p = mix(vec3(0.0), position, e) + orbit;
          p += vec3(sin(uTime * 1.3 + aRnd.w * 30.0), cos(uTime * 1.1 + aRnd.x * 30.0), 0.0) * 0.05 * e;
          float s = uShatter;
          p += aDir * s * (10.0 + aRnd.z * 55.0) + vec3(0.0, 0.0, s * s * (20.0 + aRnd.w * 90.0));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (0.8 + aRnd.w * 1.2) * uPx * (110.0 / max(1.0, -mv.z)) * (1.0 + s * 1.5);
          gl_Position = projectionMatrix * mv;
          vA = smoothstep(0.0, 0.15, f) * (1.0 - smoothstep(0.55, 1.0, s));
          vC = mix(vec3(1.0, 0.31, 0.64), mix(vec3(1.0), vec3(0.24, 0.96, 1.0), aRnd.y), smoothstep(0.55, 1.0, aRnd.z) * 0.6);
        }`,
      fragmentShader: /* glsl */ `${pointSprite} uniform float uVis; varying float vA; varying vec3 vC;
        void main(){ gl_FragColor = vec4(vC * sprite(gl_PointCoord) * vA * uVis, 1.0); }`,
    })
    const seedMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uPulse: { value: 0 }, uA: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `uniform float uPulse; uniform float uA; varying vec2 vUv;
        void main(){ float d = length(vUv - 0.5) * 2.0; float core = exp(-d * 26.0) * 2.5; float halo = exp(-d * (7.0 - uPulse * 3.0)) * (0.35 + uPulse * 0.9);
          gl_FragColor = vec4(vec3(1.0, 0.31, 0.64) * (core + halo) * uA + vec3(1.0) * core * 0.4 * uA, 1.0); }`,
    })
    return { geo, mat, seedMat }
  }, [])

  useFrame(() => {
    const u = sys.mat.uniforms
    u.uForm.value = fx.bootForm
    u.uShatter.value = fx.bootShatter
    u.uTime.value = time.elapsed
    u.uVis.value = fx.bootVisible
    u.uPx.value = dpr
    sys.seedMat.uniforms.uPulse.value = fx.bootPulse
    sys.seedMat.uniforms.uA.value = fx.bootVisible * (1 - Math.min(1, fx.bootForm * 3))
    const g = group.current
    if (g) {
      g.visible = fx.bootVisible > 0.001
      // keep the wordmark locked in front of the boot camera pose
      g.position.copy(BOOT_CAM).multiplyScalar(0.8)
      g.lookAt(BOOT_CAM)
    }
  })

  return (
    <group ref={group}>
      <points geometry={sys.geo} material={sys.mat} frustumCulled={false} renderOrder={20} />
      <mesh ref={seed} material={sys.seedMat} renderOrder={21}>
        <planeGeometry args={[9, 9]} />
      </mesh>
    </group>
  )
}
