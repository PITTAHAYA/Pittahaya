import { useRef } from 'react'
import { fmtMoney } from '../lib/format'
import { fmtDate, fmtDays, getLang, kindLabel, stageLabel, useLang, useT } from '../i18n'
import { cx } from '../i18n/content'
import { engagementOf } from '../lib/health'
import { HealthChip } from './CrmUI'
import { sim } from '../lib/sim'
import { useStore } from '../store/useStore'
import { Avatar } from './Avatar'
import { useRaf } from './useRaf'

/** Hover card that tracks the hovered planet / globe pillar / timeline moon. */
export function Tooltip() {
  const hoverId = useStore((s) => s.hoverId)
  const clients = useStore((s) => s.clients)
  const view = useStore((s) => s.view)
  const selected = useStore((s) => s.selectedId)
  const ref = useRef<HTMLDivElement>(null)
  const moonRef = useRef<HTMLDivElement>(null)
  const moonText = useRef({ idx: -1, lang: '' })
  const t = useT()
  const lang = useLang()
  const c = clients.find((x) => x.id === hoverId)
  const sel = clients.find((x) => x.id === selected)

  useRaf(() => {
    const el = ref.current
    if (el) {
      let x = -999
      let y = -999
      let r = 0
      if (view === 'world' && sim.globeHover >= 0) {
        const g = sim.globe[sim.globeHover]
        x = g.x
        y = g.y
        r = 10
      } else if (sim.hover >= 0 && sim.drag < 0) {
        const p = sim.screen[sim.hover]
        x = p.x
        y = p.y
        r = Math.min(120, p.r)
      }
      const show = x > -900 && !!c && (!selected || selected !== c.id)
      el.style.opacity = show ? '1' : '0'
      if (show) {
        const w = el.offsetWidth
        const h = el.offsetHeight
        const tx = x + r + 22 + w > window.innerWidth - 16 ? x - r - 22 - w : x + r + 22
        const ty = Math.min(window.innerHeight - h - 16, Math.max(16, y - 30))
        el.style.transform = `translate(${tx}px, ${ty}px)`
      }
    }
    const m = moonRef.current
    if (m) {
      const i = sim.moonHover
      const show = i >= 0 && !!sel
      m.style.opacity = show ? '1' : '0'
      if (show) {
        const p = sim.moons[i]
        m.style.transform = `translate(${p.x + 18}px, ${p.y - 18}px)`
        const l = getLang()
        if ((moonText.current.idx !== i || moonText.current.lang !== l) && sel) {
          moonText.current.idx = i
          moonText.current.lang = l
          const ev = sel.timeline[i]
          if (ev) {
            const tx = cx.event(sel, ev, l)
            m.innerHTML = `<div class="tt-kind">${esc(kindLabel(ev.kind, l).toUpperCase())} · ${esc(fmtDate(ev.daysAgo, l))}</div><div class="tt-title">${esc(tx.title)}</div><div class="tt-detail">${esc(tx.detail)}</div>`
          }
        }
      } else moonText.current.idx = -1
    }
  })

  return (
    <>
      <div ref={ref} className="tooltip glass">
        {c && (
          <>
            <div className="tt-head">
              <Avatar client={c} size={36} />
              <div>
                <div className="tt-name">{c.name}</div>
                <div className="tt-co">{c.company}</div>
              </div>
            </div>
            <div className="tt-grid">
              <span className="mono gold tt-value">{fmtMoney(c.value)}</span>
              <span className={`stage-chip st-${c.stage}`}>{stageLabel(c.stage, lang)}</span>
            </div>
            <div className="tt-row">
              <span>{t.engagement}</span>
              <div className="tt-bar">
                <i style={{ width: `${engagementOf(c)}%` }} />
              </div>
              <span className="mono">{engagementOf(c)}</span>
            </div>
            <div className="tt-row dim">
              {t.lastContactLine(fmtDays(c.lastContactDays, lang), cx.city(c.city, lang))}
            </div>
            <div className="tt-health"><HealthChip c={c} score /></div>
            <div className="tt-hint">{view === 'pipeline' ? t.hintDrag : t.hintClick}</div>
          </>
        )}
      </div>
      <div ref={moonRef} className="tooltip moon-tip glass" />
    </>
  )
}

/** Escape text going into innerHTML (notes the user types end up in the moon tooltip). */
function esc(s: string) {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string)
}
