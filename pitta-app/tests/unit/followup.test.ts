import { describe, expect, it } from 'vitest'
import { generateClients } from '../../src/data/clients'
import { buildContext, localFollowUp, splitDraft, streamFollowUp, wordCount, type Tone } from '../../src/lib/followup'

const marco = generateClients().find((c) => c.id === 'marco-salazar')!
const ctx = buildContext(marco, { project: marco.project, activities: ['Proposal sent'], notes: [] })

describe('local follow-up generator', () => {
  for (const lang of ['es', 'en'] as const)
    for (const tone of ['warm', 'pro', 'direct'] as Tone[])
      it(`${lang}/${tone}: uses real data, has a subject, ≤120 words`, () => {
        const d = localFollowUp(ctx, lang, tone)
        expect(d.subject.length).toBeGreaterThan(5)
        expect(wordCount(d.body)).toBeLessThanOrEqual(120)
        expect(d.body).toContain('Marco')
        expect(d.body).toContain('11')
        // never invents money figures
        expect(d.body).not.toMatch(/\$\d/)
      })

  it('is deterministic', () => {
    expect(localFollowUp(ctx, 'es', 'warm')).toEqual(localFollowUp(ctx, 'es', 'warm'))
  })

  it('tones differ', () => {
    const a = localFollowUp(ctx, 'en', 'warm').body
    const b = localFollowUp(ctx, 'en', 'direct').body
    expect(a).not.toBe(b)
  })
})

describe('splitDraft', () => {
  it('parses Subject / Asunto lines, also while streaming', () => {
    expect(splitDraft('Asunto: Hola\n\nCuerpo')).toEqual({ subject: 'Hola', body: 'Cuerpo' })
    expect(splitDraft('Subject: Hi')).toEqual({ subject: 'Hi', body: '' })
    expect(splitDraft('Just body')).toEqual({ subject: '', body: 'Just body' })
  })
})

describe('streamFollowUp', () => {
  it('falls back to the local writer when the endpoint fails, streaming progressively', async () => {
    const g = globalThis as { fetch?: typeof fetch }
    const orig = g.fetch
    g.fetch = (async () => new Response('no key', { status: 503 })) as typeof fetch
    const seen: string[] = []
    const mode = await streamFollowUp(ctx, { lang: 'es', tone: 'warm', signal: new AbortController().signal, pace: async () => undefined }, (t) => seen.push(t))
    g.fetch = orig
    expect(mode).toBe('local')
    expect(seen.length).toBeGreaterThan(10)
    expect(seen[seen.length - 1]).toMatch(/^Asunto: /)
  })

  it('uses the real stream when the endpoint answers', async () => {
    const g = globalThis as { fetch?: typeof fetch }
    const orig = g.fetch
    g.fetch = (async () => new Response('Subject: Hi Marco\n\nBody text', { status: 200 })) as typeof fetch
    let last = ''
    const mode = await streamFollowUp(ctx, { lang: 'en', tone: 'pro', signal: new AbortController().signal }, (t) => (last = t))
    g.fetch = orig
    expect(mode).toBe('real')
    expect(splitDraft(last).subject).toBe('Hi Marco')
  })
})
