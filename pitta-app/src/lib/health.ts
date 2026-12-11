import type { Client, HealthStatus, Stage } from '../data/types'

/**
 * Client health, 0–100. Pure and deterministic: everything it needs is on the client record
 * (all ages are stored relative to the app clock), so it can be unit-tested in isolation.
 *
 *  - days without contact, weighted by stage (a quiet week matters more in Negotiation than as a Lead)
 *  - overdue tasks
 *  - emails we sent that never got a reply
 *  - deal value (bigger deals are more sensitive)
 *  - activity trend (last 14 days vs. the 4 weeks before)
 */

export const HEALTHY_MIN = 70
export const COOLING_MIN = 40

/** Days of silence each stage tolerates before it starts to cool. */
export const STAGE_TOLERANCE: Record<Stage, number> = { lead: 14, qualified: 12, proposal: 9, negotiation: 7, won: 60, lost: 999 }

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const ACTIVE_KINDS = new Set(['call', 'email', 'meeting', 'proposal'])

/** Days since our last email if it is still waiting for a reply (>= 3 days), else null. */
export function unansweredDays(c: Pick<Client, 'emails'>): number | null {
  const last = c.emails[c.emails.length - 1]
  if (!last || last.from !== 'us' || last.daysAgo < 3) return null
  return last.daysAgo
}

export const overdueTasks = (c: Pick<Client, 'tasks'>) => c.tasks.filter((t) => !t.done && t.due < 0)

export function activityTrend(c: Pick<Client, 'timeline'>) {
  let recent = 0
  let prior = 0
  for (const e of c.timeline) {
    if (!ACTIVE_KINDS.has(e.kind)) continue
    if (e.daysAgo <= 14) recent++
    else if (e.daysAgo <= 42) prior++
  }
  return { recent, prior }
}

export interface HealthBreakdown {
  score: number
  contact: number
  overdue: number
  unanswered: number
  trend: number
  valueWeight: number
}

export function healthBreakdown(c: Pick<Client, 'stage' | 'lastContactDays' | 'tasks' | 'emails' | 'timeline' | 'value'>): HealthBreakdown {
  if (c.stage === 'won' || c.stage === 'lost') return { score: 100, contact: 100, overdue: 0, unanswered: 0, trend: 0, valueWeight: 1 }
  const tol = STAGE_TOLERANCE[c.stage]
  const r = c.lastContactDays / tol
  const contact = clamp(1 - (r - 0.5) / 1.5, 0, 1) * 100
  const valueWeight = clamp(1 + 0.25 * Math.log10(Math.max(1, c.value) / 50000), 0.85, 1.3)
  const overdue = Math.min(30, overdueTasks(c).length * 12)
  const ud = unansweredDays(c)
  const unanswered = ud === null ? 0 : 10 + (c.stage === 'proposal' || c.stage === 'negotiation' ? 8 : 0)
  const { recent, prior } = activityTrend(c)
  const trend = recent === 0 && prior > 0 ? -8 : recent > prior / 2 ? 4 : 0
  const score = clamp(Math.round(contact * 0.6 + 40 - (overdue + unanswered) * valueWeight + trend), 0, 100)
  return { score, contact, overdue, unanswered, trend, valueWeight }
}

export const healthScore = (c: Parameters<typeof healthBreakdown>[0]) => healthBreakdown(c).score

export function statusFor(score: number): HealthStatus {
  return score >= HEALTHY_MIN ? 'healthy' : score >= COOLING_MIN ? 'cooling' : 'risk'
}

export const healthStatus = (c: Parameters<typeof healthBreakdown>[0]) => statusFor(healthScore(c))

/** Displayed engagement: the client's base interest blended with current health. */
export const engagementOf = (c: Client) => clamp(Math.round(c.engagement * 0.45 + healthScore(c) * 0.55), 0, 100)

/** Attention priority: how much value is at stake, scaled by how unhealthy the relationship is. */
export const attentionScore = (c: Client) => (100 - healthScore(c)) * c.value

export type ReasonKey =
  | { k: 'silence'; days: number }
  | { k: 'unanswered'; days: number; proposal: boolean }
  | { k: 'overdue'; n: number }
  | { k: 'trend' }
  | { k: 'stake'; value: number }

/** 1–3 concrete reasons, most important first (the value at stake is always last). */
export function healthReasons(c: Client): ReasonKey[] {
  const b = healthBreakdown(c)
  const out: ReasonKey[] = []
  if (b.contact < 90) out.push({ k: 'silence', days: c.lastContactDays })
  const ud = unansweredDays(c)
  if (ud !== null) out.push({ k: 'unanswered', days: ud, proposal: c.stage === 'proposal' || c.stage === 'negotiation' })
  const od = overdueTasks(c).length
  if (od) out.push({ k: 'overdue', n: od })
  if (b.trend < 0) out.push({ k: 'trend' })
  return [...out.slice(0, 2), { k: 'stake', value: c.value }]
}
