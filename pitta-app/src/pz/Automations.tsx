/**
 * Automatizaciones (módulo 7): cada cosa que PITTA hace sola tiene aquí su interruptor visible.
 * Nada nuevo envía al cliente sin aprobación; el único envío automático (seguimientos) está marcado como tal.
 */
import { useEffect, useState } from 'react'
import { api, openClient, toast } from './data'

type Cfg = {
  auto: { newLead: boolean; brief: boolean; briefHour: number; gcalSync: boolean }
  autopilot: boolean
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
        <Auto on={c.autopilot} disabled={busy} onChange={(v) => save({ autopilot: v }, v ? 'Seguimientos encendidos' : 'Seguimientos en pausa')} title="Seguimientos automáticos por correo"
          desc="Cadencia de correos a leads que no respondieron en sus primeros 14 días. Se para sola si el lead avanza." tag="Envía solo" risk />
        <Auto on={c.auto.gcalSync} disabled={busy} onChange={(v) => save({ auto: { gcalSync: v } })} title="Reuniones a Google Calendar"
          desc="Cada reunión con hora que agendas en PITTA aparece en tu Google Calendar, sin invitar al cliente." tag="Solo para ti" />
        <Auto on={b.enabled} disabled={busy} onChange={(v) => save({ booking: { enabled: v } }, v ? 'Reservas abiertas' : 'Reservas pausadas')} title="Página de reservas"
          desc={<>Clientes agendan solos en <a className="pz-link" href="/reservar" target="_blank" rel="noopener">pittahaya.com/reservar</a>, sin chocar con tu calendario. Apagada, la página dice que no hay horarios.</>} tag="Pública" />
      </div>

      <PilotQueue on={c.autopilot} />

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

/** Qué va a enviar el autopiloto y a quién (pausable por persona). */
function PilotQueue({ on }: { on: boolean }) {
  const [st, setSt] = useState<any>(null)
  const load = () => api({ action: 'autopilot-stats' }).then(setSt).catch(() => setSt({ upcoming: [], recent: [] }))
  useEffect(() => { load() }, [on])
  if (!st) return null
  const up = (st.upcoming || []).slice(0, 8), rec = (st.recent || []).slice(0, 5)
  const when = (iso: string) => new Date(iso).toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' })
  return (
    <div className={`pz-grid2 ${on ? '' : 'pz-off'}`} style={{ marginBottom: 16 }}>
      <div className="pz-card">
        <div className="pz-cap">Próximos seguimientos {on ? '' : '· en pausa'}</div>
        {!up.length && <p className="pz-dim">Nadie en cola. Los leads nuevos entran solos.</p>}
        {up.map((u: any) => (
          <div key={u.id} className="pz-row static">
            <button className="pz-grow" style={{ textAlign: 'left' }} onClick={() => openClient(u.id)}><b>{u.name}</b><small>Correo {u.step} de {u.totalSteps} · {u.paused ? 'pausado' : u.overdue ? 'sale en el próximo envío' : when(u.dueAt)}</small></button>
            <button className="pz-act" onClick={() => api({ action: 'lead-autofollow' }, 'POST', { id: u.id, autofollow: !!u.paused }).then(() => { toast(u.paused ? 'Reanudado' : `${u.name.split(' ')[0]} fuera de la cadencia`); load() })}>{u.paused ? 'Reanudar' : 'Pausar'}</button>
          </div>
        ))}
      </div>
      <div className="pz-card">
        <div className="pz-cap">Enviados recientemente</div>
        {!rec.length && <p className="pz-dim">Aún no ha enviado ninguno.</p>}
        {rec.map((r: any) => <button key={r.id + r.at} className="pz-row" onClick={() => openClient(r.id)}><span className="pz-grow"><b>{r.name}</b><small>Correo {r.step} · {r.at ? when(r.at) : ''}</small></span></button>)}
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
