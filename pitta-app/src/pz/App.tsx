import { AnimatePresence, motion } from 'framer-motion'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { askPitta, fail, balance, cur, daysSince, daysUntil, flag, health, initials, isOpen, LIVE, loadAll, money, openClient, setAi, STAGE_COLOR, STAGE_ES, useP, type Lead, type View } from './data'
import { Client360 } from './Client360'
import { AgendaView, MailView, PittaView } from './Views'
import { FinanceView } from './Finance'
import { ClientsView } from './Clients'

const World = lazy(() => import('./World').then((m) => ({ default: m.World })))

const NAV: { id: View; label: string; icon: string; key: string }[] = [
  { id: 'world', label: 'Mundo', icon: '◉', key: '1' },
  { id: 'clients', label: 'Clientes', icon: '◎', key: '2' },
  { id: 'agenda', label: 'Agenda', icon: '◷', key: '3' },
  { id: 'mail', label: 'Correos', icon: '✉', key: '4' },
  { id: 'finance', label: 'Finanzas', icon: '$', key: '5' },
  { id: 'pitta', label: 'PITTA', icon: '✦', key: '6' },
]

export default function PittaOS() {
  const view = useP((s) => s.view), loaded = useP((s) => s.loaded), selected = useP((s) => s.selected)
  useEffect(() => {
    loadAll().catch((e) => { useP.setState({ loaded: true }); fail(e) })
    const t = setInterval(() => loadAll().catch(() => {}), 60000)
    const k = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); useP.setState({ search: true }); return }
      if (e.key === 'Escape') { if (useP.getState().search) useP.setState({ search: false }); else useP.setState({ selected: null, detail: null }); return }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      const n = NAV.find((x) => x.key === e.key); if (n) useP.setState({ view: n.id })
    }
    addEventListener('keydown', k)
    return () => { clearInterval(t); removeEventListener('keydown', k) }
  }, [])
  return (
    <div className={`pz ${selected ? 'has-drawer' : ''}`}>
      <Suspense fallback={null}><World /></Suspense>
      <div className={`pz-veil ${view === 'world' ? '' : 'on'}`} />
      <Rail />
      <TopBar />
      {view === 'world' && <WorldHud />}
      {view !== 'world' && (
          <main key={view} className="pz-page">
            {view === 'clients' && <ClientsView />}
            {view === 'agenda' && <AgendaView />}
            {view === 'mail' && <MailView />}
            {view === 'finance' && <FinanceView />}
            {view === 'pitta' && <PittaView />}
          </main>
      )}
      <Client360 />
      <Search />
      <Toasts />
      {!loaded && <Boot />}
    </div>
  )
}

function Boot() {
  return (
    <div className="pz-boot">
      <img src={import.meta.env.BASE_URL + 'media/pittahaya-logo.png'} alt="" />
      <div className="pz-boot-word">PITTA</div>
      <div className="pz-boot-sub">Leyendo tu negocio…</div>
    </div>
  )
}

function Rail() {
  const view = useP((s) => s.view)
  const pend = useP((s) => s.leads.filter((l) => l.status === 'new').length)
  return (
    <nav className="pz-rail">
      <button className="pz-logo" onClick={() => useP.setState({ view: 'world', selected: null })} title="Pittahaya">
        <img src={import.meta.env.BASE_URL + 'media/pittahaya-logo.png'} alt="Pittahaya" />
      </button>
      {NAV.map((n) => (
        <button key={n.id} className={`pz-nav ${view === n.id ? 'on' : ''}`} onClick={() => useP.setState({ view: n.id })} title={`${n.label} (${n.key})`}>
          <i>{n.icon}</i><span>{n.label}</span>
          {n.id === 'clients' && pend > 0 && <b>{pend}</b>}
        </button>
      ))}
      <div style={{ flex: 1 }} />
      <a className="pz-nav" href="/crm/" title="CRM clásico"><i>⌂</i><span>CRM</span></a>
    </nav>
  )
}

function TopBar() {
  const aiOn = useP((s) => s.aiOn)
  const h = new Date().getHours()
  const hi = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'
  return (
    <header className="pz-top">
      <div className="pz-hello"><span className="serif">{hi}, Juan</span><Brief /></div>
      <button className="pz-search" onClick={() => useP.setState({ search: true })}>
        <span>Buscar cliente o pedirle algo a PITTA</span><kbd>⌘K</kbd>
      </button>
      {aiOn !== null && (
        <button className={`pz-ai ${aiOn ? 'on' : ''}`} onClick={() => { if (!aiOn && !confirm('¿Despertar a PITTA? Vigila tu negocio cada 10 min y piensa con Claude (≈ $20–40/mes).')) return; setAi(!aiOn) }}
          title={aiOn ? 'PITTA despierta (usa presupuesto)' : 'PITTA dormida: no gasta'}>
          <i /><span>{aiOn ? 'PITTA despierta' : 'PITTA dormida'}</span>
        </button>
      )}
      {!LIVE && <span className="pz-demo">DEMO</span>}
    </header>
  )
}

/** Una línea con lo más importante del día, calculada de tus datos. */
function Brief() {
  const leads = useP((s) => s.leads), meetings = useP((s) => s.meetings)
  const fresh = leads.filter((l) => l.status === 'new').length
  const risk = leads.filter((l) => health(l) === 'risk').length
  const owed = leads.filter((l) => l.status === 'won' && balance(l) > 0).length
  const today = meetings.filter((m) => daysUntil(m.due_date) <= 0).length
  const parts = [today && `${today} reunión${today > 1 ? 'es' : ''} hoy`, fresh && `${fresh} lead${fresh > 1 ? 's' : ''} nuevo${fresh > 1 ? 's' : ''}`, owed && `${owed} cobro${owed > 1 ? 's' : ''} pendiente${owed > 1 ? 's' : ''}`, risk && `${risk} cliente${risk > 1 ? 's' : ''} enfriándose`].filter(Boolean)
  return <span className="pz-brief">{parts.length ? parts.join(' · ') : 'Todo en orden. Yo vigilo.'}</span>
}

/** Sobre el mundo: los números que importan y lo próximo. Todo clicable. */
function WorldHud() {
  const countries = useP((s) => s.countries), leads = useP((s) => s.leads), meetings = useP((s) => s.meetings)
  const sum = (k: 'revenueThisMonth' | 'outstanding' | 'pipelineValue' | 'netProfit' | 'yearRevenue') => countries.reduce((a, c) => a + (c[k] || 0), 0)
  const open = leads.filter(isOpen).length
  const attention = useMemo(() => leads.filter((l) => health(l) !== 'ok' || l.status === 'new').sort((a, b) => (Number(b.deal_value) || 0) - (Number(a.deal_value) || 0)).slice(0, 5), [leads])
  const go = (v: View) => useP.setState({ view: v })
  return (
    <>
      <section className="pz-kpis">
        <Kpi label="Cobrado · 30 días" value={money(sum('revenueThisMonth'))} sub={`Año ${money(sum('yearRevenue'), 'USD', true)}`} tone="gold" onClick={() => go('finance')} />
        <Kpi label="Por cobrar" value={money(sum('outstanding'))} sub={`${leads.filter((l) => l.status === 'won' && balance(l) > 0).length} clientes`} tone="pink" onClick={() => go('finance')} />
        <Kpi label="Utilidad neta" value={money(sum('netProfit'))} sub="ingresos − gastos" onClick={() => go('finance')} />
        <Kpi label="En negociación" value={money(sum('pipelineValue'))} sub={`${open} abiertos`} onClick={() => go('clients')} />
      </section>
      <aside className="pz-side">
        <div className="pz-card">
          <div className="pz-cap">Próximas reuniones</div>
          {!meetings.length && <p className="pz-dim">Nada agendado. Abre un cliente y agenda: aparecerá como un faro en tu mundo.</p>}
          {meetings.slice(0, 4).map((m) => (
            <button key={m.id} className="pz-row" onClick={() => openClient(m.lead_id)}>
              <span className="pz-when">{daysUntil(m.due_date) <= 0 ? 'Hoy' : daysUntil(m.due_date) === 1 ? 'Mañana' : new Date(m.due_date + 'T12:00').toLocaleDateString('es', { weekday: 'short', day: 'numeric' })}</span>
              <span className="pz-grow"><b>{m.title.replace(/^📅\s*/, '')}</b><small>{m.lead?.name}</small></span>
            </button>
          ))}
        </div>
        <div className="pz-card">
          <div className="pz-cap">Necesitan tu atención</div>
          {!attention.length && <p className="pz-dim">Nadie se está enfriando.</p>}
          {attention.map((l) => <LeadRow key={l.id} l={l} />)}
        </div>
      </aside>
      <div className="pz-legend">
        <span><i style={{ background: '#e8c97a' }} />Ganado</span><span><i style={{ background: '#f6efe6' }} />Al día</span><span><i style={{ background: '#f0a54a' }} />Enfriándose</span><span><i style={{ background: '#ff3b6b' }} />En riesgo</span><span><i className="ring" />Debe dinero</span><span><i style={{ background: '#8fd18a' }} />Reunión</span>
      </div>
    </>
  )
}

export function LeadRow({ l }: { l: Lead }) {
  const h = health(l)
  return (
    <button className="pz-row" onClick={() => openClient(l.id)}>
      <span className="pz-av" style={{ ['--c' as string]: STAGE_COLOR[l.status] }}>{initials(l.name)}</span>
      <span className="pz-grow"><b>{flag(l.country)} {l.name}</b><small>{l.company || l.service} · {l.status === 'new' ? 'nuevo' : `${daysSince(l.updated_at || l.created_at)}d sin movimiento`}</small></span>
      <span className={`pz-money ${h}`}>{money(Number(l.deal_value) || 0, cur(l), true)}</span>
    </button>
  )
}

function Kpi({ label, value, sub, tone, onClick }: { label: string; value: string; sub: string; tone?: string; onClick: () => void }) {
  return <button className={`pz-kpi ${tone || ''}`} onClick={onClick}><span className="pz-cap">{label}</span><b className="mono">{value}</b><small>{sub}</small></button>
}

/** ⌘K: busca clientes; si no es un nombre, se lo pregunta a PITTA. */
function Search() {
  const open = useP((s) => s.search), leads = useP((s) => s.leads)
  const [q, setQ] = useState(''), inp = useRef<HTMLInputElement>(null)
  useEffect(() => { if (open) { setQ(''); setTimeout(() => inp.current?.focus(), 30) } }, [open])
  const n = q.trim().toLowerCase()
  const hits = n ? leads.filter((l) => [l.name, l.company, l.email, l.phone, l.service].join(' ').toLowerCase().includes(n)).slice(0, 8) : leads.slice(0, 6)
  const close = () => useP.setState({ search: false })
  const ask = () => { if (!q.trim()) return; close(); useP.setState({ view: 'pitta' }); askPitta(q.trim()) }
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="pz-modal" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
          <motion.div className="pz-palette" initial={{ y: -12, scale: 0.98 }} animate={{ y: 0, scale: 1 }} onClick={(e) => e.stopPropagation()}>
            <input ref={inp} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, empresa, correo… o una orden: “agenda con Mario el viernes”"
              onKeyDown={(e) => { if (e.key === 'Enter') { if (hits.length === 1 || (hits[0] && hits[0].name.toLowerCase().startsWith(n))) { close(); openClient(hits[0].id) } else ask() } }} />
            {hits.map((l) => <div key={l.id} onClick={close}><LeadRow l={l} /></div>)}
            {q.trim() && <button className="pz-row pz-askrow" onClick={ask}><span className="pz-av">✦</span><span className="pz-grow"><b>Pedírselo a PITTA</b><small>“{q}”</small></span><kbd>↵</kbd></button>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function Toasts() {
  const t = useP((s) => s.toasts)
  return <div className="pz-toasts"><AnimatePresence>{t.map((x) => <motion.div key={x.id} className={`pz-toast ${x.tone}`} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{x.text}</motion.div>)}</AnimatePresence></div>
}
