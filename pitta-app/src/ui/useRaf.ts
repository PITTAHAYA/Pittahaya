import { useEffect, useRef } from 'react'

/** Run a callback every animation frame without re-rendering. */
export function useRaf(cb: (dt: number) => void) {
  const fn = useRef(cb)
  fn.current = cb
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      fn.current(Math.min(0.05, (now - last) / 1000))
      last = now
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
}
