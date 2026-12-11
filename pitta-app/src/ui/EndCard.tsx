import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef } from 'react'
import { ASSETS } from '../lib/assets'
import { play } from '../lib/audio'
import { sampleText } from '../lib/textPoints'
import { useStore } from '../store/useStore'
import { useT } from '../i18n'

/** "Built by PITTAHAYA" — the wordmark assembles from particles (or plays the supplied end-card video). */
export function EndCard() {
  const on = useStore((s) => s.endCard)
  return <AnimatePresence>{on && <Card />}</AnimatePresence>
}

function Card() {
  const hasVideo = useStore((s) => !!s.assets.endcard)
  const hasLogo = useStore((s) => !!s.assets.logo)
  const ref = useRef<HTMLCanvasElement>(null)
  const strings = useT()

  useEffect(() => {
    play('shatter', { rate: 0.8 })
    setTimeout(() => play('chime', { volume: 0.35 }), 1700)
    if (hasVideo) return
    const cv = ref.current!
    const ctx = cv.getContext('2d')!
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const W = window.innerWidth
    const H = window.innerHeight
    cv.width = W * dpr
    cv.height = H * dpr
    const { points } = sampleText('PITTAHAYA', { font: '400 330px "Instrument Serif"', step: 4, letterSpacing: 24, max: 9000 })
    const scale = W * 0.6
    const cy = H * 0.5
    const parts: { tx: number; ty: number; sx: number; sy: number; d: number; s: number; h: number }[] = []
    for (let i = 0; i < points.length; i += 2) {
      const a = Math.random() * Math.PI * 2
      const r = Math.max(W, H) * (0.6 + Math.random() * 0.6)
      parts.push({
        tx: W / 2 + points[i] * scale,
        ty: cy - points[i + 1] * scale,
        sx: W / 2 + Math.cos(a) * r,
        sy: cy + Math.sin(a) * r,
        d: Math.random() * 0.9,
        s: 0.6 + Math.random() * 1.3,
        h: Math.random(),
      })
    }
    let raf = 0
    const t0 = performance.now()
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const t = (now - t0) / 1000
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)
      ctx.globalCompositeOperation = 'lighter'
      for (const p of parts) {
        const k = Math.min(1, Math.max(0, (t - 0.2 - p.d) / 1.6))
        const e = 1 - Math.pow(1 - k, 4)
        const swirl = (1 - e) * 120
        const x = p.sx + (p.tx - p.sx) * e + Math.sin(t * 2 + p.h * 20) * swirl * 0.3 + Math.sin(t * 1.4 + p.h * 9) * 0.4
        const y = p.sy + (p.ty - p.sy) * e + Math.cos(t * 2 + p.h * 20) * swirl * 0.3 + Math.cos(t * 1.2 + p.h * 7) * 0.4
        const a = 0.25 + 0.75 * e
        ctx.fillStyle = p.h > 0.85 ? `rgba(255,255,255,${a})` : p.h > 0.6 ? `rgba(255,140,200,${a})` : `rgba(255,79,163,${a})`
        ctx.fillRect(x, y, p.s * 1.4, p.s * 1.4)
      }
      ctx.globalCompositeOperation = 'source-over'
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [hasVideo])

  return (
    <motion.div
      className="endcard"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, pointerEvents: 'none', transition: { duration: 0.8 } }}
      transition={{ duration: 0.9 }}
      onClick={() => useStore.getState().set({ endCard: false })}
    >
      {hasVideo ? (
        <video className="endcard-video" src={ASSETS.endcard} autoPlay muted playsInline />
      ) : (
        <>
          <div className="endcard-glow" />
          <canvas ref={ref} className="endcard-canvas" />
          <motion.div className="endcard-by serif" initial={{ opacity: 0, y: 10, letterSpacing: '0.6em' }} animate={{ opacity: 1, y: 0, letterSpacing: '0.32em' }} transition={{ delay: 0.6, duration: 1.6 }}>
            {strings.builtBy}
          </motion.div>
          <motion.div className="endcard-url mono" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 2.3, duration: 1 }}>
            {hasLogo && <img src={ASSETS.logo} alt="" />}
            pittahaya.com
          </motion.div>
          <motion.div className="endcard-sub" initial={{ opacity: 0 }} animate={{ opacity: 0.6 }} transition={{ delay: 3, duration: 1 }}>
            {strings.endSub}
          </motion.div>
        </>
      )}
    </motion.div>
  )
}
