import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

/**
 * POST /api/followup — server-side bridge to the Anthropic Messages API.
 * The API key lives only here (read from .env by vite.config.ts) and never reaches the browser.
 * The response is the email as plain text, streamed token by token. Without a key it answers 503
 * immediately so the client switches to its local generator.
 */

interface Ctx {
  name: string
  first: string
  company: string
  role: string
  city: string
  stage: string
  value: number
  daysSinceContact: number
  unansweredDays: number | null
  project: string
  health: number
  lastActivities: string[]
  notes: string[]
  sender: string
  senderCompany: string
}

const TONES: Record<string, string> = {
  warm: 'warm and personal, like a trusted partner (Spanish: "Cercano")',
  pro: 'polished and professional (Spanish: "Profesional")',
  direct: 'brief and direct, one clear ask (Spanish: "Directo")',
}

function buildPrompt(ctx: Ctx, lang: 'en' | 'es', tone: string, reasons: string[]) {
  const system = [
    `You write short sales follow-up emails for ${ctx.sender} at ${ctx.senderCompany}, a design studio.`,
    'Rules:',
    '- Use ONLY the facts in the client context. Never invent dates, prices, discounts, meetings, names or attachments.',
    '- At most 120 words in the body. Human, specific, no buzzwords, no emoji.',
    `- Write in ${lang === 'es' ? 'Spanish (neutral Latin American)' : 'English'}.`,
    `- Tone: ${TONES[tone] ?? TONES.warm}.`,
    `- Output format, nothing else: first line "${lang === 'es' ? 'Asunto' : 'Subject'}: <subject>", a blank line, then the body ending with a sign-off from ${ctx.sender.split(' ')[0]}.`,
  ].join('\n')
  const user = [
    'Client context (JSON):',
    JSON.stringify(
      {
        client: ctx.name,
        firstName: ctx.first,
        role: ctx.role,
        company: ctx.company,
        city: ctx.city,
        dealStage: ctx.stage,
        dealValueUSD: ctx.value,
        daysSinceLastContact: ctx.daysSinceContact,
        ourLastEmailUnansweredForDays: ctx.unansweredDays,
        project: ctx.project,
        healthScore0to100: ctx.health,
        whyFollowUpNow: reasons,
        latestActivities: ctx.lastActivities,
        notes: ctx.notes,
      },
      null,
      2,
    ),
    '',
    'Write the follow-up email now.',
  ].join('\n')
  return { system, user }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (c) => {
      data += c
      if (data.length > 64_000) reject(new Error('too large'))
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

export function followupApi(env: { key?: string; model: string }): Plugin {
  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url?.startsWith('/api/followup')) return next()
    if (req.method === 'GET') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ real: !!env.key, model: env.model }))
      return
    }
    if (req.method !== 'POST') {
      res.statusCode = 405
      return res.end()
    }
    // "use your local writer" is a normal outcome, not an HTTP error (keeps the browser console clean)
    const fallback = (why: string) => {
      res.statusCode = 200
      res.setHeader('x-ai-fallback', why)
      res.end()
    }
    if (!env.key) return fallback('no-key')
    let body: { context: Ctx; lang: 'en' | 'es'; tone: string; reasons?: string[] }
    try {
      body = JSON.parse(await readBody(req))
      if (!body?.context?.name) throw new Error('bad request')
    } catch {
      res.statusCode = 400
      return res.end('bad request')
    }
    const { system, user } = buildPrompt(body.context, body.lang === 'es' ? 'es' : 'en', body.tone, (body.reasons ?? []).slice(0, 5))
    const ctrl = new AbortController()
    const timeout = setTimeout(() => ctrl.abort(), 45_000)
    req.on('close', () => ctrl.abort())
    let upstream: Response
    try {
      upstream = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': env.key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: env.model, max_tokens: 600, stream: true, system, messages: [{ role: 'user', content: user }] }),
      })
    } catch {
      clearTimeout(timeout)
      return fallback('unreachable')
    }
    if (!upstream.ok || !upstream.body) {
      clearTimeout(timeout)
      const detail = await upstream.text().catch(() => '')
      console.warn(`[followup] Anthropic API ${upstream.status}: ${detail.slice(0, 200)}`)
      return fallback(`upstream-${upstream.status}`)
    }
    res.statusCode = 200
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    res.setHeader('cache-control', 'no-cache')
    res.setHeader('x-ai-mode', 'real')
    const reader = upstream.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let nl: number
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim()
          buf = buf.slice(nl + 1)
          if (!line.startsWith('data:')) continue
          try {
            const ev = JSON.parse(line.slice(5))
            if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') res.write(ev.delta.text)
            else if (ev.type === 'error') res.write('\u0000ERR')
          } catch {
            /* keep-alive or partial line */
          }
        }
      }
    } catch {
      res.write('\u0000ERR')
    } finally {
      clearTimeout(timeout)
      res.end()
    }
  }
  return {
    name: 'followup-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => void handler(req, res, next))
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => void handler(req, res, next))
    },
  }
}
