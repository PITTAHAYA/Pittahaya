import type { Client, HealthStatus } from '../data/types'
import { healthStatus } from './health'

export interface Filters {
  country: string | null
  health: HealthStatus | null
}

export const NO_FILTERS: Filters = { country: null, health: null }

/** One predicate shared by the galaxy, the globe and every list, so all views always agree. */
export function matchesFilters(c: Client, f: Filters) {
  if (f.country && c.country !== f.country) return false
  if (f.health && (c.stage === 'won' || c.stage === 'lost' || healthStatus(c) !== f.health)) return false
  return true
}

export const filterClients = (clients: Client[], f: Filters) => clients.filter((c) => matchesFilters(c, f))
export const hasFilters = (f: Filters) => !!(f.country || f.health)

export function countrySummary(clients: Client[], country: string) {
  const list = clients.filter((c) => c.country === country && c.stage !== 'lost')
  return { count: list.length, value: list.reduce((s, c) => s + c.value, 0) }
}
