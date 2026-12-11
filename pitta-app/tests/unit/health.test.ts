import { describe, expect, it } from 'vitest'
import { generateClients } from '../../src/data/clients'
import type { Client } from '../../src/data/types'
import { attentionScore, healthReasons, healthScore, healthStatus, statusFor } from '../../src/lib/health'

const seed = () => generateClients()
const marco = () => seed().find((c) => c.id === 'marco-salazar')!

/** Minimal open client for focused cases. */
function mk(p: Partial<Client> = {}): Client {
  const base = marco()
  return {
    ...base,
    stage: 'proposal',
    value: 100000,
    lastContactDays: 0,
    tasks: [],
    emails: [{ id: 'x', from: 'them', author: 'x', subject: 's', body: 'b', daysAgo: 0 }],
    timeline: [{ id: 't', kind: 'call', title: 'c', detail: '', daysAgo: 1 }],
    ...p,
  }
}

describe('healthScore', () => {
  it('is pure and within 0..100', () => {
    for (const c of seed()) {
      const a = healthScore(c)
      expect(a).toBe(healthScore(c))
      expect(a).toBeGreaterThanOrEqual(0)
      expect(a).toBeLessThanOrEqual(100)
    }
  })

  it('maps scores to the three states at the documented thresholds', () => {
    expect(statusFor(70)).toBe('healthy')
    expect(statusFor(69)).toBe('cooling')
    expect(statusFor(40)).toBe('cooling')
    expect(statusFor(39)).toBe('risk')
  })

  it('a fresh, active client is healthy', () => {
    expect(healthStatus(mk())).toBe('healthy')
  })

  it('silence hurts more in later stages', () => {
    const lead = healthScore(mk({ stage: 'lead', lastContactDays: 12 }))
    const neg = healthScore(mk({ stage: 'negotiation', lastContactDays: 12 }))
    expect(neg).toBeLessThan(lead)
  })

  it('penalises overdue tasks and unanswered emails', () => {
    const base = healthScore(mk({ lastContactDays: 4 }))
    const overdue = healthScore(mk({ lastContactDays: 4, tasks: [{ id: 'k', title: 't', due: -2, done: false }] }))
    const unanswered = healthScore(mk({ lastContactDays: 4, emails: [{ id: 'e', from: 'us', author: 'v', subject: 's', body: 'b', daysAgo: 4 }] }))
    expect(overdue).toBeLessThan(base)
    expect(unanswered).toBeLessThan(base)
  })

  it('bigger deals are more sensitive to the same problems', () => {
    const problems = { lastContactDays: 6, tasks: [{ id: 'k', title: 't', due: -2, done: false }] }
    expect(healthScore(mk({ ...problems, value: 400000 }))).toBeLessThan(healthScore(mk({ ...problems, value: 10000 })))
  })

  it('won and lost deals are not scored as problems', () => {
    expect(healthScore(mk({ stage: 'won', lastContactDays: 90 }))).toBe(100)
  })
})

describe('seed', () => {
  it('is deterministic', () => {
    expect(JSON.stringify(seed())).toBe(JSON.stringify(seed()))
  })

  it('has 36 clients, values $5k–$420k and 3–8 activities each', () => {
    const cs = seed()
    expect(cs).toHaveLength(36)
    for (const c of cs) {
      expect(c.value).toBeGreaterThanOrEqual(5000)
      expect(c.value).toBeLessThanOrEqual(420000)
      expect(c.timeline.length).toBeGreaterThanOrEqual(3)
      expect(c.timeline.length).toBeLessThanOrEqual(8)
    }
    expect(new Set(cs.map((c) => c.id)).size).toBe(36)
  })

  it('starts with 26 healthy, 6 cooling and 4 at risk', () => {
    const count = { healthy: 0, cooling: 0, risk: 0 }
    for (const c of seed()) count[healthStatus(c)]++
    expect(count).toEqual({ healthy: 26, cooling: 6, risk: 4 })
  })

  it('features Marco Salazar: $185k proposal, 11 days, unanswered, first by attention', () => {
    const m = marco()
    expect(m.company).toBe('Andes Coffee Export')
    expect(m.city).toBe('Guayaquil')
    expect(m.value).toBe(185000)
    expect(m.stage).toBe('proposal')
    expect(m.lastContactDays).toBe(11)
    const open = seed().filter((c) => c.stage !== 'won' && c.stage !== 'lost' && healthStatus(c) !== 'healthy')
    open.sort((a, b) => attentionScore(b) - attentionScore(a))
    expect(open[0].id).toBe('marco-salazar')
    const r = healthReasons(m).map((x) => x.k)
    expect(r[0]).toBe('silence')
    expect(r).toContain('unanswered')
    expect(r[r.length - 1]).toBe('stake')
  })
})
