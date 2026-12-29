/**
 * Bandeja inteligente: lee el Gmail de Juan, enlaza cada correo con el planeta del cliente,
 * lo clasifica por reglas y prepara la respuesta. Nada se envía sin que Juan pulse Enviar.
 */
import { useEffect, useState } from 'react'
import { api, connectGmail, loadInbox, openClient, replyMail, useP, type Mail } from './data'

const KIND: Record<Mail['kind'], [string, string]> = {
  cliente: ['Cliente', 'var(--leaf)'], pago: ['Pago', 'var(--gold)'], reunion: ['Reunión', '#8c7bff'],
  'posible-lead': ['Posible lead', 'var(--pink)'], aviso: ['Aviso', 'var(--dim)'], otro: ['Otro', 'var(--dim)'],
}
const ago = (d: string) => { const h = (Date.now() - +new Date(d)) / 36e5; return h < 1 ? 'ahora' : h < 24 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} d` }

export function InboxCard() {
  const inbox = useP((s) => s.inbox)
  const [filter, setFilter] = useState<'importantes' | 'todos'>('importantes')
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => { loadInbox(); const t = setInterval(loadInbox, 120e3); return () => clearInterval(t) }, [])

  // Estados vacíos honestos: nunca mostramos correos inventados.
  if (inbox.state === 'unconfigured') return <div className="pz-card"><div className="pz-cap">Bandeja</div><p className="pz-dim">Gmail aún no está habilitado en el servidor. Falta el permiso de Google (te guío paso a paso).</p></div>
  if (inbox.state === 'off') return (
    <div className="pz-card pz-connect"><div className="pz-cap">Bandeja</div>
      <p>Conecta tu Gmail y PITTA leerá tus correos, sabrá de qué cliente es cada uno y te dejará la respuesta lista para aprobar.</p>
      <button className="pz-btn gold" onClick={connectGmail}>Conectar Gmail</button></div>
  )
  if (inbox.state === 'loading' || inbox.state === 'idle') return <div className="pz-card"><div className="pz-cap">Bandeja</div><p className="pz-dim">Leyendo tu Gmail…</p></div>

  const list = inbox.messages.filter((m) => filter === 'todos' || !['aviso', 'otro'].includes(m.kind))
  return (
    <div className="pz-card">
      <div className="pz-inline" style={{ justifyContent: 'space-between' }}>
        <div className="pz-cap">Bandeja · {inbox.email} · {inbox.messages.filter((m) => m.lead).length} de clientes</div>
        <div className="pz-seg">{(['importantes', 'todos'] as const).map((f) => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f}</button>)}</div>
      </div>
      {inbox.error && <p className="pz-dim">{inbox.error}</p>}
      {!list.length && <p className="pz-dim">Nada importante en los últimos 14 días.</p>}
      {list.map((m) => (
        <div key={m.id} className={`pz-mailrow ${m.unread ? 'unread' : ''}`}>
          <button className="pz-mailhead" onClick={() => setOpen(open === m.id ? null : m.id)}>
            <span className="pz-kind" style={{ ['--c' as string]: KIND[m.kind][1] }}>{KIND[m.kind][0]}</span>
            <span className="pz-grow"><b>{m.lead ? m.lead.name : m.from.replace(/<.*>/, '').trim() || m.from_email}</b><small>{m.subject} — {m.snippet}</small></span>
            <span className="mono pz-dim">{ago(m.date)}</span>
          </button>
          {open === m.id && <Reply m={m} />}
        </div>
      ))}
    </div>
  )
}

function Reply({ m }: { m: Mail }) {
  const [body, setBody] = useState(''), [busy, setBusy] = useState(false)
  const first = (m.lead?.name || m.from.replace(/<.*>/, '')).trim().split(/\s+/)[0]
  // Borrador: IA si está encendida; si no, plantilla según la clase del correo.
  const draft = async () => {
    setBusy(true)
    try {
      const r = await api({ action: 'pitta-followup' }, 'POST', { lang: 'es', tone: 'warm', leadId: m.lead?.id, context: { name: m.lead?.name || first, company: m.lead?.company, stage: m.lead?.status, lastActivities: [`Me escribió: "${m.subject}" — ${m.snippet}`, 'Responde a su correo directamente'] } })
      if (r.text) return setBody(r.text)
    } catch {}
    finally { setBusy(false) }
    setBody(m.kind === 'pago' ? `Hola ${first},\n\nMuchas gracias, recibido. Te confirmo apenas se refleje.\n\nUn abrazo,\nJuan · Pittahaya`
      : m.kind === 'reunion' ? `Hola ${first},\n\nPerfecto. ¿Te viene bien este jueves a las 10:00 (hora Ecuador)? Si no, dime qué horario te acomoda.\n\nUn abrazo,\nJuan · Pittahaya`
      : `Hola ${first},\n\nGracias por escribir. Lo reviso y te respondo con detalle hoy mismo.\n\nUn abrazo,\nJuan · Pittahaya`)
  }
  useEffect(() => { draft() }, [m.id])
  return (
    <div className="pz-replybox">
      <textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} placeholder={busy ? 'PITTA está redactando…' : ''} />
      <div className="pz-inline">
        {m.lead && <button className="pz-btn" onClick={() => openClient(m.lead!.id)}>Ver ficha</button>}
        {!m.lead && m.kind === 'posible-lead' && <button className="pz-btn" onClick={() => useP.setState({ view: 'clients' })}>Crear como cliente</button>}
        <span className="pz-grow" />
        <button className="pz-btn gold" disabled={busy || !body.trim()} onClick={async () => { setBusy(true); try { await replyMail(m, body) } catch (e: any) { alert(e?.message || 'No se pudo enviar') } finally { setBusy(false) } }}>Aprobar y enviar</button>
      </div>
    </div>
  )
}
