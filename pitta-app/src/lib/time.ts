import { gsap } from 'gsap'

/** Global time scale shared by GSAP, the WebGL clock and scripted waits (S = slow motion). */
export const time = { scale: 1, elapsed: 0 }

export function setTimeScale(s: number) {
  time.scale = s
  gsap.globalTimeline.timeScale(s)
}

/** setTimeout that respects slow motion. Resolves early if the signal aborts. */
export function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    let elapsed = 0
    let last = performance.now()
    let raf = 0
    const tick = () => {
      const now = performance.now()
      elapsed += (now - last) * time.scale
      last = now
      if (signal?.aborted) return reject(new DOMException('aborted', 'AbortError'))
      if (elapsed >= ms) return resolve()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    signal?.addEventListener('abort', () => {
      cancelAnimationFrame(raf)
      reject(new DOMException('aborted', 'AbortError'))
    })
  })
}
