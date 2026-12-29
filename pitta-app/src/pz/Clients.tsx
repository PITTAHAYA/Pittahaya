import { Avatar } from '../ui/Avatar'
import { useStore } from '../store/useStore'
const CHIP: Record<string, string> = { new: 'lead', contacted: 'qualified', qualified: 'proposal', proposal_sent: 'negotiation', won: 'won', lost: 'lost' }
/** Mismo planeta/avatar que en la galaxia; si aún no existe, uno con el tono del nombre. */
const nebOf = (l: { id: string; name: string }) => useStore.getState().clients.find((c) => c.id === String(l.id)) || { id: l.id, hue: [...String(l.id)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7), name: l.name || '?', initial: (l.name || '?').slice(0, 1).toUpperCase() }
import { useMemo, useState } from 'react'
import { ProspectShot } from './Prospect'
import { balance, createLead, cur, daysSince, flag, health, money, openClient, setStage, STAGE_COLOR, STAGE_ES, STAGES, useP, type Lead, type Stage, download, toast } from './data'

/** Todos tus clientes, en un botón. Lista o tablero por etapa (arrastrar para mover). */
export function ClientsView() {
  const leads = useP((s) => s.leads)
  const [mode, setMode] = useState<'list' | 'board'>('list')
  const [q, setQ] = useState(''), [st, setSt] = useState<'all' | Stage>('all'), [ct, setCt] = useState('all'), [sort, setSort] = useState<'recent' | 'value' | 'cold'>('recent')
  const [adding, setAdding] = useState(false), [shot, setShot] = useState(false)
  const list = useMemo(() => {
    const n = q.toLowerCase()
    return leads.filter((l) => (st === 'all' || l.status === st) && (ct === 'all' || l.country === ct) && (!n || [l.name, l.company, l.email, l.phone, l.service].join(' ').toLowerCase().includes(n)))
      .sort((a, b) => sort === 'value' ? (Number(b.deal_value) || 0) - (Number(a.deal_value) || 0) : sort === 'cold' ? daysSince(b.updated_at) - daysSince(a.updated_at) : String(b.created_at).localeCompare(String(a.created_at)))
  }, [leads, q, st, ct, sort])
  const countries = [...new Set(leads.map((l) => l.country).filter(Boolean))]
  return (
    <div className="pz-wrap">
      <div className="pz-pagehead">
        <div><div className="pz-cap">Clientes</div><h1 className="serif">{leads.length} personas, un solo lugar</h1></div>
        <div className="pz-seg">{(['list', 'board'] as const).map((m) => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m === 'list' ? 'Lista' : 'Tablero'}</button>)}</div>
        <div className="pz-inline">
          <button className="pz-btn" onClick={() => download({ action: 'export' }, `pittahaya-clientes-${new Date().toISOString().slice(0, 10)}.csv`).then(() => toast('CSV descargado')).catch(() => toast('No se pudo exportar', 'err'))}>Exportar CSV</button>
          <button className="pz-btn" onClick={() => setShot(true)}>Desde captura</button>
          <button className="pz-btn gold" onClick={() => setAdding(true)}>＋ Nuevo cliente</button>
        </div>
      </div>
      <div className="pz-filters">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, empresa, correo, teléfono…" />
        <select value={st} onChange={(e) => setSt(e.target.value as any)}><option value="all">Todas las etapas</option>{STAGES.map((s) => <option key={s} value={s}>{STAGE_ES[s]} ({leads.filter((l) => l.status === s).length})</option>)}</select>
        <select value={ct} onChange={(e) => setCt(e.target.value)}><option value="all">Todos los países</option>{countries.map((c) => <option key={c} value={c}>{flag(c)} {String(c).toUpperCase()}</option>)}</select>
        <select value={sort} onChange={(e) => setSort(e.target.value as any)}><option value="recent">Más recientes</option><option value="value">Mayor valor</option><option value="cold">Más olvidados</option></select>
      </div>
      {mode === 'list' ? (
        <div className="pz-table">
          <div className="pz-tr pz-th"><span>Cliente</span><span>Empresa · servicio</span><span>Etapa</span><span>Valor</span><span>Saldo</span><span>Último mov.</span></div>
          {list.map((l) => (
            <button key={l.id} className="pz-tr" onClick={() => openClient(l.id)}>
              <span className="pz-who"><Avatar client={nebOf(l)} size={38} ring={l.status === 'won'} /><span><b>{flag(l.country)} {l.name}</b><small>{l.email}</small></span></span>
              <span>{l.company || '—'}<small>{l.service}</small></span>
              <span><span className={`stage-chip st-${CHIP[l.status]}`}>{STAGE_ES[l.status]}</span></span>
              <span className="mono">{money(Number(l.deal_value) || 0, cur(l))}</span>
              <span className={`mono ${balance(l) && l.status === 'won' ? 'pink' : 'pz-dim'}`}>{l.status === 'won' ? money(balance(l), cur(l)) : '—'}</span>
              <span className={health(l)}>{daysSince(l.updated_at || l.created_at)}d</span>
            </button>
          ))}
          {!list.length && <p className="pz-dim" style={{ padding: 20 }}>Nadie coincide con ese filtro.</p>}
        </div>
      ) : <Board list={list} />}
      {adding && <NewClient done={() => setAdding(false)} />}
      {shot && <ProspectShot done={() => setShot(false)} />}
    </div>
  )
}

function Board({ list }: { list: Lead[] }) {
  const [over, setOver] = useState<string | null>(null)
  return (
    <div className="pz-board">
      {STAGES.map((s) => {
        const col = list.filter((l) => l.status === s), sum = col.reduce((a, l) => a + (Number(l.deal_value) || 0), 0)
        return (
          <div key={s} className={`pz-col ${over === s ? 'over' : ''}`} style={{ ['--c' as string]: STAGE_COLOR[s] }}
            onDragOver={(e) => { e.preventDefault(); setOver(s) }} onDragLeave={() => setOver(null)}
            onDrop={(e) => { setOver(null); const id = e.dataTransfer.getData('text/plain'); const l = list.find((x) => x.id === id); if (l && l.status !== s) setStage(id, s).catch(() => {}) }}>
            <div className="pz-colhead"><b>{STAGE_ES[s]}</b><span>{col.length} · {money(sum, 'USD', true)}</span></div>
            {col.map((l) => (
              <div key={l.id} className="pz-cardlet" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', l.id)} onClick={() => openClient(l.id)}>
                <b>{flag(l.country)} {l.name}</b><small>{l.company || l.service}</small>
                <div><span className="mono">{money(Number(l.deal_value) || 0, cur(l), true)}</span><span className={health(l)}>{daysSince(l.updated_at || l.created_at)}d</span></div>
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}

function NewClient({ done }: { done: () => void }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', company: '', service: '', country: 'ec' })
  return (
    <div className="pz-modal" onClick={done}>
      <form className="pz-sheet center" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (!f.name || !(f.email || f.phone)) return; createLead(f).then(done).catch(() => {}) }}>
        <h3 className="serif">Nuevo cliente</h3>
        {(['name', 'company', 'email', 'phone', 'service'] as const).map((k) => <label key={k} className="pz-field"><span>{{ name: 'Nombre *', company: 'Empresa', email: 'Correo', phone: 'Teléfono', service: 'Qué necesita' }[k]}</span><input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
        <label className="pz-field"><span>País</span><select value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}><option value="ec">🇪🇨 Ecuador</option><option value="ca">🇨🇦 Canadá</option></select></label>
        <div className="pz-inline"><button type="button" className="pz-btn" onClick={done}>Cancelar</button><button className="pz-btn gold">Crear</button></div>
      </form>
    </div>
  )
}
