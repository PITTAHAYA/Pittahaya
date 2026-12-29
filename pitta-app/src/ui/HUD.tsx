import { PZ_NAV } from '../pz/Layer'
import { useP } from '../pz/data'
import { liveLeads, liveTotals } from '../live/bridge'
import { useFiscal } from '../live/fiscal'
import { gsap } from 'gsap'
import { Flip } from 'gsap/Flip'
import { AnimatePresence, motion } from 'framer-motion'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { COMPANY, HQ, USER } from '../data/clients'
import { cx } from '../i18n/content'
import { stageLabel, toggleLang, useLang, useT } from '../i18n'
import { replayBoot, setView, showAtRisk } from '../lib/actions'
import { play, setMuted } from '../lib/audio'
import { ASSETS } from '../lib/assets'
import { fmtMoney } from '../lib/format'
import { kpis, pipelineValue } from '../lib/metrics'
import { filterClients } from '../lib/filters'
import { AlertsCard, FilterBar } from './CrmUI'
import { HEALTH_COLOR } from '../three/Globe'
import { sim } from '../lib/sim'
import { useStore, type View } from '../store/useStore'
import { Avatar } from './Avatar'
import { CountUp } from './CountUp'
import { useRaf } from './useRaf'

gsap.registerPlugin(Flip)

const MODES: { id: View; label: 'galaxy' | 'pipeline' | 'world' | 'today'; key: string }[] = [
  { id: 'galaxy', label: 'galaxy', key: 'G' },
  { id: 'pipeline', label: 'pipeline', key: 'P' },
  { id: 'focus', label: 'today', key: 'T' },
]

function ModeSwitch() {
  const t = useT()
  const view = useStore((s) => s.view)
  const indicator = useRef<HTMLDivElement>(null)
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({})
  useLayoutEffect(() => {
    const ind = indicator.current
    const btn = buttons.current[view]
    if (!ind || !btn || ind.parentElement === btn) return
    const state = Flip.getState(ind)
    btn.appendChild(ind)
    Flip.from(state, { duration: 0.7, ease: 'expo.out', absolute: true })
  }, [view])
  const pzView = useP((s) => s.view)
  // En PITTA OS: Mundo (galaxia), Pipeline y Hoy son vistas del universo; el resto son secciones del sistema.
  return (
    <div className="mode-switch glass live">
      {MODES.map((m) => (
        <button
          key={m.id}
          ref={(el) => (buttons.current[m.id] = el)}
          className={`mode-btn ${view === m.id && pzView === 'world' ? 'active' : ''}`}
          data-magnetic
          data-autopilot={`mode-${m.id}`}
          onClick={() => {
            play('click')
            useP.setState({ view: 'world', selected: null })
            setView(m.id)
          }}
        >
          <span className="mode-label">{m.id === 'galaxy' ? 'Mundo' : m.id === 'focus' ? 'Hoy' : t[m.label]}</span>
          {m.id === 'galaxy' && <div ref={indicator} className="mode-indicator" />}
        </button>
      ))}
      <span className="mode-sep" />
      {PZ_NAV.map((n) => (
        <button key={n.id} className={`mode-btn ${pzView === n.id ? 'active pz-on' : ''}`} data-magnetic onClick={() => { play('click'); useP.setState({ view: pzView === n.id ? 'world' : n.id, selected: null }) }}>
          <span className="mode-label">{n.label}</span>
        </button>
      ))}
    </div>
  )
}

function TopBar() {
  const muted = useStore((s) => s.muted)
  const set = useStore((s) => s.set)
  const hasLogo = useStore((s) => !!s.assets.logo)
  const t = useT()
  const lang = useLang()
  return (
    <div className="topbar">
      <button className="brand" data-magnetic onClick={() => replayBoot()} title={t.replayIntro}>
        {hasLogo ? <img className="brand-logo" src={ASSETS.logo} alt="" /> : <span className="brand-mark" />}
        <span className="brand-word serif">PITTA</span>
        <span className="brand-by">{t.byPittahaya}</span>
      </button>
      <ModeSwitch />
      <div className="top-right">
        <button className="icon-btn glass new-btn" data-magnetic data-testid="new-client" onClick={() => set({ modal: { kind: 'create' } })} title={`${t.newClient} (N)`} aria-label={t.newClient}>
          <svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" /></svg>
        </button>
        <button className="search-pill glass" data-magnetic data-autopilot="search" onClick={() => set({ paletteOpen: true })}>
          <svg viewBox="0 0 24 24" width="16" height="16">
            <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M16 16l4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span>{t.search}</span>
          <kbd>⌘K</kbd>
        </button>
        <button
          className="icon-btn glass mute-btn"
          data-magnetic
          onClick={() => {
            setMuted(!muted)
            set({ muted: !muted })
          }}
          title={t.muteTitle}
        >
          {muted ? (
            <svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" /><path d="M17 9l4 6M21 9l-4 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" /><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          )}
        </button>
        <button
          className="lang-btn glass"
          data-magnetic
          data-autopilot="lang"
          onClick={() => {
            play('click')
            toggleLang()
          }}
          title={t.langTitle}
          aria-label={t.langTitle}
        >
          <span className={lang === 'en' ? 'on' : ''}>EN</span>
          <span className={lang === 'es' ? 'on' : ''}>ES</span>
        </button>
        <button className="icon-btn glass help-btn" data-magnetic onClick={() => set({ modal: { kind: 'help' } })} title={`${t.help} (?)`} aria-label={t.help}>
          <span className="mono">?</span>
        </button>
        <button className="icon-btn glass" data-magnetic onClick={() => useP.setState({ view: 'finance' })} title={(lang === 'es' ? 'Tesoro' : 'Treasury') + ' ($)'} aria-label="Tesoro" style={{ color: '#f5c77e' }}>
            <span className="mono" style={{ fontSize: 16 }}>$</span>
          </button>
        <div className="user-chip glass">
          <Avatar client={{ id: 'juan', hue: 335, name: USER.name, initial: 'J' }} size={30} />
          <div>
            <div className="user-name">{USER.first}</div>
            <div className="user-co">{COMPANY}</div>
          </div>
        </div>
      </div>
    </div>
  )
}


/** Por cobrar (real) en lugar del pulso decorativo. */
function OwedCard() {
  const lang = useLang(); const es = lang === 'es'
  const countries = useFiscal((s) => s.countries)
  const owed = countries.reduce((a, c) => a + c.outstanding, 0)
  const tax = countries.filter((c) => c.threshold > 0).sort((a, b) => b.thresholdPct - a.thresholdPct)[0]
  return (
    <button className="kpi glass" data-magnetic onClick={() => useP.setState({ view: 'finance' })} style={{ textAlign: 'left', cursor: 'pointer' }}>
      <div className="kpi-label"><span className="live-dot" /> {es ? 'POR COBRAR' : 'RECEIVABLE'}</div>
      <CountUp className="kpi-value mono" value={owed} format={(v) => fmtMoney(v)} duration={0.9} />
      <div className="kpi-sub">{tax ? `${tax.flag} ${tax.taxName}: ${tax.thresholdPct}% ${es ? 'del umbral' : 'of threshold'}` : es ? 'Abrir Tesoro →' : 'Open Treasury →'}</div>
    </button>
  )
}

function LiveKpis() {
  const lang = useLang(); const es = lang === 'es'
  const clients = useStore((s) => s.clients)
  const countries = useFiscal((s) => s.countries)
  const tot = (k: 'revenueThisMonth' | 'yearRevenue' | 'pipelineValue') => countries.reduce((a, c) => a + c[k], 0)
  const open = [...liveLeads.values()].filter((l) => !['won', 'lost'].includes(l.status)).length
  const n = liveTotals.won + liveTotals.lost, rate = n ? (liveTotals.won / n) * 100 : 0
  const k = kpis(clients)
  const t = useT()
  return (
    <div className="kpi-col left">
      <button className="kpi glass kpi-revenue" data-revenue-target data-magnetic onClick={() => useP.setState({ view: 'finance' })} style={{ textAlign: 'left', cursor: 'pointer' }}>
        <div className="kpi-label">{es ? 'COBRADO · 30 DÍAS' : 'COLLECTED · 30 DAYS'}</div>
        <CountUp className="kpi-value gold mono" value={tot('revenueThisMonth')} format={(v) => fmtMoney(v)} duration={1.2} />
        <div className="kpi-sub">{es ? 'En el año' : 'This year'} <span className="mono">{fmtMoney(tot('yearRevenue'), true)}</span></div>
      </button>
      <div className="kpi glass">
        <div className="kpi-label">{es ? 'EN NEGOCIACIÓN' : 'PIPELINE'}</div>
        <CountUp className="kpi-value mono" value={tot('pipelineValue')} format={(v) => fmtMoney(v)} duration={0.9} />
        <div className="kpi-sub">{open} {es ? 'abiertos' : 'open'}</div>
      </div>
      <div className="kpi glass">
        <div className="kpi-label">{t.winRate}</div>
        <CountUp className="kpi-value mono" value={rate} format={(v) => (n ? `${v.toFixed(0)}%` : '—')} />
        <div className="kpi-sub">{liveTotals.won} {es ? 'ganados' : 'won'} · {liveTotals.lost} {es ? 'perdidos' : 'lost'}</div>
      </div>
      <button className="kpi glass kpi-risk" data-magnetic onClick={() => showAtRisk()}>
        <div className="kpi-label"><span className="risk-dot" /> {t.clientsAtRisk}</div>
        <div className="kpi-row">
          <CountUp className="kpi-value mono red" value={k.atRisk} format={(v) => `${Math.round(v)}`} duration={0.8} />
          <CountUp className="kpi-side mono" value={k.exposed} format={(v) => t.exposed(fmtMoney(v, true))} duration={0.8} />
        </div>
        <div className="kpi-sub">{t.coolingCount(k.cooling)}</div>
      </button>
    </div>
  )
}

function KpiColumn() {
  return <LiveKpis />
}


function RightColumn() {
  return (
    <div className="kpi-col right">
      <OwedCard />
      <AlertsCard />
    </div>
  )
}

function CoreLabel() {
  const t = useT()
  const clients = useStore((s) => s.clients)
  const view = useStore((s) => s.view)
  const selected = useStore((s) => s.selectedId)
  const booting = useStore((s) => s.booting)
  const ref = useRef<HTMLDivElement>(null)
  useRaf(() => {
    if (ref.current) ref.current.style.transform = `translate(${sim.core.x}px, ${sim.core.y}px)`
  })
  const visible = !booting && (view === 'galaxy' || view === 'pipeline') && !selected
  return (
    <div ref={ref} className={`core-label ${visible ? '' : 'hidden'} ${view === 'pipeline' ? 'pipeline' : ''}`}>
      <div className="core-inner">
        <div className="core-cap">{view === 'pipeline' ? t.coreDrop : t.corePipeline}</div>
        <CountUp className="core-value mono gold" value={pipelineValue(clients)} format={(v) => fmtMoney(v, true)} duration={2.2} />
      </div>
    </div>
  )
}

function PipelineOverlay() {
  const t = useT()
  useLang()
  const view = useStore((s) => s.view)
  const refs = useRef<(HTMLDivElement | null)[]>([])
  const lost = useRef<HTMLDivElement>(null)
  useRaf(() => {
    sim.ringLabels.forEach((p, i) => {
      const el = refs.current[i]
      if (el) el.style.transform = `translate(${p.x}px, ${p.y}px)`
    })
    if (lost.current) lost.current.style.transform = `translate(${sim.lostZone.x}px, ${sim.lostZone.y}px)`
  })
  const labels = ['lead', 'qualified', 'proposal', 'negotiation'] as const
  return (
    <div className={`pipeline-overlay ${view === 'pipeline' ? 'on' : ''}`}>
      {labels.map((l, i) => (
        <div key={l} ref={(el) => (refs.current[i] = el)} className="ring-label">
          <span>{stageLabel(l)}</span>
        </div>
      ))}
      <div ref={lost} className="lost-label">
        <span>{t.lost}</span>
        <small>{t.dragHere}</small>
      </div>
      <div className="pipeline-hint glass">
        <b>{t.pipelineHintBold}</b>
        {t.pipelineHint}
      </div>
    </div>
  )
}

function WorldOverlay() {
  const t = useT()
  const view = useStore((s) => s.view)
  const clients = useStore((s) => s.clients)
  const hq = useRef<HTMLDivElement>(null)
  useRaf(() => {
    if (!hq.current) return
    hq.current.style.transform = `translate(${sim.hq.x}px, ${sim.hq.y}px)`
    hq.current.style.opacity = sim.hq.visible ? '1' : '0'
  })
  const filters = useStore((s) => s.filters)
  const shown = useMemo(() => filterClients(clients, filters).filter((c) => c.stage !== 'lost'), [clients, filters])
  const countries = useMemo(() => new Set(shown.map((c) => c.country)).size, [shown])
  const total = shown.reduce((s, c) => s + c.value, 0)
  return (
    <div className={`world-overlay ${view === 'world' ? 'on' : ''}`}>
      <div className="world-title">
        <div className="eyebrow">{t.worldEyebrow}</div>
        <div className="serif world-h">
          {t.worldTitle(shown.length, countries)}
        </div>
        <div className="world-sub mono">
          {t.worldSub(fmtMoney(total, true), cx.city(HQ.city))}
        </div>
        <div className="legend">
          {(['healthy', 'cooling', 'risk', 'won'] as const).map((h) => (
            <span key={h} className="legend-item" style={{ color: HEALTH_COLOR[h] }}>
              <i style={{ background: HEALTH_COLOR[h], boxShadow: `0 0 10px ${HEALTH_COLOR[h]}` }} />
              {h === 'won' ? stageLabel('won') : t[h]}
            </span>
          ))}
        </div>
      </div>
      <div ref={hq} className="hq-label">
        <span>{t.hq(cx.city(HQ.city))}</span>
      </div>
    </div>
  )
}


function Toasts() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div className="toasts">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            className={`toast glass tone-${t.tone ?? 'pink'}`}
            initial={{ opacity: 0, y: 24, scale: 0.94, filter: 'blur(8px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -12, filter: 'blur(6px)' }}
            transition={{ type: 'spring', stiffness: 300, damping: 26, filter: { duration: 0.3, ease: 'easeOut' } }}
          >
            <span className="toast-dot" />
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}


export function HUD() {
  const booting = useStore((s) => s.booting)
  const view = useStore((s) => s.view)
  const selected = useStore((s) => s.selectedId)
  const chrome = !booting
  return (
    <div className={`hud ${chrome ? '' : 'hud-hidden'} view-${view} ${selected ? 'has-panel' : ''}`}>
      <TopBar />
      <FilterBar />
      <KpiColumn />
      <RightColumn />
      <CoreLabel />
      <PipelineOverlay />
      <WorldOverlay />
      <Toasts />
    </div>
  )
}
