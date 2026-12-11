import { useFrame, useThree } from '@react-three/fiber'
import { Bloom, ChromaticAberration, EffectComposer, Vignette } from '@react-three/postprocessing'
import { BlendFunction, BloomEffect, ChromaticAberrationEffect, Effect } from 'postprocessing'
import { forwardRef, useMemo, useRef } from 'react'
import { Uniform, Vector2, Vector3 } from 'three'
import { fx } from '../lib/fx'
import { sim } from '../lib/sim'
import { cam } from '../lib/director'

const warpFrag = /* glsl */ `
#define sq(x) ((x) * (x))
uniform vec2 uLens; uniform float uLensStrength; uniform float uLensRadius;
uniform vec2 uWave; uniform float uWaveRadius; uniform float uWaveStrength;
uniform float uAspect;

void mainUv(inout vec2 uv) {
  // gravitational lens around the dragged planet
  vec2 d = uv - uLens; d.x *= uAspect;
  float r = length(d);
  if (uLensStrength > 0.001) {
    float k = uLensStrength * smoothstep(uLensRadius, 0.0, r);
    vec2 dir = d / max(r, 1e-4);
    vec2 off = dir * k * (uLensRadius - r) * 0.55 - dir * k * 0.012 / max(r, 0.02) * 0.02;
    off.x /= uAspect;
    uv -= off;
  }
  // supernova shockwave refraction
  if (uWaveStrength > 0.001) {
    vec2 w = uv - uWave; w.x *= uAspect;
    float wr = length(w);
    float band = exp(-sq((wr - uWaveRadius) * 14.0));
    vec2 wd = w / max(wr, 1e-4);
    wd.x /= uAspect;
    uv -= wd * band * uWaveStrength * 0.045;
  }
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 w = uv - uWave; w.x *= uAspect;
  float band = exp(-sq((length(w) - uWaveRadius) * 14.0)) * uWaveStrength;
  outputColor = vec4(inputColor.rgb + vec3(1.0, 0.85, 0.6) * band * 0.18, inputColor.a);
}
`

/**
 * First pass of the chain: replaces NaN/Inf pixels with black and caps HDR values.
 * Some GPU drivers emit NaN for edge cases (e.g. pow of a negative base); without this,
 * bloom smears a single bad pixel into black blotches across the whole frame.
 */
class SanitizeEffect extends Effect {
  constructor() {
    super(
      'SanitizeEffect',
      /* glsl */ `
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = inputColor.rgb;
        if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
        outputColor = vec4(clamp(c, 0.0, 64.0), 1.0);
      }`,
      { blendFunction: BlendFunction.SRC },
    )
  }
}

const Sanitize = forwardRef<SanitizeEffect>(function Sanitize(_, ref) {
  const effect = useMemo(() => new SanitizeEffect(), [])
  return <primitive ref={ref} object={effect} dispose={null} />
})

class WarpEffect extends Effect {
  constructor() {
    super('WarpEffect', warpFrag, {
      uniforms: new Map<string, Uniform>([
        ['uLens', new Uniform(new Vector2(0.5, 0.5))],
        ['uLensStrength', new Uniform(0)],
        ['uLensRadius', new Uniform(0.16)],
        ['uWave', new Uniform(new Vector2(0.5, 0.5))],
        ['uWaveRadius', new Uniform(0)],
        ['uWaveStrength', new Uniform(0)],
        ['uAspect', new Uniform(16 / 9)],
      ]),
    })
  }
}

const Warp = forwardRef<WarpEffect>(function Warp(_, ref) {
  const effect = useMemo(() => new WarpEffect(), [])
  return <primitive ref={ref} object={effect} dispose={null} />
})

export function Effects() {
  // Retina (2x) density already anti-aliases edges; MSAA only pays off on 1x screens
  const dpr = useThree((s) => s.viewport.dpr)
  const msaa = dpr >= 1.75 ? 0 : 4
  const bloom = useRef<BloomEffect>(null) as any
  const chroma = useRef<ChromaticAberrationEffect>(null) as any
  const warp = useRef<WarpEffect>(null)
  const size = useThree((s) => s.size)
  const offset = useMemo(() => new Vector2(0, 0), [])

  useFrame(() => {
    if (bloom.current) bloom.current.intensity = fx.bloom * (1 + fx.recording * 0.2) + fx.bloomBoost
    if (chroma.current) {
      const c = fx.chroma + fx.chromaBoost
      chroma.current.offset.set(c, c * 0.6)
    }
    const w = warp.current
    if (w) {
      const u = w.uniforms
      u.get('uAspect')!.value = size.width / size.height
      ;(u.get('uLens')!.value as Vector2).set(fx.lens.x, fx.lens.y)
      u.get('uLensStrength')!.value = fx.lens.strength
      ;(u.get('uWave')!.value as Vector2).set(fx.wave.x, fx.wave.y)
      u.get('uWaveRadius')!.value = fx.wave.radius
      u.get('uWaveStrength')!.value = fx.wave.strength
    }
  })

  return (
    <EffectComposer multisampling={msaa} enableNormalPass={false}>
      <Sanitize />
      <ChromaticAberration ref={chroma} offset={offset} radialModulation modulationOffset={0.35} blendFunction={BlendFunction.NORMAL} />
      <Warp ref={warp} />
      <Bloom ref={bloom} mipmapBlur intensity={0.8} luminanceThreshold={0.55} luminanceSmoothing={0.15} radius={0.55} />
      <Vignette eskil={false} offset={0.22} darkness={0.78} />
    </EffectComposer>
  )
}
