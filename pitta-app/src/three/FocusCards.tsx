import { Html } from '@react-three/drei'
import { AnimatePresence, motion } from 'framer-motion'
import { useMemo, useState } from 'react'
import { Vector3 } from 'three'
import { completeFocusTask } from '../lib/actions'
import { fmtMoney } from '../lib/format'
import { topTasks } from '../lib/metrics'
import { useStore } from '../store/useStore'
import { fmtDue, stageLabel, useLang, useT } from '../i18n'
import { cx } from '../i18n/content'
import { Avatar } from '../ui/Avatar'

const SLOTS: [number, number, number, number][] = [
  [-14.6, 2.2, 13, 0.32],
  [-7.3, 6.4, 15.5, 0.14],
  [0, 1.2, 17, 0],
  [7.3, 6.4, 15.5, -0.14],
  [14.6, 2.2, 13, -0.32],
]

/** Today mode: the five tasks that matter, floating as glass cards in 3D space. */
export function FocusCards() {
  const view = useStore((s) => s.view)
  if (view !== 'focus') return null
  return <FocusDeck />
}

function FocusDeck() {
  const clients = useStore((s) => s.clients)
  const initial = useMemo(() => topTasks(useStore.getState().clients, useStore.getState().tasksDone), [])
  const done = useStore((s) => s.tasksDone)
  const [dissolving, setDissolving] = useState<string[]>([])
  const t = useT()
  const lang = useLang()
  const remaining = initial.filter((c) => !done.includes(c.id))

  return (
    <>
      {initial.map((c0, k) => {
        const c = clients.find((x) => x.id === c0.id) ?? c0
        const [x, y, z, ry] = SLOTS[k]
        const gone = done.includes(c.id)
        return (
          <Html key={c.id} transform distanceFactor={7.2} position={[x, y, z]} rotation={[0, ry, 0]} zIndexRange={[20, 0]}>
            <AnimatePresence>
              {!gone && (
                <motion.div
                  className="focus-card glass"
                  data-autopilot={`task-${k}`}
                  initial={{ opacity: 0, y: 60, rotateX: 30, filter: 'blur(10px)' }}
                  animate={{ opacity: 1, y: [0, -8, 0], rotateX: 0, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, scale: 1.15, filter: 'blur(22px)', transition: { duration: 0.9, ease: [0.2, 0.7, 0.2, 1] } }}
                  transition={{ opacity: { duration: 0.8, delay: 0.5 + k * 0.12 }, rotateX: { duration: 1, delay: 0.5 + k * 0.12 }, filter: { duration: 0.8, delay: 0.5 + k * 0.12 }, y: { duration: 5 + k, repeat: Infinity, ease: 'easeInOut' } }}
                  style={{ ['--card-hue' as string]: c.hue }}
                >
                  <div className="focus-rank">0{k + 1}</div>
                  <div className="focus-head">
                    <Avatar client={c} size={44} />
                    <div>
                      <div className="focus-name">{c.name}</div>
                      <div className="focus-co">{c.company}</div>
                    </div>
                  </div>
                  <div className="focus-task">{cx.task(c.taskKey, c.nextTask, lang)}</div>
                  <div className="focus-meta">
                    <span className="mono gold">{fmtMoney(c.value, true)}</span>
                    <span>{stageLabel(c.stage, lang)}</span>
                    <span className={c.dueIn === 0 ? 'due-today' : ''}>{fmtDue(c.dueIn ?? 0, lang)}</span>
                  </div>
                  <button
                    className={`focus-check ${dissolving.includes(c.id) ? 'checked' : ''}`}
                    data-magnetic
                    data-autopilot={`check-${k}`}
                    onClick={() => {
                      if (dissolving.includes(c.id)) return
                      setDissolving((d) => [...d, c.id])
                      completeFocusTask(c.id, new Vector3(x, y, z))
                    }}
                  >
                    <svg viewBox="0 0 24 24" width="18" height="18">
                      <path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    {t.markDone}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </Html>
        )
      })}
      {remaining.length === 0 && (
        <Html center position={[0, 4, 14]} zIndexRange={[20, 0]}>
          <motion.div className="focus-zero" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 1.2, duration: 1 }}>
            <div className="serif">{t.allClear}</div>
            <div className="mono dim">{t.allClearSub}</div>
          </motion.div>
        </Html>
      )}
    </>
  )
}
