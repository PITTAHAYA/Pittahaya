/**
 * Observa el store de PITTA y guarda en el CRM real cada cambio hecho en el universo.
 * Los errores se avisan con un toast y no rompen la escena.
 */
import type { Client } from '../data/types'
import { useStore } from '../store/useStore'
import { computeTotals, crm, liveLeads, stageToCrm } from './bridge'
import { loadFiscal } from './fiscal'

const FROM_SERVER = /^(rn|rt|re|rf|nf|tm|tn|te|tc)-/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const fail = (e: unknown) => useStore.getState().toast('⚠ ' + (String((e as Error)?.message || e).slice(0, 90)), 'red')
const ok = (t: string) => useStore.getState().toast(t, 'gold')

export function startSync() {
  let prev = new Map(useStore.getState().clients.map((c) => [c.id, c]))
  useStore.subscribe((s) => {
    if (s.clients === undefined) return
    const next = new Map(s.clients.map((c) => [c.id, c]))
    // reemplazo masivo (recarga): no es una edición del usuario
    const added = [...next.keys()].filter((k) => !prev.has(k))
    if (added.length > 2) { prev = next; return }
    for (const [id, c] of next) {
      const p = prev.get(id)
      if (!p) { if (!UUID.test(id)) createRemote(c); continue }
      if (!UUID.test(id)) continue
      if (p.stage !== c.stage) { const l = liveLeads.get(id); if (l) { l.status = stageToCrm(c.stage); l.updated_at = new Date().toISOString(); computeTotals() } crm({ action: 'lead', id }, 'PATCH', { status: stageToCrm(c.stage) }).then(() => { ok('✓ ' + c.first + ' → CRM'); loadFiscal().catch(() => {}) }).catch(fail) }
      if (c.notes.length > p.notes.length) {
        const known = new Set(p.notes.map((n) => n.id))
        c.notes.filter((n) => !known.has(n.id) && !FROM_SERVER.test(n.id)).forEach((n) => crm({ action: 'note', id }, 'POST', { content: n.text, author: 'Juan (PITTA)' }).catch(fail))
      }
      if (c.tasks.length > p.tasks.length) {
        const known = new Set(p.tasks.map((t) => t.id))
        c.tasks.filter((t) => !known.has(t.id) && !FROM_SERVER.test(t.id)).forEach((t) => {
          const due = new Date(Date.now() + t.due * 864e5).toISOString().slice(0, 10)
          crm({ action: 'task', id }, 'POST', { title: t.title, due_date: due }).catch(fail)
        })
      }
      if (c.timeline.length > p.timeline.length && c.timeline[0]?.kind && ['call', 'meeting'].includes(c.timeline[0].kind) && c.timeline[0].id !== p.timeline[0]?.id && !FROM_SERVER.test(c.timeline[0].id)) {
        crm({ action: 'note', id }, 'POST', { content: `${c.timeline[0].title}: ${c.timeline[0].detail}`, author: 'Juan (PITTA)' }).catch(fail)
      }
      for (const t of c.tasks) { const o = p.tasks.find((x) => x.id === t.id); if (o && o.done !== t.done && /^rt-/.test(t.id)) crm({ action: 'task', id: t.id.slice(3) }, 'PATCH', { completed: t.done }).catch(fail) }
      if (c.emails.length > p.emails.length) {
        const m = c.emails[c.emails.length - 1]
        if (m.from === 'us' && !FROM_SERVER.test(m.id)) crm({ action: 'send-email' }, 'POST', { id, subject: m.subject, body: m.body }).then((r) => (r.sent ? ok('✉ Enviado a ' + c.first + ' desde tu Gmail') : fail('No se envió a ' + c.first + ': ' + (r.error || 'revisa Gmail')))).catch(fail)
      }
    }
    prev = next
  })
}

async function createRemote(c: Client) {
  try {
    const country = c.country === 'Canada' ? 'ca' : 'ec'
    const r = await crm({ action: 'create-lead' }, 'POST', { name: c.name, email: c.email, company: c.company, service: c.project, status: stageToCrm(c.stage), country, deal_value: c.value })
    const realId = r?.lead?.id
    if (realId) useStore.setState((s) => ({ clients: s.clients.map((x) => (x.id === c.id ? { ...x, id: realId } : x)) }))
    ok('✓ ' + c.first + ' creado en el CRM')
  } catch (e) { fail(e) }
}

/** Borrar en el CRM solo cuando Juan confirma "Eliminar" en el panel. */
export function deleteRemote(id: string) { if (UUID.test(id)) crm({ action: 'lead', id }, 'DELETE').then(() => ok('Eliminado del CRM')).catch(fail) }
