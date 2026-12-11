import { useRef } from 'react'
import { MONTHS, NOW, NOW_MONTH } from '../data/clients'
import { returnToNow } from '../lib/actions'
import { play } from '../lib/audio'
import { useStore } from '../store/useStore'
import { monthShort, useLang, useT } from '../i18n'

export const scrub = {
  set(m: number) {
    const s = useStore.getState()
    const clamped = Math.max(0, Math.min(11.98, m))
    if (s.timeMonth === null || Math.floor(clamped) !== Math.floor(s.timeMonth)) play('tick', { rate: 0.8 + clamped / 14 })
    s.set({ timeMonth: clamped, selectedId: null, highlightRisk: false })
  },
}

/** Jan → Dec scrubber. Dragging rewinds the galaxy through the year's deal history. */
export function TimeMachine() {
  const tm = useStore((s) => s.timeMonth)
  const view = useStore((s) => s.view)
  const selected = useStore((s) => s.selectedId)
  const booting = useStore((s) => s.booting)
  const track = useRef<HTMLDivElement>(null)
  const t = useT()
  const lang = useLang()
  const month = tm ?? NOW_MONTH
  const pct = (month / 12) * 100
  const nowPct = (NOW_MONTH / 12) * 100
  const visible = !booting && view === 'galaxy' && !selected

  const toMonth = (x: number) => {
    const r = track.current!.getBoundingClientRect()
    return ((x - r.left) / r.width) * 12
  }

  return (
    <div className={`time-machine ${visible ? '' : 'hidden'} ${tm !== null ? 'active' : ''}`}>
      <div className="tm-head">
        <span className="kpi-label">{t.tmLabel}</span>
        <span className="tm-month mono">
          {monthShort(month, lang)} {NOW.getFullYear()}
          {month > NOW_MONTH + 0.05 && <em>{t.forecast}</em>}
        </span>
        {tm !== null && (
          <button className="ghost-btn small" data-magnetic onClick={returnToNow}>
            {t.backToToday}
          </button>
        )}
      </div>
      <div
        ref={track}
        className="tm-track"
        data-autopilot="tm-track"
        onPointerDown={(e) => {
          ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
          scrub.set(toMonth(e.clientX))
        }}
        onPointerMove={(e) => {
          if (e.buttons & 1) scrub.set(toMonth(e.clientX))
        }}
      >
        <div className="tm-rail" />
        <div className="tm-forecast" style={{ left: `${nowPct}%` }} />
        <div className="tm-fill" style={{ width: `${pct}%` }} />
        <div className="tm-now" style={{ left: `${nowPct}%` }}>
          <span>{t.tmToday}</span>
        </div>
        {MONTHS.map((m, i) => (
          <div key={m} className={`tm-tick ${i <= month ? 'past' : ''}`} style={{ left: `${(i / 12) * 100}%` }}>
            <span>{monthShort(i, lang)}</span>
          </div>
        ))}
        <div className="tm-handle" style={{ left: `${pct}%` }} data-magnetic />
      </div>
    </div>
  )
}
