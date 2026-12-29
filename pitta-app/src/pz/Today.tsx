import { PlanetAvatar } from './PlanetAvatar'
/**
 * HOY: la vista principal de la mañana.
 * Resuelve: que Juan sepa en orden qué hacer hoy y lo haga en 1 click, y que ningún cliente quede olvidado.
 * Todo sale de datos reales (leads, agenda). Prioridad por reglas, sin gastar IA.
 */
import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../store/useStore'
import { FORGET_LIMIT, api, askPitta, toast, balance, cur, daysSince, daysUntil, flag, health, money, openClient, STAGE_COLOR, STAGE_ES, toggleTask, updateLead, useP, type Lead } from './data'

type Item = { id: string; l: Lead; score: number; why: string; kind: 'reply' | 'followup' | 'proposal' | 'collect' | 'due' }

/** Regla anti-olvido: días sin contacto tolerados por etapa antes de pedir atención. */
const LIMIT = FORGET_LIMIT

export function TodayView() {
  const lang = useStore((s) => s.lang); const es = lang !== 'en'
  const { leads, meetings, gcal } = useP()
  const gToday = gcal.events.filter((e) => daysUntil(e.date) <= 0 && daysUntil(e.date) >= 0)
  const today = meetings.filter((m) => daysUntil(m.due_date) <= 0).sort((a, b) => String(a.time || '99').localeCompare(String(b.time || '99')))
  const tomorrow = meetings.filter((m) => daysUntil(m.due_date) === 1)

  const items = useMemo(() => {
    const out: Item[] = []
    for (const l of leads) {
      const v = Number(l.deal_value) || 0, d = daysSince(l.updated_at || l.created_at), val = Math.log10(10 + v)
      if (l.status === 'new') out.push({ id: l.id + 'r', l, kind: 'reply', score: 100 + d * 10 + val, why: es ? `Lead nuevo hace ${d === 0 ? 'horas' : d + 'd'} · responder rápido cierra más` : `New lead ${d}d ago` })
      else if (l.status === 'proposal_sent' && d >= LIMIT.proposal_sent) out.push({ id: l.id + 'p', l, kind: 'proposal', score: 80 + d * 3 + val * 4, why: es ? `Propuesta sin respuesta hace ${d} días` : `Proposal unanswered ${d}d` })
      else if (LIMIT[l.status] && d >= LIMIT[l.status]) out.push({ id: l.id + 'f', l, kind: 'followup', score: 50 + d * 2 + val * 3, why: es ? `${d} días sin contacto` : `${d} days without contact` })
      if (l.next_followup && daysUntil(String(l.next_followup).slice(0, 10)) <= 0 && isOpenL(l)) out.push({ id: l.id + 'd', l, kind: 'due', score: 90 + val, why: es ? 'Seguimiento programado para hoy' : 'Follow-up scheduled today' })
      if (l.status === 'won' && balance(l) > 0) { const od = l.payment_due ? -daysUntil(l.payment_due) : 0; out.push({ id: l.id + 'c', l, kind: 'collect', score: 60 + Math.max(0, od) * 4 + val * 3, why: l.payment_due ? (od > 0 ? (es ? `Pago vencido hace ${od}d` : `Overdue ${od}d`) : es ? `Vence ${l.payment_due}` : `Due ${l.payment_due}`) : es ? 'Saldo pendiente' : 'Balance due' }) }
    }
    const seen = new Set<string>()
    return out.sort((a, b) => b.score - a.score).filter((x) => (x.kind === 'collect' ? true : seen.has(x.l.id) ? false : (seen.add(x.l.id), true)))
  }, [leads, es])

  const work = items.filter((x) => x.kind !== 'collect')
  const collect = items.filter((x) => x.kind === 'collect')
  const top = work[0]
  const owedTotal = collect.reduce((a, x) => a + balance(x.l), 0)
  const date = new Intl.DateTimeFormat(es ? 'es-EC' : 'en-US', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())

  return (
    <div className="pz-today">
      <header className="pz-today-head">
        <div className="eyebrow">{date.toUpperCase()}</div>
        <div className="serif pz-today-h">{work.length ? (es ? `${work.length} cosas para hoy` : `${work.length} things today`) : es ? 'Nada pendiente. Día limpio.' : 'Nothing pending.'}</div>
        <div className="pz-today-sum mono">{today.length} {es ? 'reuniones' : 'meetings'} · {collect.length} {es ? 'cobros' : 'to collect'} {owedTotal ? '· ' + money(owedTotal) : ''}</div>
      </header>

      <div className="pz-today-grid">
        {/* Columna 1: el siguiente paso más importante, grande (estilo tarjeta de foco de NEBULA). */}
        <section>
          <div className="pz-cap">{es ? 'Lo primero' : 'First'}</div>
          {top ? <FocusItem x={top} es={es} big /> : <div className="pz-empty">{es ? 'Ningún cliente te espera. Buen momento para prospectar.' : 'No one is waiting on you.'}</div>}
          <CloserMorning es={es} />
          <div className="pz-cap" style={{ marginTop: 22 }}>{es ? 'Agenda de hoy' : "Today's agenda"}</div>
          {gToday.map((e) => <a key={e.id} className="pz-titem" href={e.meet || e.link} target="_blank" rel="noopener"><span className="pz-when">{e.time || (es ? 'Todo el día' : 'All day')}</span><span className="pz-grow"><b>{e.title}</b><small>{e.meet ? 'Google Meet' : 'Google Calendar'}</small></span></a>)}
          {!today.length && !gToday.length && <div className="pz-empty">{es ? 'Sin reuniones hoy.' : 'No meetings today.'}{tomorrow.length ? (es ? ` Mañana: ${tomorrow.length}.` : ` Tomorrow: ${tomorrow.length}.`) : ''}</div>}
          {today.map((m) => (
            <div key={m.id} className="pz-titem">
              <span className="pz-when">{m.time || (es ? 'Hoy' : 'Today')}</span>
              <button className="pz-grow" onClick={() => openClient(m.lead_id)}><b>{m.label || m.title}</b><small>{m.lead?.name}{m.lead?.phone ? ' · ' + m.lead.phone : ''}</small></button>
              <div className="pz-acts">
                {m.lead?.phone && <a className="pz-act" href={`https://wa.me/${String(m.lead.phone).replace(/\D/g, '')}`} target="_blank" rel="noopener" title="WhatsApp">WA</a>}
                <button className="pz-act" title={es ? 'Hecha' : 'Done'} onClick={() => toggleTask(m.id, true)}>✓</button>
              </div>
            </div>
          ))}
        </section>

        {/* Columna 2: el resto de prioridades, en orden. */}
        <section>
          <div className="pz-cap">{es ? 'Prioridades' : 'Priorities'} · {Math.max(0, work.length - 1)}</div>
          {work.slice(1, 12).map((x, i) => <FocusItem key={x.id} x={x} es={es} rank={i + 2} />)}
          {work.length <= 1 && <div className="pz-empty">{es ? 'Nada más en cola.' : 'Nothing else queued.'}</div>}
        </section>

        {/* Columna 3: dinero por cobrar, con recordatorio en 1 click. */}
        <section>
          <div className="pz-cap">{es ? 'Por cobrar' : 'To collect'} · {money(owedTotal)}</div>
          {!collect.length && <div className="pz-empty">{es ? 'Nadie te debe.' : 'Nobody owes you.'}</div>}
          {collect.map((x) => <FocusItem key={x.id} x={x} es={es} />)}
        </section>
      </div>
    </div>
  )
}

/** Del closer: respuestas que esperan, borradores por aprobar, próximos pasos acordados y follow ups de hoy. */
type MItem = { kind: string; lead_id: string; name: string; text: string; why: string }
const MICON: Record<string, string> = { reply: '💬', approve: '✍️', next: '🎯', followup: '📨' }
function CloserMorning({ es }: { es: boolean }) {
  const [items, setItems] = useState<MItem[] | null>(null)
  const leads = useP((s) => s.leads)
  useEffect(() => { api({ action: 'pitta-morning' }).then((r) => setItems((r.items || []).filter((x: MItem) => MICON[x.kind]))).catch(() => setItems([])) }, [leads.length])
  if (!items || !items.length) return null
  const send = () => api({ action: 'pitta-morning' }, 'POST', { send: true }).then(() => toast(es ? 'Resumen enviado a Telegram' : 'Sent to Telegram')).catch(() => toast(es ? 'No se pudo enviar' : 'Could not send', 'err'))
  return (
    <>
      <div className="pz-cap pz-capline" style={{ marginTop: 22 }}><span>{es ? 'Del closer' : 'From the closer'} · {items.length}</span><button className="pz-act ghost" onClick={send}>{es ? 'A Telegram' : 'To Telegram'}</button></div>
      {items.slice(0, 8).map((x, i) => (
        <button key={i} className="pz-titem" onClick={() => (x.kind === 'approve' ? useP.setState({ view: 'auto' }) : openClient(x.lead_id))}>
          <span className="pz-when">{MICON[x.kind]}</span>
          <span className="pz-grow"><b>{x.text}</b><small>{x.why}</small></span>
        </button>
      ))}
    </>
  )
}

const isOpenL = (l: Lead) => !['won', 'lost'].includes(l.status)

function FocusItem({ x, es, big, rank }: { x: Item; es: boolean; big?: boolean; rank?: number }) {
  const l = x.l, h = health(l)
  const primary = x.kind === 'collect' ? (es ? 'Recordar pago' : 'Payment reminder') : x.kind === 'reply' ? (es ? 'Responder' : 'Reply') : es ? 'Escribir seguimiento' : 'Write follow-up'
  // Borrador listo: abre la ficha con el correo ya redactado por PITTA para aprobar.
  const draft = () => { openClient(l.id); useP.setState({ compose: { id: l.id, intent: x.kind } }) }
  const done = () => {
    if (l.status === 'new') return updateLead(l.id, { status: 'contacted' })
    const next = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)
    return updateLead(l.id, { next_followup: next })
  }
  const delegate = () => askPitta(es ? `Encárgate de ${l.name}: ${x.why}. Prepara el siguiente paso y muéstramelo para aprobar.` : `Handle ${l.name}: ${x.why}. Prepare the next step for my approval.`, es ? 'es' : 'en')
  return (
    <div className={`pz-fitem ${big ? 'big' : ''}`} style={{ ['--c' as string]: STAGE_COLOR[l.status] }}>
      {rank && <span className="pz-rank mono">{String(rank).padStart(2, '0')}</span>}
      <button className="pz-fhead" onClick={() => openClient(l.id)}>
        <PlanetAvatar id={l.id} name={l.name} size={44} ring />
        <span className="pz-grow"><b>{flag(l.country)} {l.name}</b><small>{l.company || l.service} · {STAGE_ES[l.status]}</small></span>
        <span className={`mono pz-fval ${x.kind === 'collect' ? 'pink' : h}`}>{money(x.kind === 'collect' ? balance(l) : Number(l.deal_value) || 0, cur(l), true)}</span>
      </button>
      <div className={big ? 'serif pz-fwhy-big' : 'pz-fwhy'}>{x.why}</div>
      <div className="pz-acts">
        {l.email && <button className="pz-act main" onClick={draft}>{primary}</button>}
        {!l.email && l.phone && <a className="pz-act main" href={`https://wa.me/${String(l.phone).replace(/\D/g, '')}`} target="_blank" rel="noopener">WhatsApp</a>}
        {x.kind !== 'collect' && <button className="pz-act" onClick={done} title={es ? 'Hecho: lo marco y te lo recuerdo en 3 días si sigue frío' : 'Done'}>{es ? 'Hecho' : 'Done'}</button>}
        <button className="pz-act" onClick={() => { openClient(l.id); useP.setState({ compose: { id: l.id, intent: 'meet' } }) }}>{es ? 'Agendar' : 'Schedule'}</button>
        <button className="pz-act ghost" onClick={delegate} title={es ? 'Delegar a PITTA' : 'Delegate to PITTA'}>✦ PITTA</button>
      </div>
    </div>
  )
}
