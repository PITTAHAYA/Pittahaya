import { useEffect, useRef } from 'react'
import { play } from '../lib/audio'
import { bus } from '../lib/bus'
import { actor, sim } from '../lib/sim'
import { useStore } from '../store/useStore'

interface P {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  hue: number
  sat: number
}

/**
 * The cursor is the actor in every recording: a glowing ring that magnetically wraps
 * buttons and planets and leaves a faint particle trail.
 */
export function Cursor() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const cv = ref.current!
    const ctx = cv.getContext('2d')!
    let dpr = Math.min(2, window.devicePixelRatio || 1)
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1)
      cv.width = window.innerWidth * dpr
      cv.height = window.innerHeight * dpr
    }
    resize()
    window.addEventListener('resize', resize)

    const ring = { x: -100, y: -100, w: 26, h: 26, r: 13, a: 0 }
    const parts: P[] = []
    const ripples: { x: number; y: number; t: number }[] = []
    let last = performance.now()
    let lastX = -100
    let lastY = -100
    let lastEl: Element | null = null
    let pressed = 0
    let raf = 0

    const onDown = (e: PointerEvent) => {
      ripples.push({ x: e.clientX, y: e.clientY, t: 0 })
      pressed = 1
    }
    const onUp = () => (pressed = 0)
    const onMove = (e: PointerEvent) => {
      sim.pointer.x = e.clientX
      sim.pointer.y = e.clientY
      sim.pointer.inside = true
    }
    const offGhost = bus.on('ghostClick', ({ x, y }: { x: number; y: number }) => {
      ripples.push({ x, y, t: 0 })
      pressed = 1
      setTimeout(() => (pressed = 0), 140)
    })
    const onLeave = () => (sim.pointer.inside = false)
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointermove', onMove)
    document.addEventListener('pointerleave', onLeave)

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const s = useStore.getState()
      const a = actor()
      const visible = sim.ghost.active || sim.pointer.inside
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, cv.width, cv.height)

      // magnetic target
      let tx = a.x
      let ty = a.y
      let tw = 26
      let th = 26
      let tr = 13
      let snapped = false
      const el = visible ? document.elementFromPoint(a.x, a.y) : null
      const mag = el?.closest('[data-magnetic]') ?? null
      if (mag) {
        const rc = mag.getBoundingClientRect()
        const pad = 7
        tx = rc.left + rc.width / 2 + (a.x - (rc.left + rc.width / 2)) * 0.12
        ty = rc.top + rc.height / 2 + (a.y - (rc.top + rc.height / 2)) * 0.12
        tw = rc.width + pad * 2
        th = rc.height + pad * 2
        const br = parseFloat(getComputedStyle(mag).borderRadius) || 10
        tr = Math.min(th / 2, br + pad)
        snapped = true
      } else if (s.view === 'world' && sim.globeHover >= 0) {
        const g = sim.globe[sim.globeHover]
        tx = g.x
        ty = g.y
        tw = th = 34
        tr = 17
        snapped = true
      } else if (sim.moonHover >= 0) {
        const m = sim.moons[sim.moonHover]
        tx = m.x
        ty = m.y
        tw = th = 30
        tr = 15
        snapped = true
      } else if (sim.hover >= 0 && sim.drag < 0) {
        const p = sim.screen[sim.hover]
        const r = Math.max(14, Math.min(140, p.r + 10))
        tx = p.x
        ty = p.y
        tw = th = r * 2
        tr = r
        snapped = true
      }
      if (mag !== lastEl) {
        if (mag) play('tick', { throttle: 40 })
        lastEl = mag
      }

      const k = 1 - Math.exp(-dt * (snapped ? 16 : 26))
      ring.x += (tx - ring.x) * k
      ring.y += (ty - ring.y) * k
      ring.w += (tw - ring.w) * k
      ring.h += (th - ring.h) * k
      ring.r += (tr - ring.r) * k
      ring.a += ((visible ? 1 : 0) - ring.a) * k

      // trail particles
      const speed = Math.hypot(a.x - lastX, a.y - lastY)
      const emit = visible ? Math.min(6, speed * 0.12) : 0
      for (let i = 0; i < emit; i++) {
        const f = Math.random()
        parts.push({
          x: lastX + (a.x - lastX) * f + (Math.random() - 0.5) * 3,
          y: lastY + (a.y - lastY) * f + (Math.random() - 0.5) * 3,
          vx: (Math.random() - 0.5) * 24,
          vy: (Math.random() - 0.5) * 24 - 8,
          life: 0,
          max: 0.5 + Math.random() * 0.5,
          size: 0.8 + Math.random() * 1.6,
          hue: Math.random() < 0.7 ? 330 : 186,
          sat: 100,
        })
      }
      // dragged planet: luminous comet trail in the client's colour
      if (sim.drag >= 0) {
        const p = sim.screen[sim.drag]
        const c = s.clients[sim.drag]
        for (let i = 0; i < 5; i++)
          parts.push({
            x: p.x + (Math.random() - 0.5) * p.r,
            y: p.y + (Math.random() - 0.5) * p.r,
            vx: (Math.random() - 0.5) * 30,
            vy: (Math.random() - 0.5) * 30,
            life: 0,
            max: 0.6 + Math.random() * 0.7,
            size: 1.5 + Math.random() * 3.5,
            hue: c?.hue ?? 330,
            sat: 90,
          })
      }
      lastX = a.x
      lastY = a.y
      if (parts.length > 420) parts.splice(0, parts.length - 420)

      ctx.globalCompositeOperation = 'lighter'
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]
        p.life += dt
        if (p.life > p.max) {
          parts.splice(i, 1)
          continue
        }
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.vx *= 0.96
        p.vy *= 0.96
        const t = 1 - p.life / p.max
        ctx.fillStyle = `hsla(${p.hue}, ${p.sat}%, 70%, ${t * 0.55})`
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size * t + 0.3, 0, Math.PI * 2)
        ctx.fill()
      }

      for (let i = ripples.length - 1; i >= 0; i--) {
        const r = ripples[i]
        r.t += dt
        if (r.t > 0.6) {
          ripples.splice(i, 1)
          continue
        }
        const e = 1 - Math.pow(1 - r.t / 0.6, 3)
        ctx.strokeStyle = `rgba(255, 120, 190, ${(1 - e) * 0.8})`
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(r.x, r.y, 6 + e * 46, 0, Math.PI * 2)
        ctx.stroke()
      }

      // ring
      if (ring.a > 0.01) {
        const scale = pressed ? 0.86 : 1
        const w = ring.w * scale
        const h = ring.h * scale
        const x = ring.x - w / 2
        const y = ring.y - h / 2
        const rr = Math.min(ring.r * scale, w / 2, h / 2)
        ctx.globalCompositeOperation = 'lighter'
        ctx.shadowColor = 'rgba(255, 79, 163, 0.9)'
        ctx.shadowBlur = 18
        ctx.strokeStyle = `rgba(255, 210, 235, ${0.9 * ring.a})`
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.roundRect(x, y, w, h, rr)
        ctx.stroke()
        if (snapped) {
          ctx.fillStyle = `rgba(255, 79, 163, ${0.07 * ring.a})`
          ctx.fill()
        }
        ctx.shadowBlur = 10
        ctx.shadowColor = 'rgba(61, 245, 255, 0.9)'
        ctx.fillStyle = `rgba(255,255,255,${ring.a})`
        ctx.beginPath()
        ctx.arc(a.x, a.y, snapped ? 2 : 2.6, 0, Math.PI * 2)
        ctx.fill()
        ctx.shadowBlur = 0
      }
      ctx.globalCompositeOperation = 'source-over'
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      offGhost()
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerleave', onLeave)
    }
  }, [])

  return <canvas ref={ref} className="cursor-layer" />
}
