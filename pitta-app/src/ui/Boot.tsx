import { needsAttention } from '../lib/metrics'
import { LIVE, liveTotals } from '../live/bridge'
import { gsap } from 'gsap'
import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { USER } from '../data/clients'
import { tr, useLang, useT } from '../i18n'
import { ASSETS } from '../lib/assets'
import { play, startDrone } from '../lib/audio'
import { director } from '../lib/director'
import { fx } from '../lib/fx'
import { isReady } from '../lib/metrics'
import { wait } from '../lib/time'
import { useStore } from '../store/useStore'
import { useTypewriter } from './useTypewriter'

export const bootControl = { skip: () => {}, done: Promise.resolve() as Promise<void> }

function resetFx() {
  gsap.killTweensOf(fx)
  Object.assign(fx, { boot: 0, bootPulse: 0, bootForm: 0, bootShatter: 0, bootVisible: 0, flatten: 0, world: 0, focus: 0, dof: 0, focusPlanet: 0 })
}

/**
 * Boot sequence (0–4s hook): pink seed pulses → explodes into the NEBULA wordmark →
 * the wordmark shatters while the camera flies into the galaxy.
 */
export function Boot({ ready }: { ready: boolean }) {
  const booting = useStore((s) => s.booting)
  const bootRun = useStore((s) => s.bootRun)
  const hasIntro = useStore((s) => !!s.assets.intro)
  const recording = useStore((s) => s.recording)
  const [line, setLine] = useState(false)
  const [video, setVideo] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const t = useT()
  const lang = useLang()
  // the greeting is a snapshot taken at boot, so closing a deal later never retypes it
  const liveCount = useStore((s) => (LIVE ? s.clients.length : 0))
  const greeting = useMemo(() => {
    const cl = useStore.getState().clients
    if (LIVE) {
      const h = new Date().getHours(), es = lang === 'es'
      const hi = es ? (h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches') : (h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening')
      const fresh = liveTotals.fresh, cold = needsAttention(cl).length
      const parts: string[] = []
      if (fresh) parts.push(es ? `${fresh} ${fresh === 1 ? 'lead nuevo' : 'leads nuevos'}` : `${fresh} new ${fresh === 1 ? 'lead' : 'leads'}`)
      if (cold) parts.push(es ? `${cold} ${cold === 1 ? 'cliente necesita' : 'clientes necesitan'} tu atención` : `${cold} ${cold === 1 ? 'client needs' : 'clients need'} you`)
      return `${hi}, ${USER.first}. ` + (parts.length ? parts.join(' · ') + '.' : es ? 'Todo en orden. Yo vigilo.' : 'All clear. I\'m watching.')
    }
    const ready = cl.filter(isReady).length
    return tr(lang).greeting(USER.first, ready)
  }, [bootRun, lang, liveCount])
  const { shown, done } = useTypewriter(greeting, { cps: 34, run: `${bootRun}-${line}`, enabled: line })

  useEffect(() => {
    if (!booting || !ready) return
    const ctrl = new AbortController()
    const signal = ctrl.signal
    let resolveDone: () => void = () => {}
    bootControl.done = new Promise((r) => (resolveDone = r))

    let disposed = false
    const finish = (instant: boolean) => {
      if (disposed) return
      setVideo(false)
      if (instant) {
        gsap.killTweensOf(fx)
        fx.bootVisible = 0
        fx.bootShatter = 1
        gsap.to(fx, { boot: 1, duration: 0.8, ease: 'power2.out' })
        director.home(0.9)
      }
      useStore.getState().set({ booting: false })
      startDrone()
      setLine(true)
      setTimeout(() => setLine(false), 7000)
      resolveDone()
    }

    bootControl.skip = () => ctrl.abort()

    const run = async () => {
      // the 30-second reel uses a tighter intro and skips the cold-open video
      const fast = useStore.getState().demoMode === 'reel'
      const T = fast
        ? { pre: 80, seed: 650, form: 1.05, formWait: 1150, line: 250, shatter: 1.3, boot: 1.6, fly: 1.85, flyWait: 1350, tail: 300 }
        : { pre: 250, seed: 1050, form: 1.5, formWait: 1750, line: 600, shatter: 1.7, boot: 2.2, fly: 2.5, flyWait: 1900, tail: 500 }
      resetFx()
      director.bootStart()
      setLine(false)
      if (hasIntro && videoRef.current && !fast) {
        setVideo(true)
        const v = videoRef.current
        v.currentTime = 0
        // Si el navegador bloquea el video (Safari/celular), seguimos sin él; nunca esperar para siempre.
        const played = await v.play().then(() => true).catch(() => false)
        if (played) await new Promise<void>((res, rej) => {
          v.onended = () => res()
          const cap = setTimeout(res, (Number.isFinite(v.duration) && v.duration > 0 ? v.duration * 1000 : 9000) + 1500)
          v.onerror = () => { clearTimeout(cap); res() }
          signal.addEventListener('abort', () => { clearTimeout(cap); rej(new DOMException('aborted', 'AbortError')) })
        })
        gsap.to(v, { opacity: 0, duration: 0.4 })
        await wait(350, signal)
        setVideo(false)
      }
      await wait(T.pre, signal)
      // the seed
      play('boot')
      gsap.to(fx, { bootVisible: 1, duration: 0.25 })
      gsap.fromTo(fx, { bootPulse: 0 }, { bootPulse: 1, duration: 0.32, repeat: 3, yoyo: true, ease: 'sine.inOut' })
      await wait(T.seed, signal)
      // explosion → wordmark
      play('whoosh', { rate: 1.2 })
      play('sparkle')
      gsap.to(fx, { bootForm: 1, duration: T.form, ease: 'power2.out' })
      setTimeout(() => !signal.aborted && setLine(true), T.line)
      await wait(T.formWait, signal)
      // shatter + fly into the galaxy
      play('shatter')
      gsap.to(fx, { bootShatter: 1, duration: T.shatter, ease: 'power2.in' })
      gsap.to(fx, { boot: 1, duration: T.boot, delay: 0.2, ease: 'power2.inOut' })
      director.bootFly(T.fly)
      await wait(T.flyWait, signal)
      gsap.to(fx, { bootVisible: 0, duration: 0.35 })
      await wait(T.tail, signal)
      finish(false)
    }
    run().catch(() => finish(true))
    return () => {
      disposed = true
      ctrl.abort()
    }
  }, [booting, ready, bootRun, hasIntro])

  return (
    <>
      {hasIntro && (
        <video ref={videoRef} className={`intro-video ${video ? 'on' : ''}`} src={ASSETS.intro} muted playsInline preload="auto" />
      )}
      <div className={`boot-black ${booting && !ready ? 'on' : ''}`} />
      <AnimatePresence>
        {line && (
          <motion.div className="greeting" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8, filter: 'blur(6px)', transition: { duration: 1 } }}>
            <span className="greeting-dot" />
            <span>
              {shown}
              {!done && <span className="caret" />}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
      {booting && ready && !recording && (
        <button className="skip" data-magnetic onClick={() => bootControl.skip()}>
          {t.skipIntro} <kbd>{t.spaceKey}</kbd>
        </button>
      )}
    </>
  )
}
