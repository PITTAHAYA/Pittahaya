import { useFrame, useThree } from '@react-three/fiber'
import { useMemo } from 'react'
import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, ShaderMaterial } from 'three'
import { fx } from '../lib/fx'
import { globeDots } from '../lib/geo'
import { time } from '../lib/time'
import { globeState } from './globeState'
import { pointSprite } from './glsl'

const COUNT = 26000

/**
 * The galaxy's spiral dust. The same particles re-form into the World View globe
 * (land dots + sparse ocean), giving a true particle morph between the two views.
 */
export function GalaxyDust() {
  const { geo, mat } = useMemo(() => {
    const { land, ocean } = globeDots()
    const gal = new Float32Array(COUNT * 3)
    const glb = new Float32Array(COUNT * 3)
    const col = new Float32Array(COUNT * 3)
    const rnd = new Float32Array(COUNT * 4)
    const c = new Color()
    const gold = new Color('#FFC56B')
    const magenta = new Color('#FF2E7E')
    const pink = new Color('#FF4FA3')
    const cyan = new Color('#3DF5FF')
    const landCount = Math.min(land.length / 3, Math.floor(COUNT * 0.86))
    for (let i = 0; i < COUNT; i++) {
      const arm = i % 3
      const t = Math.pow(Math.random(), 1.5)
      const r = 9 + t * 43
      const spin = r * 0.19
      const spread = (Math.random() - 0.5) * (0.5 + t * 0.9) + (Math.random() - 0.5) * 0.35
      const ang = (arm / 3) * Math.PI * 2 + spin + spread
      const scatter = Math.pow(Math.random(), 3) * 3.5
      gal[i * 3] = Math.cos(ang) * r + (Math.random() - 0.5) * scatter
      gal[i * 3 + 1] = (Math.random() - 0.5) * (1.6 - t * 1.1) * (Math.random() < 0.15 ? 3 : 1)
      gal[i * 3 + 2] = Math.sin(ang) * r + (Math.random() - 0.5) * scatter

      if (t < 0.12) c.copy(magenta).lerp(pink, t / 0.12)
      else if (t < 0.55) c.copy(pink).lerp(magenta, (t - 0.12) / 0.43)
      else c.copy(magenta).lerp(cyan, Math.min(1, (t - 0.55) / 0.4))
      if (Math.random() < 0.05) c.lerp(new Color('#ffffff'), 0.4)
      col.set([c.r, c.g, c.b], i * 3)

      let isOcean = 0
      if (i < landCount) glb.set(land.slice(i * 3, i * 3 + 3), i * 3)
      else {
        const k = (i - landCount) % (ocean.length / 3)
        glb.set(ocean.slice(k * 3, k * 3 + 3), i * 3)
        isOcean = 1
      }
      rnd.set([Math.random(), 0.6 + Math.random() * 1.4, isOcean, Math.random() * 6.28], i * 4)
    }
    // shuffle so land vs ocean particles come from all over the galaxy
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(gal, 3))
    geo.setAttribute('aGlobe', new Float32BufferAttribute(glb, 3))
    geo.setAttribute('aColor', new Float32BufferAttribute(col, 3))
    geo.setAttribute('aRnd', new Float32BufferAttribute(rnd, 4))

    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uWorld: { value: 0 },
        uFlatten: { value: 0 },
        uAlpha: { value: 0 },
        uGlobeRot: { value: 0 },
        uPx: { value: 1 },
        uFocus: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aGlobe; attribute vec3 aColor; attribute vec4 aRnd;
        uniform float uTime; uniform float uWorld; uniform float uFlatten; uniform float uGlobeRot; uniform float uPx; uniform float uFocus;
        varying vec3 vColor; varying float vA;
        mat2 rot(float a){ float s=sin(a), c=cos(a); return mat2(c,-s,s,c); }
        void main(){
          vec3 g = position;
          float r = length(g.xz);
          g.xz = rot(uTime * 0.6 / (r + 8.0)) * g.xz;
          g.y *= 1.0 - uFlatten * 0.85;

          vec3 w = aGlobe;
          w.xz = rot(uGlobeRot) * w.xz;

          float m = smoothstep(aRnd.x * 0.45, aRnd.x * 0.45 + 0.55, uWorld);
          vec3 swirl = vec3(sin(aRnd.w + uTime * 0.7), cos(aRnd.w * 1.3 + uTime * 0.5), sin(aRnd.w * 0.7 - uTime * 0.6));
          vec3 p = mix(g, w, m) + swirl * sin(m * 3.14159) * 9.0;

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float landSize = aRnd.z > 0.5 ? 0.9 : 1.5;
          float size = mix(aRnd.y * 1.3, landSize, m);
          gl_PointSize = size * uPx * (240.0 / -mv.z);
          gl_Position = projectionMatrix * mv;

          vec3 globeCol = aRnd.z > 0.5 ? vec3(0.25, 0.55, 0.75) : mix(vec3(1.0, 0.31, 0.64), vec3(0.24, 0.96, 1.0), smoothstep(-12.0, 16.0, aGlobe.y));
          vColor = mix(aColor, globeCol, m);
          vA = mix(0.3 * (1.0 - uFlatten * 0.4), aRnd.z > 0.5 ? 0.22 : 0.95, m) * smoothstep(3.0 + uFocus * 15.0, 16.0 + uFocus * 14.0, -mv.z);
        }
      `,
      fragmentShader: /* glsl */ `
        ${pointSprite}
        uniform float uAlpha; varying vec3 vColor; varying float vA;
        void main(){ gl_FragColor = vec4(vColor * sprite(gl_PointCoord) * vA * uAlpha, 1.0); }
      `,
    })
    return { geo, mat }
  }, [])

  const dpr = useThree((s) => s.viewport.dpr)
  useFrame(() => {
    const u = mat.uniforms
    u.uTime.value = time.elapsed
    u.uWorld.value = fx.world
    u.uFlatten.value = fx.flatten
    u.uGlobeRot.value = globeState.rot
    u.uAlpha.value = fx.boot * (1 - fx.focus * 0.85) * (1 - fx.focusPlanet * 0.5)
    u.uPx.value = dpr
    u.uFocus.value = fx.focusPlanet
    geo.setDrawRange(0, Math.floor(COUNT * (fx.world > 0.01 ? 1 : 0.45 + 0.55 * fx.quality)))
  })

  return <points geometry={geo} material={mat} frustumCulled={false} />
}
