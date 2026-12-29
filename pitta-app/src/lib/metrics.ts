import { useFiscal } from '../live/fiscal'
import { liveTotals } from '../live/bridge'
import type { Client } from '../data/types'
import { OPEN_STAGES } from '../data/types'
import { NOW_MONTH, stageAt, valueAt } from '../data/clients'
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
  if (month === null) { const c = useFiscal.getState().countries; if (c.length) return c.reduce((a, x) => a + x.pipelineValue, 0); return clients.filter(isOpen).reduce((s, c) => s + c.value, 0) }
  return clients.reduce((s, c) => {
    const st = stageAt(c, month)
    return st && st !== 'won' && st !== 'lost' ? s + valueAt(c, month) : s
  }, 0)
}

export function revenueForMonth(_clients: Client[], month: number) {
  return Math.floor(month) === Math.floor(NOW_MONTH) ? liveTotals.wonMonth : 0
}



export function winRate(_clients: Client[]) {
  const n = liveTotals.won + liveTotals.lost
  return n ? (liveTotals.won / n) * 100 : 0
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

