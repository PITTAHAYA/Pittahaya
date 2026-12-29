import { cleanTitle, titleInstant, toBusiness, wallIn } from './time'
import { T } from '../design-tokens'
/**
 * PITTA · capa de datos. Una sola fuente: /api/crm (la misma del CRM).
 * En modo demo (crm_demo=1 o fuera de /crm/) usa una muestra local y no escribe nada.
 */
import { create } from 'zustand'

export type Lead = Record<string, any> & { id: string; name: string; status: Stage }
export type Stage = 'new' | 'contacted' | 'qualified' | 'proposal_sent' | 'won' | 'lost'
export const STAGES: Stage[] = ['new', 'contacted', 'qualified', 'proposal_sent', 'won', 'lost']
export const STAGE_ES: Record<Stage, string> = { new: 'Nuevo', contacted: 'Contactado', qualified: 'Calificado', proposal_sent: 'Propuesta', won: 'Ganado', lost: 'Perdido' }
export const STAGE_COLOR: Record<Stage, string> = { new: T.cyan, contacted: T.violet, qualified: T.pink, proposal_sent: T.magenta, won: T.gold, lost: T.faint }
/** due_date/time ya están en la hora LOCAL del dispositivo; label = título limpio. */
export type Meeting = { id: string; lead_id: string; title: string; due_date: string | null; time?: string | null; label?: string; lead: Lead | null }
export type Country = { code: string; name: string; flag: string; currency: string; taxName: string; taxRate: number; registered: boolean; threshold: number; thresholdPct: number; thresholdRemaining: number; zone: string
  revenueCollected: number; yearRevenue: number; rolling12Revenue: number; revenueThisMonth: number; pipelineValue: number; outstanding: number
  taxCollected: number; withholding: number; taxPaid: number; taxNet: number; expenses: number; directCosts: number; operatingCosts: number; grossProfit: number; netProfit: number; wonDeals: number }
export type Month = { month: string; label: string; revenue: number; expenses: number; profit: number }
export type Detail = { lead: Lead; notes: { id: string; content: string; author: string; created_at: string }[]; tasks: { id: string; title: string; due_date: string | null; completed: boolean }[]; files: { path: string; name: string; size: number; uploaded_at: string; category: string }[]; invoices: any[] }
export type Pending = { id: string; label: string; preview: string }
export type Msg = { who: 'me' | 'pitta'; text: string; pending?: Pending[]; links?: { label: string; url: string }[] }

const isDemo = () => { try { return localStorage.getItem('crm_demo') === '1' } catch { return false } }
export const LIVE = location.pathname.startsWith('/crm/') && !isDemo()

function token(): string | null {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i) || ''
    if (/^sb-.*-auth-token$/.test(k)) { try { return JSON.parse(localStorage.getItem(k) || '{}').access_token || null } catch { /* */ } }
  }
  return null
}

export async function api(params: Record<string, string>, method = 'GET', body?: unknown): Promise<any> {
  if (!LIVE) return demoApi(params, method, body)
  const t = token()
  if (!t) { location.href = '/crm/login.html?next=' + encodeURIComponent(location.pathname); throw new Error('Sesión requerida') }
  const r = await fetch('/api/crm?' + new URLSearchParams(params), { method, headers: { Authorization: 'Bearer ' + t, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  if (r.status === 401) { location.href = '/crm/login.html?next=' + encodeURIComponent(location.pathname); throw new Error('Sesión vencida') }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Error ' + r.status)
  return j
}

/** Descarga un archivo autenticado (CSV de exportación) sin exponer el token en la URL. */
export async function download(params: Record<string, string>, name: string) {
  const t = token(); if (!t) return
  const r = await fetch('/api/crm?' + new URLSearchParams(params), { headers: { Authorization: 'Bearer ' + t } })
  if (!r.ok) throw new Error('No se pudo exportar')
  const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = name; a.click()
}

/* ------------------------------------------------------------------ store */
export type View = 'world' | 'clients' | 'agenda' | 'mail' | 'finance' | 'pitta' | 'auto'
type S = {
  view: View; leads: Lead[]; meetings: Meeting[]; countries: Country[]; months: Month[]; invoices: any[]; expenses: any[]
  loaded: boolean; selected: string | null; detail: Detail | null; hover: string | null; aiOn: boolean | null
  chat: Msg[]; inbox: Inbox; gcal: GCal; compose: { id: string; intent: string } | null; mood: 'idle' | 'thinking' | 'speaking'; toasts: { id: number; text: string; tone: 'ok' | 'err' }[]; search: boolean
}
export const useP = create<S>(() => ({ view: 'world', leads: [], meetings: [], countries: [], months: [], invoices: [], expenses: [], loaded: false, selected: null, detail: null, hover: null, aiOn: null, chat: [], inbox: { state: 'idle', messages: [] }, gcal: { state: 'idle', events: [] }, compose: null, mood: 'idle', toasts: [], search: false }))
const set = useP.setState
let tid = 0
export function toast(text: string, tone: 'ok' | 'err' = 'ok') {
  const id = ++tid; set((s) => ({ toasts: [...s.toasts, { id, text, tone }] }))
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3800)
}
export const fail = (e: unknown) => toast(String((e as Error)?.message || e).slice(0, 120), 'err')

export async function loadAll() {
  const [l, a, f, m, i, e, p] = await Promise.all([
    api({ action: 'leads', limit: '1000', offset: '0', sort: 'created_at', order: 'desc' }),
    api({ action: 'agenda' }).catch(() => ({ upcoming: [] })),
    api({ action: 'fiscal' }).catch(() => ({ countries: [] })),
    api({ action: 'monthly' }).catch(() => ({ countries: [] })),
    api({ action: 'invoices' }).catch(() => ({ invoices: [] })),
    api({ action: 'expenses' }).catch(() => ({ expenses: [] })),
    api({ action: 'pitta-power' }).catch(() => ({ on: false })),
  ])
  // meses: suma de todos los países
  const mm = new Map<string, Month>()
  for (const c of m.countries || []) for (const x of c.months) { const o = mm.get(x.month) || { month: x.month, label: x.label, revenue: 0, expenses: 0, profit: 0 }; o.revenue += x.revenue; o.expenses += x.expenses; o.profit += x.profit; mm.set(x.month, o) }
  set({ leads: l.leads || [], meetings: (a.upcoming || []).map(localizeMeeting), countries: f.countries || [], months: [...mm.values()].sort((a, b) => a.month.localeCompare(b.month)), invoices: i.invoices || [], expenses: e.expenses || [], aiOn: !!p.on, loaded: true })
  const sel = useP.getState().selected
  if (sel) openClient(sel, true)
}

export async function openClient(id: string, quiet = false) {
  if (!quiet) { set({ selected: id, detail: null }); flyTo(id) }
  try {
    const [d, f, i] = await Promise.all([api({ action: 'lead', id }), api({ action: 'files', lead_id: id }).catch(() => ({ files: [] })), api({ action: 'invoices', lead_id: id }).catch(() => ({ invoices: [] }))])
    if (useP.getState().selected === id) set({ detail: { lead: d.lead, notes: d.notes || [], tasks: d.tasks || [], files: f.files || [], invoices: i.invoices || [] } })
  } catch (e) { fail(e) }
}

/* ------------------------------------------------------------------ acciones (todas escriben en el CRM y recargan) */
async function act(fn: () => Promise<any>, ok: string) {
  try { await fn(); toast(ok); await loadAll() } catch (e) { fail(e); throw e }
}
export const setStage = (id: string, status: Stage) => act(() => api({ action: 'lead', id }, 'PATCH', { status }), '✓ Etapa: ' + STAGE_ES[status])
export const updateLead = (id: string, patch: Record<string, unknown>) => act(() => api({ action: 'lead', id }, 'PATCH', patch), '✓ Guardado')
export const addNote = (id: string, content: string) => act(() => api({ action: 'note', id }, 'POST', { content, author: 'Juan' }), '✓ Nota guardada')
export const addTask = (id: string, title: string, due_date: string) => act(() => api({ action: 'task', id }, 'POST', { title, due_date }), '✓ Tarea creada')
export const toggleTask = (taskId: string, completed: boolean) => act(() => api({ action: 'task', id: taskId }, 'PATCH', { completed }), completed ? '✓ Hecha' : 'Reabierta')
/** date/time = hora local de Juan; se guarda en hora de Vancouver ("· 13:00 PT"). */
export const scheduleMeeting = (id: string, what: string, date: string, time: string) =>
  act(() => { const b = toBusiness(date, time); return api({ action: 'task', id }, 'POST', { title: `📅 ${what}${b.suffix}`, due_date: b.date }) }, useP.getState().gcal.state === 'ok' ? '📅 Agendada · también en tu Google Calendar' : '📅 Agendada · ya está en tu mundo')
export const sendEmail = (id: string, subject: string, body: string, original?: string) => act(async () => {
  const r = await api({ action: 'send-email' }, 'POST', { id, subject, body, original })
  if (!r.sent) throw new Error('No se envió: ' + (r.error || 'motivo desconocido'))
  return r
}, '✉ Enviado desde tu Gmail')
export const logPayment = (l: Lead, amount: number) => {
  const total = (Number(l.amount_paid) || 0) + amount, value = Number(l.deal_value) || 0
  return act(async () => {
    await api({ action: 'lead', id: l.id }, 'PATCH', { amount_paid: total, payment_status: value > 0 && total >= value ? 'paid' : 'partial' })
    await api({ action: 'note', id: l.id }, 'POST', { content: `💰 Pago recibido: ${money(amount, cur(l))}`, author: 'Juan' })
  }, 'Pago registrado')
}
export const addExpense = (b: Record<string, unknown>) => act(() => api({ action: 'expense' }, 'POST', b), '✓ Gasto guardado')
export const createLead = (b: Record<string, unknown>) => act(() => api({ action: 'create-lead' }, 'POST', b), '✓ Cliente creado')
export async function setAi(on: boolean) { try { const r = await api({ action: 'pitta-power' }, 'POST', { on }); set({ aiOn: !!r.on }); toast(r.on ? 'PITTA despierta' : 'PITTA dormida · sin gasto') } catch (e) { fail(e) } }

export async function askPitta(text: string, lang: 'es' | 'en' = 'es') {
  set((s) => ({ chat: [...s.chat, { who: 'me', text }], mood: 'thinking' }))
  try {
    const r = await api({ action: 'pitta-command' }, 'POST', { q: text, lang })
    set((s) => ({ chat: [...s.chat, { who: 'pitta', text: r.say || '…', pending: r.pending, links: r.links }] }))
    if (r.action?.type === 'open' && r.lead?.id) { set({ selected: r.lead.id }); openClient(r.lead.id) }
    if (r.did?.length || r.agent) loadAll().catch(() => {})
    return r.say as string
  } catch (e) { fail(e); return '' } finally { if (useP.getState().mood === 'thinking') set({ mood: 'idle' }) }
}
export async function approve(p: Pending, yes: boolean) {
  try { const r = await api({ action: 'pitta-approve' }, 'POST', { id: p.id, approve: yes }); toast(yes ? (r.ok === false ? 'No se pudo enviar' : '✉ Enviado') : 'Descartado'); set((s) => ({ chat: s.chat.map((m) => ({ ...m, pending: m.pending?.filter((x) => x.id !== p.id) })) })); loadAll() } catch (e) { fail(e) }
}

/* ------------------------------------------------------------------ utilidades */
export const cur = (l: Lead) => l.currency || (l.country === 'ca' ? 'CAD' : 'USD')
export const money = (n: number, c = 'USD', short = false) => {
  const v = Math.round(Number(n) || 0), a = Math.abs(v), sign = v < 0 ? '-' : '', sym = c === 'CAD' ? 'C$' : '$'
  if (short && a >= 1000) return sign + sym + (a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : (a / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'K')
  return sign + sym + a.toLocaleString('en-US')
}
export const flag = (c?: string) => ({ ec: '🇪🇨', ca: '🇨🇦', us: '🇺🇸', mx: '🇲🇽', co: '🇨🇴', pe: '🇵🇪', es: '🇪🇸' } as Record<string, string>)[String(c || '').toLowerCase()] || '🌎'
export const daysSince = (iso?: string) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 864e5) : 0)
export const daysUntil = (d?: string | null) => (d ? Math.round((new Date(d + 'T12:00:00').getTime() - Date.now()) / 864e5) : 99)
export const balance = (l: Lead) => Math.max(0, (Number(l.deal_value) || 0) - (Number(l.amount_paid) || 0))
export const isOpen = (l: Lead) => !['won', 'lost'].includes(l.status)
/** Salud: días sin movimiento según la etapa. */
/** Regla anti-olvido única (Hoy, salud del anillo y ficha): días tolerados sin contacto por etapa. */
export const FORGET_LIMIT: Record<string, number> = { new: 1, contacted: 4, qualified: 5, proposal_sent: 5 }
export function health(l: Lead): 'ok' | 'cool' | 'risk' {
  if (!isOpen(l)) return 'ok'
  const d = daysSince(l.updated_at || l.created_at), lim = FORGET_LIMIT[l.status] ?? 7
  return d > lim * 2 ? 'risk' : d > lim ? 'cool' : 'ok'
}
export const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase()

/* ------------------------------------------------------------------ demo (sin escribir nada) */
const D = (n: number) => new Date(Date.now() - n * 864e5).toISOString()
const F = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
const demo = {
  leads: [
    ['Mario Pérez', 'Café Andino', 'Web premium + IA', 'ec', 'proposal_sent', 3200, 0, 6],
    ['Sarah Lee', 'Brightpath Studio', 'Website + AI agent', 'ca', 'won', 5400, 2700, 12],
    ['Camila Herrera', 'Estudio Herrera', 'Landing de lujo', 'ec', 'new', 1800, 0, 0],
    ['Liam Bennett', 'Bennett Realty', 'AI automation', 'ca', 'qualified', 6100, 0, 3],
    ['Valeria Ortiz', 'Ortiz Dental', 'Web + citas IA', 'ec', 'contacted', 2400, 0, 9],
    ['Noah Tremblay', 'Northline Coffee', 'Shopify + IA', 'ca', 'won', 4200, 4200, 30],
    ['Daniela Ruiz', 'Ruiz Abogados', 'Web corporativa', 'ec', 'proposal_sent', 3900, 0, 2],
    ['Ethan Clarke', 'Clarke Fitness', 'App de reservas', 'ca', 'contacted', 2800, 0, 15],
  ].map((a, i) => ({ id: 'demo-' + i, name: a[0], company: a[1], service: a[2], country: a[3], status: a[4], deal_value: a[5], amount_paid: a[6], currency: a[3] === 'ca' ? 'CAD' : 'USD', email: `cliente${i}@ejemplo.com`, phone: '+59399000000' + i, created_at: D((a[7] as number) + 4), updated_at: D(a[7] as number), priority: i % 3 ? 'warm' : 'hot', message: 'Quiero llevar mi negocio a otro nivel.' })) as Lead[],
}
async function demoApi(p: Record<string, string>, method: string, _b?: unknown): Promise<any> {
  if (method !== 'GET') { toast('Modo demo: no se guarda nada'); return {} }
  const L = demo.leads
  switch (p.action) {
    case 'leads': return { leads: L }
    case 'agenda': return { upcoming: [{ id: 'm1', lead_id: 'demo-0', title: '📅 Presentar propuesta · 10:00', due_date: F(1), lead: L[0] }, { id: 'm2', lead_id: 'demo-3', title: '📅 Llamada de cierre · 16:30', due_date: F(3), lead: L[3] }, { id: 'm3', lead_id: 'demo-6', title: '📅 Revisión de diseño · 11:00', due_date: F(6), lead: L[6] }] }
    case 'fiscal': return { countries: [
      { code: 'ec', name: 'Ecuador', flag: '🇪🇨', currency: 'USD', taxName: 'IVA', taxRate: 15, registered: true, threshold: 0, thresholdPct: 0, thresholdRemaining: 0, zone: 'safe', revenueCollected: 0, yearRevenue: 0, rolling12Revenue: 0, revenueThisMonth: 0, pipelineValue: 13300, outstanding: 0, taxCollected: 0, withholding: 0, taxPaid: 18, taxNet: -18, expenses: 340, directCosts: 0, operatingCosts: 340, grossProfit: 0, netProfit: -340, wonDeals: 0 },
      { code: 'ca', name: 'Canadá', flag: '🇨🇦', currency: 'CAD', taxName: 'GST/HST', taxRate: 13, registered: false, threshold: 30000, thresholdPct: 23, thresholdRemaining: 23100, zone: 'safe', revenueCollected: 6900, yearRevenue: 6900, rolling12Revenue: 6900, revenueThisMonth: 2700, pipelineValue: 8900, outstanding: 2700, taxCollected: 0, withholding: 0, taxPaid: 0, taxNet: 0, expenses: 120, directCosts: 0, operatingCosts: 120, grossProfit: 6900, netProfit: 6780, wonDeals: 2 }] }
    case 'monthly': return { countries: [{ months: Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setMonth(d.getMonth() - 11 + i); const r = i === 10 ? 4200 : i === 11 ? 2700 : 0; return { month: d.toISOString().slice(0, 7), label: d.toLocaleDateString('es', { month: 'short' }), revenue: r, expenses: i > 8 ? 150 : 0, profit: r - (i > 8 ? 150 : 0) } }) }] }
    case 'invoices': return { invoices: p.lead_id && p.lead_id !== 'demo-1' ? [] : [{ id: 'i1', number: 'F-0001', client_name: 'Sarah Lee', issue_date: F(-12), status: 'issued', total: 5400, amount_paid: 2700, currency: 'CAD' }] }
    case 'expenses': return { expenses: [{ id: 'e1', label: 'Adobe Creative Cloud', amount: 60, currency: 'USD', expense_date: F(-8), category: 'software', cost_type: 'operating' }, { id: 'e2', label: 'Hosting Vercel', amount: 20, currency: 'USD', expense_date: F(-5), category: 'software', cost_type: 'operating' }] }
    case 'pitta-power': return { on: false }
    case 'lead': { const l = L.find((x) => x.id === p.id)!; return { lead: l, notes: [{ id: 'n1', content: 'Llamada: le encantó el moodboard, quiere ver precios.', author: 'Juan', created_at: D(2) }, { id: 'n2', content: '✉️ Correo enviado\nAsunto: Tu propuesta Pittahaya\n\nHola, te comparto la propuesta…', author: 'PITTA', created_at: D(4) }], tasks: [{ id: 't1', title: 'Enviar contrato', due_date: F(1), completed: false }] } }
    case 'files': return { files: [] }
    case 'pitta-command': return { say: 'Estoy en modo demo. En tu CRM real puedo redactar, agendar y mover clientes.' }
    default: return {}
  }
}

/** Voz gratis del navegador; el orbe pasa a 'speaking' mientras habla. */
/* ---------------------------------------------------------------- voz (gratis, del navegador) */
let voiceCache: SpeechSynthesisVoice | null = null
if (typeof window !== 'undefined' && 'speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => { voiceCache = null }
function bestVoice(lang: 'es' | 'en') {
  if (voiceCache && voiceCache.lang.startsWith(lang)) return voiceCache
  const vs = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang))
  // Voces naturales primero (Google/Paulina/Mónica/Samantha), luego cualquiera del idioma.
  const pref = lang === 'es' ? [/google.*(español|es-us|es-mx)/i, /paulina|m[oó]nica|marisol|sabina|helena/i, /es-(mx|us|419)/i] : [/google us/i, /samantha|ava|allison/i]
  for (const re of pref) { const v = vs.find((x) => re.test(x.name) || re.test(x.lang)); if (v) return (voiceCache = v) }
  return (voiceCache = vs[0] || null)
}
/** Desbloquea la voz dentro del clic (Safari/Chrome solo dejan hablar si empezó con un gesto). */
export function primeVoice() { try { if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u) } } catch { /* */ } }
export function speak(text: string, lang: 'es' | 'en' = 'es') {
  if (!text || !('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  // Chrome corta textos largos: hablamos por frases.
  const parts = text.replace(/[*_#>`]/g, '').replace(/https?:\/\/\S+/g, '').match(/[^.!?¿¡\n]+[.!?]?/g)?.map((x) => x.trim()).filter(Boolean) || []
  if (!parts.length) return
  const v = bestVoice(lang)
  parts.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p)
    u.lang = v?.lang || (lang === 'en' ? 'en-US' : 'es-MX'); if (v) u.voice = v; u.rate = 1.02
    if (i === 0) u.onstart = () => set({ mood: 'speaking' })
    if (i === parts.length - 1) u.onend = u.onerror = () => set({ mood: 'idle' })
    speechSynthesis.speak(u)
  })
}
const MIC_ERR: Record<string, string> = {
  'not-allowed': 'Permite el micrófono: toca el candado junto a la dirección y activa Micrófono.',
  'service-not-allowed': 'El dictado está desactivado. En Mac/iPhone activa Dictado en Ajustes; o usa Chrome.',
  'audio-capture': 'No encuentro un micrófono conectado.',
  network: 'El dictado necesita internet y no pudo conectarse. Intenta otra vez.',
  'no-speech': 'No te escuché. Toca el micrófono y habla enseguida.',
  'language-not-supported': 'Tu navegador no tiene dictado en español.',
}
let activeRec: any = null
/** Dictado gratis del navegador. Muestra lo que oye en vivo; avisa claro si algo falla. Devuelve false si no hay soporte. */
export function listen(lang: 'es' | 'en', onText: (t: string) => void, onEnd?: () => void, onInterim?: (t: string) => void) {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
  if (!SR) return false
  if (activeRec) { try { activeRec.stop() } catch { /* */ } activeRec = null; onEnd?.(); return true }
  primeVoice()
  const r = new SR(); activeRec = r
  r.lang = lang === 'en' ? 'en-US' : 'es-MX'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1
  let final = '', sent = false
  r.onresult = (e: any) => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) final += t; else interim += t }
    onInterim?.((final + interim).trim())
  }
  r.onerror = (e: any) => { if (e.error !== 'aborted') toast(MIC_ERR[e.error] || 'El micrófono falló (' + e.error + ').', 'err') }
  r.onend = () => { activeRec = null; if (!sent && final.trim()) { sent = true; onText(final.trim()) } onEnd?.() }
  try { r.start() } catch { activeRec = null; toast('No pude abrir el micrófono. Intenta otra vez.', 'err'); return true }
  return true
}
/** Hora en Guayaquil (Juan trabaja en hora de Ecuador aunque viaje). */
export const guayaquilHour = () => Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Guayaquil' }).format(new Date()))

/** Zoom de cámara al planeta del cliente (solo en la galaxia y si el planeta existe). */
function flyTo(id: string) {
  Promise.all([import('../store/useStore'), import('../lib/director')]).then(([st, dr]) => {
    const i = st.clientIndex(id)
    // Un solo panel: la ficha completa reemplaza al panel rápido de NEBULA; la cámara se queda en el planeta.
    if (st.useStore.getState().selectedId) st.useStore.setState({ selectedId: null })
    if (i >= 0 && st.useStore.getState().view === 'galaxy') setTimeout(() => dr.director.flyToPlanet(i, 1.2), 30)
  })
}
export function closeClient() {
  set({ selected: null, detail: null })
  Promise.all([import('../store/useStore'), import('../lib/director')]).then(([st, dr]) => { if (st.useStore.getState().view === 'galaxy' && !st.useStore.getState().selectedId) dr.director.home(1.4) })
}

/* ------------------------------------------------------------------ Gmail (módulo 4) */
export type Mail = { id: string; thread: string; from: string; from_email: string; subject: string; snippet: string; date: string; unread: boolean; kind: 'cliente' | 'pago' | 'reunion' | 'posible-lead' | 'aviso' | 'otro'; lead: { id: string; name: string; company?: string; status: string } | null }
export type Inbox = { state: 'idle' | 'loading' | 'off' | 'unconfigured' | 'ok' | 'error'; email?: string; messages: Mail[]; error?: string }
export async function loadInbox() {
  if (!useP.getState().inbox.messages.length) set({ inbox: { ...useP.getState().inbox, state: 'loading' } })
  try {
    const r = await api({ action: 'gmail-inbox' })
    set({ inbox: r.connected ? { state: r.error ? 'error' : 'ok', email: r.email, messages: r.messages || [], error: r.error } : { state: r.configured ? 'off' : 'unconfigured', messages: [] } })
  } catch { set({ inbox: { state: 'error', messages: [], error: 'Sin conexión con el CRM' } }) }
}
export async function connectGmail() {
  const r = await api({ action: 'gmail-connect' })
  if (r.url) location.href = r.url; else toast(r.error || 'No se pudo iniciar la conexión', 'err')
}
/** Envía la respuesta en el mismo hilo. Solo se llama desde el botón Enviar (aprobación de Juan). */
export async function replyMail(m: Mail, body: string) {
  await api({ action: 'gmail-reply' }, 'POST', { id: m.id, body, lead_id: m.lead?.id })
  toast('Respuesta enviada desde tu Gmail')
  set((s) => ({ inbox: { ...s.inbox, messages: s.inbox.messages.map((x) => (x.id === m.id ? { ...x, unread: false, replied: true } as Mail : x)) } }))
}

/* ------------------------------------------------------------------ Google Calendar (módulo 5) */
export type GEvent = { id: string; title: string; start?: string | null; date: string; time: string | null; link: string; meet: string | null; attendees: string[] }
export type GCal = { state: 'idle' | 'off' | 'reconnect' | 'ok' | 'error'; events: GEvent[] }
export async function loadGcal() {
  try {
    const r = await api({ action: 'gmail-calendar' })
    const events = (r.events || []).map((e: any) => (e.start ? { ...e, ...(() => { const w = wallIn(Date.parse(e.start)); return { date: w.date, time: w.hm } })() } : { ...e, time: null }))
    set({ gcal: !r.connected ? { state: 'off', events: [] } : r.needsReconnect ? { state: 'reconnect', events: [] } : { state: r.error ? 'error' : 'ok', events } })
  } catch { set({ gcal: { state: 'off', events: [] } }) }
}
/** Cliente al que pertenece un evento de Google (por correo de un invitado). */
export const leadForEvent = (e: GEvent) => useP.getState().leads.find((l) => l.email && e.attendees.includes(String(l.email).toLowerCase())) || null
export const BOOKING_URL = 'https://www.pittahaya.com/reservar'

/** Reunión → fecha y hora LOCALES del dispositivo (la guardada está en hora de Vancouver o la que dijo el cliente). */
function localizeMeeting(m: Meeting): Meeting {
  const d = m.due_date ? String(m.due_date).slice(0, 10) : null
  const at = titleInstant(m.title, d)
  if (!at) return { ...m, due_date: d, time: null, label: cleanTitle(m.title) } as Meeting
  const w = wallIn(at)
  return { ...m, due_date: w.date, time: w.hm, label: cleanTitle(m.title) } as Meeting
}
