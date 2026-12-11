import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore'
import { crm, liveLeads, LIVE } from './bridge'
import { loadFiscal, useFiscal, type Country } from './fiscal'

const money = (n: number, cur = 'USD') => (n < 0 ? '-' : '') + (cur === 'CAD' ? 'C$' : '$') + Math.abs(Math.round(n || 0)).toLocaleString('en-US')
const pct = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0)

/** TESORO: el mundo financiero real. Todo sale de /api/crm (fiscal, facturas, gastos, leads). */
export function Treasury() {
  const { open, countries, invoices, expenses, loaded } = useFiscal()
  const lang = useStore((s) => s.lang); const es = lang === 'es'
  const clients = useStore((s) => s.clients)
  const [tab, setTab] = useState<'pulse' | 'collect' | 'tax' | 'spend'>('pulse')
  useEffect(() => { if (open) loadFiscal().catch((e) => useStore.getState().toast('⚠ ' + e.message, 'red')) }, [open])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && open) useFiscal.setState({ open: false }) }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [open])
  if (!LIVE) return null
  const owed = [...liveLeads.values()].filter((l: any) => l.status === 'won' && (Number(l.deal_value) || 0) > (Number(l.amount_paid) || 0))
    .map((l: any) => ({ l, due: (Number(l.deal_value) || 0) - (Number(l.amount_paid) || 0) })).sort((a, b) => b.due - a.due)
  const L = (e: string, n: string) => (es ? e : n)
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="treasury" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          style={{ position: 'fixed', inset: 0, zIndex: 70, background: 'radial-gradient(1200px 700px at 50% 0%, rgba(245,199,126,.10), rgba(3,2,6,.92) 60%)', backdropFilter: 'blur(18px)', overflow: 'auto', color: '#efe9f5', fontFamily: 'Inter, system-ui, sans-serif' }}>
          <div style={{ maxWidth: 1180, margin: '0 auto', padding: '28px 28px 60px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 22 }}>
              <div>
                <div style={{ font: '500 11px "JetBrains Mono", monospace', letterSpacing: '.24em', color: '#f5c77e' }}>PITTA · {L('TESORO', 'TREASURY')}</div>
                <div className="serif" style={{ fontSize: 34, marginTop: 4 }}>{L('Tu dinero, en tiempo real', 'Your money, live')}</div>
              </div>
              <div style={{ flex: 1 }} />
              {(['pulse', 'collect', 'tax', 'spend'] as const).map((id) => (
                <button key={id} onClick={() => setTab(id)} className="glass" style={{ ...pill, ...(tab === id ? pillOn : {}) }}>
                  {{ pulse: L('Resumen', 'Overview'), collect: L('Por cobrar', 'Receivables'), tax: L('Impuestos', 'Taxes'), spend: L('Gastos', 'Expenses') }[id]}
                </button>
              ))}
              <button onClick={() => useFiscal.setState({ open: false })} className="glass" style={pill}>✕</button>
            </div>
            {!loaded ? <div style={{ opacity: .6 }}>{L('Leyendo tus finanzas…', 'Reading your finances…')}</div> : (
              <>
                {tab === 'pulse' && <Pulse countries={countries} es={es} owedCount={owed.length} open={clients.filter((c) => c.stage !== 'won' && c.stage !== 'lost').length} />}
                {tab === 'collect' && (
                  <Card title={L('Clientes ganados con saldo pendiente', 'Won clients with balance due')}>
                    {!owed.length && <Empty>{L('Nadie te debe. Todo cobrado.', 'Nobody owes you. All collected.')}</Empty>}
                    {owed.map(({ l, due }: any) => (
                      <Row key={l.id} onClick={() => { useFiscal.setState({ open: false }); import('../lib/actions').then((a) => a.selectClient?.(String(l.id))) }}
                        left={<><b>{l.name}</b> <span style={{ opacity: .55 }}>· {l.company || l.service}</span></>}
                        mid={l.payment_due ? L('vence ', 'due ') + l.payment_due : ''}
                        right={<span style={{ color: '#FF4FA3' }}>{money(due, l.currency)}</span>} />
                    ))}
                    <div style={{ height: 18 }} />
                    <div style={capS}>{L('FACTURAS', 'INVOICES')}</div>
                    {!invoices.length && <Empty>{L('Aún no hay facturas.', 'No invoices yet.')}</Empty>}
                    {invoices.slice(0, 30).map((v) => (
                      <Row key={v.id} onClick={() => window.open('/crm/invoice.html?invoice=' + v.id, '_blank', 'noopener')}
                        left={<><span className="mono" style={{ opacity: .6 }}>{v.number || '—'}</span> <b style={{ marginLeft: 8 }}>{v.client_name || v.client_company}</b></>}
                        mid={`${v.issue_date || ''} · ${v.status || ''}`}
                        right={<>{money(v.total, v.currency)}{Number(v.amount_paid) < Number(v.total) && <span style={{ color: '#FF4FA3', marginLeft: 8, fontSize: 12 }}>{L('debe ', 'owes ')}{money(v.total - (v.amount_paid || 0), v.currency)}</span>}</>} />
                    ))}
                  </Card>
                )}
                {tab === 'tax' && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', gap: 16 }}>{countries.map((c) => <TaxCard key={c.code} c={c} es={es} />)}</div>}
                {tab === 'spend' && <Spend expenses={expenses} es={es} />}
              </>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function Pulse({ countries, es, owedCount, open }: { countries: Country[]; es: boolean; owedCount: number; open: number }) {
  const L = (e: string, n: string) => (es ? e : n)
  const tot = (k: keyof Country) => countries.reduce((s, c) => s + (Number(c[k]) || 0), 0)
  const net = tot('netProfit'), margin = pct(net, tot('revenueCollected'))
  const big: [string, number, string, string?][] = [
    [L('Cobrado (30 días)', 'Collected (30 days)'), tot('revenueThisMonth'), '#f5c77e'],
    [L('Cobrado en el año', 'Collected this year'), tot('yearRevenue'), '#efe9f5'],
    [L('Por cobrar', 'Receivable'), tot('outstanding'), '#FF4FA3', `${owedCount} ${L('clientes', 'clients')}`],
    [L('En negociación', 'In pipeline'), tot('pipelineValue'), '#3DF5FF', `${open} ${L('abiertos', 'open')}`],
  ]
  const read = tot('outstanding') > 0
    ? L(`Te deben ${money(tot('outstanding'))}. Cobrar eso primero es el dinero más rápido que tienes.`, `You're owed ${money(tot('outstanding'))}. Collecting it is your fastest money.`)
    : net < 0 ? L('Estás gastando más de lo que cobras. Revisa Gastos.', 'You are spending more than you collect. Check Expenses.')
    : L('Finanzas sanas. Sin cobros pendientes.', 'Healthy finances. Nothing pending.')
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 14 }}>
        {big.map(([k, v, col, sub]) => (
          <div key={k} className="glass" style={card}><div style={capS}>{k}</div><div className="mono" style={{ fontSize: 30, color: col, marginTop: 8 }}>{money(v)}</div>{sub && <div style={{ opacity: .5, fontSize: 12, marginTop: 4 }}>{sub}</div>}</div>
        ))}
      </div>
      <div className="glass" style={{ ...card, marginTop: 14, display: 'flex', gap: 14, alignItems: 'center' }}>
        <span style={{ color: '#f5c77e' }}>✦</span><span>{read}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 14, marginTop: 14 }}>
        <Card title={L('Resultado (total histórico)', 'Result (all time)')}>
          {[[L('Ingresos cobrados', 'Revenue collected'), tot('revenueCollected')], [L('Costos directos', 'Direct costs'), -tot('directCosts')], [L('Utilidad bruta', 'Gross profit'), tot('grossProfit')], [L('Gastos operativos', 'Operating costs'), -tot('operatingCosts')]].map(([k, v]) => (
            <Row key={k as string} left={k} right={<span style={{ color: (v as number) < 0 ? '#ff8aa8' : undefined }}>{money(v as number)}</span>} />
          ))}
          <Row left={<b>{L('Utilidad neta', 'Net profit')}</b>} mid={`${margin}% ${L('margen', 'margin')}`} right={<b style={{ color: net >= 0 ? '#f5c77e' : '#FF4FA3' }}>{money(net)}</b>} />
        </Card>
        <Card title={L('Por país', 'By country')}>
          {countries.map((c) => (
            <div key={c.code} style={{ padding: '10px 0', borderBottom: '1px solid rgba(255,255,255,.06)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{c.flag} {c.name}</span><span className="mono">{money(c.yearRevenue, c.currency)}</span></div>
              <div style={{ fontSize: 12, opacity: .55, marginTop: 3 }}>{L('Por cobrar', 'Receivable')} {money(c.outstanding, c.currency)} · {c.taxName} {L('neto', 'net')} {money(c.taxNet, c.currency)}</div>
            </div>
          ))}
        </Card>
      </div>
    </>
  )
}

function TaxCard({ c, es }: { c: Country; es: boolean }) {
  const L = (e: string, n: string) => (es ? e : n)
  const col = c.zone === 'over' ? '#FF4FA3' : c.zone === 'warning' ? '#f5c77e' : '#3DF5FF'
  return (
    <div className="glass" style={card}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><b>{c.flag} {c.name}</b><span style={{ ...capS, color: c.registered ? '#3DF5FF' : '#f5c77e' }}>{c.registered ? L('REGISTRADO', 'REGISTERED') : L('SIN REGISTRO', 'NOT REGISTERED')}</span></div>
      {c.threshold > 0 && (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 12, opacity: .6 }}>{L('Umbral de registro (12 meses)', 'Registration threshold (12 months)')}</div>
          <div style={{ height: 8, borderRadius: 9, background: 'rgba(255,255,255,.08)', marginTop: 6, overflow: 'hidden' }}><div style={{ width: c.thresholdPct + '%', height: '100%', background: col, boxShadow: `0 0 14px ${col}` }} /></div>
          <div className="mono" style={{ fontSize: 12, marginTop: 6 }}>{money(c.rolling12Revenue, c.currency)} / {money(c.threshold, c.currency)} · {c.thresholdPct}% · {L('quedan', 'left')} {money(c.thresholdRemaining, c.currency)}</div>
        </div>
      )}
      <div style={{ marginTop: 12 }}>
        <Row left={`${c.taxName} ${L('cobrado', 'collected')} (${c.taxRate < 1 ? Math.round(c.taxRate * 100) : c.taxRate}%)`} right={money(c.taxCollected, c.currency)} />
        <Row left={L(`${c.taxName} pagado en gastos`, `${c.taxName} paid on expenses`)} right={money(c.taxPaid, c.currency)} />
        <Row left={L('Retenciones', 'Withholding')} right={money(c.withholding, c.currency)} />
        <Row left={<b>{L('A declarar (neto)', 'Net to file')}</b>} right={<b style={{ color: col }}>{money(c.taxNet, c.currency)}</b>} />
      </div>
    </div>
  )
}

function Spend({ expenses, es }: { expenses: any[]; es: boolean }) {
  const L = (e: string, n: string) => (es ? e : n)
  const [f, setF] = useState({ label: '', amount: '', country: 'ec', cost_type: 'operating' })
  const [busy, setBusy] = useState(false)
  const add = async () => {
    if (!f.label || !(Number(f.amount) > 0)) return
    setBusy(true)
    try { await crm({ action: 'expense' }, 'POST', { ...f, amount: Number(f.amount) }); setF({ ...f, label: '', amount: '' }); await loadFiscal(); useStore.getState().toast(L('✓ Gasto guardado', '✓ Expense saved'), 'gold') }
    catch (e) { useStore.getState().toast('⚠ ' + (e as Error).message, 'red') } finally { setBusy(false) }
  }
  const month = new Date().toISOString().slice(0, 7)
  const thisMonth = expenses.filter((x) => String(x.expense_date).startsWith(month)).reduce((s, x) => s + Number(x.amount || 0), 0)
  return (
    <Card title={`${L('Gastos', 'Expenses')} · ${L('este mes', 'this month')} ${money(thisMonth)}`}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <input placeholder={L('Descripción (ej. Adobe, hosting)', 'Description')} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} style={{ ...inp, flex: 2 }} />
        <input placeholder="0.00" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} style={{ ...inp, width: 110 }} />
        <select value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} style={inp}><option value="ec">🇪🇨 EC</option><option value="ca">🇨🇦 CA</option></select>
        <select value={f.cost_type} onChange={(e) => setF({ ...f, cost_type: e.target.value })} style={inp}><option value="operating">{L('Operativo', 'Operating')}</option><option value="direct">{L('Directo (de un proyecto)', 'Direct')}</option></select>
        <button disabled={busy} onClick={add} style={{ ...pill, ...pillOn }}>{busy ? '…' : L('Agregar', 'Add')}</button>
      </div>
      {!expenses.length && <Empty>{L('Sin gastos registrados.', 'No expenses yet.')}</Empty>}
      {expenses.slice(0, 40).map((x) => <Row key={x.id} left={x.label} mid={`${x.expense_date} · ${x.category} · ${x.cost_type === 'direct' ? L('directo', 'direct') : L('operativo', 'operating')}`} right={money(x.amount, x.currency)} />)}
    </Card>
  )
}

const card: React.CSSProperties = { padding: 18, borderRadius: 16, background: 'rgba(14,11,20,.66)', border: '1px solid rgba(255,255,255,.08)' }
const capS: React.CSSProperties = { font: '500 10.5px "JetBrains Mono", monospace', letterSpacing: '.18em', opacity: .6, textTransform: 'uppercase' }
const pill: React.CSSProperties = { height: 34, padding: '0 14px', borderRadius: 999, border: '1px solid rgba(255,255,255,.12)', background: 'rgba(14,11,20,.6)', color: '#efe9f5', cursor: 'pointer', fontSize: 13 }
const pillOn: React.CSSProperties = { background: 'linear-gradient(90deg,#f5c77e,#ff4fa3)', color: '#140a12', border: 'none', fontWeight: 600 }
const inp: React.CSSProperties = { height: 36, padding: '0 12px', borderRadius: 10, border: '1px solid rgba(255,255,255,.12)', background: 'rgba(0,0,0,.35)', color: '#efe9f5', fontSize: 13 }
function Card({ title, children }: { title: string; children: React.ReactNode }) { return <div className="glass" style={card}><div style={{ ...capS, marginBottom: 10 }}>{title}</div>{children}</div> }
function Row({ left, mid, right, onClick }: { left: React.ReactNode; mid?: React.ReactNode; right: React.ReactNode; onClick?: () => void }) {
  return <div onClick={onClick} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '9px 0', borderBottom: '1px solid rgba(255,255,255,.06)', cursor: onClick ? 'pointer' : 'default', fontSize: 14 }}><div style={{ flex: 1 }}>{left}</div>{mid && <div style={{ opacity: .5, fontSize: 12 }}>{mid}</div>}<div className="mono">{right}</div></div>
}
function Empty({ children }: { children: React.ReactNode }) { return <div style={{ opacity: .5, padding: '10px 0', fontSize: 14 }}>{children}</div> }
