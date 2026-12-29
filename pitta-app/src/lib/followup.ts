import { crm, LIVE } from '../live/bridge'
import type { Client, Stage } from '../data/types'
import { COMPANY, USER } from '../data/clients'
import { healthReasons, healthScore, unansweredDays } from './health'
import { fmtMoney } from './format'

export type Tone = 'warm' | 'pro' | 'direct'
export type FLang = 'en' | 'es'
export type AiMode = 'real' | 'local'

/** Everything the writer (Claude or the local generator) is allowed to know. Nothing else gets invented. */
export interface FollowUpContext {
  name: string
  first: string
  company: string
  role: string
  city: string
  stage: Stage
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

export function buildContext(c: Client, opts: { project: string; activities: string[]; notes: string[] }): FollowUpContext {
  return {
    name: c.name,
    first: c.first,
    company: c.company,
    role: c.role,
    city: c.city,
    stage: c.stage,
    value: c.value,
    daysSinceContact: c.lastContactDays,
    unansweredDays: unansweredDays(c),
    project: opts.project,
    health: healthScore(c),
    lastActivities: opts.activities.slice(0, 4),
    notes: opts.notes.slice(0, 3),
    sender: USER.name,
    senderCompany: COMPANY,
  }
}

const STAGE_WORD: Record<FLang, Record<Stage, string>> = {
  en: { lead: 'first conversation', qualified: 'brief', proposal: 'proposal', negotiation: 'agreement', won: 'project kickoff', lost: 'conversation' },
  es: { lead: 'primera conversación', qualified: 'brief', proposal: 'propuesta', negotiation: 'acuerdo', won: 'arranque del proyecto', lost: 'conversación' },
}

/**
 * Local template writer: uses only the client's real data, ≤120 words, same structure as the model's
 * output ("Subject:" line, blank line, body). Deterministic for a given context + tone + language.
 */
export function localFollowUp(ctx: FollowUpContext, lang: FLang, tone: Tone): { subject: string; body: string } {
  const sw = STAGE_WORD[lang][ctx.stage]
  const days = ctx.daysSinceContact
  const signer = ctx.sender.split(' ')[0]
  const pending = ctx.unansweredDays !== null
  // Respaldo sin IA, con las reglas del closer: algo concreto, una sola pregunta, corto.
  const proj = ctx.project, co = ctx.company
  if (lang === 'es') {
    const greet = tone === 'pro' ? `${ctx.first}:` : `Hola ${ctx.first},`
    const subject = pending ? `${co}: la ${sw} de ${proj}` : `${co} — ${proj}`
    const open = pending
      ? `Te envié la ${sw} de ${proj} hace ${ctx.unansweredDays} días.`
      : days > 0 ? `Hace ${days} días que hablamos de ${proj}.` : `Te dejo por escrito el siguiente paso de ${proj}.`
    const ask = tone === 'direct'
      ? `¿Lo decidimos en 15 minutos esta semana?`
      : pending ? `¿Qué parte te genera más dudas?` : `¿Qué tendría que pasar para avanzar este mes?`
    return { subject, body: `${greet}\n\n${open} ${ask}\n\n${signer} · ${ctx.senderCompany.split(' ')[0]}` }
  }
  const greet = tone === 'pro' ? `${ctx.first},` : `Hi ${ctx.first},`
  const subject = pending ? `${co}: the ${sw} for ${proj}` : `${co} — ${proj}`
  const open = pending
    ? `I sent the ${sw} for ${proj} ${ctx.unansweredDays} days ago.`
    : days > 0 ? `It's been ${days} days since we talked about ${proj}.` : `Here is the next step for ${proj}, in writing.`
  const ask = tone === 'direct'
    ? `Can we decide it in 15 minutes this week?`
    : pending ? `Which part raises the most questions for you?` : `What would need to happen to move forward this month?`
  return { subject, body: `${greet}\n\n${open} ${ask}\n\n${signer} · ${ctx.senderCompany.split(' ')[0]}` }
}

/** "Subject: …" / "Asunto: …" on the first line, then the body. Works on partial (streaming) text. */
export function splitDraft(text: string): { subject: string; body: string } {
  const m = text.match(/^\s*(?:subject|asunto)\s*:\s*([^\n]*)\n?/i)
  if (!m) return { subject: '', body: text.replace(/^\s+/, '') }
  return { subject: m[1].trim(), body: text.slice(m[0].length).replace(/^\s*\n/, '') }
}

export const joinDraft = (d: { subject: string; body: string }, lang: FLang) => `${lang === 'es' ? 'Asunto' : 'Subject'}: ${d.subject}\n\n${d.body}`

export const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length

/** Human-readable summary of why this client needs a follow-up (sent to the model as context). */
export function contextReasons(c: Client) {
  return healthReasons(c).map((r) =>
    r.k === 'silence' ? `${r.days} days without contact` : r.k === 'unanswered' ? `our last email (${r.proposal ? 'the proposal' : 'a message'}) unanswered for ${r.days} days` : r.k === 'overdue' ? `${r.n} overdue task(s)` : r.k === 'trend' ? 'activity dropping' : `${fmtMoney(r.value)} at stake`,
  )
}

const FIRST_BYTE_TIMEOUT = 8000

/**
 * Streams a follow-up: tries the server endpoint (Claude) first; on no key, no network, an error,
 * or no first token within 8 s it falls back to the local generator with the same streaming feel.
 */
export async function streamFollowUp(
  ctx: FollowUpContext,
  opts: { lang: FLang; tone: Tone; forceLocal?: boolean; reasons?: string[]; signal: AbortSignal; pace?: (ms: number) => Promise<void> },
  onText: (full: string) => void,
): Promise<AiMode> {
  const pace = opts.pace ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  if (!opts.forceLocal) {
    const ok = await tryRemote(ctx, opts, onText).catch(() => false)
    if (ok) return 'real'
    if (opts.signal.aborted) throw new DOMException('aborted', 'AbortError')
  }
  const full = joinDraft(localFollowUp(ctx, opts.lang, opts.tone), opts.lang)
  const parts = full.split(/(\s+)/)
  let acc = ''
  for (let i = 0; i < parts.length; i++) {
    if (opts.signal.aborted) throw new DOMException('aborted', 'AbortError')
    acc += parts[i]
    if (i % 2 === 0) {
      onText(acc)
      await pace(28 + (parts[i].length % 5) * 6)
    }
  }
  onText(full)
  return 'local'
}

async function tryRemote(ctx: FollowUpContext, opts: { lang: FLang; tone: Tone; reasons?: string[]; signal: AbortSignal }, onText: (full: string) => void) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false
  if (LIVE) {
    // PITTA: redacta con Claude en el servidor (respeta el interruptor de IA)
    try {
      const r = await crm({ action: 'pitta-followup' }, 'POST', { context: ctx, lang: opts.lang, tone: opts.tone, reasons: opts.reasons ?? [] })
      if (!r || !r.text) return false
      let acc = ''
      for (const w of String(r.text).split(/(\s+)/)) { if (opts.signal.aborted) return false; acc += w; onText(acc); await new Promise((r) => setTimeout(r, 14)) }
      return finish(r.text, onText)
    } catch { return false }
  }
  const ctrl = new AbortController()
  const abort = () => ctrl.abort()
  opts.signal.addEventListener('abort', abort)
  const timer = setTimeout(abort, FIRST_BYTE_TIMEOUT)
  try {
    const res = await fetch('/api/followup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ context: ctx, lang: opts.lang, tone: opts.tone, reasons: opts.reasons ?? [] }),
      signal: ctrl.signal,
    })
    if (!res.ok || !res.body || res.headers.get('x-ai-fallback')) return false
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    let text = ''
    let first = true
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      const chunk = dec.decode(value, { stream: true })
      // the server signals a mid-stream failure; the caller restarts with the local writer
      if (chunk.includes('\u0000ERR')) return false
      if (first && chunk.length) {
        first = false
        clearTimeout(timer)
        // after the first token the stream may take longer, but never hang forever
        setTimeout(abort, 30000)
      }
      text += chunk
      onText(text)
    }
    return text.trim().length > 0 ? finish(text, onText) : false
  } finally {
    clearTimeout(timer)
    opts.signal.removeEventListener('abort', abort)
  }
}

function finish(text: string, onText: (t: string) => void) {
  onText(text.trim())
  return true
}
