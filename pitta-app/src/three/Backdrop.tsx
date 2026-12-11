import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Float32BufferAttribute,
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  VideoTexture,
  WebGLRenderTarget,
} from 'three'
import { fx } from '../lib/fx'
import { time } from '../lib/time'
import { ASSETS } from '../lib/assets'
import { useStore } from '../store/useStore'
import { noise3, pointSprite } from './glsl'

/**
 * Deep-space nebula on an inverted sphere. The procedural noise is baked once into an
 * equirectangular texture at load (it is far too heavy to evaluate per pixel at Retina 4K),
 * and the sphere drifts slowly instead of re-animating the noise.
 */
function Nebula() {
  const gl = useThree((s) => s.gl)
  const ref = useRef<Mesh>(null)
  const target = useMemo(() => {
    const rt = new WebGLRenderTarget(4096, 2048, { type: HalfFloatType, depthBuffer: false })
    const bake = new ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
#define sq(x) ((x) * (x))
        ${noise3}
        varying vec2 vUv;
        void main(){
          float lon = (vUv.x - 0.5) * 6.28318;
          float lat = (vUv.y - 0.5) * 3.14159;
          vec3 d = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
          float n1 = fbm(d * 2.2);
          float n2 = fbm(d * 4.5 + vec3(3.1, 0.0, 1.7));
          float band = exp(-sq(d.y * 2.6 + n1 * 0.6));
          vec3 col = vec3(0.0);
          col += vec3(1.0, 0.18, 0.49) * smoothstep(0.05, 0.9, n1) * 0.16 * band;
          col += vec3(1.0, 0.31, 0.64) * smoothstep(0.25, 0.95, n2) * 0.07 * band;
          col += vec3(0.24, 0.96, 1.0) * smoothstep(0.35, 1.0, fbm(d * 3.0 + 8.0)) * 0.06 * (1.0 - band * 0.5);
          col += vec3(0.02, 0.022, 0.04) * band;
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
    const scene = new Scene()
    scene.add(new Mesh(new PlaneGeometry(2, 2), bake))
    const cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const prev = gl.getRenderTarget()
    gl.setRenderTarget(rt)
    gl.render(scene, cam)
    gl.setRenderTarget(prev)
    bake.dispose()
    return rt
  }, [gl])
  useEffect(() => () => target.dispose(), [target])

  const mat = useMemo(
    () =>
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        transparent: true,
        blending: AdditiveBlending,
        uniforms: { map: { value: target.texture }, uBoot: { value: 0 }, uDim: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D map; uniform float uBoot; uniform float uDim;
          varying vec3 vDir;
          void main(){
            vec3 d = normalize(vDir);
            vec2 uv = vec2(atan(d.x, d.z + 1e-6) / 6.28318 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159 + 0.5);
            vec3 col = texture2D(map, uv).rgb * uBoot * (1.0 - uDim * 0.75);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    [target],
  )
  useFrame(() => {
    mat.uniforms.uBoot.value = fx.boot
    mat.uniforms.uDim.value = Math.max(fx.focus, fx.world * 0.4)
    if (ref.current) ref.current.rotation.y = time.elapsed * 0.0025
  })
  return (
    <mesh ref={ref} material={mat} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[900, 64, 40]} />
    </mesh>
  )
}

function Stars() {
  const ref = useRef<Points>(null)
  const { geo, mat, count } = useMemo(() => {
    const count = 9000
    const pos = new Float32Array(count * 3)
    const rnd = new Float32Array(count * 2)
    for (let i = 0; i < count; i++) {
      const u = Math.random() * 2 - 1
      const th = Math.random() * Math.PI * 2
      const r = 260 + Math.random() * 560
      const s = Math.sqrt(1 - u * u)
      pos.set([r * s * Math.cos(th), r * u * 0.7, r * s * Math.sin(th)], i * 3)
      rnd.set([Math.random(), Math.pow(Math.random(), 4)], i * 2)
    }
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
    geo.setAttribute('aRnd', new Float32BufferAttribute(rnd, 2))
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec2 aRnd; uniform float uTime; uniform float uPx; varying float vA; varying float vTint;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aRnd.x * 2.5) + aRnd.x * 40.0);
          vA = tw; vTint = aRnd.x;
          gl_PointSize = (1.2 + aRnd.y * 4.5) * uPx * (300.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        ${pointSprite}
        uniform float uAlpha; varying float vA; varying float vTint;
        void main(){
          vec3 c = mix(vec3(0.85,0.9,1.0), vTint > 0.85 ? vec3(1.0,0.6,0.8) : vec3(0.7,0.95,1.0), step(0.7, vTint));
          gl_FragColor = vec4(c * sprite(gl_PointCoord) * vA * uAlpha, 1.0);
        }
      `,
    })
    return { geo, mat, count }
  }, [])
  const dpr = useThree((s) => s.viewport.dpr)
  useFrame(() => {
    mat.uniforms.uTime.value = time.elapsed
    mat.uniforms.uAlpha.value = (0.25 + 0.75 * fx.boot) * (1 - fx.focus * 0.6)
    mat.uniforms.uPx.value = dpr
    geo.setDrawRange(0, Math.floor(count * (0.5 + 0.5 * fx.quality)))
    if (ref.current) ref.current.rotation.y = time.elapsed * 0.002
  })
  return <points ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={-9} />
}

/** Optional user-supplied looping space video, mounted on a camera-locked plane far behind the scene. */
function SpaceVideo() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const ref = useRef<Mesh>(null)
  const tex = useMemo(() => {
    const v = document.createElement('video')
    v.src = ASSETS.spaceLoop
    v.loop = true
    v.muted = true
    v.playsInline = true
    v.crossOrigin = 'anonymous'
    v.play().catch(() => undefined)
    return new VideoTexture(v)
  }, [])
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        depthWrite: false,
        depthTest: false,
        uniforms: { map: { value: tex }, uA: { value: 0 }, uOff: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
        // 5-tap soft blur hides the video's compression blocks in dark gradients; dither removes banding
        fragmentShader: `uniform sampler2D map; uniform float uA; uniform float uOff; varying vec2 vUv;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          void main(){
            vec2 uv = vUv*0.9+0.05; uv.x += uOff;
            vec2 px = vec2(1.0 / 1920.0, 1.0 / 1080.0) * 6.0;
            vec3 c = texture2D(map, uv).rgb * 0.28;
            c += texture2D(map, uv + vec2(px.x, px.y)).rgb * 0.18;
            c += texture2D(map, uv + vec2(-px.x, px.y)).rgb * 0.18;
            c += texture2D(map, uv + vec2(px.x, -px.y)).rgb * 0.18;
            c += texture2D(map, uv + vec2(-px.x, -px.y)).rgb * 0.18;
            c = max(c - 0.035, 0.0) * 1.25;
            c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
            gl_FragColor = vec4(c*uA, 1.0);
          } `,
      }),
    [tex],
  )
  useEffect(() => () => tex.dispose(), [tex])
  useFrame(() => {
    if (!ref.current) return
    const d = 850
    const h = 2 * d * Math.tan((camera.fov * Math.PI) / 360) * 1.1
    ref.current.position.copy(camera.position)
    ref.current.quaternion.copy(camera.quaternion)
    ref.current.translateZ(-d)
    ref.current.scale.set(h * camera.aspect, h, 1)
    mat.uniforms.uA.value = fx.boot * (1 - fx.focus * 0.7) * 0.7
    mat.uniforms.uOff.value = Math.sin(time.elapsed * 0.01) * 0.02
  })
  return (
    <mesh ref={ref} material={mat} renderOrder={-11} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  )
}

export function Backdrop() {
  const hasVideo = useStore((s) => !!s.assets.spaceLoop)
  return (
    <>
      {hasVideo && <SpaceVideo />}
      <Nebula />
      <Stars />
    </>
  )
}
