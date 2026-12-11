import { LIVE } from '../live/bridge'
import { PerformanceMonitor } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useState } from 'react'
import { ACESFilmicToneMapping } from 'three'
import { fx } from '../lib/fx'
import { time } from '../lib/time'
import { Backdrop } from './Backdrop'
import { BootParticles } from './BootParticles'
import { CameraRig } from './CameraRig'
import { Core, LostVoid, Rings } from './Core'
import { Effects } from './Effects'
import { FocusCards } from './FocusCards'
import { ParticleStream, Supernova3D } from './FX3D'
import { GalaxyDust } from './GalaxyDust'
import { Globe } from './Globe'
import { Interaction } from './Interaction'
import { Moons } from './Moons'
import { Planets } from './Planets'

function Clock() {
  useFrame((_, delta) => {
    time.elapsed += Math.min(delta, 0.05) * time.scale
  }, -10)
  return null
}

/** Compile every shader up-front so the first camera move never hitches. */
function Prewarm({ onReady }: { onReady: () => void }) {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    // dev/test hook: lets the leak test read renderer.info (geometries/textures alive on the GPU)
    if (import.meta.env.DEV) (window as unknown as { __nebulaGL?: unknown }).__nebulaGL = gl
    let raf = requestAnimationFrame(() => {
      gl.compile(scene, camera)
      raf = requestAnimationFrame(() => onReady())
    })
    return () => cancelAnimationFrame(raf)
  }, [gl, scene, camera, onReady])
  return null
}

export function Scene({ onReady }: { onReady: () => void }) {
  // Always render at the screen's full pixel density (Retina = 2x). `?dpr=3` supersamples for ultra-crisp captures.
  const [dpr] = useState(() => {
    const forced = Number(new URLSearchParams(location.search).get('dpr'))
    return forced > 0 ? Math.min(4, forced) : Math.min(2, window.devicePixelRatio || 1)
  })
  return (
    <Canvas
      className="scene"
      dpr={dpr}
      gl={{ antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false, toneMapping: ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      camera={{ fov: 42, near: 0.1, far: 2400, position: [0, 40, 200] }}
      onCreated={({ gl }) => gl.setClearColor('#05060A')}
    >
      <PerformanceMonitor
        bounds={() => [50, 58]}
        flipflops={4}
        // only particle density adapts to FPS; resolution never drops, so the image stays sharp
        onDecline={() => {
          fx.quality = Math.max(0.5, fx.quality - 0.15)
        }}
        onIncline={() => {
          fx.quality = Math.min(1, fx.quality + 0.1)
        }}
      />
      <Clock />
      <CameraRig />
      <Backdrop />
      <GalaxyDust />
      <Rings />
      <Core />
      <Planets />
      <Moons />
      <LostVoid />
      <Globe />
      <Supernova3D />
      <ParticleStream />
      <BootParticles />
      {!LIVE && <FocusCards />}
      <Interaction />
      <Effects />
      <Prewarm onReady={onReady} />
    </Canvas>
  )
}
