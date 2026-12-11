import { describe, expect, it } from 'vitest'
import { generateClients } from '../../src/data/clients'
import { countrySummary, filterClients, matchesFilters, NO_FILTERS } from '../../src/lib/filters'
import { healthStatus } from '../../src/lib/health'
import { kpis, needsAttention, topByValue } from '../../src/lib/metrics'

describe('KPIs', () => {
  it('pipeline equals the sum of open deals', () => {
    const cs = generateClients()
    const open = cs.filter((c) => c.stage !== 'won' && c.stage !== 'lost')
    expect(kpis(cs).pipeline).toBe(open.reduce((s, c) => s + c.value, 0))
  })

  it('react to edits: a higher value raises the pipeline and the ranking', () => {
    const cs = generateClients()
    const before = kpis(cs).pipeline
    const edited = cs.map((c) => (c.id === 'amelia-clarke' ? { ...c, value: 999000 } : c))
    expect(kpis(edited).pipeline).toBe(before - 5000 + 999000)
    expect(topByValue(edited)[0].id).toBe('amelia-clarke')
  })

  it('counts the 4 seeded clients at risk and the 6 cooling', () => {
    const k = kpis(generateClients())
    expect(k.atRisk).toBe(4)
    expect(k.cooling).toBe(6)
    expect(k.winRate).toBeGreaterThan(0)
    expect(k.winRate).toBeLessThan(100)
  })

  it('needs-attention list starts with Marco', () => {
    expect(needsAttention(generateClients())[0].id).toBe('marco-salazar')
  })
})

describe('filters', () => {
  it('no filters keeps everyone', () => {
    const cs = generateClients()
    expect(filterClients(cs, NO_FILTERS)).toHaveLength(cs.length)
  })

  it('Ecuador + At risk returns exactly the matching clients', () => {
    const cs = generateClients()
    const f = { country: 'Ecuador', health: 'risk' as const }
    const got = filterClients(cs, f).map((c) => c.id)
    const expected = cs.filter((c) => c.country === 'Ecuador' && c.stage !== 'won' && c.stage !== 'lost' && healthStatus(c) === 'risk').map((c) => c.id)
    expect(got).toEqual(expected)
    expect(got).toContain('marco-salazar')
    for (const c of cs) expect(matchesFilters(c, f)).toBe(got.includes(c.id))
  })

  it('country summary sums count and value', () => {
    const s = countrySummary(generateClients(), 'Ecuador')
    expect(s.count).toBe(8)
    expect(s.value).toBeGreaterThan(185000)
  })
})
