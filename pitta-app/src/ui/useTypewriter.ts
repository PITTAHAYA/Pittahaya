import { useEffect, useState } from 'react'
import { play } from '../lib/audio'
import { time } from '../lib/time'

/** Streams text character by character (respects slow motion). */
export function useTypewriter(text: string, opts: { cps?: number; delay?: number; run?: unknown; sound?: boolean; enabled?: boolean } = {}) {
  const { cps = 55, delay = 0, run, sound = true, enabled = true } = opts
  const [shown, setShown] = useState(enabled ? '' : text)
  const [done, setDone] = useState(!enabled)
  useEffect(() => {
    if (!enabled) {
      setShown(text)
      setDone(true)
      return
    }
    setShown('')
    setDone(false)
    let raf = 0
    let acc = -delay / 1000
    let last = performance.now()
    let n = 0
    const tick = (now: number) => {
      const dt = ((now - last) / 1000) * time.scale
      last = now
      acc += dt
      if (acc > 0) {
        // natural cadence: slower after punctuation
        const target = Math.min(text.length, Math.floor(acc * cps))
        if (target > n) {
          const ch = text[target - 1]
          n = target
          setShown(text.slice(0, n))
          if (sound && n % 3 === 0) play('type', { throttle: 30 })
          if (ch === '.' || ch === ',' || ch === '\n') acc -= ch === '\n' ? 0.12 : 0.08
        }
        if (n >= text.length) {
          setDone(true)
          return
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [text, cps, delay, run, sound, enabled])
  return { shown, done }
}
