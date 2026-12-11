import { useEffect, useRef, useState } from 'react'
import { approve, askPitta, daysSince, daysUntil, flag, health, openClient, scheduleMeeting, useP, type Lead , loadGcal, leadForEvent, connectGmail, toast, BOOKING_URL , speak as speakOut, listen as dictate } from './data'
import { LeadRow } from './LeadRow'
import { localZoneName, wallIn } from './time'
import { InboxCard } from './Inbox'

/* ------------------------------------------------------------------ AGENDA */
export function AgendaView() {
  const meetings = useP((s) => s.meetings), leads = useP((s) => s.leads), gcal = useP((s) => s.gcal)
  useEffect(() => { loadGcal() }, [])
  const days = Array.from({ length: 14 }, (_, i) => wallIn(Date.now() + i * 864e5).date) // fechas locales, no UTC
  const [f, setF] = useState({ id: '', what: 'Reunión', date: days[1], time: '10:00' })
  const open = leads.filter((l) => l.status !== 'lost')
  const late = meetings.filter((m) => daysUntil(m.due_date) < 0)
  return (
    <div className="pz-wrap">
      <div className="pz-pagehead"><div><div className="pz-cap">Agenda</div><h1 className="serif">Próximas dos semanas</h1></div>
        {/* Estado real de la conexión con Google + enlace público para que los clientes reserven solos. */}
        <div className="pz-inline">
          {gcal.state === 'ok' && <span className="pz-dim">Sincronizado con Google Calendar</span>}
          {(gcal.state === 'off' || gcal.state === 'reconnect') && <button className="pz-btn" onClick={connectGmail}>{gcal.state === 'reconnect' ? 'Dar permiso de calendario' : 'Conectar Google Calendar'}</button>}
          <button className="pz-btn gold" onClick={() => { navigator.clipboard?.writeText(BOOKING_URL); toast('Enlace de reservas copiado') }}>Copiar enlace de reservas</button>
          <a className="pz-btn" href={BOOKING_URL} target="_blank" rel="noopener">Ver página</a>
        </div></div>
      <div className="pz-cal">
        {days.map((d, i) => {
          const list = meetings.filter((m) => m.due_date === d), dt = new Date(d + 'T12:00')
          const gl = gcal.events.filter((e) => e.date === d)
          return (
            <div key={d} className={`pz-day ${i === 0 ? 'today' : ''} ${dt.getDay() % 6 === 0 ? 'weekend' : ''} ${list.length || gl.length ? 'has' : ''}`}>
              <div className="pz-dayhead"><span>{dt.toLocaleDateString('es', { weekday: 'short' })}</span><b>{dt.getDate()}</b></div>
              {list.map((m) => <button key={m.id} className="pz-event" onClick={() => openClient(m.lead_id)}><b>{(m.time ? m.time + ' · ' : '') + (m.label || m.title.replace(/^📅\s*/, ''))}</b><small>{m.lead?.name}</small></button>)}
              {gl.map((e) => { const l = leadForEvent(e); return <a key={e.id} className="pz-event g" href={l ? undefined : e.link} target="_blank" rel="noopener" onClick={(ev) => { if (l) { ev.preventDefault(); openClient(l.id) } }}><b>{e.time ? e.time + ' · ' : ''}{e.title}</b><small>{l ? l.name : 'Google Calendar'}</small></a> })}
            </div>
          )
        })}
      </div>
      <div className="pz-grid2">
        <div className="pz-card">
          <div className="pz-cap">Agendar</div>
          <form className="pz-stack" onSubmit={(e) => { e.preventDefault(); const l = leads.find((x) => x.id === f.id); if (!l) return; scheduleMeeting(l.id, `${f.what} con ${l.name.split(' ')[0]}`, f.date, f.time).catch(() => {}) }}>
            <select value={f.id} onChange={(e) => setF({ ...f, id: e.target.value })}><option value="">¿Con quién?</option>{open.map((l) => <option key={l.id} value={l.id}>{l.name}{l.company ? ' · ' + l.company : ''}</option>)}</select>
            <input value={f.what} onChange={(e) => setF({ ...f, what: e.target.value })} placeholder="Qué" />
            <div className="pz-inline"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /><input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></div>
            <p className="pz-dim">Hora de {localZoneName()} (tu hora). Se guarda en hora de Vancouver y cada quien la ve en la suya.</p>
            <button className="pz-btn gold" disabled={!f.id}>Agendar · aparece en tu mundo</button>
          </form>
        </div>
        <div className="pz-card">
          <div className="pz-cap">Más adelante {late.length ? `· ${late.length} pasadas sin cerrar` : ''}</div>
          {meetings.filter((m) => daysUntil(m.due_date) >= 14 || daysUntil(m.due_date) < 0).map((m) => <button key={m.id} className="pz-row" onClick={() => openClient(m.lead_id)}><span className="pz-when">{m.due_date}</span><span className="pz-grow"><b>{(m.time ? m.time + ' · ' : '') + (m.label || m.title.replace(/^📅\s*/, ''))}</b><small>{m.lead?.name}</small></span></button>)}
          {!meetings.filter((m) => daysUntil(m.due_date) >= 14 || daysUntil(m.due_date) < 0).length && <div className="pz-empty"><b className="serif">Las dos próximas semanas lo cubren todo</b><span>Aquí aparecerán las reuniones de más adelante y las pasadas que no marcaste como hechas.</span><button className="pz-btn" onClick={() => { navigator.clipboard?.writeText(BOOKING_URL); toast('Enlace de reservas copiado') }}>Compartir enlace de reservas</button></div>}
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ CORREOS */
export function MailView() {
  const leads = useP((s) => s.leads), chat = useP((s) => s.chat)
  const pending = chat.flatMap((m) => m.pending || [])
  const toAnswer = leads.filter((l) => l.status === 'new').slice(0, 20)
  const followUp = leads.filter((l) => !['new', 'won', 'lost'].includes(l.status) && health(l) !== 'ok' && l.email).slice(0, 20)
  const paying = leads.filter((l) => l.status === 'won' && (Number(l.deal_value) || 0) > (Number(l.amount_paid) || 0) && l.email)
  const Section = ({ title, hint, list }: { title: string; hint: string; list: Lead[] }) => (
    <div className="pz-card"><div className="pz-cap">{title} · {list.length}</div><p className="pz-dim" style={{ marginBottom: 8 }}>{hint}</p>{list.map((l) => <LeadRow key={l.id} l={l} />)}{!list.length && <p className="pz-dim">Nada aquí. 👌</p>}</div>
  )
  return (
    <div className="pz-wrap">
      <div className="pz-pagehead"><div><div className="pz-cap">Correos</div><h1 className="serif">Tu bandeja, con contexto</h1></div></div>
      <InboxCard />
      {!!pending.length && (
        <div className="pz-card" style={{ marginBottom: 16 }}>
          <div className="pz-cap">Borradores de PITTA esperando tu aprobación</div>
          {pending.map((p) => <Approval key={p.id} p={p} />)}
        </div>
      )}
      <div className="pz-grid3">
        <Section title="Responder" hint="Leads nuevos. Contestar rápido es lo que más cierra." list={toAnswer} />
        <Section title="Seguimiento" hint="Se están enfriando: un correo corto los recupera." list={followUp} />
        <Section title="Cobro" hint="Ganados con saldo: recordatorio amable." list={paying} />
      </div>
      <p className="pz-dim" style={{ marginTop: 14, fontSize: 12.5 }}>Toca un cliente para que PITTA te prepare el correo. Tú lo revisas y lo apruebas antes de enviarlo.</p>
    </div>
  )
}

function Approval({ p }: { p: { id: string; label: string; preview: string } }) {
  return (
    <div className="pz-approval">
      <b>{p.label}</b><p>{p.preview}</p>
      <div className="pz-inline"><button className="pz-btn" onClick={() => approve(p, false)}>Descartar</button><button className="pz-btn gold" onClick={() => approve(p, true)}>Aprobar y enviar</button></div>
    </div>
  )
}

/* ------------------------------------------------------------------ PITTA (agente) */
const SUGGEST = ['¿Cómo va mi negocio esta semana?', '¿A quién debo llamar hoy?', '¿Quién me debe dinero?', 'Redacta un seguimiento para el lead más caliente', 'Agenda una llamada con mi próximo cliente el viernes a las 10']

export function PittaView() {
  const chat = useP((s) => s.chat), aiOn = useP((s) => s.aiOn), leads = useP((s) => s.leads)
  const [q, setQ] = useState(''), [busy, setBusy] = useState(false), [listening, setListening] = useState(false), [speak, setSpeak] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [chat.length])
  const send = async (text: string) => {
    if (!text.trim() || busy) return
    setQ(''); setBusy(true)
    const say = await askPitta(text.trim()); setBusy(false)
    if (speak && say) speakOut(say, 'es')
  }
  const listen = () => {
    if (listening) { dictate('es', () => {}); return }
    const ok = dictate('es', (t) => { setSpeak(true); send(t) }, () => setListening(false), (t) => setQ(t))
    if (!ok) toast('Este navegador no tiene dictado. Usa Chrome o Safari.', 'err'); else setListening(true)
  }
  const forgotten = leads.filter((l) => health(l) === 'risk').length
  return (
    <div className="pz-wrap pz-chatwrap">
      <div className="pz-pagehead"><div><div className="pz-cap">PITTA · tu agente</div><h1 className="serif">Pídeme lo que sea de tu negocio</h1></div></div>
      {aiOn === false && <div className="pz-card pz-warn">PITTA está dormida para no gastar: entiende órdenes simples (abre, llama, WhatsApp a un cliente). Despiértala arriba para que piense, redacte y agende sola.</div>}
      <div className="pz-chat">
        {!chat.length && (
          <div className="pz-hello-pitta">
            <div className="pz-orb" />
            <p className="serif">Hola Juan. Tienes {leads.length} clientes{forgotten ? `, y ${forgotten} se están enfriando` : ''}. ¿Qué hacemos?</p>
            <div className="pz-suggest">{SUGGEST.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
          </div>
        )}
        {chat.map((m, i) => (
          <div key={i} className={`pz-msg ${m.who}`}>
            <p>{m.text}</p>
            {m.links?.map((x) => <a key={x.url} className="pz-btn" href={x.url} target="_blank" rel="noopener">{x.label}</a>)}
            {m.pending?.map((p) => <Approval key={p.id} p={p} />)}
          </div>
        ))}
        {busy && <div className="pz-msg pitta"><p className="pz-typing"><i /><i /><i /></p></div>}
        <div ref={end} />
      </div>
      <form className="pz-composer" onSubmit={(e) => { e.preventDefault(); send(q) }}>
        <button type="button" className={`pz-mic ${listening ? 'on' : ''}`} onClick={listen} title="Hablar (gratis, voz del navegador)" aria-pressed={listening}><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" fill="currentColor" /><path d="M5 11a7 7 0 0014 0M12 18v3" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" /></svg></button>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ej: ¿quién no ha respondido mi propuesta? · agenda con Mario el viernes 10:00" />
        <span className="pz-voicetog" title="PITTA responde en voz alta"><button type="button" role="switch" aria-checked={speak} aria-label="Respuesta en voz alta" className="pz-switch" onClick={() => setSpeak(!speak)}><i /></button>Voz</span>
        <button className="pz-btn gold" disabled={busy}>Enviar</button>
      </form>
      <p className="pz-dim" style={{ marginTop: 8 }}>Todo lo que vaya a un cliente (correos) te lo muestro primero para que lo apruebes. {flag('ec')} {flag('ca')} · días sin hablar más altos primero: {leads.filter((l) => l.status !== 'lost').sort((a, b) => daysSince(b.updated_at) - daysSince(a.updated_at)).slice(0, 3).map((l) => l.name.split(' ')[0]).join(', ') || '—'}</p>
    </div>
  )
}
