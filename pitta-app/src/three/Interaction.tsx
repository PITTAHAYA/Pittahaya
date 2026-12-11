import { useFrame, useThree } from '@react-three/fiber'
import { gsap } from 'gsap'
import { useEffect } from 'react'
import { PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from 'three'
import { closePanel, dropPlanet, ringIndex, selectClient, setView, stageForRadius } from '../lib/actions'
import { play } from '../lib/audio'
import { cam, LOST_POS } from '../lib/director'
import { damp } from '../lib/format'
import { fx } from '../lib/fx'
import { sim } from '../lib/sim'
import { time } from '../lib/time'
import { getState } from '../store/useStore'

const plane = new Plane(new Vector3(0, 1, 0), 0)
const ray = new Raycaster()
const ndc = new Vector2()
const hit = new Vector3()

function worldAt(x: number, y: number, camera: PerspectiveCamera, w: number, h: number) {
  ndc.set((x / w) * 2 - 1, -(y / h) * 2 + 1)
  ray.setFromCamera(ndc, camera)
  return ray.ray.intersectPlane(plane, hit) ? hit : null
}

/** Mouse/trackpad input on the WebGL canvas: rotate, zoom, pick, and Pipeline drag & drop. */
export function Interaction() {
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera) as PerspectiveCamera

  useEffect(() => {
    const el = gl.domElement
    sim.toWorld = (x, y) => {
      const p = worldAt(x, y, camera, el.clientWidth, el.clientHeight)
      return p ? p.clone() : null
    }
    let down: { x: number; y: number; moved: boolean } | null = null
    let lastX = 0
    let lastY = 0

    const onDown = (e: PointerEvent) => {
      const s = getState()
      if (s.booting || s.autopilot) return
      el.setPointerCapture(e.pointerId)
      down = { x: e.clientX, y: e.clientY, moved: false }
      lastX = e.clientX
      lastY = e.clientY
      if (s.view === 'pipeline' && sim.hover >= 0) {
        const c = s.clients[sim.hover]
        if (c.stage !== 'won' && c.stage !== 'lost') {
          sim.drag = sim.hover
          const ov = sim.override[sim.drag]
          ov.pos.copy(sim.pos[sim.drag])
          gsap.to(ov, { active: 1, duration: 0.2 })
          play('click')
        }
      }
    }
    const onMove = (e: PointerEvent) => {
      sim.pointer.x = e.clientX
      sim.pointer.y = e.clientY
      sim.pointer.inside = true
      if (!down) return
      const dx = e.clientX - lastX
      const dy = e.clientY - lastY
      lastX = e.clientX
      lastY = e.clientY
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) down.moved = true
      const s = getState()
      if (sim.drag >= 0) {
        const p = worldAt(e.clientX, e.clientY, camera, el.clientWidth, el.clientHeight)
        if (p) sim.override[sim.drag].pos.set(p.x, 0, p.z)
        return
      }
      if (s.view === 'pipeline' || s.view === 'focus') return
      cam.userAz -= dx * 0.0042
      cam.userPolar = Math.max(-0.9, Math.min(0.7, cam.userPolar - dy * 0.0032))
    }
    const onUp = (e: PointerEvent) => {
      const s = getState()
      if (sim.drag >= 0) {
        const i = sim.drag
        sim.drag = -1
        dropPlanet(i, sim.override[i].pos.clone())
      } else if (down && !down.moved) {
        if (s.view === 'world' && sim.globeHover >= 0) selectClient(s.clients[sim.globeHover].id)
        else if (s.view === 'galaxy' && sim.hover >= 0) {
          const c = s.clients[sim.hover]
          if (s.selectedId !== c.id) selectClient(c.id)
        }
      }
      down = null
      try {
        el.releasePointerCapture(e.pointerId)
      } catch {
        /* pointer already released */
      }
    }
    const onDbl = () => {
      const s = getState()
      if (s.booting || s.autopilot) return
      if (s.view === 'galaxy' && sim.hover >= 0) selectClient(s.clients[sim.hover].id)
      else if (s.view === 'pipeline' && sim.hover >= 0) {
        setView('galaxy')
        setTimeout(() => selectClient(s.clients[sim.hover >= 0 ? sim.hover : 0].id), 50)
      } else if (s.selectedId) closePanel()
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      if (getState().booting) return
      cam.userZoom = Math.max(0.42, Math.min(1.9, cam.userZoom * Math.exp(e.deltaY * 0.0012)))
    }
    const onLeave = () => (sim.pointer.inside = false)
    el.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('dblclick', onDbl)
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('pointerleave', onLeave)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('dblclick', onDbl)
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('pointerleave', onLeave)
    }
  }, [gl, camera])

  // drag feedback: ring glow, gravitational lens, lost-zone glow
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05) * time.scale
    const i = sim.drag
    let ring = -1
    let lost = 0
    if (i >= 0 && getState().view === 'pipeline') {
      const p = sim.override[i].pos
      if (p.distanceTo(LOST_POS) < 7.5) lost = 1
      else ring = ringIndex(stageForRadius(Math.hypot(p.x, p.z)))
      const sc = sim.screen[i]
      fx.lens.x = sc.x / sim.width
      fx.lens.y = 1 - sc.y / sim.height
      fx.lens.strength = damp(fx.lens.strength, 1, 6, dt)
    } else if (!getState().autopilot || i < 0) {
      if (i < 0) fx.lens.strength = damp(fx.lens.strength, 0, 6, dt)
    }
    if (i >= 0 || fx.ringGlow.some((g) => g > 0.001))
      for (let k = 0; k < 5; k++) fx.ringGlow[k] = damp(fx.ringGlow[k], k === ring ? 1 : 0, 8, dt)
    if (i >= 0) fx.lostGlow = damp(fx.lostGlow, lost * 0.6, 6, dt)
  })

  return null
}
