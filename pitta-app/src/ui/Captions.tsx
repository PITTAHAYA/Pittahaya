import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { bus } from '../lib/bus'
import { time } from '../lib/time'
import { useStore } from '../store/useStore'

/** Reel captions: one bold line at a time, timed to the scripted beats (most Reels are watched muted). */
export function Captions() {
  const enabled = useStore((s) => s.captions)
  const [cap, setCap] = useState<{ id: number; text: string } | null>(null)
  const timer = useRef(0)
  useEffect(
    () =>
      bus.on('caption', (c: { text: string; ms: number } | null) => {
        clearTimeout(timer.current)
        if (!c) return setCap(null)
        const id = Date.now()
        setCap({ id, text: c.text })
        timer.current = window.setTimeout(() => setCap((cur) => (cur?.id === id ? null : cur)), c.ms / time.scale)
      }),
    [],
  )
  return (
    <div className="captions">
      <AnimatePresence mode="wait">
        {enabled && cap && (
          <motion.div
            key={cap.id}
            className="caption"
            initial={{ opacity: 0, y: 26, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, transition: { duration: 0.25 } }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            // captions are fixed strings from the reel script
            dangerouslySetInnerHTML={{ __html: cap.text }}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
