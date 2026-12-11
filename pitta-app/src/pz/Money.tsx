/**
 * Finanzas avanzadas (módulo 6): flujo de caja, runway, MRR, proyección 3/6 meses con alertas
 * y reporte fiscal por período (SRI / CRA) con CSV. Todo sale de datos reales; lo que el CRM no
 * sabe (saldo de caja, quién paga mensual) lo escribe Juan y se guarda.
 */
import { useEffect, useMemo, useState } from 'react'
import { api, balance, money, openClient, toast, useP, type Lead } from './data'

type Fin = { cash: number | null; cashAt: string | null; recurring: Record<string, number>; ruc9?: string | null }
const useFin = () => {
  const [fin, setFin] = useState<Fin | null>(null)
  useEffect(() => { api({ action: 'pitta-finance' }).then(setFin).catch(() => setFin({ cash: null, cashAt: null, recurring: {} })) }, [])
  const save = async (body: Record<string, unknown>) => { const r = await api({ action: 'pitta-finance' }, 'POST', body); setFin(r); return r }
  return { fin, save }
}
const MONTH = (k: string) => new Date(k + '-15T12:00:00').toLocaleDateString('es', { month: 'short' })
const addMonths = (k: string, n: number) => { const [y, m] = k.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7) }

/* ============================================================ FLUJO Y PROYECCIÓN */
export function FlowView() {
  const { fin, save } = useFin()
  const { months, leads, countries } = useP()
  const nowK = new Date().toISOString().slice(0, 7)

  const model = useMemo(() => {
    const hist = months.filter((m) => m.month < nowK).slice(-3)
    const avgRev = hist.length ? hist.reduce((a, m) => a + m.revenue, 0) / hist.length : 0
    const avgExp = hist.length ? hist.reduce((a, m) => a + m.expenses, 0) / hist.length : 0
    const mrr = Object.entries(fin?.recurring || {}).reduce((a, [, v]) => a + v, 0)
    // Entradas esperadas por mes futuro: MRR + cobros pendientes (por vencimiento) + pipeline ponderado.
    const fut = Array.from({ length: 6 }, (_, i) => ({ k: addMonths(nowK, i), mrr, receivable: 0, pipeline: 0, extra: Math.max(0, avgRev - mrr) * 0.5, out: avgExp }))
    const idx = (k: string) => fut.findIndex((f) => f.k === k)
    for (const l of leads) {
      const v = Number(l.deal_value) || 0
      if (l.status === 'won' && balance(l) > 0) { const k = l.payment_due ? String(l.payment_due).slice(0, 7) : nowK; const i = Math.max(0, idx(k < nowK ? nowK : k)); if (i >= 0) fut[i].receivable += balance(l) * (l.payment_due ? 1 : 0.7) }
      if (l.status === 'proposal_sent') { fut[1].pipeline += v * 0.25; fut[2].pipeline += v * 0.15 }
      if (l.status === 'qualified') { fut[2].pipeline += v * 0.1; fut[3].pipeline += v * 0.1 }
    }
    let cash = fin?.cash ?? null, low = Infinity, lowK = ''
    const rows = fut.map((f) => {
      const base = f.mrr + f.receivable + f.pipeline, opt = base + f.extra
      if (cash !== null) { cash += base - f.out; if (cash < low) { low = cash; lowK = f.k } }
      return { ...f, base, opt, net: base - f.out, cash }
    })
    const burn = Math.max(0, avgExp - avgRev)
    const runway = fin?.cash == null ? null : burn <= 0 ? Infinity : fin.cash / burn
    return { hist, avgRev, avgExp, mrr, rows, burn, runway, low, lowK }
  }, [months, leads, fin, nowK])

  // Alertas: solo las que piden una decisión.
  const alerts = useMemo(() => {
    const a: { tone: 'risk' | 'warn' | 'ok'; text: string; act?: () => void; actLabel?: string }[] = []
    if (fin && fin.cash == null) a.push({ tone: 'warn', text: 'Escribe tu saldo de caja para calcular runway y proyección de caja.' })
    if (model.runway !== null && model.runway < 3 && model.runway !== Infinity) a.push({ tone: 'risk', text: `Tu caja aguanta ${model.runway.toFixed(1)} meses al ritmo actual de gasto.` })
    if (fin?.cash != null && model.low < model.avgExp) a.push({ tone: 'risk', text: `En ${MONTH(model.lowK)} la caja proyectada baja a ${money(model.low)}: menos de un mes de gastos.` })
    const neg = model.rows.slice(0, 3).filter((r) => r.net < 0)
    if (neg.length) a.push({ tone: 'warn', text: `${neg.map((r) => MONTH(r.k)).join(', ')}: lo que entra (seguro) no cubre los gastos. Empuja propuestas o cobros.` })
    const overdue = leads.filter((l) => l.status === 'won' && balance(l) > 0 && l.payment_due && String(l.payment_due).slice(0, 10) < new Date().toISOString().slice(0, 10))
    if (overdue.length) a.push({ tone: 'risk', text: `${overdue.length} pago${overdue.length > 1 ? 's' : ''} vencido${overdue.length > 1 ? 's' : ''} por ${money(overdue.reduce((s, l) => s + balance(l), 0))}.`, act: () => openClient(overdue[0].id), actLabel: 'Cobrar' })
    for (const c of countries) if (c.threshold > 0 && !c.registered) {
      const proj = c.rolling12Revenue + model.rows.reduce((s, r) => s + r.base, 0) * 0.5
      if (proj >= c.threshold) a.push({ tone: 'warn', text: `${c.flag} Con lo proyectado cruzarías el umbral de ${c.taxName} (${money(c.threshold, c.currency)}) en menos de 6 meses. Prepara el registro.` })
    }
    if (!a.length) a.push({ tone: 'ok', text: 'Sin alertas: la caja y los cobros van bien.' })
    return a
  }, [model, leads, countries, fin])

  if (!fin) return <div className="pz-card"><p className="pz-dim">Cargando…</p></div>
  return (
    <>
      <div className="pz-kpirow">
        <CashKpi fin={fin} save={save} />
        <Kpi label="Runway" v={model.runway === null ? '—' : model.runway === Infinity ? 'Creciendo' : `${model.runway.toFixed(1)} meses`} sub={model.burn > 0 ? `quema ${money(model.burn)}/mes` : 'ingresos ≥ gastos'} tone={model.runway !== null && model.runway < 3 ? 'pink' : 'gold'} />
        <Kpi label="MRR" v={money(model.mrr)} sub={`${Object.keys(fin.recurring || {}).length} clientes mensuales`} tone="gold" />
        <Kpi label="Ingreso promedio" v={money(model.avgRev)} sub="últimos 3 meses" />
        <Kpi label="Gasto promedio" v={money(model.avgExp)} sub="últimos 3 meses" />
      </div>
      <div className="pz-alerts">{alerts.map((x, i) => <div key={i} className={`pz-alert ${x.tone}`}><i />{x.text}{x.act && <button className="pz-link" onClick={x.act}>{x.actLabel} →</button>}</div>)}</div>
      <div className="pz-card big">
        <div className="pz-flowhead"><div className="pz-cap">Flujo de caja · 6 meses reales + 6 proyectados</div><Legend /></div>
        <FlowChart hist={months.filter((m) => m.month < nowK).slice(-6)} rows={model.rows} cash0={fin.cash} />
        <p className="pz-dim" style={{ fontSize: 12, marginTop: 8 }}>Proyección base = MRR + cobros pendientes (por fecha de vencimiento) + propuestas ponderadas (25% / 15%) y calificados (10%). La banda superior suma la mitad de tu venta nueva promedio. Gastos = promedio de los últimos 3 meses.</p>
      </div>
      <div className="pz-grid2">
        <div className="pz-card">
          <div className="pz-cap">Próximos 6 meses</div>
          <div className="pz-ftable">
            <div className="pz-ftr head"><span>Mes</span><span>Entra (base)</span><span>Sale</span><span>Neto</span><span>Caja</span></div>
            {model.rows.map((r) => <div key={r.k} className="pz-ftr"><span>{MONTH(r.k)}</span><span className="mono">{money(r.base, 'USD', true)}</span><span className="mono pz-dim">{money(r.out, 'USD', true)}</span><span className={`mono ${r.net < 0 ? 'pink' : 'gold'}`}>{money(r.net, 'USD', true)}</span><span className="mono">{r.cash === null ? '—' : money(r.cash, 'USD', true)}</span></div>)}
          </div>
        </div>
        <Recurring fin={fin} save={save} />
      </div>
    </>
  )
}

function CashKpi({ fin, save }: { fin: Fin; save: (b: Record<string, unknown>) => Promise<Fin> }) {
  const [edit, setEdit] = useState(false), [v, setV] = useState(String(fin.cash ?? ''))
  return (
    <div className="pz-kpi static gold">
      <span className="pz-cap">Caja hoy</span>
      {edit ? (
        <form onSubmit={async (e) => { e.preventDefault(); await save({ cash: Number(v) }); setEdit(false); toast('Saldo actualizado') }} className="pz-inline"><input autoFocus inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder="0" style={{ width: 120 }} /><button className="pz-btn gold">OK</button></form>
      ) : <b className="mono" onClick={() => setEdit(true)} style={{ cursor: 'pointer' }}>{fin.cash == null ? 'Escribir saldo' : money(fin.cash)}</b>}
      <small>{fin.cashAt ? `actualizado ${new Date(fin.cashAt).toLocaleDateString('es', { day: 'numeric', month: 'short' })} · toca para cambiar` : 'suma de tus cuentas'}</small>
    </div>
  )
}

/** Clientes con pago mensual: alimentan el MRR y la proyección. */
function Recurring({ fin, save }: { fin: Fin; save: (b: Record<string, unknown>) => Promise<Fin> }) {
  const leads = useP((s) => s.leads.filter((l) => l.status === 'won'))
  const [id, setId] = useState(''), [amt, setAmt] = useState('')
  const rec = Object.entries(fin.recurring || {}).map(([k, v]) => ({ l: leads.find((x) => x.id === k), v })).filter((x) => x.l) as { l: Lead; v: number }[]
  return (
    <div className="pz-card">
      <div className="pz-cap">Ingreso recurrente (MRR)</div>
      {!rec.length && <p className="pz-dim">Marca los clientes que te pagan cada mes (mantenimiento, hosting, retainer).</p>}
      {rec.map(({ l, v }) => <div key={l.id} className="pz-row static"><button className="pz-grow" style={{ textAlign: 'left' }} onClick={() => openClient(l.id)}><b>{l.name}</b><small>{l.company || l.service}</small></button><span className="mono gold">{money(v)}/mes</span><button className="pz-act" onClick={() => save({ lead_id: l.id, monthly: 0 })}>Quitar</button></div>)}
      <form className="pz-inline" style={{ marginTop: 10 }} onSubmit={async (e) => { e.preventDefault(); if (!id || !(+amt > 0)) return; await save({ lead_id: id, monthly: +amt }); setId(''); setAmt(''); toast('Cliente mensual agregado') }}>
        <select value={id} onChange={(e) => setId(e.target.value)} style={{ flex: 1 }}><option value="">Cliente ganado…</option>{leads.filter((l) => !fin.recurring?.[l.id]).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="$/mes" style={{ width: 90 }} />
        <button className="pz-btn gold" disabled={!id || !(+amt > 0)}>Agregar</button>
      </form>
    </div>
  )
}

/** Gráfico propio con brillo: barras entra/sale, línea de caja; lo proyectado va punteado con banda. */
function FlowChart({ hist, rows, cash0 }: { hist: { month: string; revenue: number; expenses: number }[]; rows: { k: string; base: number; opt: number; out: number; cash: number | null }[]; cash0: number | null }) {
  const [hov, setHov] = useState<number | null>(null)
  const pts = [...hist.map((h) => ({ k: h.month, inV: h.revenue, hi: h.revenue, out: h.expenses, cash: null as number | null, fut: false })), ...rows.map((r) => ({ k: r.k, inV: r.base, hi: r.opt, out: r.out, cash: r.cash, fut: true }))]
  const W = 900, H = 260, P = 34, n = Math.max(1, pts.length), bw = (W - P * 2) / n
  const max = Math.max(1, ...pts.map((p) => Math.max(p.hi, p.out)))
  const y = (v: number) => H - P - (Math.max(0, v) / max) * (H - P * 2)
  // La caja vive en otra magnitud: escala propia (eje derecho) para no aplastar las barras.
  const cv = pts.map((p) => p.cash).filter((v): v is number => v != null), cMin = Math.min(0, ...cv), cMax = Math.max(1, ...cv)
  const yc = (v: number) => P + 6 + (1 - (v - cMin) / (cMax - cMin || 1)) * (H - P * 2 - 12)
  const cashPts = pts.map((p, i) => (p.cash == null ? null : `${P + i * bw + bw / 2},${yc(p.cash)}`)).filter(Boolean).join(' ')
  const firstFut = hist.length
  return (
    <div className="pz-chartwrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="pz-flow" onMouseLeave={() => setHov(null)}>
        <defs>
          <linearGradient id="gIn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff4fa3" /><stop offset="1" stopColor="#ff2e7e" stopOpacity=".35" /></linearGradient>
          <linearGradient id="gOut" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8c7bff" stopOpacity=".8" /><stop offset="1" stopColor="#8c7bff" stopOpacity=".15" /></linearGradient>
          <filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((f) => <line key={f} x1={P} x2={W - P} y1={y(max * f)} y2={y(max * f)} stroke="rgba(255,255,255,.05)" />)}
        {firstFut < n && <rect x={P + firstFut * bw} y={P - 12} width={W - P - (P + firstFut * bw)} height={H - P * 2 + 12} fill="rgba(61,245,255,.03)" />}
        {firstFut < n && <text x={P + firstFut * bw + 6} y={P - 2} fill="rgba(61,245,255,.7)" fontSize="10" fontFamily="JetBrains Mono">PROYECCIÓN</text>}
        {pts.map((p, i) => {
          const x = P + i * bw, w = bw * 0.32
          return (
            <g key={p.k} onMouseEnter={() => setHov(i)} style={{ cursor: 'default' }}>
              <rect x={x} y={P} width={bw} height={H - P * 2} fill="transparent" />
              {p.fut && <rect x={x + bw / 2 - w - 2} y={y(p.hi)} width={w} height={y(p.inV) - y(p.hi)} fill="rgba(255,79,163,.15)" rx="3" />}
              <rect x={x + bw / 2 - w - 2} y={y(p.inV)} width={w} height={H - P - y(p.inV)} fill="url(#gIn)" rx="3" opacity={p.fut ? 0.55 : 1} strokeDasharray={p.fut ? '3 3' : undefined} stroke={p.fut ? '#ff4fa3' : 'none'} filter={!p.fut && hov === i ? 'url(#glow)' : undefined} />
              <rect x={x + bw / 2 + 2} y={y(p.out)} width={w} height={H - P - y(p.out)} fill="url(#gOut)" rx="3" opacity={p.fut ? 0.5 : 1} />
              <text x={x + bw / 2} y={H - P + 16} textAnchor="middle" fill={hov === i ? '#f4f1f8' : 'rgba(244,241,248,.45)'} fontSize="11" fontFamily="JetBrains Mono">{MONTH(p.k)}</text>
            </g>
          )
        })}
        {cashPts && <polyline points={cashPts} fill="none" stroke="#3df5ff" strokeWidth="2.5" strokeDasharray="6 5" filter="url(#glow)" />}
        {cashPts && pts.map((p, i) => p.cash != null && <circle key={'c' + i} cx={P + i * bw + bw / 2} cy={yc(p.cash)} r={hov === i ? 5 : 3} fill="#3df5ff" filter="url(#glow)" />)}
        {cv.length > 0 && <text x={W - 4} y={yc(cMax) + 4} textAnchor="end" fill="rgba(61,245,255,.75)" fontSize="10" fontFamily="JetBrains Mono">{money(cMax, 'USD', true)}</text>}
        <text x={P - 6} y={y(max) + 4} textAnchor="end" fill="rgba(244,241,248,.4)" fontSize="10" fontFamily="JetBrains Mono">{money(max, 'USD', true)}</text>
      </svg>
      {hov !== null && (() => { const p = pts[hov]; return (
        <div className="pz-tip" style={{ left: `${((P + hov * bw + bw / 2) / W) * 100}%` }}>
          <b>{new Date(p.k + '-15').toLocaleDateString('es', { month: 'long', year: 'numeric' })}{p.fut ? ' · proyectado' : ''}</b>
          <span>Entra <i className="mono">{money(p.inV)}</i>{p.fut && p.hi > p.inV ? <small> (hasta {money(p.hi)})</small> : null}</span>
          <span>Sale <i className="mono">{money(p.out)}</i></span>
          {p.cash != null && <span>Caja <i className="mono">{money(p.cash)}</i></span>}
        </div>) })()}
    </div>
  )
}
const Legend = () => <div className="pz-flegend"><span><i style={{ background: '#ff4fa3' }} />Entra</span><span><i style={{ background: '#8c7bff' }} />Sale</span><span><i style={{ background: '#3df5ff' }} />Caja</span></div>
function Kpi({ label, v, sub, tone }: { label: string; v: string; sub?: string; tone?: string }) { return <div className={`pz-kpi static ${tone || ''}`}><span className="pz-cap">{label}</span><b className="mono">{v}</b>{sub && <small>{sub}</small>}</div> }

/* ============================================================ REPORTE FISCAL POR PERÍODO */
const SRI_DAY: Record<string, number> = { '1': 10, '2': 12, '3': 14, '4': 16, '5': 18, '6': 20, '7': 22, '8': 24, '9': 26, '0': 28 }
export function TaxPeriod() {
  const { fin, save } = useFin()
  const invoices = useP((s) => s.invoices)
  const prev = new Date(); prev.setDate(1); prev.setMonth(prev.getMonth() - 1)
  const [country, setCountry] = useState('ec'), [mode, setMode] = useState<'month' | 'range'>('month')
  const [month, setMonth] = useState(prev.toISOString().slice(0, 7))
  const [range, setRange] = useState({ start: `${new Date().getFullYear()}-01-01`, end: new Date().toISOString().slice(0, 10) })
  const [r, setR] = useState<any>(null)
  const period = mode === 'month' ? { start: month + '-01', end: new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10) } : range
  useEffect(() => { setR(null); api({ action: 'fiscal-period', country, ...period }).then(setR).catch(() => setR({ error: true })) }, [country, period.start, period.end])
  const due = country === 'ec' && mode === 'month' && fin?.ruc9 ? (() => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, SRI_DAY[fin.ruc9!])).toISOString().slice(0, 10) })() : null
  const afterWh = r ? r.netTax - r.withholding : 0
  const csv = () => {
    const inv = invoices.filter((v: any) => String(v.country || 'ec') === country && v.issue_date >= period.start && v.issue_date <= period.end)
    const rows = [['Pittahaya · reporte fiscal', r.name, `${period.start} a ${period.end}`], [], ['Concepto', 'Monto', r.currency],
      ['Ventas cobradas', r.revenue], [`${r.taxName} cobrado`, r.taxCollected], [`${r.taxName} pagado en compras (crédito)`, r.taxPaid], ['Retenciones recibidas', r.withholding],
      [`Neto ${r.taxName} (cobrado − pagado)`, r.netTax], ['Neto después de retenciones', afterWh], ['Gastos', r.expenses], ['Utilidad', r.profit], [],
      ['Facturas del período'], ['Número', 'Fecha', 'Cliente', 'Subtotal', 'Impuesto', 'Total', 'Estado'],
      ...inv.map((v: any) => [v.number, v.issue_date, v.client_name || v.client_company || '', v.subtotal, v.tax_amount ?? v.tax, v.total, v.status])]
    const blob = new Blob(['﻿' + rows.map((x) => x.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `pittahaya-${country}-${period.start}_${period.end}.csv`; a.click()
  }
  return (
    <div className="pz-card big">
      <div className="pz-inline" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div className="pz-cap">Reporte para declarar · {country === 'ec' ? 'SRI (formulario 104)' : 'CRA (GST/HST)'}</div>
        <div className="pz-inline" style={{ gap: 8, flexWrap: 'wrap' }}>
          <div className="pz-seg">{[['ec', '🇪🇨 Ecuador'], ['ca', '🇨🇦 Canadá']].map(([k, l]) => <button key={k} className={country === k ? 'on' : ''} onClick={() => setCountry(k)}>{l}</button>)}</div>
          <div className="pz-seg">{[['month', 'Mes'], ['range', 'Rango']].map(([k, l]) => <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k as any)}>{l}</button>)}</div>
          {mode === 'month' ? <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /> : <><input type="date" value={range.start} onChange={(e) => setRange({ ...range, start: e.target.value })} /><input type="date" value={range.end} onChange={(e) => setRange({ ...range, end: e.target.value })} /></>}
        </div>
      </div>
      {!r && <p className="pz-dim">Calculando…</p>}
      {r?.error && <p className="pz-dim">No pude calcular el período.</p>}
      {r && !r.error && (
        <div className="pz-grid2" style={{ marginTop: 14 }}>
          <div>
            <div className="pz-kv"><span>Ventas cobradas</span><b className="mono">{money(r.revenue, r.currency)}</b></div>
            <div className="pz-kv"><span>{r.taxName} cobrado ({r.taxRate < 1 ? Math.round(r.taxRate * 100) : r.taxRate}%)</span><b className="mono">{money(r.taxCollected, r.currency)}</b></div>
            <div className="pz-kv"><span>{r.taxName} pagado en compras (crédito tributario)</span><b className="mono">− {money(r.taxPaid, r.currency)}</b></div>
            <div className="pz-kv"><span>Neto {r.taxName}</span><b className="mono">{money(r.netTax, r.currency)}</b></div>
            <div className="pz-kv"><span>Retenciones que te hicieron</span><b className="mono">− {money(r.withholding, r.currency)}</b></div>
            <div className="pz-kv big"><span><b>{afterWh >= 0 ? 'Estimado a pagar' : 'Saldo a tu favor'}</b></span><b className={`mono ${afterWh >= 0 ? 'pink' : 'gold'}`}>{money(Math.abs(afterWh), r.currency)}</b></div>
            <p className="pz-dim" style={{ fontSize: 12, marginTop: 8 }}>{r.registered ? 'Estimación con tus datos del CRM. Confírmala con tu contador antes de declarar.' : `Aún no estás registrado para ${r.taxName}: no declaras, pero así llevas el control.`}</p>
          </div>
          <div>
            <div className="pz-kv"><span>Gastos del período</span><b className="mono">{money(r.expenses, r.currency)}</b></div>
            <div className="pz-kv"><span>Utilidad del período</span><b className={`mono ${r.profit < 0 ? 'pink' : 'gold'}`}>{money(r.profit, r.currency)}</b></div>
            <div className="pz-kv"><span>Ventas con cobro</span><b className="mono">{r.invoices}</b></div>
            {country === 'ec' && (
              <div className="pz-kv"><span>Vence la declaración</span>
                <b>{due ? new Date(due + 'T12:00').toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'long' }) : <span className="pz-inline">9.º dígito RUC <input style={{ width: 44 }} maxLength={1} inputMode="numeric" defaultValue={fin?.ruc9 || ''} onBlur={(e) => e.target.value && save({ ruc9: e.target.value })} /></span>}</b></div>
            )}
            <button className="pz-btn gold" style={{ marginTop: 14 }} onClick={csv}>Descargar CSV para el contador</button>
          </div>
        </div>
      )}
    </div>
  )
}
