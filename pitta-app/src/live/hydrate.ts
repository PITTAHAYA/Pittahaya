/**
 * Al abrir un cliente, trae del CRM su información real y la vuelca en el planeta:
 * notas, correos enviados (registrados como notas "✉️"), tareas, archivos de la bóveda
 * y línea de tiempo. Los ids llevan prefijo (rn-, rt-, re-, rf-) para que sync.ts sepa
 * que vienen del servidor y no los vuelva a crear.
 */
import type { Client, EmailMessage, FileItem, Note, Task, TimelineEvent } from '../data/types'
import { useStore } from '../store/useStore'
import { crm, liveLeads, LIVE } from './bridge'

const days = (iso?: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 864e5)) : 0)
const inDays = (d?: string | null) => (d ? Math.round((new Date(d + 'T12:00:00').getTime() - Date.now()) / 864e5) : 0)
const kindOf = (name: string): FileItem['kind'] => { const e = name.split('.').pop()?.toLowerCase() || ''; return e === 'pdf' ? 'pdf' : ['png', 'jpg', 'jpeg', 'webp', 'heic', 'gif'].includes(e) ? 'img' : ['key', 'ppt', 'pptx'].includes(e) ? 'key' : 'doc' }
const size = (b: number) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB')
const loading = new Set<string>()

export async function hydrateClient(id: string) {
  if (!LIVE || loading.has(id) || !/^[0-9a-f-]{36}$/i.test(id)) return
  loading.add(id)
  try {
    const [d, f] = await Promise.all([crm({ action: 'lead', id }), crm({ action: 'files', lead_id: id }).catch(() => ({ files: [] }))])
    const lead = d.lead; liveLeads.set(id, lead)
    const notes: Note[] = [], emails: EmailMessage[] = [], timeline: TimelineEvent[] = []
    for (const n of d.notes || []) {
      const text = String(n.content || '')
      const da = days(n.created_at)
      if (/^✉️ Correo (enviado|NO enviado)/.test(text)) {
        const subject = (/Asunto: (.*)/.exec(text) || [])[1] || 'Correo'
        const body = text.split('\n\n').slice(1).join('\n\n') || text
        emails.push({ id: 're-' + n.id, from: 'us', author: 'Juan Moscoso', subject, body, daysAgo: da })
        timeline.push({ id: 'te-' + n.id, kind: 'email', title: 'Correo enviado', detail: subject, daysAgo: da })
      } else {
        notes.push({ id: 'rn-' + n.id, text, daysAgo: da, author: n.author || 'Juan' })
        const k: TimelineEvent['kind'] = /^(Llamada|Call)/i.test(text) ? 'call' : /^(Reuni|Meeting|📅)/i.test(text) ? 'meeting' : 'note'
        timeline.push({ id: 'tn-' + n.id, kind: k, title: text.split('\n')[0].slice(0, 70), detail: n.author || '', daysAgo: da })
      }
    }
    emails.sort((a, b) => b.daysAgo - a.daysAgo)
    const tasks: Task[] = (d.tasks || []).map((t: any) => ({ id: 'rt-' + t.id, title: t.title, due: inDays(t.due_date), done: !!t.completed, doneDaysAgo: t.completed ? 0 : undefined }))
    for (const t of d.tasks || []) if (/^📅/.test(t.title)) timeline.push({ id: 'tm-' + t.id, kind: 'meeting', title: t.title.replace(/^📅\s*/, ''), detail: t.due_date || '', daysAgo: Math.max(0, -inDays(t.due_date)) })
    const files: FileItem[] = (f.files || []).map((x: any) => ({ id: 'rf-' + x.path, name: x.name, kind: kindOf(x.name), size: size(x.size), daysAgo: days(x.uploaded_at) }))
    timeline.push({ id: 'tc-' + id, kind: 'note', title: 'Lead recibido', detail: String(lead.message || '').slice(0, 90), daysAgo: days(lead.created_at) })
    timeline.sort((a, b) => a.daysAgo - b.daysAgo)
    const last = Math.min(...[lead.updated_at, lead.last_followup_at, ...(d.notes || []).map((n: any) => n.created_at)].filter(Boolean).map((x: string) => days(x)))
    useStore.setState((s) => ({
      clients: s.clients.map((c): Client => {
        if (c.id !== id) return c
        const open = tasks.filter((t) => !t.done).sort((a, b) => a.due - b.due)[0]
        return { ...c, notes, emails, tasks, files, timeline, lastContactDays: Number.isFinite(last) ? last : c.lastContactDays,
          nextTask: open ? open.title : '—', taskKey: '', dueIn: open ? open.due : 0, value: Number(lead.deal_value) || c.value }
      }),
    }))
  } catch (e) {
    useStore.getState().toast('⚠ ' + String((e as Error).message).slice(0, 80), 'red')
  } finally { loading.delete(id) }
}

/** Abre un archivo de la bóveda (enlace firmado de 2 minutos). */
export async function openLiveFile(leadId: string, fileId: string, download = false) {
  const path = fileId.replace(/^rf-/, '')
  const win = download ? null : window.open('about:blank', '_blank')
  try {
    const { url } = await crm({ action: 'file-url', lead_id: leadId, path, dl: download ? '1' : '0' })
    if (win) { win.opener = null; win.location.href = url } else location.href = url
  } catch { if (win) win.close() }
}

/** Sube archivos a la bóveda del cliente y recarga su ficha. */
export async function uploadLiveFiles(leadId: string, list: FileList, category = 'other') {
  for (const file of Array.from(list)) {
    const { signedUrl } = await crm({ action: 'file-upload' }, 'POST', { lead_id: leadId, category, name: file.name, size: file.size })
    const r = await fetch(signedUrl, { method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'false' }, body: file })
    if (!r.ok) throw new Error('No se pudo subir ' + file.name)
  }
  await hydrateClient(leadId)
}
