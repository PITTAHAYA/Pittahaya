/**
 * Automatizaciones (módulo 7): cada cosa que PITTA hace sola tiene aquí su interruptor visible.
 * Nada nuevo envía al cliente sin aprobación; el único envío automático (seguimientos) está marcado como tal.
 */
import { useEffect, useState } from 'react'
import { api, openClient, toast } from './data'

type Cfg = {
  auto: { newLead: boolean; brief: boolean; briefHour: number; gcalSync: boolean }
  autopilot: boolean
  approve: boolean
  booking: { enabled: boolean; days: number[]; start: string; end: string; slot: number; noticeH: number; horizonD: number }
  ai: boolean; telegram: boolean
}
const DAYS = ['D', 'L', 'M', 'X', 'J', 'V', 'S']
const vanToLocal = (hm: string) => { // la hora de Vancouver (UTC−7 fijo) mostrada en la hora de este dispositivo
  const [h, m] = hm.split(':').map(Number), d = new Date(); d.setUTCHours(h + 7, m, 0, 0)
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

export function AutomationsView() {
  const [c, setC] = useState<Cfg | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => { api({ action: 'automations' }).then(setC).catch(() => toast('No pude cargar las automatizaciones')) }, [])
  const save = async (body: Record<string, unknown>, msg = 'Guardado') => {
    setBusy(true)
    try { setC(await api({ action: 'automations' }, 'POST', body)); toast(msg) } catch (e: any) { toast(e?.message || 'No se pudo guardar') } finally { setBusy(false) }
  }
  if (!c) return <div className="pz-wrap"><div className="pz-card"><p className="pz-dim">Cargando…</p></div></div>
  const b = c.booking, local = Intl.DateTimeFormat().resolvedOptions().timeZone !== 'America/Vancouver'
  return (
    <div className="pz-wrap">
      <div className="pz-pagehead"><div><div className="pz-cap">Automatizaciones</div><h1 className="serif">Lo que PITTA hace por ti</h1></div></div>
      {!c.ai && <div className="pz-alert warn"><i />El interruptor de IA (abajo a la derecha) está apagado: el aviso de leads y el informe de la mañana no corren hasta que lo enciendas.</div>}
      {!c.telegram && <div className="pz-alert warn"><i />Telegram no está configurado: los avisos de PITTA no tienen a dónde llegar.</div>}

      <div className="pz-autos">
        <GreetVoice />
        <Auto on={c.auto.newLead} disabled={busy} onChange={(v) => save({ auto: { newLead: v } })} title="Lead nuevo → resumen y borrador"
          desc="Cuando entra un lead, PITTA te escribe por Telegram quién es y te deja listo el primer correo. Tú lo apruebas." tag="Pide aprobación" />
        <Auto on={c.auto.brief} disabled={busy} onChange={(v) => save({ auto: { brief: v } })} title="Informe de la mañana"
          desc={<>Cada día, quién espera respuesta, reuniones, quién se enfría y lo primero que harías. A las{' '}
            <select value={c.auto.briefHour} disabled={busy} onChange={(e) => save({ auto: { briefHour: +e.target.value } })}>{[5, 6, 7, 8, 9, 10, 11, 12].map((h) => <option key={h} value={h}>{h}:00</option>)}</select>{' '}
            hora de Vancouver{local ? ` (${vanToLocal(String(c.auto.briefHour).padStart(2, '0') + ':00')} tu hora)` : ''}.</>} tag="Solo para ti" />
        <Auto on={c.autopilot} disabled={busy} onChange={(v) => save({ autopilot: v }, v ? 'Follow ups encendidos' : 'Todo en pausa: no sale ningún follow up')} title="Follow ups por correo"
          desc="Solo a quien ya recibió tu primer correo y nunca respondió. Máximo 4, cada vez más espaciados (día 3, 7, 14 y 30). Antes de cada uno reviso tu Gmail: si respondió, cancelo todo." tag={c.approve ? 'Pide aprobación' : 'Envía solo'} risk={!c.approve} />
        <Auto on={c.approve} disabled={busy || !c.autopilot} onChange={(v) => save({ approve: v }, v ? 'Cada follow up espera tu aprobación' : 'Los follow ups salen solos (con todas las revisiones)')} title="Aprobar cada follow up"
          desc="Mientras esté encendido, ningún follow up sale sin que lo leas y apruebes aquí o en Telegram. Apágalo cuando confíes." tag="Recomendado al inicio" />
        <Auto on={c.auto.gcalSync} disabled={busy} onChange={(v) => save({ auto: { gcalSync: v } })} title="Reuniones a Google Calendar"
          desc="Cada reunión con hora que agendas en PITTA aparece en tu Google Calendar, sin invitar al cliente." tag="Solo para ti" />
        <Auto on={b.enabled} disabled={busy} onChange={(v) => save({ booking: { enabled: v } }, v ? 'Reservas abiertas' : 'Reservas pausadas')} title="Página de reservas"
          desc={<>Clientes agendan solos en <a className="pz-link" href="/reservar" target="_blank" rel="noopener">pittahaya.com/reservar</a>, sin chocar con tu calendario. Apagada, la página dice que no hay horarios.</>} tag="Pública" />
      </div>

      <FollowupDesk on={c.autopilot} />
      <StyleDesk />

      <div className={`pz-card big ${b.enabled ? '' : 'pz-off'}`}>
        <div className="pz-cap">Horario de reservas · hora de Vancouver</div>
        <div className="pz-hours">
          <label>Días<div className="pz-days">{DAYS.map((d, i) => <button key={i} disabled={busy} className={b.days.includes(i) ? 'on' : ''} onClick={() => save({ booking: { days: b.days.includes(i) ? b.days.filter((x) => x !== i) : [...b.days, i] } })}>{d}</button>)}</div></label>
          <label>Abre<input type="time" step={900} defaultValue={b.start} onBlur={(e) => e.target.value !== b.start && save({ booking: { start: e.target.value } })} />{local && <small>{vanToLocal(b.start)} tu hora</small>}</label>
          <label>Cierra<input type="time" step={900} defaultValue={b.end} onBlur={(e) => e.target.value !== b.end && save({ booking: { end: e.target.value } })} />{local && <small>{vanToLocal(b.end)} tu hora</small>}</label>
          <label>Duración<select value={b.slot} disabled={busy} onChange={(e) => save({ booking: { slot: +e.target.value } })}>{[15, 30, 45, 60].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
          <label>Aviso mínimo<select value={b.noticeH} disabled={busy} onChange={(e) => save({ booking: { noticeH: +e.target.value } })}>{[0, 2, 4, 12, 24, 48].map((h) => <option key={h} value={h}>{h ? `${h} h` : 'ninguno'}</option>)}</select></label>
          <label>Hasta<select value={b.horizonD} disabled={busy} onChange={(e) => save({ booking: { horizonD: +e.target.value } })}>{[7, 14, 21, 30, 60].map((d) => <option key={d} value={d}>{d} días</option>)}</select></label>
        </div>
        <p className="pz-dim" style={{ fontSize: 12, marginTop: 10 }}>Cada cliente ve estas horas convertidas a su zona. Tus eventos de Google y reuniones del CRM se restan solos.</p>
      </div>
    </div>
  )
}

function Auto({ on, onChange, title, desc, tag, risk, disabled }: { on: boolean; onChange: (v: boolean) => void; title: string; desc: React.ReactNode; tag: string; risk?: boolean; disabled?: boolean }) {
  return (
    <div className={`pz-auto ${on ? 'on' : ''}`}>
      <div className="pz-grow"><div className="pz-inline" style={{ gap: 10 }}><b>{title}</b><span className={`pz-tag ${risk ? 'risk' : ''}`}>{tag}</span></div><p>{desc}</p></div>
      <button role="switch" aria-checked={on} aria-label={title} disabled={disabled} className="pz-switch" onClick={() => onChange(!on)}><i /></button>
    </div>
  )
}

/** Mesa de follow ups: lo que espera tu aprobación, quién está en secuencia y el registro completo. */
function FollowupDesk({ on }: { on: boolean }) {
  const [d, setD] = useState<any>(null), [edit, setEdit] = useState<Record<string, string>>({}), [busy, setBusy] = useState('')
  const load = () => api({ action: 'sendlog' }).then((r) => setD({ pending: [], seqs: [], items: [], suppressed: [], ...(r || {}) })).catch(() => setD({ pending: [], seqs: [], items: [], suppressed: [] }))
  useEffect(() => { load() }, [on])
  if (!d) return null
  const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  const decide = async (p: any, yes: boolean) => {
    setBusy(p.id)
    try {
      const r = await api({ action: 'pitta-approve' }, 'POST', { id: p.id, approve: yes, ...(edit[p.id] && edit[p.id] !== p.body ? { body: edit[p.id] } : {}) })
      toast(r.text || (yes ? 'Enviado' : 'Descartado'), r.ok ? undefined : 'err')
    } catch (e: any) { toast(e?.message || 'No se pudo', 'err') } finally { setBusy(''); load() }
  }
  const active = (d.seqs || []).filter((s: any) => !s.stopped), stopped = (d.seqs || []).filter((s: any) => s.stopped).slice(0, 6)
  return (
    <div style={{ display: 'grid', gap: 16, marginBottom: 16 }}>
      <div className="pz-card">
        <div className="pz-cap">Por aprobar · {d.pending.length}</div>
        {!d.pending.length && <p className="pz-dim">Nada esperando. Cuando a alguien le toque un follow up, aparece aquí y te aviso por Telegram.</p>}
        {d.pending.map((p: any) => (
          <div key={p.id} className="pz-approve">
            <div className="pz-inline" style={{ justifyContent: 'space-between', gap: 10 }}>
              <button className="pz-link" style={{ marginTop: 0 }} onClick={() => openClient(p.lead_id)}><b>{p.name}</b> · {p.type === 'followup' ? `follow up ${p.n} de 4` : 'primer correo'}</button>
              <small className="pz-dim">{p.why}</small>
            </div>
            <textarea rows={5} value={edit[p.id] ?? p.body} onChange={(e) => setEdit({ ...edit, [p.id]: e.target.value })} />
            <small className="pz-dim">Si lo corriges, PITTA guarda tu versión para aprender cómo escribes. Antes de enviar vuelvo a revisar tu Gmail.</small>
            <div className="pz-inline" style={{ gap: 8, marginTop: 8 }}>
              <button className="pz-btn gold" disabled={!!busy} onClick={() => decide(p, true)}>{busy === p.id ? 'Revisando…' : 'Aprobar y enviar'}</button>
              <button className="pz-btn" disabled={!!busy} onClick={() => decide(p, false)}>Descartar</button>
            </div>
          </div>
        ))}
      </div>
      {d.results && d.results.totals.sent > 0 && <Results r={d.results} />}
      <div className="pz-grid2">
        <div className={`pz-card ${on ? '' : 'pz-off'}`}>
          <div className="pz-cap">En secuencia {on ? `· ${active.length}` : '· en pausa'}</div>
          {!active.length && <p className="pz-dim">Nadie. Una persona entra aquí cuando le envías tu primer correo desde PITTA.</p>}
          {active.map((s: any) => <button key={s.id} className="pz-row" onClick={() => openClient(s.id)}><span className="pz-grow"><b>{s.name}</b><small>{s.sent} de {s.total} enviados{s.next ? ` · próximo ${when(s.next)}` : ''}</small></span></button>)}
          {!!stopped.length && <div className="pz-cap" style={{ marginTop: 14 }}>Detenidos</div>}
          {stopped.map((s: any) => <button key={s.id} className="pz-row" onClick={() => openClient(s.id)}><span className="pz-grow"><b>{s.name}</b><small>{s.stopped.why}</small></span></button>)}
        </div>
        <div className="pz-card">
          <div className="pz-cap">Registro · qué, cuándo y por qué</div>
          {!d.items.length && <p className="pz-dim">Todavía no hay movimientos.</p>}
          <div className="pz-log">{d.items.slice(0, 40).map((x: any, i: number) => (
            <div key={i} className={`pz-logrow ${/^enviado/.test(x.result) ? 'ok' : /bloqueado|error/.test(x.result) ? 'bad' : ''}`}>
              <small>{when(x.at)}</small>
              <span><b>{x.name || x.to || 'PITTA'}</b> {x.kind === 'followup' ? `· follow up ${x.n}` : x.kind === 'baja' ? '· baja' : x.kind === 'ajuste' ? '' : '· correo'} — {x.result}{x.why ? <em> ({x.why})</em> : null}</span>
            </div>))}</div>
          {!!d.suppressed.length && <p className="pz-dim" style={{ marginTop: 10, fontSize: 12 }}>{d.suppressed.length} persona{d.suppressed.length > 1 ? 's' : ''} dada{d.suppressed.length > 1 ? 's' : ''} de baja: PITTA nunca más les escribe.</p>}
        </div>
      </div>
    </div>
  )
}

/** Saludo hablado al entrar: preferencia de este dispositivo (en el celular quizá prefieras silencio). */
function GreetVoice() {
  const [on, setOn] = useState(localStorage.getItem('pitta_greet_voice') !== '0')
  return <Auto on={on} onChange={(v) => { localStorage.setItem('pitta_greet_voice', v ? '1' : '0'); setOn(v); toast(v ? 'PITTA te saludará en voz alta al entrar' : 'Saludo solo en texto') }} title="Saludo y resumen al entrar"
    desc="Al abrir PITTA te saluda según tu hora y te dice cuántos clientes tienes, quién espera respuesta, tus reuniones de hoy y cuánto te deben. Una vez por sesión." tag="Este dispositivo" />
}

/** Qué está funcionando: respuestas, reuniones y ventas ligadas al correo que las trajo. */
function Results({ r }: { r: { by: Record<string, { sent: number; reply: number; meeting: number; won: number }>; totals: { sent: number; reply: number; meeting: number; won: number; lost: number }; recent: any[] } }) {
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) + '%' : '—')
  const OUT: Record<string, string> = { reply: 'respondió', meeting: 'agendó reunión', qualified: 'calificó', proposal_sent: 'pidió propuesta', won: 'compró', lost: 'se perdió' }
  const rows = Object.entries(r.by).sort(([a], [b]) => a.localeCompare(b))
  return (
    <div className="pz-card">
      <div className="pz-cap">Resultados · {r.totals.sent} correos · {pct(r.totals.reply, r.totals.sent)} respondieron · {r.totals.meeting} reuniones · {r.totals.won} ventas</div>
      <div className="pz-results">
        {rows.map(([k, v]) => <div key={k} className="pz-row"><span className="pz-grow"><b>{k === 'first' ? 'Primer correo' : k === 'reply' ? 'Respuestas tuyas' : k.replace('followup', 'Follow up')}</b><small>{v.sent} enviados</small></span><span className="mono">{pct(v.reply, v.sent)}</span></div>)}
      </div>
      {!!r.recent.length && <small className="pz-dim">Último: {r.recent[0].name || 'un cliente'} {OUT[r.recent[0].outcome] || r.recent[0].outcome}{r.recent[0].subject ? ` tras “${r.recent[0].subject}”` : ''}. PITTA aprende de los correos que funcionan.</small>}
    </div>
  )
}

/** Tu estilo: PITTA propone correos reales de tu Gmail enviado; sólo usa los que apruebas. */
function StyleDesk() {
  type Mail = { id: string; to: string; subject: string; date: string; body: string }
  const [st, setSt] = useState<{ candidates: Mail[]; approved: Mail[] } | null>(null)
  const [busy, setBusy] = useState(false), [open, setOpen] = useState<string | null>(null)
  const norm = (r: any) => ({ candidates: [], approved: [], ...(r || {}) })
  useEffect(() => { api({ action: 'pitta-style' }).then((r) => setSt(norm(r))).catch(() => setSt(norm(null))) }, [])
  const refresh = async () => {
    setBusy(true)
    try { const r = await api({ action: 'pitta-style' }, 'POST', { refresh: true }); if (r.error) toast(r.error, 'err'); else { setSt(norm(r)); toast(r.added ? `${r.added} correos tuyos para revisar` : 'No encontré correos nuevos que sirvan') } } catch (e) { toast(String((e as Error).message || e), 'err') }
    setBusy(false)
  }
  const decide = (id: string, what: 'approve' | 'reject' | 'remove') => api({ action: 'pitta-style' }, 'POST', { id, what }).then((r) => setSt(norm(r))).catch(() => toast('No se pudo guardar', 'err'))
  if (!st) return null
  return (
    <div className="pz-card" style={{ marginTop: 16 }}>
      <div className="pz-inline" style={{ justifyContent: 'space-between', gap: 10 }}>
        <div className="pz-cap">Tu estilo · {st.approved.length} de 12 aprobados</div>
        <button className="pz-btn" disabled={busy} onClick={refresh}>{busy ? 'Leyendo tu Gmail…' : 'Buscar en mi Gmail enviado'}</button>
      </div>
      <p className="pz-dim">PITTA escribe como tú usando sólo los correos que apruebas aquí. Elige los que suenan a ti con clientes. Nada de esto se envía a nadie.</p>
      {st.candidates.map((m) => (
        <div key={m.id} className="pz-approve">
          <button className="pz-row" onClick={() => setOpen(open === m.id ? null : m.id)}><span className="pz-grow"><b>{m.subject || '(sin asunto)'}</b><small>{m.to} · {m.date}</small></span></button>
          {open === m.id && <pre className="pz-mailbody">{m.body}</pre>}
          <div className="pz-inline" style={{ gap: 8 }}>
            <button className="pz-btn gold" onClick={() => decide(m.id, 'approve')}>Suena a mí</button>
            <button className="pz-btn" onClick={() => decide(m.id, 'reject')}>No</button>
          </div>
        </div>
      ))}
      {!!st.approved.length && <div className="pz-cap" style={{ marginTop: 14 }}>Aprobados</div>}
      {st.approved.map((m) => <div key={m.id} className="pz-row"><span className="pz-grow"><b>{m.subject || '(sin asunto)'}</b><small>{m.to} · {m.date}</small></span><button className="pz-act ghost" onClick={() => decide(m.id, 'remove')}>Quitar</button></div>)}
    </div>
  )
}
