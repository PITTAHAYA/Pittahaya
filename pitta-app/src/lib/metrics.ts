import { useFiscal } from '../live/fiscal'
import { LIVE, liveTotals } from '../live/bridge'
import type { Client } from '../data/types'
import { OPEN_STAGES } from '../data/types'
import { ARCHIVED_LOSSES, ARCHIVED_REVENUE, ARCHIVED_WINS, NOW_MONTH, stageAt, valueAt } from '../data/clients'
import { attentionScore, engagementOf, healthStatus } from './health'

export const isOpen = (c: Client) => OPEN_STAGES.includes(c.stage)
/** Open deal whose health is below Healthy (cooling or at risk). */
export const isCold = (c: Client) => isOpen(c) && healthStatus(c) !== 'healthy'
export const isAtRisk = (c: Client) => isOpen(c) && healthStatus(c) === 'risk'
export const isReady = (c: Client) => c.stage === 'negotiation' && engagementOf(c) >= 75 && healthStatus(c) === 'healthy'

/** "Needs attention": open, not healthy, ordered by risk × value. */
export const needsAttention = (clients: Client[]) => clients.filter(isCold).sort((a, b) => attentionScore(b) - attentionScore(a))
export const topByValue = (clients: Client[]) => clients.filter(isOpen).sort((a, b) => b.value - a.value)

export function pipelineValue(clients: Client[], month: number | null = null) {
  if (LIVE && month === null) { const c = useFiscal.getState().countries; if (c.length) return c.reduce((a, x) => a + x.pipelineValue, 0) }
  if (month === null) return clients.filter(isOpen).reduce((s, c) => s + c.value, 0)
  return clients.reduce((s, c) => {
    const st = stageAt(c, month)
    return st && st !== 'won' && st !== 'lost' ? s + valueAt(c, month) : s
  }, 0)
}

export function revenueForMonth(clients: Client[], month: number) {
  if (LIVE) return Math.floor(month) === Math.floor(NOW_MONTH) ? liveTotals.wonMonth : 0
  const m = Math.floor(month)
  const archived = (ARCHIVED_REVENUE[m] ?? 0) * (month === m ? 1 : 1)
  const won = clients.filter((c) => c.wonMonth !== undefined && Math.floor(c.wonMonth) === m && c.wonMonth <= Math.max(month, NOW_MONTH) && (c.stage === 'won' || c.wonMonth > NOW_MONTH))
  return archived + won.reduce((s, c) => s + c.value, 0)
}

/** Revenue booked up to `month` within that month (rolls smoothly while scrubbing). */
export function revenueRolling(clients: Client[], month: number) {
  if (LIVE) return revenueForMonth(clients, month)
  const m = Math.floor(month)
  const frac = month - m
  const archived = (ARCHIVED_REVENUE[m] ?? 0) * Math.min(1, frac * 1.15 + (m < Math.floor(NOW_MONTH) ? 0 : 0))
  const won = clients.filter((c) => c.wonMonth !== undefined && Math.floor(c.wonMonth) === m && c.wonMonth <= month)
  return archived + won.reduce((s, c) => s + c.value, 0)
}

export function revenueYTD(clients: Client[], month: number) {
  if (LIVE) return liveTotals.ytd
  let s = 0
  for (let m = 0; m < Math.floor(month); m++) s += revenueForMonth(clients, m)
  return s + revenueRolling(clients, month)
}

export function winRate(clients: Client[]) {
  if (LIVE) { const n = liveTotals.won + liveTotals.lost; return n ? (liveTotals.won / n) * 100 : 0 }
  const w = ARCHIVED_WINS + clients.filter((c) => c.stage === 'won').length
  const l = ARCHIVED_LOSSES + clients.filter((c) => c.stage === 'lost').length
  return (w / (w + l)) * 100
}

export function atRisk(clients: Client[]) {
  return clients.filter(isAtRisk)
}

/** The four headline KPIs, all derived from the store. */
export function kpis(clients: Client[]) {
  const risk = atRisk(clients)
  return {
    pipeline: pipelineValue(clients),
    wonThisMonth: revenueForMonth(clients, NOW_MONTH),
    winRate: winRate(clients),
    atRisk: risk.length,
    exposed: risk.reduce((s, c) => s + c.value, 0),
    cooling: clients.filter((c) => isOpen(c) && healthStatus(c) === 'cooling').length,
  }
}

export function topTasks(clients: Client[], done: string[]) {
  return clients
    .filter((c) => isOpen(c) && !done.includes(c.id))
    .map((c) => ({ c, score: (c.value / 1000) * (engagementOf(c) / 100) * (c.stage === 'negotiation' ? 2.2 : c.stage === 'proposal' ? 1.4 : 1) * (c.lastContactDays >= 7 ? 1.3 : 1) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x) => x.c)
}
