/** Crear factura o recibo dentro de PITTA (antes vivía en el CRM clásico). Guarda con número secuencial y abre el documento para imprimir/enviar. */
import { useMemo, useState } from 'react'
import { api, cur, loadAll, money, openClient, toast, useP, type Lead } from './data'

type Item = { desc: string; qty: string; price: string }
export function InvoiceForm({ l, done }: { l: Lead; done: () => void }) {
  const countries = useP((s) => s.countries)
  const country = String(l.country || 'ec').toLowerCase().startsWith('ca') ? 'ca' : 'ec'
  const c = countries.find((x) => x.code === country)
  const defRate = c ? (c.taxRate < 1 ? c.taxRate * 100 : c.taxRate) : country === 'ec' ? 15 : 0
  const [type, setType] = useState<'factura' | 'recibo'>('factura')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [items, setItems] = useState<Item[]>([{ desc: l.service || '', qty: '1', price: String(l.deal_value || '') }])
  const [rate, setRate] = useState(String(c?.registered === false ? 0 : defRate))
  const [paid, setPaid] = useState(String(l.amount_paid || ''))
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const t = useMemo(() => { const sub = items.reduce((a, i) => a + (+i.qty || 0) * (+i.price || 0), 0), tax = sub * ((+rate || 0) / 100); return { sub, tax, total: sub + tax, bal: Math.max(0, sub + tax - (+paid || 0)) } }, [items, rate, paid])
  const ccy = cur(l)
  const set = (i: number, k: keyof Item, v: string) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!items.some((i) => i.desc.trim() && +i.price > 0)) return toast('Agrega al menos un concepto con precio', 'err')
    setBusy(true)
    try {
      const { invoice } = await api({ action: 'invoice' }, 'POST', { lead_id: l.id, country, doc_type: type, client_name: l.name, client_company: l.company, client_email: l.email, client_phone: l.phone, items: items.filter((i) => i.desc.trim()).map((i) => ({ desc: i.desc.trim(), qty: +i.qty || 1, price: +i.price || 0 })), tax_rate: (+rate || 0) / 100, amount_paid: +paid || 0, notes, issue_date: date })
      toast(`${type === 'recibo' ? 'Recibo' : 'Factura'} ${invoice.number} guardada`)
      window.open(`/crm/invoice.html?invoice=${invoice.id}`, '_blank', 'noopener')
      done(); openClient(l.id, true); loadAll()
    } catch (err: any) { toast(err?.message || 'No se pudo guardar', 'err') } finally { setBusy(false) }
  }
  return (
    <form onSubmit={save} className="pz-invform">
      <div className="pz-inline" style={{ justifyContent: 'space-between' }}>
        <h3 className="serif">Nueva {type} · {l.name.split(' ')[0]}</h3>
        <div className="pz-seg">{(['factura', 'recibo'] as const).map((k) => <button type="button" key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{k === 'factura' ? 'Factura' : 'Recibo'}</button>)}</div>
      </div>
      <div className="pz-invitems">
        <div className="pz-invrow head"><span>Concepto</span><span>Cant.</span><span>Precio</span><span /></div>
        {items.map((i, n) => (
          <div key={n} className="pz-invrow">
            <input value={i.desc} onChange={(e) => set(n, 'desc', e.target.value)} placeholder="Diseño web, branding…" />
            <input value={i.qty} onChange={(e) => set(n, 'qty', e.target.value)} inputMode="decimal" />
            <input value={i.price} onChange={(e) => set(n, 'price', e.target.value)} inputMode="decimal" placeholder="0" />
            <button type="button" className="pz-act" aria-label="Quitar" onClick={() => setItems(items.length > 1 ? items.filter((_, j) => j !== n) : items)}>×</button>
          </div>
        ))}
        <button type="button" className="pz-link" onClick={() => setItems([...items, { desc: '', qty: '1', price: '' }])}>+ Agregar concepto</button>
      </div>
      <div className="pz-invfoot">
        <label>Fecha<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>{c?.taxName || 'Impuesto'} %<input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" /></label>
        <label>Ya pagado<input value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" placeholder="0" /></label>
      </div>
      <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Nota en la factura (opcional)" />
      <div className="pz-invtot">
        <span>Subtotal <b className="mono">{money(t.sub, ccy)}</b></span>
        <span>{c?.taxName || 'Impuesto'} <b className="mono">{money(t.tax, ccy)}</b></span>
        <span className="big">Total <b className="mono gold">{money(t.total, ccy)}</b></span>
        {t.bal > 0 && +paid > 0 && <span>Saldo <b className="mono pink">{money(t.bal, ccy)}</b></span>}
      </div>
      <div className="pz-inline"><button type="button" className="pz-btn" onClick={done}>Cancelar</button><button className="pz-btn gold" disabled={busy}>{busy ? 'Guardando…' : 'Guardar y abrir'}</button></div>
    </form>
  )
}
