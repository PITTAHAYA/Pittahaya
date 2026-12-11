import { LIVE } from '../live/bridge'
import { AnimatePresence, motion } from 'framer-motion'
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { generateClients, NOW_MONTH } from '../data/clients'
import type { Client, Stage } from '../data/types'
import { monthShort, stageLabel, useLang, useT } from '../i18n'
import { cx } from '../i18n/content'
import { healthLabel, reasonText } from '../i18n/health'
import { STRINGS } from '../i18n/strings'
import { selectClient } from '../lib/actions'
import { play } from '../lib/audio'
import { bus } from '../lib/bus'
import { appDate } from '../lib/clock'
import { countrySummary, filterClients, hasFilters } from '../lib/filters'
import { fmtMoney } from '../lib/format'
import { engagementOf, healthReasons, healthScore, healthStatus } from '../lib/health'
import { isReady, kpis, needsAttention, topByValue } from '../lib/metrics'
import { getState, useStore, type ClientInput } from '../store/useStore'
import { Avatar } from './Avatar'
import { CountUp } from './CountUp'

/* ------------------------------------------------------------------ helpers */

export const COUNTRIES = ['Ecuador', 'Canada', 'USA', 'Mexico', 'Spain', 'Colombia', 'UK'] as const
const CENTROID: Record<string, [number, number]> = {
  Ecuador: [-1.83, -78.18], Canada: [49.0, -100.0], USA: [39.0, -98.0], Mexico: [23.63, -102.55], Spain: [40.46, -3.75], Colombia: [4.57, -74.3], UK: [53.0, -1.8],
}
/** Known city coordinates (from the seed), used to place new clients on the globe. */
const CITY_COORDS: Record<string, [number, number]> = Object.fromEntries(generateClients().map((c) => [c.city.toLowerCase(), [c.lat, c.lng]]))

export function geocode(city: string, country: string): [number, number] {
  const known = CITY_COORDS[city.trim().toLowerCase()]
  if (known) return known
  const c = CENTROID[country] ?? [0, 0]
  // stable small offset so two new clients in the same country don't overlap
  let h = 0
  for (const ch of city) h = (h * 31 + ch.charCodeAt(0)) | 0
  return [c[0] + ((h % 100) / 100) * 1.6 - 0.8, c[1] + (((h >> 8) % 100) / 100) * 1.6 - 0.8]
}

/** Open a client's card on the Emails tab with the AI composer already writing. */
export function openFollowUp(id: string) {
  const s = getState()
  selectClient(id, { tab: 'emails' })
  s.set({ composeFor: id, composeRun: s.composeRun + 1, panelTab: 'emails' })
}

export function HealthChip({ c, score = false }: { c: Client; score?: boolean }) {
  const lang = useLang()
  if (c.stage === 'won' || c.stage === 'lost') return null
  const st = healthStatus(c)
  return (
    <span className={`health-chip h-${st}`} data-health={st}>
      <i />
      {healthLabel(st, lang)}
      {score && <b className="mono">{healthScore(c)}</b>}
    </span>
  )
}

/* ------------------------------------------------------------------ KPIs */

export function PipelineKpi() {
  const t = useT()
  const clients = useStore((s) => s.clients)
  const k = kpis(clients)
  const open = clients.filter((c) => c.stage !== 'won' && c.stage !== 'lost').length
  return (
    <div className="kpi glass" data-kpi="pipeline">
      <div className="kpi-label">{t.pipelineTotal}</div>
      <CountUp className="kpi-value mono" value={k.pipeline} format={(v) => fmtMoney(v)} duration={0.9} />
      <div className="kpi-sub">{t.openDeals(open)}</div>
    </div>
  )
}

export const wonLabel = () => STRINGS[getState().lang].wonThisMonth(monthShort(NOW_MONTH))

/* ------------------------------------------------------------------ Alerts / ranking card */

type AlertTab = 'attention' | 'value' | 'ready'

export function AlertsCard() {
  const t = useT()
  const lang = useLang()
  const clients = useStore((s) => s.clients)
  const filters = useStore((s) => s.filters)
  const [tab, setTab] = useState<AlertTab>('attention')
  const shown = useMemo(() => filterClients(clients, filters), [clients, filters])
  const attention = useMemo(() => needsAttention(shown), [shown])
  const byValue = useMemo(() => topByValue(shown).slice(0, 6), [shown])
  const ready = useMemo(() => shown.filter(isReady), [shown])
  const list = tab === 'attention' ? attention.slice(0, 6) : tab === 'value' ? byValue : ready
  return (
    <div className="kpi glass alerts-card" data-testid="alerts">
      <div className="kpi-label">
        <span className="spark">✦</span> {t.alertsTitle}
      </div>
      <div className="seg">
        {(
          [
            ['attention', `${t.tabAttention}`, attention.length],
            ['value', t.tabTopValue, null],
            ['ready', t.tabReady, ready.length],
          ] as const
        ).map(([id, label, n]) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => (play('tick'), setTab(id))} data-tab={id}>
            {label}
            {n !== null && <span className="seg-n mono">{n}</span>}
          </button>
        ))}
      </div>
      <div className="alert-list">
        <AnimatePresence initial={false} mode="popLayout">
          {list.length === 0 && (
            <motion.div key="empty" className="kpi-sub" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {tab === 'ready' ? t.allClosed : hasFilters(filters) ? t.filteredOut : t.noAlerts}
            </motion.div>
          )}
          {list.map((c) => (
            <motion.div
              key={c.id}
              layout
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ type: 'spring', stiffness: 260, damping: 28 }}
              className="alert-row"
              data-client={c.id}
            >
              <button className="alert-main" data-magnetic onClick={() => selectClient(c.id)}>
                <Avatar client={c} size={30} />
                <div className="ready-text">
                  <div className="ready-name">
                    {c.first} · {c.company}
                  </div>
                  <div className="ready-meta">
                    {tab === 'attention'
                      ? healthReasons(c).map((r) => reasonText(r, lang)).join(' · ')
                      : tab === 'ready'
                        ? t.engaged(engagementOf(c))
                        : `${stageLabel(c.stage, lang)} · ${healthLabel(healthStatus(c), lang)}`}
                  </div>
                </div>
                <span className="mono gold alert-value">{fmtMoney(c.value, true)}</span>
              </button>
              {tab === 'attention' && (
                <button className="alert-ai" data-magnetic title={t.writeFollowUp} aria-label={t.writeFollowUp} onClick={() => openFollowUp(c.id)}>
                  ✦
                </button>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ simulated clock */

export function SimClock() {
  const t = useT()
  const lang = useLang()
  const simDays = useStore((s) => s.simDays)
  const date = appDate().toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  return (
    <div className={`sim-clock ${simDays ? 'moved' : ''}`} data-testid="sim-clock">
      <div className="sim-date">
        <span className="sim-cap">{LIVE ? (lang === 'es' ? 'HOY' : 'TODAY') : t.simDate}</span>
        <motion.span key={date} className="mono" initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
          {date}
          {simDays > 0 && <em> +{simDays}d</em>}
        </motion.span>
      </div>
      {!LIVE && <button data-magnetic onClick={() => advance(1)} title="]">{t.plus1}</button>}
      {!LIVE && <button data-magnetic onClick={() => advance(7)} title="Shift+]">{t.plus7}</button>}
    </div>
  )
}

export function advance(n: number) {
  if (LIVE) return
  const s = getState()
  s.advanceDays(n)
  play('whooshSoft', { rate: 1.5, volume: 0.3 })
  bus.emit('pulse', 0.4)
  s.toast(STRINGS[s.lang].daysJumped(n), 'cyan')
}

/* ------------------------------------------------------------------ filters */

export function FilterBar() {
  const t = useT()
  const lang = useLang()
  const view = useStore((s) => s.view)
  const filters = useStore((s) => s.filters)
  const setFilters = useStore((s) => s.setFilters)
  const clients = useStore((s) => s.clients)
  const visible = view !== 'focus'
  const summary = filters.country ? countrySummary(clients, filters.country) : null
  return (
    <div className={`filter-bar glass ${visible ? '' : 'off'}`} data-testid="filters">
      <select
        aria-label={t.fCountry}
        value={filters.country ?? ''}
        onChange={(e) => {
          setFilters({ country: e.target.value || null })
          play('tick')
        }}
      >
        <option value="">{t.allCountries}</option>
        {COUNTRIES.map((c) => (
          <option key={c} value={c}>
            {cx.country(c, lang)}
          </option>
        ))}
      </select>
      <div className="seg small">
        {([null, 'healthy', 'cooling', 'risk'] as const).map((h) => (
          <button key={h ?? 'all'} className={`${filters.health === h ? 'on' : ''} ${h ? `h-${h}` : ''}`} data-health={h ?? 'all'} onClick={() => (setFilters({ health: h }), play('tick'))}>
            {h && <i className="dot" />}
            {h ? healthLabel(h, lang) : t.allHealth}
          </button>
        ))}
      </div>
      <AnimatePresence>
        {summary && (
          <motion.span className="country-sum mono" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} data-testid="country-summary">
            {cx.country(filters.country!, lang)} · {t.countrySummary(summary.count, fmtMoney(summary.value, true))}
          </motion.span>
        )}
      </AnimatePresence>
      {hasFilters(filters) && (
        <button className="clear" onClick={() => setFilters({ country: null, health: null })}>
          {t.clearFilters}
        </button>
      )}
      <SimClock />
    </div>
  )
}

/* ------------------------------------------------------------------ modals */

export function Modals() {
  const modal = useStore((s) => s.modal)
  const set = useStore((s) => s.set)
  const close = () => set({ modal: null })
  return (
    <AnimatePresence>
      {modal && (
        <motion.div className="modal-backdrop crm-modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && close()}>
          <motion.div
            className="crm-modal glass"
            role="dialog"
            aria-modal="true"
            initial={{ opacity: 0, y: -20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 280, damping: 26 }}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Escape') close()
            }}
          >
            {modal.kind === 'create' && <ClientForm onDone={close} />}
            {modal.kind === 'edit' && <ClientForm id={modal.id} onDone={close} />}
            {modal.kind === 'delete' && <ConfirmDelete id={modal.id} onDone={close} />}
            {modal.kind === 'help' && <HelpPanel />}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

const STAGES: Stage[] = ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost']
type FormState = Omit<ClientInput, 'value' | 'lat' | 'lng'> & { value: string }

export function validateClient(f: FormState) {
  const e: Partial<Record<keyof FormState, 'required' | 'email' | 'value'>> = {}
  if (!f.name.trim()) e.name = 'required'
  if (!f.company.trim()) e.company = 'required'
  if (!f.city.trim()) e.city = 'required'
  if (!f.email.trim()) e.email = 'required'
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) e.email = 'email'
  const v = Number(String(f.value).replace(/[,$\s]/g, ''))
  if (!Number.isFinite(v) || v < 1000 || v > 5_000_000) e.value = 'value'
  return e
}

function ClientForm({ id, onDone }: { id?: string; onDone: () => void }) {
  const t = useT()
  const lang = useLang()
  const existing = useStore((s) => (id ? s.clients.find((c) => c.id === id) : undefined))
  const [f, setF] = useState<FormState>(() =>
    existing
      ? { name: existing.name, company: existing.company, role: existing.role, email: existing.email, city: existing.city, country: existing.country, value: String(existing.value), stage: existing.stage, project: cx.project(existing, lang) }
      : { name: '', company: '', role: '', email: '', city: '', country: 'Ecuador', value: '', stage: 'lead', project: '' },
  )
  const [touched, setTouched] = useState(false)
  const errors = validateClient(f)
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => first.current?.focus(), [])
  const msg = (k: keyof FormState) => {
    const e = touched ? errors[k] : undefined
    return e === 'required' ? t.errRequired : e === 'email' ? t.errEmail : e === 'value' ? t.errValue : null
  }
  const submit = () => {
    setTouched(true)
    if (Object.keys(errors).length) {
      play('bass', { volume: 0.2, rate: 2 })
      return
    }
    const s = getState()
    const value = Number(String(f.value).replace(/[,$\s]/g, ''))
    const [lat, lng] = existing && existing.city === f.city && existing.country === f.country ? [existing.lat, existing.lng] : geocode(f.city, f.country)
    const input: ClientInput = { ...f, value, lat, lng }
    if (existing) {
      const { stage, ...rest } = input
      const projectChanged = f.project !== cx.project(existing, lang)
      s.updateClient(existing.id, projectChanged ? rest : { ...rest, project: existing.project })
      if (stage !== existing.stage) s.moveStage(existing.id, stage)
      s.toast(t.savedToast(f.name), 'cyan')
    } else {
      const newId = s.createClient(input)
      s.toast(t.createdToast(f.name), 'pink')
      play('sparkle')
      setTimeout(() => selectClient(newId), 700)
    }
    play('chime', { volume: 0.18, rate: 1.5 })
    onDone()
  }
  const field = (k: keyof FormState, label: string, props: Record<string, unknown> = {}) => (
    <label className={`field ${msg(k) ? 'bad' : ''}`}>
      <span>{label}</span>
      <input value={f[k] as string} onChange={(e) => setF({ ...f, [k]: e.target.value })} name={k} {...props} />
      {msg(k) && <em>{msg(k)}</em>}
    </label>
  )
  return (
    <form
      className="crm-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <div className="crm-modal-title serif">{existing ? t.editClient : t.newClient}</div>
      <div className="form-grid">
        {field('name', t.fName, { ref: first, autoComplete: 'off' })}
        {field('company', t.fCompany)}
        {field('role', t.fRole)}
        {field('email', t.fEmail, { type: 'email' })}
        {field('city', t.fCity)}
        <label className="field">
          <span>{t.fCountry}</span>
          <select name="country" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}>
            {COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {cx.country(c, lang)}
              </option>
            ))}
          </select>
        </label>
        {field('value', t.fValue, { inputMode: 'numeric', placeholder: '50000' })}
        <label className="field">
          <span>{t.fStage}</span>
          <select name="stage" value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value as Stage })}>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {stageLabel(s, lang)}
              </option>
            ))}
          </select>
        </label>
        <div className="span2">{field('project', t.fProject)}</div>
      </div>
      <div className="form-actions">
        <button type="button" className="btn-ghost" onClick={onDone}>
          {t.cancel}
        </button>
        <button type="submit" className="btn-primary" data-testid="save-client">
          {existing ? t.save : t.create}
        </button>
      </div>
    </form>
  )
}

function ConfirmDelete({ id, onDone }: { id: string; onDone: () => void }) {
  const t = useT()
  const c = useStore((s) => s.clients.find((x) => x.id === id))
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => btn.current?.focus(), [])
  if (!c) return null
  return (
    <div className="crm-form">
      <div className="crm-modal-title serif">{t.confirmDelete(c.name)}</div>
      <p className="confirm-sub">{t.confirmDeleteSub}</p>
      <div className="form-actions">
        <button className="btn-ghost" onClick={onDone}>
          {t.cancel}
        </button>
        <button
          ref={btn}
          className="btn-danger"
          data-testid="confirm-delete"
          onClick={() => {
            const s = getState()
            s.deleteClient(c.id)
            s.toast(t.deletedToast(c.name), 'red')
            play('bass', { volume: 0.3 })
            onDone()
          }}
        >
          {t.delete}
        </button>
      </div>
    </div>
  )
}

export function HelpPanel() {
  const t = useT()
  const rows: [string, string][] = [
    ['?', t.kHelp],
    ['⌘K', t.kCommand],
    ['G', t.kGlobe],
    ['P', t.pipeline],
    ['W', t.world],
    ['T', t.today],
    ['N', t.newClient],
    ['] / Shift+]', t.kPlus],
    ['Shift+R', t.kReset],
    ['F', t.kFullscreen],
    ['L', t.kLanguage],
    ['R', t.kRecord],
    ['S', t.kSlowmo],
    ['M', t.kMute],
    ['V', t.kReel],
    ['D', t.kAutopilot],
    ['Esc', t.close],
  ].filter(([k]) => !LIVE || !['] / Shift+]', 'R', 'S', 'V', 'D'].includes(k)) as [string, string][]
  if (LIVE) rows.splice(rows.length - 1, 0, ['$', 'Tesoro / Treasury'])
  return (
    <div className="crm-form help">
      <div className="crm-modal-title serif">{t.help}</div>
      <p className="confirm-sub">{t.helpSub}</p>
      <div className="help-grid">
        {rows.map(([k, l]) => (
          <div key={k} className="help-row">
            <kbd>{k}</kbd>
            <span>{l}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ CSV export */

export function toCsv(clients: Client[]) {
  const head = ['id', 'name', 'company', 'role', 'email', 'city', 'country', 'stage', 'value', 'health', 'health_status', 'days_since_contact', 'open_tasks']
  const esc = (v: unknown) => {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const rows = clients.map((c) => [c.id, c.name, c.company, c.role, c.email, c.city, c.country, c.stage, c.value, healthScore(c), c.stage === 'won' || c.stage === 'lost' ? '' : healthStatus(c), c.lastContactDays, c.tasks.filter((x) => !x.done).length])
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n')
}

export function exportCsv() {
  const s = getState()
  const list = filterClients(s.clients, s.filters)
  const blob = new Blob([toCsv(list)], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `nebula-clients-${appDate().toISOString().slice(0, 10)}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  s.toast(STRINGS[s.lang].csvToast(list.length), 'cyan')
}

/* ------------------------------------------------------------------ error boundary */

export class ErrorBoundary extends Component<{ children: ReactNode; name: string; fallback?: 'scene' | 'panel' }, { error: Error | null; key: number }> {
  state = { error: null as Error | null, key: 0 }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    console.warn(`[NEBULA] ${this.props.name} recovered from:`, error.message)
  }
  render() {
    if (this.state.error) {
      const t = STRINGS[getState().lang]
      return (
        <div className={`error-card glass ${this.props.fallback === 'scene' ? 'scene-error' : ''}`} role="alert">
          <div className="serif">{t.somethingWrong}</div>
          <button className="btn-primary" onClick={() => this.setState((s) => ({ error: null, key: s.key + 1 }))}>
            {t.retry}
          </button>
        </div>
      )
    }
    return <div key={this.state.key} style={{ display: 'contents' }}>{this.props.children}</div>
  }
}
