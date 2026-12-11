/**
 * PITTA ⇄ CRM de Pittahaya.
 * En el sitio real (/crm/pitta/) los planetas son los leads reales del CRM y cada cambio
 * hecho en el universo (etapa, nota, tarea, cliente nuevo, correo enviado) se guarda en el
 * CRM vía /api/crm. Con el modo demo del CRM activado (localStorage crm_demo = '1') o fuera
 * del sitio, se usan los datos de muestra de NEBULA y nada toca la base real.
 */
import type { Client, Stage } from '../data/types'
import { NOW_MONTH } from '../data/clients'
import { MAX_PLANETS } from '../lib/sim'

type Lead = Record<string, any>

const isDemo = () => { try { return localStorage.getItem('crm_demo') === '1' } catch { return true } }
export const LIVE = typeof location !== 'undefined' && location.pathname.startsWith('/crm/') && !isDemo()

const TO_NEB: Record<string, Stage> = { new: 'lead', contacted: 'qualified', qualified: 'proposal', proposal_sent: 'negotiation', won: 'won', lost: 'lost' }
const TO_CRM: Record<Stage, string> = { lead: 'new', qualified: 'contacted', proposal: 'qualified', negotiation: 'proposal_sent', won: 'won', lost: 'lost' }
const GEO: Record<string, { city: string; country: string; lat: number; lng: number }> = {
  ec: { city: 'Guayaquil', country: 'Ecuador', lat: -2.1894, lng: -79.8891 },
  ca: { city: 'Vancouver', country: 'Canada', lat: 49.2827, lng: -123.1207 },
}

function authToken(): string | null {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!/^sb-.*-auth-token$/.test(k)) continue
      const v = JSON.parse(localStorage.getItem(k) || 'null')
      const s = v?.currentSession || v
      if (s?.access_token && (!s.expires_at || s.expires_at * 1000 > Date.now() + 30000)) return s.access_token
    }
  } catch { /* sin sesión */ }
  return null
}
function toLogin() { location.href = '/crm/login.html' }

export async function crm(params: Record<string, string>, method = 'GET', body?: unknown) {
  const t = authToken()
  if (!t) { toLogin(); throw new Error('auth') }
  const r = await fetch('/api/crm?' + new URLSearchParams(params), {
    method,
    headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (r.status === 401) { toLogin(); throw new Error('auth') }
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}

const hashN = (s: string) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
const daysSince = (iso?: string) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 864e5)) : 0)
const monthOf = (iso: string) => { const d = new Date(iso), y = new Date().getFullYear(); if (d.getFullYear() < y) return 0; return d.getMonth() + (d.getDate() - 0.5) / 31 }

/** Lead crudo del CRM por id (finanzas, teléfono, etc.). */
export const liveLeads = new Map<string, Lead>()

export function leadToClient(l: Lead, i: number): Client {
  liveLeads.set(String(l.id), l)
  const h = hashN(String(l.id))
  const stage = TO_NEB[l.status] || 'lead'
  const geo = GEO[l.country] || GEO.ec
  const name = String(l.name || 'Cliente').trim()
  const company = l.company && l.company !== '—' ? String(l.company) : String(l.service || name)
  const created = monthOf(l.created_at || new Date().toISOString())
  const value = Number(l.deal_value) || 0
  const last = daysSince(l.last_followup_at || l.updated_at || l.created_at)
  const engagement = ({ hot: 86, warm: 62, cold: 38 } as Record<string, number>)[l.priority] ?? 55
  return {
    id: String(l.id), name, first: name.split(/\s+/)[0], role: l.service || 'Cliente', company,
    initial: company[0]?.toUpperCase() || '•', email: l.email || '',
    hue: h % 360, palette: h % 6, engagement, lastContactDays: last,
    nextTask: '—', nextTaskDue: '', taskKey: '', dueIn: 0,
    project: l.service || l.plan || '—', projectEs: l.service || l.plan || '—',
    tasks: l.next_followup ? [{ id: 'nf-' + l.id, title: 'Seguimiento', due: Math.round((new Date(l.next_followup).getTime() - Date.now()) / 864e5), done: false }] : [],
    emails: [], notes: [],
    timeline: [{ id: 'c-' + l.id, kind: 'note', title: 'Lead recibido', detail: String(l.message || '').slice(0, 90), daysAgo: daysSince(l.created_at) }],
    files: [], tags: [l.country === 'ca' ? 'Canada' : 'Ecuador', l.priority || ''].filter(Boolean),
    country: geo.country, city: geo.city,
    lat: geo.lat + ((h % 100) / 100 - 0.5) * 1.2, lng: geo.lng + (((h >> 8) % 100) / 100 - 0.5) * 1.2,
    created: Math.min(created, NOW_MONTH - 0.02), history: [{ month: Math.min(created, NOW_MONTH - 0.02), stage }],
    seed: (i * 13.37) % 100, value: value || 1500, stage,
    wonMonth: stage === 'won' ? monthOf(l.updated_at || l.created_at) : undefined,
  } as Client
}

/** Carga los leads reales (los 64 más relevantes) como planetas. */
/** Totales reales del negocio (todos los leads, no solo los planetas). */
export const liveTotals = { wonMonth: 0, ytd: 0, collected: 0, won: 0, lost: 0, fresh: 0 }

export function computeTotals() {
  const now = new Date(), y = now.getFullYear(), mo = now.getMonth()
  const t = { wonMonth: 0, ytd: 0, collected: 0, won: 0, lost: 0, fresh: 0 }
  for (const l of liveLeads.values()) {
    const d = new Date(l.updated_at || l.created_at), v = Number(l.deal_value) || 0
    if (l.status === 'won') { t.won++; if (d.getFullYear() === y) { t.ytd += v; if (d.getMonth() === mo) t.wonMonth += v } }
    if (l.status === 'lost') t.lost++
    if (l.status === 'new') t.fresh++
    t.collected += Number(l.amount_paid) || 0
  }
  Object.assign(liveTotals, t)
}

export async function loadLiveClients(): Promise<Client[]> {
  const { leads } = await crm({ action: 'leads', limit: '500', offset: '0', sort: 'created_at', order: 'desc' })
  for (const l of leads as Lead[]) liveLeads.set(String(l.id), l)
  computeTotals()
  const rank = (l: Lead) => (l.status === 'lost' ? 3 : l.status === 'won' ? 1 : 0)
  const list = (leads as Lead[]).filter((l) => l.status !== 'lost').sort((a, b) => rank(a) - rank(b) || (Number(b.deal_value) || 0) - (Number(a.deal_value) || 0)).slice(0, MAX_PLANETS - 2)
  return list.map(leadToClient)
}

/** Detalle de un cliente (notas, tareas) para el panel. */
export async function loadLiveDetail(id: string) {
  const d = await crm({ action: 'lead', id })
  return d as { lead: Lead; notes: { id: string; content: string; author: string; created_at: string }[]; tasks: { id: string; title: string; due_date: string | null; completed: boolean }[] }
}

export const stageToCrm = (s: Stage) => TO_CRM[s]
