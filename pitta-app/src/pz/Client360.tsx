import { InvoiceForm } from './Invoice'
import { Avatar } from '../ui/Avatar'
import { CountUp } from '../ui/CountUp'
import { EngagementRing } from '../ui/ClientPanel'
import { engagementOf } from '../lib/health'
import { useStore } from '../store/useStore'
/** Color de etapa igual al de la galaxia. */
const CHIP: Record<string, string> = { new: 'lead', contacted: 'qualified', qualified: 'proposal', proposal_sent: 'negotiation', won: 'won', lost: 'lost' }
import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { localZoneName, wallIn } from './time'
import { IgDM } from './Prospect'
import { loadAll, addNote, addTask, api, balance, cur, daysSince, daysUntil, fail, flag, health, initials, logPayment, money, openClient, closeClient, scheduleMeeting, sendEmail, setStage, STAGE_ES, STAGES, toast, toggleTask, updateLead, useP, type Detail, type Lead } from './data'

type Tab = 'sum' | 'conv' | 'proj' | 'money' | 'files' | 'notes' | 'time'

/** La ficha completa del cliente: todo lo que sabes de él, y todo lo que puedes hacer, en un lugar. */
export function Client360() {
  const selected = useP((s) => s.selected), detail = useP((s) => s.detail)
  const base = useP((s) => s.leads.find((l) => l.id === s.selected))
  const close = closeClient
  return (
    <AnimatePresence>
      {selected && (
        <motion.aside key={selected} className="pz-drawer" initial={{ x: '105%' }} animate={{ x: 0 }} exit={{ x: '105%' }} transition={{ type: 'spring', stiffness: 170, damping: 26 }}>
          <button className="close-btn" onClick={close} aria-label="Cerrar"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg></button>
          {base || detail ? <Body l={{ ...(base || {}), ...(detail?.lead || {}) } as Lead} d={detail} /> : <p className="pz-dim">Cargando…</p>}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

function Body({ l, d }: { l: Lead; d: Detail | null }) {
  const [tab, setTab] = useState<Tab>('sum')
  const [modal, setModal] = useState<null | 'meet' | 'mail' | 'pay' | 'edit' | 'inv' | 'paste' | 'dm'>(null)
  useEffect(() => { setTab('sum'); setModal(null) }, [l.id])
  const compose = useP((s) => s.compose)
  useEffect(() => { if (compose?.id === l.id) { setModal(compose.intent === 'meet' ? 'meet' : compose.intent === 'inv' ? 'inv' : 'mail'); if (compose.intent === 'meet' || compose.intent === 'inv') useP.setState({ compose: null }) } }, [compose, l.id])
  const meetings = useP((s) => s.meetings.filter((m) => m.lead_id === l.id))
  const value = Number(l.deal_value) || 0, paid = Number(l.amount_paid) || 0, c = cur(l), h = health(l)
  const isConv = (t: string) => /^✉️/.test(t) || /^(☏|📞|💬|◔)|llam[eéó]|llamada|whatsapp/i.test(t)
  const conv = (d?.notes || []).filter((n) => isConv(n.content))
  const notes = (d?.notes || []).filter((n) => !isConv(n.content))
  const tasks = (d?.tasks || []).filter((t) => !/^📅|^❌/.test(t.title))
  const wa = String(l.phone || '').replace(/[^\d]/g, '')
  const neb = useStore((st) => st.clients.find((x) => x.id === String(l.id)))
  return (
    <div className="pz-360">
      {/* Mismo lenguaje que el panel de la galaxia: identidad, valor y etapa de un vistazo. */}
      <header className="panel-head pz-hero">
        <div className="panel-id">
          <motion.div initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 15 }}>
            <Avatar client={neb || { id: l.id, hue: 330, name: l.name || '?', initial: initials(l.name || '?') }} size={76} ring />
          </motion.div>
          <div style={{ minWidth: 0 }}>
            <motion.div className="panel-name serif" initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.5 }}>{l.name}</motion.div>
            <div className="panel-role">{[l.company && l.company !== '—' ? l.company : '', l.service].filter(Boolean).join(' · ') || 'Sin empresa'}</div>
            <div className="panel-tags">
              <span className={`stage-chip st-${CHIP[l.status]}`}>{STAGE_ES[l.status]}</span>
              {h !== 'ok' && l.status !== 'won' && l.status !== 'lost' && <span className={`stage-chip ${h === 'risk' ? 'risk' : 'st-qualified'}`}>{h === 'risk' ? 'En riesgo' : 'Enfriándose'} · {daysSince(l.updated_at || l.created_at)}d</span>}
              {l.country && <span className="tag">{flag(l.country)} {String(l.country).toUpperCase()}</span>}
              {l.priority && <span className="tag">{l.priority}</span>}
              <span className="tag">desde {new Date(l.created_at).toLocaleDateString('es', { day: 'numeric', month: 'short' })}</span>
            </div>
          </div>
        </div>
        <div className="panel-stats">
          <div>
            <div className="kpi-label">Valor del proyecto</div>
            <CountUp className="panel-value mono gold" value={value} format={(v) => money(v, c)} duration={1.2} />
            <div className="pz-paidline">{paid > 0 ? <>Cobrado <b className="gold">{money(paid, c)}</b>{balance(l) > 0 && <> · debe <b className="pink">{money(balance(l), c)}</b></>}</> : value ? 'Sin cobros aún' : 'Ponle valor con Editar'}</div>
          </div>
          <div className="eng-wrap"><div className="kpi-label">Engagement</div><EngagementRing value={neb ? engagementOf(neb) : 50} /></div>
        </div>
        {/* La barra de etapas es también el control: toca una etapa para mover al cliente. */}
        <div className="stage-track pz-track">
          {STAGES.filter((s) => s !== 'lost').map((s, i) => {
            const idx = STAGES.indexOf(l.status)
            return (
              <button key={s} className={`stage-seg ${l.status !== 'lost' && i <= idx ? 'lit' : ''} ${i === idx ? 'now' : ''}`} onClick={() => l.status !== s && setStage(l.id, s).then(() => openClient(l.id, true)).catch(() => {})} title={`Mover a ${STAGE_ES[s]}`}>
                <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: l.status !== 'lost' && i <= idx ? 1 : 0 }} transition={{ delay: 0.2 + i * 0.08, duration: 0.5 }} />
                <span>{STAGE_ES[s]}</span>
              </button>
            )
          })}
          <button className={`pz-lostbtn ${l.status === 'lost' ? 'on' : ''}`} onClick={() => setStage(l.id, l.status === 'lost' ? 'contacted' : 'lost').then(() => openClient(l.id, true)).catch(() => {})}>{l.status === 'lost' ? 'Reactivar' : 'Perdido'}</button>
        </div>
        <div className="pz-quick">
          {l.email && <button className="btn-primary" onClick={() => setModal('mail')}><span className="spark">✦</span>Correo</button>}
          {wa && <a className="btn-ghost" href={`https://wa.me/${wa}`} target="_blank" rel="noopener">WhatsApp</a>}
          {l.phone && <a className="btn-ghost" href={`tel:${l.phone}`}>Llamar</a>}
          <button className="btn-ghost" onClick={() => setModal('meet')}>Agendar</button>
          <button className="btn-ghost" onClick={() => setModal('pay')}>Pago</button>
          <button className="btn-ghost" onClick={() => setModal('inv')}>Factura</button>
          <button className="btn-ghost" onClick={() => setModal('edit')}>Editar</button>
        </div>
      </header>

      {/* 7 pestañas: cada una responde una pregunta distinta sobre el cliente. */}
      <div className="tabs pz-tabs2">
        {([['sum', 'Resumen IA'], ['conv', `Conversaciones ${conv.length || ''}`], ['proj', 'Proyectos'], ['money', `Facturas y pagos ${d?.invoices.length || ''}`], ['files', `Archivos ${d?.files.length || ''}`], ['notes', `Notas ${notes.length || ''}`], ['time', 'Timeline']] as [Tab, string][]).map(([id, t]) => (
          <button key={id} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{t}{tab === id && <motion.span layoutId="pz-tabline" className="tab-indicator" />}</button>
        ))}
      </div>

      {/* ¿Quién es y qué hago ahora? Lectura por reglas siempre; la IA solo si Juan la pide (gasta). */}
      {tab === 'sum' && (
        <>
          <AiSummary l={l} />
          <Info l={l} />
          {l.message && <section className="pz-block"><div className="pz-cap">Mensaje original</div><p className="pz-quote">“{l.message}”</p></section>}
        </>
      )}
      {/* ¿Qué nos hemos dicho? Correos enviados + llamadas/WhatsApp registrados. */}
      {tab === 'conv' && (
        <section className="pz-block">
          <div className="pz-inline">{l.email && <button className="pz-btn gold" onClick={() => setModal('mail')}>✦ Escribir correo</button>}{wa && <a className="pz-btn" href={`https://wa.me/${wa}`} target="_blank" rel="noopener">WhatsApp</a>}<button className="pz-btn" onClick={() => setModal('dm')}>✦ DM de Instagram</button><button className="pz-btn" onClick={() => setModal('paste')}>Pegar WhatsApp / Instagram</button></div>
          {!conv.length && <p className="pz-dim">Aún no hay conversaciones. Los correos que envíes desde aquí y sus respuestas en Gmail se guardan solos; lo de WhatsApp o Instagram pégalo con el botón.</p>}
          {conv.map((n) => { const mail = /^✉️/.test(n.content); const [head, ...rest] = n.content.split('\n\n'); return <details key={n.id} className="pz-mail"><summary><b>{mail ? (/Asunto: (.*)/.exec(head) || [])[1] || 'Correo' : n.content.slice(0, 60)}</b><small>{new Date(n.created_at).toLocaleDateString('es', { day: 'numeric', month: 'short' })} · {mail ? (/NO enviado/.test(head) ? 'no enviado' : 'correo enviado') : 'llamada / mensaje'}</small></summary><p>{mail ? rest.join('\n\n') : n.content}</p></details> })}
        </section>
      )}
      {/* ¿Qué estamos haciendo para él? Servicio, etapa, pendientes y reuniones. */}
      {tab === 'proj' && (
        <>
          <section className="pz-block">
            <div className="pz-kv"><span>Servicio</span><b>{l.service || '—'}</b></div>
            <div className="pz-kv"><span>Etapa</span><b>{STAGE_ES[l.status]}</b></div>
            <div className="pz-kv"><span>Valor</span><b className="mono">{money(value, c)}</b></div>
            <div className="pz-kv"><span>Próximo seguimiento</span><b>{l.next_followup ? String(l.next_followup).slice(0, 10) : '—'}</b></div>
          </section>
          <Tasks id={l.id} tasks={tasks} />
          <section className="pz-block">
            <div className="pz-cap">Reuniones</div>
            {!meetings.length && <p className="pz-dim">Sin reuniones.</p>}
            {meetings.map((m) => <div key={m.id} className="pz-row static"><span className="pz-when">{daysUntil(m.due_date) <= 0 ? 'Hoy' : new Date(m.due_date + 'T12:00').toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' })}</span><span className="pz-grow"><b>{(m.time ? m.time + ' · ' : '') + (m.label || m.title.replace(/^📅\s*/, ''))}</b></span></div>)}
            <button className="pz-btn" onClick={() => setModal('meet')}>Agendar reunión</button>
          </section>
        </>
      )}
      {tab === 'money' && (
        <section className="pz-block">
          <div className="pz-kv"><span>Estado de pago</span><b>{l.payment_status || '—'}</b></div>
          <div className="pz-kv"><span>Vence</span><b>{l.payment_due || '—'}</b></div>
          <div className="pz-kv"><span>Moneda</span><b>{c}</b></div>
          <div className="pz-cap" style={{ marginTop: 16 }}>Facturas</div>
          {!d?.invoices.length && <p className="pz-dim">Sin facturas.</p>}
          {d?.invoices.map((v) => <a key={v.id} className="pz-row" href={`/crm/invoice.html?invoice=${v.id}`} target="_blank" rel="noopener"><span className="mono pz-dim">{v.number}</span><span className="pz-grow"><b>{v.issue_date}</b><small>{v.status}</small></span><span className="mono">{money(v.total, v.currency)}</span></a>)}
          <div className="pz-inline">
            <button className="pz-btn gold" onClick={() => setModal('pay')}>Registrar pago</button>
            <button className="pz-btn" onClick={() => setModal('inv')}>Crear factura</button>
          </div>
        </section>
      )}
      {tab === 'files' && <Files id={l.id} files={d?.files || []} />}
      {tab === 'notes' && <Notes id={l.id} notes={notes} />}
      {/* ¿Qué ha pasado y cuándo? Todo junto, lo más reciente arriba. */}
      {tab === 'time' && <Timeline l={l} d={d} />}

      <AnimatePresence>
        {modal && (
          <motion.div className="pz-sheet" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}>
            {modal === 'meet' && <MeetForm l={l} done={() => setModal(null)} />}
            {modal === 'mail' && <MailForm l={l} done={() => setModal(null)} />}
            {modal === 'paste' && <PasteForm l={l} done={() => setModal(null)} />}
            {modal === 'dm' && <DmForm l={l} done={() => setModal(null)} />}
            {modal === 'pay' && <PayForm l={l} done={() => setModal(null)} />}
            {modal === 'inv' && <InvoiceForm l={l} done={() => setModal(null)} />}
            {modal === 'edit' && <EditForm l={l} done={() => setModal(null)} />}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function read(l: Lead, h: string, meet: number, mails: number) {
  const d = daysSince(l.updated_at || l.created_at)
  if (l.status === 'won') return balance(l) > 0 ? `Ganado. Te debe ${money(balance(l), cur(l))}. Recuérdale el pago con un correo amable.` : 'Ganado y cobrado. Buen momento para pedirle una referencia o una reseña.'
  if (l.status === 'lost') return 'Perdido. Si quieres reactivarlo, un correo en 60 días suele funcionar.'
  if (l.status === 'new') return `Lead nuevo de hace ${d} día${d === 1 ? '' : 's'}. Responder en las primeras horas multiplica el cierre.`
  if (h === 'cool' && l.status === 'proposal_sent') return `Propuesta sin respuesta hace ${d} días. Escríbele hoy para no enfriarlo.`
  if (h === 'cool') return `${d} días sin contacto. Un mensaje corto lo mantiene caliente.`
  if (h === 'risk') return `${d} días sin movimiento. Se está perdiendo: llámalo o escríbele hoy.`
  if (!meet && (l.status === 'qualified' || l.status === 'proposal_sent')) return 'Está caliente y no tienes reunión agendada. Propón una para cerrar.'
  return `Al día. ${mails ? `Le has escrito ${mails} ${mails === 1 ? 'vez' : 'veces'}.` : 'Aún no le has escrito desde aquí.'}`
}

function Info({ l }: { l: Lead }) {
  const rows: [string, any][] = [['Correo', l.email], ['Teléfono', l.phone], ['Empresa', l.company], ['Servicio', l.service], ['Presupuesto', l.budget], ['Prioridad', l.priority], ['Fuente', l.source || l.utm_source], ['Sitio web', l.website]]
  return <section className="pz-block pz-info">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="pz-kv"><span>{k}</span><b>{String(v)}</b></div>)}</section>
}

function Tasks({ id, tasks }: { id: string; tasks: Detail['tasks'] }) {
  const [t, setT] = useState(''), [d, setD] = useState(wallIn(Date.now() + 864e5).date)
  return (
    <section className="pz-block">
      <div className="pz-cap">Tareas</div>
      {tasks.map((k) => (
        <label key={k.id} className={`pz-task ${k.completed ? 'done' : ''}`}>
          <input type="checkbox" checked={k.completed} onChange={() => toggleTask(k.id, !k.completed).then(() => openClient(id, true)).catch(() => {})} />
          <span className="pz-grow">{k.title}</span>
          <small className={!k.completed && daysUntil(k.due_date) < 0 ? 'pink' : ''}>{k.due_date ? new Date(k.due_date + 'T12:00').toLocaleDateString('es', { day: 'numeric', month: 'short' }) : ''}</small>
        </label>
      ))}
      <form className="pz-inline" onSubmit={(e) => { e.preventDefault(); if (t.trim()) addTask(id, t.trim(), d).then(() => { setT(''); openClient(id, true) }).catch(() => {}) }}>
        <input value={t} onChange={(e) => setT(e.target.value)} placeholder="Nueva tarea" />
        <input type="date" value={d} onChange={(e) => setD(e.target.value)} />
        <button className="pz-btn">＋</button>
      </form>
    </section>
  )
}

function Notes({ id, notes }: { id: string; notes: Detail['notes'] }) {
  const [t, setT] = useState('')
  return (
    <section className="pz-block">
      <div className="pz-cap">Historia</div>
      <form className="pz-inline" onSubmit={(e) => { e.preventDefault(); if (t.trim()) addNote(id, t.trim()).then(() => { setT(''); openClient(id, true) }).catch(() => {}) }}>
        <input value={t} onChange={(e) => setT(e.target.value)} placeholder="Escribe una nota (llamada, idea, acuerdo…)" />
        <button className="pz-btn">Guardar</button>
      </form>
      <ol className="pz-time">
        {notes.map((n) => <li key={n.id}><small>{new Date(n.created_at).toLocaleDateString('es', { day: 'numeric', month: 'short' })} · {n.author}</small><p>{n.content}</p></li>)}
      </ol>
    </section>
  )
}

function Files({ id, files }: { id: string; files: Detail['files'] }) {
  const [busy, setBusy] = useState(false)
  const up = async (fl: FileList | null) => {
    if (!fl?.length) return; setBusy(true)
    try {
      for (const f of Array.from(fl)) {
        const { signedUrl } = await api({ action: 'file-upload' }, 'POST', { lead_id: id, category: 'other', name: f.name, size: f.size })
        const r = await fetch(signedUrl, { method: 'PUT', headers: { 'Content-Type': f.type || 'application/octet-stream', 'x-upsert': 'false' }, body: f })
        if (!r.ok) throw new Error('No se pudo subir ' + f.name)
      }
      toast('✓ Guardado en la bóveda'); openClient(id, true)
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const open = async (path: string) => { const w = window.open('about:blank', '_blank'); try { const { url } = await api({ action: 'file-url', lead_id: id, path, dl: '0' }); if (w) { w.opener = null; w.location.href = url } } catch (e) { w?.close(); fail(e) } }
  return (
    <section className="pz-block">
      <label className="pz-drop"><input type="file" multiple hidden onChange={(e) => up(e.target.files)} />{busy ? 'Subiendo…' : '＋ Subir contrato, propuesta, factura… (privado)'}</label>
      {files.map((f) => <button key={f.path} className="pz-row" onClick={() => open(f.path)}><span className="pz-av">▤</span><span className="pz-grow"><b>{f.name}</b><small>{f.category} · {Math.max(1, Math.round(f.size / 1024))} KB</small></span></button>)}
    </section>
  )
}

/* ------------------------------------------------------------------ formularios */
function MeetForm({ l, done }: { l: Lead; done: () => void }) {
  const [w, setW] = useState('Reunión'), [d, setD] = useState(new Date(Date.now() + 864e5).toISOString().slice(0, 10)), [t, setT] = useState('10:00')
  return (
    <form onSubmit={(e) => { e.preventDefault(); scheduleMeeting(l.id, `${w} con ${l.name.split(' ')[0]}`, d, t).then(() => { done(); openClient(l.id, true) }).catch(() => {}) }}>
      <h3 className="serif">Agendar con {l.name.split(' ')[0]}</h3>
      <input value={w} onChange={(e) => setW(e.target.value)} placeholder="Qué (llamada, presentación…)" />
      <div className="pz-inline"><input type="date" value={d} onChange={(e) => setD(e.target.value)} /><input type="time" value={t} onChange={(e) => setT(e.target.value)} /></div>
      <p className="pz-dim">Hora de {localZoneName()} (tu hora). Aparecerá en tu mundo y en tu Google Calendar.</p>
      <div className="pz-inline"><button type="button" className="pz-btn" onClick={done}>Cancelar</button><button className="pz-btn gold">Agendar</button></div>
    </form>
  )
}

/** PITTA escribe un DM corto para Instagram con lo que sabe del cliente; Juan lo copia y lo manda. */
function DmForm({ l, done }: { l: Lead; done: () => void }) {
  const [r, setR] = useState<{ ok: boolean; body?: string; error?: string; skip_reason?: string } | null>(null)
  useEffect(() => { api({ action: 'pitta-dm' }, 'POST', { id: l.id, channel: 'instagram' }).then(setR).catch((e) => setR({ ok: false, error: String(e.message || e) })) }, [l.id])
  const handle = (/instagram:\s*@?([\w.]+)/i.exec(String((l as any).social || '')) || [])[1]
  return (
    <div>
      <h3 className="serif">DM para {l.name.split(' ')[0]}</h3>
      {!r ? <p className="pz-dim">PITTA está escribiendo…</p> : !r.ok ? <p className="pink">{r.error}</p> : r.body ? <IgDM text={r.body} handle={handle} /> : <p className="pz-dim">PITTA no propone mensaje ahora: {r.skip_reason}</p>}
      <div className="pz-inline"><button type="button" className="pz-btn" onClick={done}>Cerrar</button></div>
    </div>
  )
}

/** Pegar lo que el cliente escribió por WhatsApp/Instagram: PITTA lo recuerda, para los follow ups por correo y propone la respuesta. */
function PasteForm({ l, done }: { l: Lead; done: () => void }) {
  const [ch, setCh] = useState<'whatsapp' | 'instagram' | 'llamada'>('whatsapp'), [who, setWho] = useState<'client' | 'juan'>('client')
  const [t, setT] = useState(''), [busy, setBusy] = useState(false), [reply, setReply] = useState<{ body: string; why: string } | null>(null)
  const save = async () => {
    if (!t.trim() || busy) return
    setBusy(true)
    try {
      const r = await api({ action: 'pitta-paste' }, 'POST', { id: l.id, channel: ch, who, text: t })
      toast(r.stopped ? 'Guardado · follow ups por correo detenidos' : 'Guardado en su conversación')
      openClient(l.id, true)
      if (r.draft?.body) setReply(r.draft); else done()
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const wa = String(l.phone || '').replace(/\D/g, '')
  return (
    <form onSubmit={(e) => { e.preventDefault(); save() }}>
      <h3 className="serif">{reply ? 'Respuesta sugerida' : `Conversación con ${l.name.split(' ')[0]}`}</h3>
      {!reply ? (
        <>
          <div className="pz-seg">{(['whatsapp', 'instagram', 'llamada'] as const).map((c) => <button type="button" key={c} className={ch === c ? 'on' : ''} onClick={() => setCh(c)}>{{ whatsapp: 'WhatsApp', instagram: 'Instagram', llamada: 'Llamada' }[c]}</button>)}</div>
          <div className="pz-seg">{(['client', 'juan'] as const).map((w) => <button type="button" key={w} className={who === w ? 'on' : ''} onClick={() => setWho(w)}>{w === 'client' ? 'Escribió el cliente' : 'Escribí yo'}</button>)}</div>
          <textarea value={t} onChange={(e) => setT(e.target.value)} rows={8} placeholder={ch === 'llamada' ? 'Qué se habló en la llamada' : 'Pega aquí el mensaje o la conversación'} autoFocus />
          <small className="pz-dim">{who === 'client' ? 'Si el cliente respondió, PITTA detiene los follow ups por correo y te propone qué contestar.' : 'PITTA lo guarda en su memoria para el próximo mensaje.'}</small>
          <div className="pz-inline"><button type="button" className="pz-btn" onClick={done}>Cancelar</button><button className="pz-btn gold" disabled={busy || !t.trim()}>{busy ? 'Guardando…' : 'Guardar'}</button></div>
        </>
      ) : (
        <>
          <textarea value={reply.body} onChange={(e) => setReply({ ...reply, body: e.target.value })} rows={7} />
          {reply.why && <small className="pz-dim">{reply.why}</small>}
          <div className="pz-inline">
            <button type="button" className="pz-btn" onClick={done}>Cerrar</button>
            <button type="button" className="pz-btn" onClick={() => navigator.clipboard.writeText(reply.body).then(() => toast('Copiado'))}>Copiar</button>
            {ch === 'whatsapp' && wa && <a className="pz-btn gold" href={`https://wa.me/${wa}?text=${encodeURIComponent(reply.body)}`} target="_blank" rel="noopener" onClick={done}>Abrir en WhatsApp</a>}
          </div>
        </>
      )}
    </form>
  )
}

function MailForm({ l, done }: { l: Lead; done: () => void }) {
  const [s, setS] = useState(''), [b, setB] = useState(''), [busy, setBusy] = useState(false)
  const orig = useRef(''), setBO = (v: string) => { orig.current = v; setB(v) }
  // Desde HOY llega con intención: el borrador se redacta solo, Juan solo revisa y envía.
  useEffect(() => { const c = useP.getState().compose; if (c?.id === l.id) { useP.setState({ compose: null }); draft(c.intent) } }, [])
  const draft = async (intent?: string) => {
    setBusy(true)
    try { const r = await api({ action: 'pitta-followup' }, 'POST', { lang: 'es', leadId: l.id, tone: intent === 'collect' ? 'pro' : 'warm', context: { name: l.name, lastActivities: intent === 'collect' ? [`Saldo pendiente ${money(balance(l), cur(l))}${l.payment_due ? ', vence ' + l.payment_due : ''}: recordatorio de pago amable`] : intent === 'reply' ? ['Lead nuevo: primera respuesta, agradecer y proponer llamada corta'] : [], company: l.company, project: l.service, stage: STAGE_ES[l.status], value: Number(l.deal_value) || 0, daysSinceContact: daysSince(l.updated_at || l.created_at), notes: (useP.getState().detail?.notes || []).slice(0, 5).map((n) => n.content) } }); if (r.text) { const [first, ...rest] = String(r.text).split('\n'); const subj = /^(asunto|subject):/i.test(first) ? first.replace(/^(asunto|subject):\s*/i, '') : `Seguimiento · ${l.company || l.service || 'Pittahaya'}`; setS(subj); setBO(/^(asunto|subject):/i.test(first) ? rest.join('\n').trim() : r.text) } else { setS(`Seguimiento · ${l.company || l.service || 'tu proyecto'}`); setBO(intent === 'collect' ? `Hola ${l.name.split(' ')[0]},\n\nTe recuerdo el saldo pendiente de ${money(balance(l), cur(l))}${l.payment_due ? ' (vence ' + l.payment_due + ')' : ''} por ${l.service || 'el proyecto'}. Si ya lo enviaste, ignora este mensaje.\n\nGracias,\nJuanfer · Pittahaya` : intent === 'reply' ? `Hola ${l.name.split(' ')[0]},\n\nGracias por escribirme. Antes de proponerte nada quiero entender bien tu negocio: ¿qué es lo que hoy más te cuesta con ${l.service || 'tu proyecto'}?\n\nJuanfer · Pittahaya` : `Hola ${l.name.split(' ')[0]},\n\n¿En qué punto estás con ${l.service || 'el proyecto'}? Si te sirve, lo vemos en una llamada corta.\n\nJuanfer · Pittahaya`); if (r.off) toast('PITTA dormida: borrador sin IA') } }
    catch (e) { fail(e) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!s || !b) return; if (!confirm(`¿Enviar este correo a ${l.email}?`)) return; sendEmail(l.id, s, b, orig.current).then(() => { done(); openClient(l.id, true) }).catch(() => {}) }}>
      <h3 className="serif">Correo a {l.name.split(' ')[0]}</h3>
      <p className="pz-dim">Para: {l.email}</p>
      <input value={s} onChange={(e) => setS(e.target.value)} placeholder="Asunto" />
      <textarea value={b} onChange={(e) => setB(e.target.value)} rows={9} placeholder="Escribe o deja que PITTA lo redacte" />
      <div className="pz-inline"><button type="button" className="pz-btn" onClick={() => draft()} disabled={busy}>{busy ? 'Redactando…' : '✦ Redactar con PITTA'}</button><div className="pz-grow" /><button type="button" className="pz-btn" onClick={done}>Cancelar</button><button className="pz-btn gold">Enviar</button></div>
    </form>
  )
}

function PayForm({ l, done }: { l: Lead; done: () => void }) {
  const [a, setA] = useState(String(balance(l) || ''))
  return (
    <form onSubmit={(e) => { e.preventDefault(); const n = Number(a.replace(/[^0-9.]/g, '')); if (n > 0) logPayment(l, n).then(() => { done(); openClient(l.id, true) }).catch(() => {}) }}>
      <h3 className="serif">Pago de {l.name.split(' ')[0]}</h3>
      <p className="pz-dim">Saldo actual {money(balance(l), cur(l))}</p>
      <input value={a} onChange={(e) => setA(e.target.value)} inputMode="decimal" placeholder="Monto recibido" />
      <div className="pz-inline"><button type="button" className="pz-btn" onClick={done}>Cancelar</button><button className="pz-btn gold">Registrar</button></div>
    </form>
  )
}

function EditForm({ l, done }: { l: Lead; done: () => void }) {
  const F = ['name', 'company', 'email', 'phone', 'service', 'deal_value', 'payment_due'] as const
  const LBL: Record<string, string> = { name: 'Nombre', company: 'Empresa', email: 'Correo', phone: 'Teléfono', service: 'Servicio', deal_value: 'Valor del proyecto', payment_due: 'Vence el pago (AAAA-MM-DD)' }
  const [f, setF] = useState<Record<string, string>>(Object.fromEntries(F.map((k) => [k, l[k] == null ? '' : String(l[k])])))
  return (
    <form onSubmit={(e) => { e.preventDefault(); const p: Record<string, unknown> = {}; F.forEach((k) => { if (f[k] !== String(l[k] ?? '')) p[k] = k === 'deal_value' ? Number(f[k]) || 0 : f[k] }); if (!Object.keys(p).length) return done(); updateLead(l.id, p).then(() => { done(); openClient(l.id, true) }).catch(() => {}) }}>
      <h3 className="serif">Editar</h3>
      {F.map((k) => <label key={k} className="pz-field"><span>{LBL[k]}</span><input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
      <div className="pz-inline"><button type="button" className="pz-btn danger" onClick={() => { if (!confirm(`¿Eliminar a ${l.name}? Se borra del CRM con sus notas, tareas, memoria y borradores pendientes. No se puede deshacer.`)) return; api({ action: 'lead', id: l.id }, 'DELETE').then(() => { toast('Cliente eliminado'); done(); closeClient(); loadAll() }).catch(fail) }}>Eliminar cliente</button><div className="pz-grow" /><button type="button" className="pz-btn" onClick={done}>Cancelar</button><button className="pz-btn gold">Guardar</button></div>
    </form>
  )
}

/** Resumen: lectura por reglas (gratis) + resumen IA bajo demanda, que pasa por el interruptor de IA. */
function AiSummary({ l }: { l: Lead }) {
  const meetings = useP((s) => s.meetings.filter((m) => m.lead_id === l.id).length)
  const d = useP((s) => s.detail)
  const emails = (d?.notes || []).filter((n) => /^✉️/.test(n.content)).length
  const [ai, setAi] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => setAi(''), [l.id])
  const run = async () => {
    setBusy(true)
    try {
      const r = await api({ action: 'pitta-command' }, 'POST', { q: `Resume en 4 líneas al cliente ${l.name}${l.company ? ' (' + l.company + ')' : ''}: situación, riesgo y siguiente paso concreto.`, lang: 'es' })
      setAi(r.say || 'Sin respuesta.')
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return (
    <section className="insight pz-insight">
      <div className="insight-glow" />
      <div className="insight-head"><span className="spark">✦</span> PITTA</div>
      <div className="insight-text">{read(l, health(l), meetings, emails)}</div>
      {ai && <p className="pz-ai">{ai}</p>}
      <div className="insight-actions">
        {!ai && <button className="btn-primary" onClick={run} disabled={busy}><span className="spark">✦</span>{busy ? 'Leyendo la ficha…' : 'Resumen completo con IA'}</button>}
      </div>
    </section>
  )
}

/** Línea de tiempo: notas, correos, tareas, reuniones, facturas y archivos, ordenados por fecha. */
function Timeline({ l, d }: { l: Lead; d: Detail | null }) {
  const meetings = useP((s) => s.meetings.filter((m) => m.lead_id === l.id))
  type Ev = { k: string; at: string; what: string; tag: string }
  const ev: Ev[] = [{ k: 'c', at: l.created_at, what: 'Llegó como lead' + (l.service ? ' · ' + l.service : ''), tag: 'inicio' }]
  for (const n of d?.notes || []) ev.push({ k: 'n' + n.id, at: n.created_at, what: /^✉️/.test(n.content) ? ((/Asunto: (.*)/.exec(n.content) || [])[1] || 'Correo enviado') : n.content.slice(0, 90), tag: /^✉️/.test(n.content) ? 'correo' : 'nota' })
  for (const t of d?.tasks || []) if (!/^📅|^❌/.test(t.title)) ev.push({ k: 't' + t.id, at: (t as any).created_at || t.due_date || l.created_at, what: (t.completed ? '✓ ' : '') + t.title, tag: 'tarea' })
  for (const m of meetings) ev.push({ k: 'm' + m.id, at: m.due_date + 'T12:00', what: (m.time ? m.time + ' · ' : '') + (m.label || m.title), tag: 'reunión' })
  for (const v of d?.invoices || []) ev.push({ k: 'i' + v.id, at: v.issue_date, what: `Factura ${v.number} · ${money(v.total, v.currency)}`, tag: 'factura' })
  for (const f of d?.files || []) ev.push({ k: 'f' + f.name, at: (f as any).created_at || l.created_at, what: f.name, tag: 'archivo' })
  ev.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  return (
    <section className="pz-block pz-timeline">
      {ev.map((e) => (
        <div key={e.k} className="pz-tl"><i /><span className="mono pz-dim">{new Date(e.at).toLocaleDateString('es', { day: 'numeric', month: 'short' })}</span><span className="pz-grow">{e.what}</span><small>{e.tag}</small></div>
      ))}
    </section>
  )
}
