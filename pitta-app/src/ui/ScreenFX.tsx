import { gsap } from 'gsap'
import { useEffect, useRef } from 'react'
import { play } from '../lib/audio'
import { bus } from '../lib/bus'
import { fmtMoney } from '../lib/format'
import { sim } from '../lib/sim'
import { time } from '../lib/time'

interface Gold {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  tw: number
  delay: number
}

/** Screen-space supernova layers: white flash, gold rain, and the deal value flying into revenue. */
export function ScreenFX() {
  const cvRef = useRef<HTMLCanvasElement>(null)
  const flash = useRef<HTMLDivElement>(null)
  const num = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const cv = cvRef.current!
    const ctx = cv.getContext('2d')!
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const resize = () => {
      cv.width = window.innerWidth * dpr
      cv.height = window.innerHeight * dpr
    }
    resize()
    window.addEventListener('resize', resize)
    const gold: Gold[] = []
    let raf = 0
    let last = performance.now()

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - last) / 1000) * time.scale
      last = now
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, cv.width, cv.height)
      if (!gold.length) return
      ctx.globalCompositeOperation = 'lighter'
      for (let i = gold.length - 1; i >= 0; i--) {
        const g = gold[i]
        if (g.delay > 0) {
          g.delay -= dt
          continue
        }
        g.life += dt
        if (g.life > g.max || g.y > window.innerHeight + 40) {
          gold.splice(i, 1)
          continue
        }
        g.vy += 520 * dt
        g.vx *= 0.985
        g.vy *= 0.985
        g.x += g.vx * dt
        g.y += g.vy * dt
        const t = 1 - g.life / g.max
        const tw = 0.6 + 0.4 * Math.sin(g.life * g.tw)
        const r = g.size * (0.6 + 0.4 * t)
        const grd = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, r * 2.2)
        grd.addColorStop(0, `rgba(255, 240, 200, ${t * tw})`)
        grd.addColorStop(0.25, `rgba(255, 197, 107, ${t * tw * 0.8})`)
        grd.addColorStop(1, 'rgba(255, 120, 60, 0)')
        ctx.fillStyle = grd
        ctx.beginPath()
        ctx.arc(g.x, g.y, r * 2.2, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
    }
    raf = requestAnimationFrame(frame)

    const off = bus.on('supernova', ({ value }: { value: number }) => {
      const cx = sim.core.x
      const cy = sim.core.y
      // radial burst
      for (let i = 0; i < 420; i++) {
        const a = Math.random() * Math.PI * 2
        const sp = 300 + Math.pow(Math.random(), 0.7) * 1500
        gold.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.75 - 250, life: 0, max: 2.2 + Math.random() * 2, size: 1.2 + Math.random() * 2.6, tw: 6 + Math.random() * 14, delay: Math.random() * 0.12 })
      }
      // rain across the full widescreen
      for (let i = 0; i < 260; i++) {
        gold.push({ x: Math.random() * window.innerWidth, y: -20 - Math.random() * 300, vx: (Math.random() - 0.5) * 40, vy: 80 + Math.random() * 160, life: 0, max: 4.5, size: 0.8 + Math.random() * 2, tw: 4 + Math.random() * 10, delay: 0.35 + Math.random() * 1.4 })
      }
      // flash
      gsap.fromTo(flash.current, { opacity: 0.5 }, { opacity: 0, duration: 0.55, ease: 'power2.out' })
      gsap.to('.hud', { keyframes: [{ x: -6, y: 3 }, { x: 5, y: -4 }, { x: -3, y: 2 }, { x: 2, y: -1 }, { x: 0, y: 0 }], duration: 0.5 })

      // the deal value flies into the revenue counter
      const n = num.current!
      const target = document.querySelector('[data-revenue-target]')?.getBoundingClientRect()
      n.textContent = '+' + fmtMoney(value)
      gsap.killTweensOf(n)
      gsap.set(n, { x: cx, y: cy, xPercent: -50, yPercent: -50, scale: 0.4, opacity: 0 })
      const tl = gsap.timeline()
      tl.to(n, { scale: 1.25, opacity: 1, y: cy - 90, duration: 0.55, ease: 'back.out(2)' })
        .to(n, { scale: 1.1, duration: 0.45, ease: 'sine.inOut' })
        .to(n, {
          x: target ? target.left + target.width / 2 : 160,
          y: target ? target.top + target.height / 2 : 200,
          scale: 0.32,
          duration: 0.85,
          ease: 'expo.in',
          onComplete: () => {
            bus.emit('revenueArrive')
            play('chime')
          },
        })
        .to(n, { opacity: 0, duration: 0.15 })
    })
    return () => {
      off()
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return (
    <>
      <canvas ref={cvRef} className="fx-layer" />
      <div ref={flash} className="flash" />
      <div ref={num} className="fly-number mono" />
    </>
  )
}
