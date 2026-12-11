import { gsap } from 'gsap'
import { useEffect, useRef } from 'react'

/** Numbers never just appear: every change rolls with an eased count. */
export function CountUp({
  value,
  format,
  duration = 1.6,
  className,
  from,
  instant,
}: {
  value: number
  format: (v: number) => string
  duration?: number
  className?: string
  from?: number
  instant?: boolean
}) {
  const el = useRef<HTMLSpanElement>(null)
  const state = useRef({ v: from ?? 0 })
  const fmt = useRef(format)
  fmt.current = format
  useEffect(() => {
    const s = state.current
    if (instant) {
      gsap.killTweensOf(s)
      s.v = value
      if (el.current) el.current.textContent = fmt.current(value)
      return
    }
    const tw = gsap.to(s, {
      v: value,
      duration,
      ease: 'expo.out',
      onUpdate: () => {
        if (el.current) el.current.textContent = fmt.current(s.v)
      },
    })
    return () => {
      tw.kill()
    }
  }, [value, duration, instant])
  return (
    <span ref={el} className={className}>
      {format(state.current.v)}
    </span>
  )
}
