import { useMemo, useState } from 'react'
import { FlowView, TaxPeriod } from './Money'
import { InvoiceForm } from './Invoice'
import { addExpense, api, balance, cur, loadAll, money, openClient, toast, useP, type Country } from './data'

type T = 'overview' | 'flow' | 'payments' | 'taxes' | 'expenses'

/** Finanzas: ganancias, pagos, rentabilidad, impuestos y gastos — misma fuente que el CRM. */
export function FinanceView() {
  const [t, setT] = useState<T>('overview')
  const countries = useP((s) => s.countries)
  return (
    <div className="pz-wrap">
      <div className="pz-pagehead">
        <div><div className="pz-cap">Finanzas</div><h1 className="serif">Tu dinero, en tiempo real</h1></div>
        <div className="pz-seg">{([['overview', 'Rentabilidad'], ['flow', 'Flujo y proyección'], ['payments', 'Pagos'], ['taxes', 'Impuestos'], ['expenses', 'Gastos']] as [T, string][]).map(([id, l]) => <button key={id} className={t === id ? 'on' : ''} onClick={() => setT(id)}>{l}</button>)}</div>
      </div>
      {t === 'overview' && <Overview />}
      {t === 'flow' && <FlowView />}
      {t === 'payments' && <Payments />}
      {t === 'taxes' && <><TaxPeriod /><div className="pz-grid2">{countries.map((c) => <Tax key={c.code} c={c} />)}</div></>}
      {t === 'expenses' && <Expenses />}
    </div>
  )
}

const tot = (cs: Country[], k: keyof Country) => cs.reduce((a, c) => a + (Number(c[k]) || 0), 0)

function Overview() {
  const countries = useP((s) => s.countries), months = useP((s) => s.months), leads = useP((s) => s.leads)
  const rev = tot(countries, 'revenueCollected'), net = tot(countries, 'netProfit'), margin = rev ? Math.round((net / rev) * 100) : 0
  const byService = useMemo(() => {
    const m = new Map<string, { v: number; n: number }>()
    leads.filter((l) => l.status === 'won').forEach((l) => { const k = l.service || 'Otros'; const o = m.get(k) || { v: 0, n: 0 }; o.v += Number(l.amount_paid) || 0; o.n++; m.set(k, o) })
    return [...m.entries()].sort((a, b) => b[1].v - a[1].v).slice(0, 6)
  }, [leads])
  const won = leads.filter((l) => l.status === 'won'), avg = won.length ? won.reduce((a, l) => a + (Number(l.deal_value) || 0), 0) / won.length : 0
  const closed = leads.filter((l) => l.status === 'won' || l.status === 'lost').length
  return (
    <>
      <div className="pz-kpirow">
        <Big label="Cobrado · 30 días" v={money(tot(countries, 'revenueThisMonth'))} tone="gold" />
        <Big label="Cobrado en el año" v={money(tot(countries, 'yearRevenue'))} />
        <Big label="Utilidad neta" v={money(net)} sub={`${margin}% de margen`} tone={net < 0 ? 'pink' : 'gold'} />
        <Big label="Por cobrar" v={money(tot(countries, 'outstanding'))} tone="pink" />
        <Big label="Ticket promedio" v={money(avg)} sub={`${won.length} ganados`} />
        <Big label="Tasa de cierre" v={closed ? Math.round((won.length / closed) * 100) + '%' : '—'} sub={`${won.length} de ${closed} decididos`} />
      </div>
      <div className="pz-card big">
        <div className="pz-cap">Ingresos, gastos y ganancia · 12 meses</div>
        <MonthChart months={months} />
      </div>
      <div className="pz-grid2">
        <div className="pz-card">
          <div className="pz-cap">Estado de resultados</div>
          <Kv k="Ingresos cobrados" v={money(rev)} />
          <Kv k="Costos directos" v={money(-tot(countries, 'directCosts'))} neg />
          <Kv k="Utilidad bruta" v={money(tot(countries, 'grossProfit'))} />
          <Kv k="Gastos operativos" v={money(-tot(countries, 'operatingCosts'))} neg />
          <Kv k={<b>Utilidad neta</b>} v={<b className={net < 0 ? 'pink' : 'gold'}>{money(net)}</b>} />
        </div>
        <div className="pz-card">
          <div className="pz-cap">Lo que más te deja (cobrado por servicio)</div>
          {!byService.length && <p className="pz-dim">Aún no hay proyectos cobrados.</p>}
          {byService.map(([k, o]) => <div key={k} className="pz-hbar"><span>{k} <small>· {o.n}</small></span><i style={{ width: (o.v / (byService[0][1].v || 1)) * 100 + '%' }} /><b className="mono">{money(o.v, 'USD', true)}</b></div>)}
          <div className="pz-cap" style={{ marginTop: 18 }}>Por país</div>
          {countries.map((c) => <Kv key={c.code} k={`${c.flag} ${c.name}`} v={`${money(c.yearRevenue, c.currency)} · utilidad ${money(c.netProfit, c.currency)}`} />)}
        </div>
      </div>
    </>
  )
}

/** Barras de ingresos y gastos con la línea de ganancia. SVG propio, sin librerías. */
function MonthChart({ months }: { months: { label: string; revenue: number; expenses: number; profit: number }[] }) {
  const [hov, setHov] = useState<number | null>(null)
  const W = 1000, H = 260, P = 34, n = Math.max(1, months.length)
  const max = Math.max(100, ...months.map((m) => Math.max(m.revenue, m.expenses)))
  const min = Math.min(0, ...months.map((m) => m.profit))
  const y = (v: number) => H - P - ((v - min) / (max - min)) * (H - P * 2)
  const bw = (W - P * 2) / n
  const line = months.map((m, i) => `${i ? 'L' : 'M'}${P + bw * i + bw / 2},${y(m.profit)}`).join(' ')
  if (!months.length) return <p className="pz-dim">Sin datos todavía.</p>
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="pz-chart" onMouseLeave={() => setHov(null)}>
      <defs><linearGradient id="gRev" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ffc56b" /><stop offset="1" stopColor="#ff4fa3" stopOpacity=".5" /></linearGradient></defs>
      {[0.25, 0.5, 0.75, 1].map((f) => <line key={f} x1={P} x2={W - P} y1={y(min + (max - min) * f)} y2={y(min + (max - min) * f)} stroke="rgba(244,241,248,.06)" />)}
      <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} stroke="rgba(244,241,248,.2)" />
      {months.map((m, i) => (
        <g key={m.label + i} onMouseEnter={() => setHov(i)}>
          <rect x={P + bw * i} y={0} width={bw} height={H} fill={hov === i ? 'rgba(244,241,248,.04)' : 'transparent'} />
          <rect x={P + bw * i + bw * 0.18} y={y(m.revenue)} width={bw * 0.3} height={Math.max(0, y(0) - y(m.revenue))} rx={3} fill="url(#gRev)" />
          <rect x={P + bw * i + bw * 0.52} y={y(m.expenses)} width={bw * 0.3} height={Math.max(0, y(0) - y(m.expenses))} rx={3} fill="#ff2e7e" opacity={0.75} />
          <text x={P + bw * i + bw / 2} y={H - 10} textAnchor="middle" fill="rgba(244,241,248,.5)" fontSize="12">{m.label}</text>
        </g>
      ))}
      <path d={line} fill="none" stroke="#3df5ff" strokeWidth={2.5} />
      {months.map((m, i) => <circle key={i} cx={P + bw * i + bw / 2} cy={y(m.profit)} r={hov === i ? 5 : 3} fill="#3df5ff" />)}
      {hov !== null && (
        <g transform={`translate(${Math.min(W - 190, P + bw * hov + bw / 2 + 8)},${18})`}>
          <rect width="180" height="74" rx="10" fill="rgba(14,15,26,.92)" stroke="rgba(255,255,255,.08)" />
          <text x="12" y="20" fill="#f4f1f8" fontSize="13" fontWeight="600">{months[hov].label}</text>
          <text x="12" y="38" fill="#ffc56b" fontSize="12">Ingresos {money(months[hov].revenue)}</text>
          <text x="12" y="53" fill="#ff4fa3" fontSize="12">Gastos {money(months[hov].expenses)}</text>
          <text x="12" y="68" fill="#3df5ff" fontSize="12">Ganancia {money(months[hov].profit)}</text>
        </g>
      )}
      <g transform={`translate(${W - P - 260},6)`} fontSize="12" fill="rgba(244,241,248,.6)">
        <rect width="10" height="10" fill="#ffc56b" rx="2" /><text x="16" y="9">Ingresos</text>
        <rect x="90" width="10" height="10" fill="#ff2e7e" rx="2" /><text x="106" y="9">Gastos</text>
        <rect x="170" y="4" width="14" height="3" fill="#3df5ff" /><text x="190" y="9">Ganancia</text>
      </g>
    </svg>
  )
}

function Payments() {
  const leads = useP((s) => s.leads), invoices = useP((s) => s.invoices)
  const [inv, setInv] = useState<string | null>(null), invLead = leads.find((l) => l.id === inv)
  const owed = leads.filter((l) => l.status === 'won' && balance(l) > 0).sort((a, b) => balance(b) - balance(a))
  const paid = leads.filter((l) => (Number(l.amount_paid) || 0) > 0).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).slice(0, 12)
  return (
    <div className="pz-grid2">
      <div className="pz-card">
        <div className="pz-cap">Te deben</div>
        {!owed.length && <p className="pz-dim">Nadie te debe. Todo cobrado.</p>}
        {owed.map((l) => <button key={l.id} className="pz-row" onClick={() => openClient(l.id)}><span className="pz-grow"><b>{l.name}</b><small>{l.company || l.service}{l.payment_due ? ' · vence ' + l.payment_due : ''}</small></span><b className="mono pink">{money(balance(l), cur(l))}</b></button>)}
        <div className="pz-cap" style={{ marginTop: 18 }}>Cobros recibidos</div>
        {paid.map((l) => <button key={l.id} className="pz-row" onClick={() => openClient(l.id)}><span className="pz-grow"><b>{l.name}</b><small>{l.payment_status}</small></span><span className="mono gold">{money(Number(l.amount_paid), cur(l))}</span></button>)}
      </div>
      <div className="pz-card">
        <div className="pz-inline" style={{ justifyContent: 'space-between' }}><div className="pz-cap" style={{ margin: 0 }}>Facturas</div>
          <select className="pz-mini" value="" onChange={(e) => e.target.value && setInv(e.target.value)}><option value="">＋ Nueva factura para…</option>{leads.filter((l) => l.status !== 'lost').map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
        {!invoices.length && <p className="pz-dim">Aún no hay facturas.</p>}
        {invoices.slice(0, 40).map((v) => (
          <a key={v.id} className="pz-row" href={`/crm/invoice.html?invoice=${v.id}`} target="_blank" rel="noopener">
            <span className="mono pz-dim">{v.number}</span>
            <span className="pz-grow"><b>{v.client_name || v.client_company}</b><small>{v.issue_date} · {v.status}</small></span>
            <span className="mono">{money(v.total, v.currency)}{Number(v.amount_paid) < Number(v.total) && <small className="pink"> debe {money(v.total - (v.amount_paid || 0), v.currency)}</small>}</span>
          </a>
        ))}
      </div>
      {invLead && <div className="pz-sheet fixed"><InvoiceForm l={invLead} done={() => setInv(null)} /></div>}
    </div>
  )
}

function Tax({ c }: { c: Country }) {
  const col = c.zone === 'over' ? '#ff2e7e' : c.zone === 'warning' ? '#ffc56b' : '#3df5ff'
  const rate = c.taxRate < 1 ? Math.round(c.taxRate * 100) : c.taxRate
  return (
    <div className="pz-card">
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><b className="serif" style={{ fontSize: 22 }}>{c.flag} {c.name}</b><label className="pz-inline pz-cap" style={{ color: c.registered ? '#3df5ff' : '#ffc56b', gap: 8, cursor: 'pointer' }}>{c.registered ? 'Registrado' : 'Sin registro'}<button role="switch" aria-checked={c.registered} aria-label={`Registrado para ${c.taxName}`} className="pz-switch" onClick={() => api({ action: 'settings' }, 'PATCH', { country: c.code, registered: !c.registered }).then(() => { toast(c.registered ? 'Marcado sin registro' : `Registrado para ${c.taxName}`); loadAll() }).catch((e) => toast(e.message, 'err'))}><i /></button></label></div>
      {c.threshold > 0 && (
        <div style={{ margin: '14px 0' }}>
          <div className="pz-dim">Umbral de registro de {c.taxName} (12 meses)</div>
          <div className="pz-bar" style={{ marginTop: 8 }}><i style={{ width: Math.min(100, c.thresholdPct) + '%', background: col }} /></div>
          <div className="mono" style={{ fontSize: 13, marginTop: 6 }}>{money(c.rolling12Revenue, c.currency)} de {money(c.threshold, c.currency)} · {c.thresholdPct}% · faltan {money(c.thresholdRemaining, c.currency)}</div>
        </div>
      )}
      <Kv k={`${c.taxName} cobrado (${rate}%)`} v={money(c.taxCollected, c.currency)} />
      <Kv k={`${c.taxName} pagado en gastos`} v={money(c.taxPaid, c.currency)} />
      <Kv k="Retenciones" v={money(c.withholding, c.currency)} />
      <Kv k={<b>Neto a declarar</b>} v={<b style={{ color: col }}>{money(c.taxNet, c.currency)}</b>} />
    </div>
  )
}

function Expenses() {
  const expenses = useP((s) => s.expenses)
  const [f, setF] = useState({ label: '', amount: '', country: 'ec', cost_type: 'operating', category: 'software', recurring: false })
  const month = new Date().toISOString().slice(0, 7)
  const now = expenses.filter((x) => String(x.expense_date).startsWith(month)).reduce((a, x) => a + Number(x.amount || 0), 0)
  const byCat = useMemo(() => { const m = new Map<string, number>(); expenses.forEach((x) => m.set(x.category || 'otros', (m.get(x.category || 'otros') || 0) + Number(x.amount || 0))); return [...m.entries()].sort((a, b) => b[1] - a[1]) }, [expenses])
  return (
    <div className="pz-grid2">
      <div className="pz-card">
        <div className="pz-cap">Nuevo gasto · este mes llevas {money(now)}</div>
        <form className="pz-stack" onSubmit={(e) => { e.preventDefault(); if (!f.label || !(Number(f.amount) > 0)) return; addExpense({ ...f, amount: Number(f.amount) }).then(() => setF({ ...f, label: '', amount: '' })).catch(() => {}) }}>
          <input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Qué pagaste (Adobe, hosting, publicidad…)" />
          <div className="pz-inline">
            <input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" placeholder="Monto" />
            <select value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}><option value="ec">🇪🇨 Ecuador</option><option value="ca">🇨🇦 Canadá</option></select>
          </div>
          <div className="pz-inline">
            <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{['software', 'publicidad', 'equipo', 'servicios', 'oficina', 'transporte', 'impuestos', 'otros'].map((c) => <option key={c}>{c}</option>)}</select>
            <select value={f.cost_type} onChange={(e) => setF({ ...f, cost_type: e.target.value })}><option value="operating">Operativo</option><option value="direct">Directo (de un proyecto)</option></select>
          </div>
          <label className="pz-dim"><input type="checkbox" checked={f.recurring} onChange={(e) => setF({ ...f, recurring: e.target.checked })} /> Se repite cada mes</label>
          <button className="pz-btn gold">Guardar gasto</button>
        </form>
        <button className="pz-btn" style={{ marginTop: 12 }} onClick={() => api({ action: 'recurring' }, 'POST', { month }).then((r) => { toast(r.created ? `${r.created} gasto${r.created > 1 ? 's' : ''} fijo${r.created > 1 ? 's' : ''} agregado${r.created > 1 ? 's' : ''} a este mes` : r.message || 'Los gastos fijos de este mes ya están'); loadAll() }).catch((e) => toast(e.message, 'err'))}>Cargar gastos fijos de este mes</button>
        <div className="pz-cap" style={{ marginTop: 18 }}>En qué se va tu dinero</div>
        {byCat.map(([k, v]) => <div key={k} className="pz-hbar"><span>{k}</span><i style={{ width: (v / (byCat[0][1] || 1)) * 100 + '%', background: '#ff2e7e' }} /><b className="mono">{money(v)}</b></div>)}
      </div>
      <div className="pz-card">
        <div className="pz-cap">Historial</div>
        {!expenses.length && <p className="pz-dim">Sin gastos registrados.</p>}
        {expenses.slice(0, 60).map((x) => <div key={x.id} className="pz-row static"><span className="pz-grow"><b>{x.label}</b><small>{x.expense_date} · {x.category} · {x.cost_type === 'direct' ? 'directo' : 'operativo'}{x.recurring ? ' · mensual' : ''}</small></span><span className="mono">{money(x.amount, x.currency)}</span></div>)}
      </div>
    </div>
  )
}

function Big({ label, v, sub, tone }: { label: string; v: string; sub?: string; tone?: string }) { return <div className={`pz-kpi static ${tone || ''}`}><span className="pz-cap">{label}</span><b className="mono">{v}</b>{sub && <small>{sub}</small>}</div> }
function Kv({ k, v, neg }: { k: React.ReactNode; v: React.ReactNode; neg?: boolean }) { return <div className="pz-kv"><span>{k}</span><b className={neg ? 'pz-neg' : ''}>{v}</b></div> }
