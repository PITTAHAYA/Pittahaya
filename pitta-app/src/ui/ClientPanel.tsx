import { LIVE, liveLeads } from '../live/bridge'
import { hydrateClient, openLiveFile, uploadLiveFiles } from '../live/hydrate'
import { gsap } from 'gsap'
import { Flip } from 'gsap/Flip'
import { AnimatePresence, motion } from 'framer-motion'
import Lenis from 'lenis'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Client } from '../data/types'
import { STAGE_ORDER } from '../data/types'
import { closeDeal, closePanel } from '../lib/actions'
import { play } from '../lib/audio'
import { bus } from '../lib/bus'
import { fmtMoney } from '../lib/format'
import { fmtDate, fmtDays, fmtDue, stageLabel, useLang, useT } from '../i18n'
import { cx } from '../i18n/content'
import { engagementOf, healthReasons, healthStatus } from '../lib/health'
import { reasonText } from '../i18n/health'
import { buildContext, contextReasons, splitDraft, streamFollowUp, wordCount, type AiMode, type FLang, type Tone } from '../lib/followup'
import { wait } from '../lib/time'
import type { ActivityKind } from '../data/types'
import { HealthChip } from './CrmUI'
import { sim } from '../lib/sim'
import { useStore, type PanelTab } from '../store/useStore'
import { KIND_COLOR } from '../three/Moons'
import { Avatar } from './Avatar'
import { CountUp } from './CountUp'
import { useTypewriter } from './useTypewriter'

gsap.registerPlugin(Flip)

const TABS: { id: PanelTab; label: 'tabOverview' | 'tabTimeline' | 'tabTasks' | 'tabEmails' | 'tabNotes' | 'tabFiles' }[] = [
  { id: 'overview', label: 'tabOverview' },
  { id: 'timeline', label: 'tabTimeline' },
  { id: 'tasks', label: 'tabTasks' },
  { id: 'emails', label: 'tabEmails' },
  { id: 'notes', label: 'tabNotes' },
  { id: 'files', label: 'tabFiles' },
]

export function ClientPanel() {
  const selectedId = useStore((s) => s.selectedId)
  const client = useStore((s) => s.clients.find((c) => c.id === s.selectedId))
  return (
    <AnimatePresence>
      {selectedId && client && (
        <motion.aside
          key={selectedId}
          className="panel glass"
          initial={{ x: '108%', opacity: 0, rotateY: -8 }}
          animate={{ x: 0, opacity: 1, rotateY: 0 }}
          exit={{ x: '108%', opacity: 0, rotateY: -6, transition: { duration: 0.55, ease: [0.7, 0, 0.84, 0] } }}
          transition={{ type: 'spring', stiffness: 120, damping: 20, mass: 1, delay: 0.55 }}
        >
          <PanelBody client={client} />
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

export function EngagementRing({ value }: { value: number }) {
  const r = 26
  const C = 2 * Math.PI * r
  return (
    <div className="eng-ring">
      <svg viewBox="0 0 64 64" width="64" height="64">
        <defs>
          <linearGradient id="engGrad" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0" stopColor="#3DF5FF" />
            <stop offset="1" stopColor="#FF4FA3" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="5" />
        <motion.circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="url(#engGrad)"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={C}
          initial={{ strokeDashoffset: C }}
          animate={{ strokeDashoffset: C * (1 - value / 100) }}
          transition={{ duration: 1.8, delay: 0.9, ease: [0.16, 1, 0.3, 1] }}
          transform="rotate(-90 32 32)"
        />
      </svg>
      <CountUp className="eng-value mono" value={value} format={(v) => `${Math.round(v)}`} duration={1.8} />
    </div>
  )
}

function PanelBody({ client: c }: { client: Client }) {
  const tab = useStore((s) => s.panelTab)
  const set = useStore((s) => s.set)
  const indicator = useRef<HTMLDivElement>(null)
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const t = useT()
  const lang = useLang()

  useLayoutEffect(() => {
    const ind = indicator.current
    const btn = tabRefs.current[tab]
    if (!ind || !btn || ind.parentElement === btn) return
    const st = Flip.getState(ind)
    btn.appendChild(ind)
    Flip.from(st, { duration: 0.55, ease: 'expo.out', absolute: true })
  }, [tab])

  useEffect(() => {
    if (!scroller.current || !content.current) return
    const lenis = new Lenis({ wrapper: scroller.current, content: content.current, lerp: 0.09, smoothWheel: true })
    let raf = 0
    const loop = (t: number) => {
      lenis.raf(t)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    const off = bus.on('panelScrollTop', () => lenis.scrollTo(0, { immediate: true }))
    return () => {
      cancelAnimationFrame(raf)
      off()
      lenis.destroy()
    }
  }, [])

  useEffect(() => { if (LIVE) hydrateClient(c.id) }, [c.id])
  const stageIdx = STAGE_ORDER.indexOf(c.stage)

  return (
    <>
      <div className="panel-head">
        <button className="close-btn" data-magnetic data-autopilot="close-panel" onClick={() => closePanel()} aria-label={t.close}>
          <svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
        <div className="panel-crud">
          <button className="mini-btn" data-magnetic data-testid="edit-client" onClick={() => set({ modal: { kind: 'edit', id: c.id } })}>
            {t.edit}
          </button>
          <button className="mini-btn danger" data-magnetic data-testid="delete-client" onClick={() => set({ modal: { kind: 'delete', id: c.id } })}>
            {t.delete}
          </button>
        </div>
        <div className="panel-id">
          <motion.div initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.75, type: 'spring', stiffness: 200, damping: 14 }}>
            <Avatar client={c} size={76} ring />
          </motion.div>
          <div>
            <motion.div className="panel-name serif" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.8, duration: 0.7 }}>
              {c.name}
            </motion.div>
            <motion.div className="panel-role" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.9, duration: 0.7 }}>
              {cx.role(c, lang)} · {c.company}
            </motion.div>
            <div className="panel-tags">
              <span className={`stage-chip st-${c.stage}`}>{stageLabel(c.stage, lang)}</span>
              <HealthChip c={c} score />
              {c.tags.map((tag) => (
                <span key={tag} className="tag">{cx.tag(tag, lang)}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="panel-stats">
          <div>
            <div className="kpi-label">{t.dealValue}</div>
            <CountUp className="panel-value mono gold" value={c.value} format={(v) => fmtMoney(v)} duration={2} />
          </div>
          <div className="eng-wrap">
            <div className="kpi-label">{t.engagementCap}</div>
            <EngagementRing value={engagementOf(c)} />
          </div>
        </div>
        <div className="stage-track">
          {STAGE_ORDER.map((s, i) => (
            <div key={s} className={`stage-seg ${i <= stageIdx ? 'lit' : ''} ${i === stageIdx ? 'now' : ''}`}>
              <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: i <= stageIdx ? 1 : 0 }} transition={{ delay: 1 + i * 0.12, duration: 0.6 }} />
              <span>{stageLabel(s, lang)}</span>
            </div>
          ))}
        </div>
        <div className="tabs">
          {TABS.map((tb) => (
            <button
              key={tb.id}
              ref={(el) => (tabRefs.current[tb.id] = el)}
              className={`tab ${tab === tb.id ? 'active' : ''}`}
              data-magnetic
              data-autopilot={`tab-${tb.id}`}
              onClick={() => {
                play('tick')
                set({ panelTab: tb.id })
                bus.emit('panelScrollTop')
              }}
            >
              {t[tb.label]}
              {tb.id === 'emails' && <span className="tab-count">{c.emails.length}</span>}
              {tb.id === 'tasks' && c.tasks.some((x) => !x.done) && <span className="tab-count">{c.tasks.filter((x) => !x.done).length}</span>}
              {tb.id === 'overview' && <div ref={indicator} className="tab-indicator" />}
            </button>
          ))}
        </div>
      </div>
      <div className="panel-scroll" ref={scroller}>
        <div ref={content}>
          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -8, filter: 'blur(4px)' }} transition={{ duration: 0.32 }}>
              {tab === 'overview' && <Overview c={c} />}
              {tab === 'timeline' && <Timeline c={c} />}
              {tab === 'tasks' && <Tasks c={c} />}
              {tab === 'emails' && <Emails c={c} />}
              {tab === 'notes' && <Notes c={c} />}
              {tab === 'files' && <Files c={c} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </>
  )
}

function HealthAlert({ c }: { c: Client }) {
  const t = useT()
  const lang = useLang()
  const set = useStore((s) => s.set)
  if (c.stage === 'won' || c.stage === 'lost' || healthStatus(c) === 'healthy') return null
  const st = healthStatus(c)
  return (
    <motion.div className={`health-alert h-${st}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} data-testid="health-alert">
      <div className="insight-head">
        <span className="spark">✦</span> {t.alertsTitle} · {t[st]}
      </div>
      <ul>
        {healthReasons(c).map((r, i) => (
          <li key={i}>{reasonText(r, lang)}</li>
        ))}
      </ul>
      <button
        className="btn-primary"
        data-magnetic
        data-testid="write-followup"
        onClick={() => {
          play('click')
          set({ panelTab: 'emails', composeFor: c.id, composeRun: useStore.getState().composeRun + 1 })
        }}
      >
        <span className="spark">✦</span> {t.writeFollowUp}
      </button>
    </motion.div>
  )
}

function Insight({ c }: { c: Client }) {
  const set = useStore((s) => s.set)
  const [dismissed, setDismissed] = useState(false)
  const t = useT()
  const lang = useLang()
  const insight = cx.insight(c, lang)
  const reel = useStore((s) => s.demoMode === 'reel')
  const { shown, done } = useTypewriter(insight.text, reel ? { cps: 90, delay: 450, run: `${c.id}-${lang}` } : { cps: 48, delay: 1500, run: `${c.id}-${lang}` })
  if (dismissed) return null
  return (
    <div className="insight">
      <div className="insight-glow" />
      <div className="insight-head">
        <span className="spark">✦</span> {t.aiInsight}
      </div>
      <p className="insight-text">
        {shown}
        {!done && <span className="caret" />}
      </p>
      <motion.div className="insight-actions" initial={{ opacity: 0, y: 6 }} animate={{ opacity: done ? 1 : 0, y: done ? 0 : 6 }}>
        <button
          className="btn-primary"
          data-magnetic
          data-autopilot="draft"
          onClick={() => {
            play('click')
            const st = useStore.getState()
            set({ panelTab: 'emails', composeFor: c.id, composeRun: st.composeRun + 1 })
          }}
        >
          <span className="spark">✦</span> {insight.cta}
        </button>
        <button className="btn-ghost" data-magnetic onClick={() => setDismissed(true)}>
          {t.notNow}
        </button>
      </motion.div>
    </div>
  )
}


/** Finanzas reales del cliente + lectura de PITTA (sin plantillas inventadas). */
function LiveFinance({ c }: { c: Client }) {
  const lang = useLang()
  const es = lang === 'es'
  const set = useStore((s) => s.set)
  const toast = useStore((s) => s.toast)
  const l = liveLeads.get(c.id) || {}
  const value = Number(l.deal_value) || 0, paid = Number(l.amount_paid) || 0, due = Math.max(0, value - paid)
  const cur = l.currency || (l.country === 'ca' ? 'CAD' : 'USD')
  const reasons = healthReasons(c).map((r) => reasonText(r, lang))
  const read = c.stage === 'won'
    ? (due > 0 ? (es ? `Ganado. Faltan ${fmtMoney(due)} ${cur} por cobrar${l.payment_due ? ' (vence ' + l.payment_due + ')' : ''}.` : `Won. ${fmtMoney(due)} ${cur} still to collect.`) : (es ? 'Ganado y cobrado completo. Buen momento para pedir una referencia.' : 'Won and fully paid. Great moment to ask for a referral.'))
    : reasons.length ? reasons.join(' · ') : (es ? `Sin alertas. Último contacto ${fmtDays(c.lastContactDays, lang)}.` : `No alerts. Last contact ${fmtDays(c.lastContactDays, lang)}.`)
  const pay = async () => {
    const v = prompt(es ? `¿Cuánto cobraste? (saldo ${fmtMoney(due)} ${cur})` : `Amount received? (balance ${fmtMoney(due)} ${cur})`, String(due || ''))
    const n = Number(String(v || '').replace(/[^0-9.]/g, ''))
    if (!n) return
    const total = paid + n
    try {
      const { crm } = await import('../live/bridge')
      await crm({ action: 'lead', id: c.id }, 'PATCH', { amount_paid: total, payment_status: total >= value && value > 0 ? 'paid' : 'partial' })
      liveLeads.set(c.id, { ...l, amount_paid: total }); import('../live/fiscal').then((f) => f.loadFiscal())
      useStore.getState().addNote(c.id, (es ? 'Pago registrado: ' : 'Payment logged: ') + fmtMoney(n) + ' ' + cur)
      toast((es ? '✓ Pago registrado · ' : '✓ Payment logged · ') + fmtMoney(n), 'gold')
    } catch (e) { toast('⚠ ' + String((e as Error).message).slice(0, 80), 'red') }
  }
  const rows: [string, string, string?][] = [
    [es ? 'Valor' : 'Value', value ? `${fmtMoney(value)} ${cur}` : '—'],
    [es ? 'Cobrado' : 'Paid', `${fmtMoney(paid)} ${cur}`, 'gold'],
    [es ? 'Saldo' : 'Balance', `${fmtMoney(due)} ${cur}`, due > 0 ? 'pink' : ''],
    [es ? 'Estado de pago' : 'Payment', String(l.payment_status || '—')],
  ]
  return (
    <div className="insight">
      <div className="insight-glow" />
      <div className="insight-head"><span className="spark">✦</span> PITTA</div>
      <p className="insight-text">{read}</p>
      <div className="stat-grid" style={{ marginTop: 12 }}>
        {rows.map(([k, v, tone]) => (
          <div key={k} className="stat"><div className="stat-k">{k}</div><div className={`stat-v ${tone === 'gold' ? 'gold' : ''}`} style={tone === 'pink' ? { color: '#FF4FA3' } : undefined}>{v}</div></div>
        ))}
      </div>
      <div className="insight-actions" style={{ opacity: 1 }}>
        <button className="btn-primary" data-magnetic onClick={() => { play('click'); set({ panelTab: 'emails', composeFor: c.id, composeRun: useStore.getState().composeRun + 1 }) }}>
          <span className="spark">✦</span> {es ? 'Redactar seguimiento' : 'Draft follow-up'}
        </button>
        {due > 0 && c.stage === 'won' && <button className="btn-ghost" data-magnetic onClick={pay}>{es ? 'Registrar pago' : 'Log payment'}</button>}
        <button className="btn-ghost" data-magnetic onClick={() => import('../pz/data').then((d) => { d.openClient(c.id); d.useP.setState({ compose: { id: c.id, intent: 'inv' } }) })}>{es ? 'Factura' : 'Invoice'}</button>
        <button className="btn-ghost" data-magnetic onClick={() => import('../pz/data').then((d) => d.openClient(c.id))}>{es ? 'Ficha 360' : 'Full file'}</button>
      </div>
    </div>
  )
}

function Overview({ c }: { c: Client }) {
  const t = useT()
  const lang = useLang()
  const stats = [
    [t.lastContact, fmtDays(c.lastContactDays, lang)],
    [t.nextTask, c.taskKey || c.nextTask !== '—' ? cx.task(c.taskKey, c.nextTask, lang) : t.noTasks],
    [t.due, c.dueIn < 0 ? t.overdueBy(-c.dueIn) : fmtDue(c.dueIn ?? 0, lang)],
    [t.location, `${cx.city(c.city, lang)}, ${cx.country(c.country, lang)}`],
    [t.project, cx.projectTitle(c, lang)],
    [t.email, c.email],
  ]
  return (
    <div className="overview">
      <HealthAlert c={c} />
      {LIVE ? <LiveFinance c={c} /> : <Insight c={c} />}
      <div className="stat-grid">
        {stats.map(([k, v], i) => (
          <motion.div key={i} className="stat" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9 + i * 0.06 }}>
            <div className="stat-k">{k}</div>
            <div className="stat-v">{v}</div>
          </motion.div>
        ))}
      </div>
      {c.stage !== 'won' && c.stage !== 'lost' && (
        <button className="btn-gold" data-magnetic onClick={() => closeDeal(c.id)}>
          {t.closeThisDeal} <span className="mono">{fmtMoney(c.value, true)}</span>
        </button>
      )}
      <div className="recent">
        <div className="kpi-label">{t.latest}</div>
        {c.timeline.slice(0, 3).map((e) => (
          <div key={e.id} className="recent-row">
            <i style={{ background: KIND_COLOR[e.kind] }} />
            <span>{cx.event(c, e, lang).title}</span>
            <span className="dim mono">{fmtDate(e.daysAgo, lang)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function Timeline({ c }: { c: Client }) {
  const t = useT()
  const lang = useLang()
  return (
    <div className="timeline">
      <LogActivity c={c} />
      <div className="timeline-hint">{t.timelineHint(c.first)}</div>
      {c.timeline.map((e, i) => {
        const ev = cx.event(c, e, lang)
        return (
        <motion.div
          key={e.id}
          className="tl-row"
          initial={{ opacity: 0, x: 18 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: i * 0.05 }}
          onMouseEnter={() => (sim.moonHover = i)}
        >
          <div className="tl-dot" style={{ background: KIND_COLOR[e.kind], boxShadow: `0 0 14px ${KIND_COLOR[e.kind]}` }} />
          <div className="tl-body">
            <div className="tl-title">{ev.title}</div>
            <div className="tl-detail">{ev.detail}</div>
          </div>
          <div className="tl-date mono">{fmtDate(e.daysAgo, lang)}</div>
        </motion.div>
        )
      })}
    </div>
  )
}

function LogActivity({ c }: { c: Client }) {
  const t = useT()
  const [kind, setKind] = useState<ActivityKind>('call')
  const [note, setNote] = useState('')
  const log = useStore((s) => s.logActivity)
  const toast = useStore((s) => s.toast)
  const label = { call: t.actCall, email: t.actEmail, meeting: t.actMeeting }
  return (
    <div className="log-activity" data-testid="log-activity">
      <div className="kpi-label">{t.logActivity}</div>
      <div className="seg small">
        {(['call', 'email', 'meeting'] as const).map((k) => (
          <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)} data-kind={k}>
            {label[k]}
          </button>
        ))}
      </div>
      <div className="log-row">
        <input value={note} maxLength={160} placeholder={t.actNotePh} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.nextElementSibling as HTMLButtonElement)?.click()} />
        <button
          className="btn-primary"
          data-magnetic
          data-testid="log-submit"
          onClick={() => {
            log(c.id, kind, note.trim())
            setNote('')
            play('chime', { volume: 0.2, rate: 1.4 })
            bus.emit('pulse', 0.7)
            toast(t.activityToast(label[kind], c.first), 'cyan')
          }}
        >
          {t.logActivity}
        </button>
      </div>
    </div>
  )
}

function Tasks({ c }: { c: Client }) {
  const t = useT()
  const lang = useLang()
  const addTask = useStore((s) => s.addTask)
  const toggleTask = useStore((s) => s.toggleTask)
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('2')
  const [err, setErr] = useState(false)
  const submit = () => {
    const d = Number(due)
    if (!title.trim() || !Number.isFinite(d)) return setErr(true)
    addTask(c.id, title, Math.round(d))
    setTitle('')
    setErr(false)
    play('chime', { volume: 0.15, rate: 1.6 })
  }
  const list = [...c.tasks].sort((a, b) => Number(a.done) - Number(b.done) || a.due - b.due)
  return (
    <div className="tasks" data-testid="tasks">
      <div className={`task-new ${err ? 'bad' : ''}`}>
        <input value={title} placeholder={t.newTask} onChange={(e) => (setTitle(e.target.value), setErr(false))} onKeyDown={(e) => e.key === 'Enter' && submit()} data-testid="task-title" />
        <input className="task-due mono" type="number" min={-30} max={365} value={due} title={t.dueInDays} aria-label={t.dueInDays} onChange={(e) => setDue(e.target.value)} />
        <button className="btn-primary" onClick={submit} data-testid="task-add">
          {t.addTask}
        </button>
      </div>
      {list.length === 0 && <div className="kpi-sub">{t.noTasks}</div>}
      <AnimatePresence initial={false}>
        {list.map((k) => (
          <motion.label key={k.id} layout className={`task ${k.done ? 'done' : ''} ${!k.done && k.due < 0 ? 'overdue' : ''}`} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
            <input type="checkbox" checked={k.done} onChange={() => (toggleTask(c.id, k.id), play('tick'))} />
            <span className="task-title">{k.tpl ? cx.task(k.tpl, k.title, lang) : k.title}</span>
            <span className="task-meta mono">{k.done ? fmtDays(k.doneDaysAgo ?? 0, lang) : k.due < 0 ? t.overdueBy(-k.due) : fmtDue(k.due, lang)}</span>
          </motion.label>
        ))}
      </AnimatePresence>
    </div>
  )
}

function Composer({ c }: { c: Client }) {
  const run = useStore((s) => s.composeRun)
  const addEmail = useStore((s) => s.addEmail)
  const set = useStore((s) => s.set)
  const toast = useStore((s) => s.toast)
  const showMode = useStore((s) => s.showAiMode)
  const t = useT()
  const appLang = useLang()
  const autopilot = useStore((s) => s.autopilot)
  const reel = useStore((s) => s.demoMode === 'reel')
  const scripted = autopilot || reel
  const [lang, setLang] = useState<FLang>(appLang)
  const [tone, setTone] = useState<Tone>('warm')
  const [regen, setRegen] = useState(0)
  const [text, setText] = useState('')
  const [done, setDone] = useState(false)
  const [mode, setMode] = useState<AiMode | null>(null)
  const [edit, setEdit] = useState<{ subject: string; body: string } | null>(null)
  const [sent, setSent] = useState(false)

  useEffect(() => {
    // the scripted demos keep their hand-written draft, typed at their own pace
    const ctrl = new AbortController()
    setText('')
    setDone(false)
    setEdit(null)
    if (scripted) {
      const d = cx.draft(c, appLang)
      const full = `${appLang === 'es' ? 'Asunto' : 'Subject'}: ${d.subject}\n\n${d.body}`
      const cps = reel ? 175 : 100
      let i = 0
      ;(async () => {
        await wait(reel ? 300 : 600, ctrl.signal)
        while (i < full.length) {
          i = Math.min(full.length, i + Math.max(1, Math.round(cps / 60)))
          setText(full.slice(0, i))
          await wait(1000 / 60, ctrl.signal)
        }
        setMode('local')
        setDone(true)
      })().catch(() => undefined)
      return () => ctrl.abort()
    }
    const s = useStore.getState()
    const ctx = buildContext(c, {
      project: cx.project(c, lang),
      activities: c.timeline.slice(0, 4).map((e) => { const ev = cx.event(c, e, lang); return `${ev.title} — ${ev.detail} (${e.daysAgo}d ago)` }),
      notes: c.notes.slice(0, 3).map((n) => cx.note(c, n, lang)),
    })
    streamFollowUp(ctx, { lang, tone, reasons: contextReasons(c), signal: ctrl.signal, pace: (ms) => wait(ms, ctrl.signal) }, (full) => setText(full))
      .then((m) => {
        setMode(m)
        setDone(true)
      })
      .catch(() => undefined)
    void s
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, regen, lang, tone, scripted])

  const draft = edit ?? splitDraft(text)
  const words = wordCount(draft.body)
  return (
    <motion.div className={`composer ${sent ? 'sent' : ''}`} initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 160, damping: 20 }} data-testid="composer">
      <div className="composer-head">
        <span className="spark">✦</span> {t.aiDraft} <span className="dim">{t.to(c.email)}</span>
        {!done && <span className="streaming">{t.streaming}</span>}
        {done && mode && showMode && (
          <span className={`ai-mode ${mode}`} data-testid="ai-mode" data-mode={mode}>
            {mode === 'real' ? t.modeReal : t.modeLocal}
            <button onClick={() => set({ showAiMode: false })} aria-label={t.hideMode} title={t.hideMode}>×</button>
          </span>
        )}
      </div>
      {!scripted && (
        <div className="composer-opts">
          <div className="seg small" aria-label={t.langLabel}>
            {(['es', 'en'] as const).map((l) => (
              <button key={l} className={lang === l ? 'on' : ''} disabled={!done} onClick={() => setLang(l)}>
                {l === 'es' ? 'Español' : 'English'}
              </button>
            ))}
          </div>
          <div className="seg small" aria-label={t.toneLabel}>
            {(['warm', 'pro', 'direct'] as const).map((k) => (
              <button key={k} className={tone === k ? 'on' : ''} disabled={!done} onClick={() => setTone(k)} data-tone={k}>
                {k === 'warm' ? t.toneWarm : k === 'pro' ? t.tonePro : t.toneDirect}
              </button>
            ))}
          </div>
        </div>
      )}
      {done && !scripted ? (
        <>
          <input className="composer-subject edit" value={draft.subject} aria-label={t.subject} onChange={(e) => setEdit({ ...draft, subject: e.target.value })} />
          <textarea className="composer-body edit" value={draft.body} onChange={(e) => setEdit({ ...draft, body: e.target.value })} data-testid="composer-body" />
          <div className={`word-count mono ${words > 120 ? 'over' : ''}`}>{words} / 120</div>
        </>
      ) : (
        <>
          <div className="composer-subject">{draft.subject || '\u00a0'}</div>
          <pre className="composer-body">
            {draft.body}
            {!done && <span className="caret" />}
          </pre>
        </>
      )}
      <motion.div className="composer-actions" animate={{ opacity: done ? 1 : 0.3 }}>
        <button
          className="btn-primary"
          data-magnetic
          data-autopilot="send"
          data-testid="send-followup"
          disabled={!done || sent || !draft.body.trim()}
          onClick={() => {
            setSent(true)
            play('whooshSoft', { rate: 1.3 })
            play('chime', { volume: 0.2, rate: 1.4 })
            setTimeout(() => {
              const pristine = scripted
              addEmail(c.id, { from: 'us', author: 'Juan Moscoso', subject: draft.subject, body: draft.body, daysAgo: 0, tpl: pristine ? cx.draftKind(c) : undefined })
              set({ composeFor: null })
              toast(t.sentToast(c.first), 'cyan')
              bus.emit('pulse', 0.8)
            }, 650)
          }}
        >
          {t.send}
          <svg viewBox="0 0 24 24" width="16" height="16"><path d="M4 12l16-8-6 16-2-7z" fill="currentColor" /></svg>
        </button>
        <button className="btn-ghost" data-magnetic disabled={!done} onClick={() => setRegen((r) => r + 1)} data-testid="regen">
          {t.regenerate}
        </button>
        <button className="btn-ghost" data-magnetic onClick={() => set({ composeFor: null })}>
          {t.discard}
        </button>
      </motion.div>
    </motion.div>
  )
}

function Emails({ c }: { c: Client }) {
  const composeFor = useStore((s) => s.composeFor)
  const set = useStore((s) => s.set)
  const [open, setOpen] = useState<string>(c.emails[c.emails.length - 1]?.id)
  const t = useT()
  const lang = useLang()
  return (
    <div className="emails">
      {composeFor === c.id && <Composer c={c} />}
      {composeFor !== c.id && (
        <button
          className="btn-primary compose-btn"
          data-magnetic
          onClick={() => set({ composeFor: c.id, composeRun: useStore.getState().composeRun + 1 })}
        >
          <span className="spark">✦</span> {t.draftWithAI}
        </button>
      )}
      {[...c.emails].reverse().map((m) => {
        const mail = cx.email(c, m, lang)
        return (
        <div key={m.id} className={`mail ${m.from} ${open === m.id ? 'open' : ''}`} onClick={() => setOpen(open === m.id ? '' : m.id)} data-magnetic>
          <div className="mail-head">
            <span className="mail-from">{m.from === 'us' ? t.you : m.author}</span>
            <span className="mail-date mono">{fmtDate(m.daysAgo, lang)}</span>
          </div>
          <div className="mail-subject">{mail.subject}</div>
          <AnimatePresence initial={false}>
            {open === m.id && (
              <motion.pre className="mail-body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                {mail.body}
              </motion.pre>
            )}
          </AnimatePresence>
        </div>
        )
      })}
    </div>
  )
}

function Notes({ c }: { c: Client }) {
  const addNote = useStore((s) => s.addNote)
  const [text, setText] = useState('')
  const t = useT()
  const lang = useLang()
  const submit = () => {
    if (!text.trim()) return
    addNote(c.id, text.trim())
    setText('')
    play('chime', { volume: 0.15, rate: 1.6 })
  }
  return (
    <div className="notes">
      <div className="note-input">
        <textarea
          value={text}
          placeholder={t.notePlaceholder(c.first)}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit()
          }}
        />
        <button className="btn-primary" data-magnetic onClick={submit} disabled={!text.trim()}>
          {t.addNote} <kbd>⌘↵</kbd>
        </button>
      </div>
      <AnimatePresence initial={false}>
        {c.notes.map((n) => (
          <motion.div key={n.id} className="note" layout initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
            <p>{cx.note(c, n, lang)}</p>
            <div className="note-meta">
              {n.author} · {fmtDays(n.daysAgo, lang)}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

const FILE_ICON: Record<string, string> = { pdf: 'PDF', fig: 'FIG', key: 'KEY', img: 'IMG', doc: 'DOC' }

function Files({ c }: { c: Client }) {
  const set = useStore((s) => s.set)
  const lang = useLang()
  const toast = useStore((s) => s.toast)
  const upload = async (fl: FileList | null) => {
    if (!fl || !fl.length) return
    try { await uploadLiveFiles(c.id, fl); toast((lang === 'es' ? '✓ Guardado en la bóveda · ' : '✓ Saved to vault · ') + fl.length, 'gold') }
    catch (e) { toast('⚠ ' + String((e as Error).message).slice(0, 80), 'red') }
  }
  return (
    <div className="files">
      {LIVE && (
        <label className="file" data-magnetic style={{ cursor: 'pointer' }}>
          <input type="file" multiple hidden onChange={(e) => upload(e.target.files)} />
          <div className="file-thumb" style={{ ['--h' as string]: c.hue }}><span>＋</span></div>
          <div className="file-name">{lang === 'es' ? 'Subir archivo' : 'Upload file'}</div>
          <div className="file-meta mono">PDF · DOC · IMG · 20 MB</div>
        </label>
      )}
      {LIVE && !c.files.length && <div className="dim" style={{ gridColumn: '1/-1', fontSize: 12 }}>{lang === 'es' ? 'Sin archivos todavía. Contratos, facturas y propuestas viven aquí, privados.' : 'No files yet.'}</div>}
      {c.files.map((f, i) => (
        <motion.button
          key={f.id}
          className={`file kind-${f.kind}`}
          data-magnetic
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: i * 0.06 }}
          onClick={() => {
            play('click')
            if (LIVE) openLiveFile(c.id, f.id)
            else set({ filePreview: { clientId: c.id, fileId: f.id } })
          }}
        >
          <div className="file-thumb" style={{ ['--h' as string]: c.hue + i * 25 }}>
            <span>{FILE_ICON[f.kind]}</span>
          </div>
          <div className="file-name">{f.name}</div>
          <div className="file-meta mono">
            {f.size} · {fmtDate(f.daysAgo, lang)}
          </div>
        </motion.button>
      ))}
    </div>
  )
}
